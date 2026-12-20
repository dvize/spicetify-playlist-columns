import type { SortColumn, SortDirection } from "./types";

export interface HydratedListTrack {
  uri?: string;
  uid?: string;
  addedAt?: string;
  [key: string]: unknown;
}

interface ViewSortOrder {
  column: SortColumn;
  direction: SortDirection;
  uids: string[];
}

interface FullItemsCacheEntry {
  at: number;
  items: HydratedListTrack[];
}

const DEFAULT_CONTENT_OPTIONS: Record<string, unknown> = {
  filter: "",
  filterPredicates: [],
  descriptorFilter: [],
  trackExtensions: [222, 237],
  extendedPlaceholderTypes: [],
  decorateShowForPodcastChapters: true,
};

interface ViewSortController {
  orders: Map<string, ViewSortOrder>;
  filters: Map<string, string[]>;
  fullCache: Map<string, FullItemsCacheEntry>;
  contentTemplates: Map<string, Record<string, unknown>>;
  queryClient: QueryClientLike | null;
  patched: boolean;
  origGetPlaylist?: (...args: any[]) => Promise<unknown>;
  origGetContents?: (...args: any[]) => Promise<unknown>;
}

interface QueryClientLike {
  getQueryData: (key: unknown) => unknown;
  invalidateQueries: (filters: unknown) => Promise<unknown>;
}

interface PlaylistApiLike {
  getPlaylist: (...args: any[]) => Promise<any>;
  getContents: (...args: any[]) => Promise<any>;
  __ptcOrigGetPlaylist?: (...args: any[]) => Promise<any>;
  __ptcOrigGetContents?: (...args: any[]) => Promise<any>;
}

const globalStore = (typeof window !== "undefined" ? window : globalThis) as unknown as {
  __ptcViewSort?: ViewSortController;
};

function controller() {
  if (!globalStore.__ptcViewSort) {
    globalStore.__ptcViewSort = {
      orders: new Map(),
      filters: new Map(),
      fullCache: new Map(),
      contentTemplates: new Map(),
      queryClient: null,
      patched: false,
    };
  }
  const c = globalStore.__ptcViewSort;
  if (!c.contentTemplates) c.contentTemplates = new Map();
  if (!c.filters) c.filters = new Map();
  return c;
}

function getPlaylistApi() {
  return (Spicetify.Platform as unknown as { PlaylistAPI?: PlaylistApiLike }).PlaylistAPI;
}

function hasNativeFilter(opts: unknown) {
  if (!opts || typeof opts !== "object") return false;
  const o = opts as {
    filter?: string;
    filterPredicates?: unknown[];
    descriptorFilter?: unknown[];
  };
  return (
    Boolean(o.filter) ||
    (Array.isArray(o.filterPredicates) && o.filterPredicates.length > 0) ||
    (Array.isArray(o.descriptorFilter) && o.descriptorFilter.length > 0)
  );
}

export function applyViewOrder(items: HydratedListTrack[], uids: string[]) {
  const byUid = new Map<string, HydratedListTrack>();
  for (const item of items) {
    if (item?.uid) byUid.set(item.uid, item);
  }
  const out: HydratedListTrack[] = [];
  const used = new Set<HydratedListTrack>();
  for (const uid of uids) {
    const item = byUid.get(uid);
    if (item && !used.has(item)) {
      used.add(item);
      out.push(item);
    }
  }
  for (const item of items) {
    if (!used.has(item)) out.push(item);
  }
  return out;
}

/** Raw hydrated contents, bypassing view sort/filter transforms. */
export function fetchRawPlaylistContents(uri: string, opts?: Record<string, unknown>) {
  const c = controller();
  const api = getPlaylistApi();
  const orig = c.origGetContents || api?.__ptcOrigGetContents;
  if (api && orig) return orig.call(api, uri, opts) as Promise<any>;
  if (!api) return Promise.resolve(null);
  return (opts === undefined ? api.getContents(uri) : api.getContents(uri, opts)) as Promise<any>;
}

export async function getFullPlaylistItems(
  uri: string,
  force = false,
  sort?: unknown
): Promise<HydratedListTrack[]> {
  const c = controller();
  const cacheKey = sort === undefined ? uri : `${uri}::sort:${JSON.stringify(sort)}`;
  const cached = c.fullCache.get(cacheKey);
  if (!force && cached && Date.now() - cached.at < 10_000) return cached.items;

  const api = getPlaylistApi();
  const orig = c.origGetContents || api?.__ptcOrigGetContents;
  if (!api || !orig) return cached?.items || [];

  const all: HydratedListTrack[] = [];
  const template: Record<string, unknown> = {
    ...DEFAULT_CONTENT_OPTIONS,
    ...(c.contentTemplates.get(uri) || {}),
  };
  if (sort === undefined) delete template.sort;
  else template.sort = sort;
  let offset = 0;
  let total = Number.POSITIVE_INFINITY;
  for (let guard = 0; guard < 200 && all.length < total; guard++) {
    const page = (await orig.call(api, uri, {
      ...template,
      offset,
      limit: 100,
      filter: "",
      filterPredicates: [],
      descriptorFilter: [],
    })) as {
      items?: HydratedListTrack[];
      totalLength?: number;
    };
    const batch = page?.items || [];
    total = page?.totalLength ?? total;
    if (!batch.length) break;
    all.push(...batch);
    offset += batch.length;
    if (all.length >= total || !Number.isFinite(total)) break;
  }
  c.fullCache.set(cacheKey, { at: Date.now(), items: all });
  return all;
}

async function transformViewItems(
  uri: string,
  requestOpts: unknown
): Promise<HydratedListTrack[] | null> {
  const c = controller();
  const order = c.orders.get(uri);
  const filterUids = c.filters.get(uri);
  const hasFilter = filterUids !== undefined;
  if (!order && !hasFilter) return null;

  let full: HydratedListTrack[];
  if (order) {
    full = applyViewOrder(await getFullPlaylistItems(uri), order.uids);
  } else {
    const sort = (requestOpts as { sort?: unknown } | undefined)?.sort;
    full = sort ? await getFullPlaylistItems(uri, false, sort) : await getFullPlaylistItems(uri);
  }
  if (hasFilter) {
    const allowed = new Set(filterUids);
    full = full.filter((item) => Boolean(item.uid && allowed.has(item.uid)));
  }
  return full;
}

/** Current visible view items: active view sort order + active filter (or raw list). */
export async function getCurrentViewItems(uri: string, force = false): Promise<HydratedListTrack[]> {
  const c = controller();
  const order = c.orders.get(uri);
  const filterUids = c.filters.get(uri);
  const full = await getFullPlaylistItems(uri, force);
  let items = order ? applyViewOrder(full, order.uids) : full;
  if (filterUids !== undefined) {
    const allowed = new Set(filterUids);
    items = items.filter((item) => Boolean(item.uid && allowed.has(item.uid)));
  }
  return items;
}

export function setViewSortOrder(uri: string, order: ViewSortOrder) {
  controller().orders.set(uri, order);
}

export function getViewSortOrder(uri: string) {
  return controller().orders.get(uri) || null;
}

export function clearViewSortOrder(uri: string) {
  controller().orders.delete(uri);
}

/** Store matching item UIDs; pass null to clear the filter. */
export function setViewFilter(uri: string, uids: string[] | null) {
  const c = controller();
  if (uids === null) c.filters.delete(uri);
  else c.filters.set(uri, [...uids]);
}

export function getViewFilter(uri: string) {
  return controller().filters.get(uri) ?? null;
}

export function hasViewFilter(uri: string) {
  return controller().filters.has(uri);
}

export function clearFullItemsCache(uri: string) {
  const c = controller();
  for (const key of Array.from(c.fullCache.keys())) {
    if (key === uri || key.startsWith(`${uri}::sort:`)) c.fullCache.delete(key);
  }
}

function findQueryClient(): QueryClientLike | null {
  const c = controller();
  if (c.queryClient) return c.queryClient;

  const el =
    (document.querySelector(".main-rootlist-wrapper") as HTMLElement | null) ||
    (document.querySelector("#main") as HTMLElement | null) ||
    document.body;
  if (!el) return null;
  const fiberKey = Object.keys(el).find((key) => key.startsWith("__reactFiber"));
  if (!fiberKey) return null;
  let fiber = (el as unknown as Record<string, { return?: unknown }>)[fiberKey];
  while (fiber?.return) fiber = fiber.return as typeof fiber;

  const seen = new Set<unknown>();
  const stack: unknown[] = [fiber];
  let visited = 0;
  while (stack.length && visited < 30_000) {
    const node = stack.pop() as {
      memoizedProps?: { value?: unknown };
      sibling?: unknown;
      child?: unknown;
    } | null;
    if (!node || seen.has(node)) continue;
    seen.add(node);
    visited++;
    const value = node.memoizedProps?.value;
    if (
      value &&
      typeof value === "object" &&
      typeof (value as QueryClientLike).getQueryData === "function" &&
      typeof (value as QueryClientLike).invalidateQueries === "function"
    ) {
      c.queryClient = value as QueryClientLike;
      return c.queryClient;
    }
    if (node.sibling) stack.push(node.sibling);
    if (node.child) stack.push(node.child);
  }
  return null;
}

export async function invalidatePlaylistQuery(uri: string) {
  const qc = findQueryClient();
  if (!qc) return false;
  try {
    await qc.invalidateQueries({ queryKey: ["usePlaylist", uri] });
    return true;
  } catch (e) {
    console.warn("[Playlist Columns] could not refresh playlist view", e);
    return false;
  }
}

export function installViewSortPatcher() {
  const c = controller();
  const api = getPlaylistApi();
  if (!api || c.patched) return;

  const origGetPlaylist = api.getPlaylist;
  const origGetContents = api.getContents;
  if (typeof origGetPlaylist !== "function" || typeof origGetContents !== "function") return;

  c.origGetPlaylist = origGetPlaylist;
  c.origGetContents = origGetContents;
  api.__ptcOrigGetPlaylist = origGetPlaylist;
  api.__ptcOrigGetContents = origGetContents;

  api.getPlaylist = async function (...args: any[]) {
    const res = (await (c.origGetPlaylist as (...a: any[]) => Promise<any>).apply(api, args)) as {
      contents?: {
        items?: HydratedListTrack[];
        offset?: number;
        limit?: number;
        totalLength?: number;
        [key: string]: unknown;
      };
      [key: string]: unknown;
    };
    const uri = args[0] as string;
    const contentsOpts = args[2];
    if (contentsOpts && typeof contentsOpts === "object") {
      c.contentTemplates.set(uri, { ...(contentsOpts as Record<string, unknown>) });
    }
    if (hasNativeFilter(contentsOpts)) return res;

    const transformed = await transformViewItems(uri, contentsOpts);
    if (!transformed) return res;

    const old = res?.contents;
    if (!old) return res;
    const offset = old.offset ?? 0;
    const originalLen = Array.isArray(old.items) ? old.items.length : 0;
    const limit = originalLen || old.limit || 25;
    const items = transformed.slice(offset, offset + limit);
    return {
      ...res,
      contents: {
        ...old,
        items,
        offset,
        limit,
        totalLength: transformed.length,
        mayHaveMore: offset + items.length < transformed.length,
      },
    };
  };

  api.getContents = async function (uri: string, opts?: Record<string, any>, ...rest: unknown[]) {
    const res = (await (c.origGetContents as (...a: any[]) => Promise<any>).call(
      api,
      uri,
      opts,
      ...rest
    )) as {
      items?: HydratedListTrack[];
      offset?: number;
      limit?: number;
      totalLength?: number;
      [key: string]: unknown;
    };
    if (opts && typeof opts === "object") {
      c.contentTemplates.set(uri, { ...(opts as Record<string, unknown>) });
    }
    if (hasNativeFilter(opts)) return res;

    const transformed = await transformViewItems(uri, opts);
    if (!transformed) return res;

    const offset = (opts?.offset as number | undefined) ?? res?.offset ?? 0;
    const limit =
      (opts?.limit as number | undefined) ??
      res?.limit ??
      (res?.items?.length || transformed.length);
    const items = transformed.slice(offset, offset + limit);
    return {
      ...res,
      items,
      offset,
      limit,
      totalLength: transformed.length,
      mayHaveMore: offset + items.length < transformed.length,
    };
  };

  c.patched = true;
  console.log("[Playlist Columns] View-sort/filter playlist API patch installed");
}
