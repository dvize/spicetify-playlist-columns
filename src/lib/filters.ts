import type { TrackMeta } from "./types";

export interface PlaylistFilter {
  bpmMin: number | null;
  bpmMax: number | null;
  popularityMin: number | null;
  popularityMax: number | null;
  playsMin: number | null;
  playsMax: number | null;
  keys: string[];
  genre: string;
  text: string;
}

export interface FilterableItem {
  uri?: string;
  uid?: string;
  name?: string;
  bpm?: unknown;
  key?: { camelotKey?: unknown } | null;
  artists?: { name?: string }[] | null;
}

export const EMPTY_FILTER: PlaylistFilter = {
  bpmMin: null,
  bpmMax: null,
  popularityMin: null,
  popularityMax: null,
  playsMin: null,
  playsMax: null,
  keys: [],
  genre: "",
  text: "",
};

export const CAMELOT_KEYS = [
  "1A", "1B", "2A", "2B", "3A", "3B", "4A", "4B", "5A", "5B", "6A", "6B",
  "7A", "7B", "8A", "8B", "9A", "9B", "10A", "10B", "11A", "11B", "12A", "12B",
];

const FILTER_KEY_PREFIX = "ptc:filter:";

export function getFilterStorageKey(uri: string) {
  return `${FILTER_KEY_PREFIX}${uri}`;
}

export function loadFilterForUri(uri: string): PlaylistFilter | null {
  try {
    const raw = sessionStorage.getItem(getFilterStorageKey(uri));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PlaylistFilter>;
    const filter = normalizeFilter({ ...EMPTY_FILTER, ...parsed });
    return isFilterActive(filter) ? filter : null;
  } catch {
    return null;
  }
}

export function saveFilterForUri(uri: string, filter: PlaylistFilter | null) {
  try {
    if (!filter || !isFilterActive(filter)) {
      sessionStorage.removeItem(getFilterStorageKey(uri));
    } else {
      sessionStorage.setItem(getFilterStorageKey(uri), JSON.stringify(normalizeFilter(filter)));
    }
  } catch {
    // ignore storage errors
  }
}

export function isFilterActive(filter: PlaylistFilter | null | undefined) {
  if (!filter) return false;
  return (
    filter.bpmMin != null ||
    filter.bpmMax != null ||
    filter.popularityMin != null ||
    filter.popularityMax != null ||
    filter.playsMin != null ||
    filter.playsMax != null ||
    filter.keys.length > 0 ||
    filter.genre.trim().length > 0 ||
    filter.text.trim().length > 0
  );
}

function swapRange(min: number | null, max: number | null): [number | null, number | null] {
  if (min != null && max != null && min > max) return [max, min];
  return [min, max];
}

export function normalizeFilter(filter: PlaylistFilter): PlaylistFilter {
  const [bpmMin, bpmMax] = swapRange(filter.bpmMin, filter.bpmMax);
  const [popularityMin, popularityMax] = swapRange(filter.popularityMin, filter.popularityMax);
  const [playsMin, playsMax] = swapRange(filter.playsMin, filter.playsMax);
  return {
    bpmMin,
    bpmMax,
    popularityMin,
    popularityMax,
    playsMin,
    playsMax,
    keys: Array.from(new Set(filter.keys.map((k) => k.toUpperCase()))),
    genre: filter.genre.trim(),
    text: filter.text.trim(),
  };
}

export function parseNumberInput(value: string): number | null {
  const trimmed = value.trim().replace(/,/g, "");
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/** Accepts raw counts or shorthand like 500K, 1.5M, 2B. */
export function parsePlaysInput(value: string): number | null {
  const normalized = value.trim().toLowerCase().replace(/[,_\s]/g, "");
  if (!normalized) return null;
  const match = normalized.match(/^(\d+(?:\.\d+)?)([kmb])?$/);
  if (!match) return parseNumberInput(value);
  const n = Number(match[1]);
  if (!Number.isFinite(n)) return null;
  const mult = match[2] === "k" ? 1e3 : match[2] === "m" ? 1e6 : match[2] === "b" ? 1e9 : 1;
  return Math.round(n * mult);
}

export function formatPlaysFilterValue(n: number | null) {
  if (n == null) return "";
  if (n >= 1e9) return `${+(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${+(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${+(n / 1e3).toFixed(2)}K`;
  return String(n);
}

function itemBpm(meta: TrackMeta | undefined, item: FilterableItem) {
  return typeof item.bpm === "number" ? item.bpm : meta?.djBpm ?? null;
}

function itemKey(meta: TrackMeta | undefined, item: FilterableItem) {
  const fromItem = item.key?.camelotKey;
  if (typeof fromItem === "string" && fromItem) return fromItem.toUpperCase();
  return meta?.djKey ? meta.djKey.toUpperCase() : null;
}

export function matchesFilter(
  meta: TrackMeta | undefined,
  item: FilterableItem,
  filter: PlaylistFilter
) {
  if (!isFilterActive(filter)) return true;

  const bpm = itemBpm(meta, item);
  if (filter.bpmMin != null || filter.bpmMax != null) {
    if (bpm == null) return false;
    if (filter.bpmMin != null && bpm < filter.bpmMin) return false;
    if (filter.bpmMax != null && bpm > filter.bpmMax) return false;
  }

  if (filter.keys.length > 0) {
    const key = itemKey(meta, item);
    if (!key || !filter.keys.includes(key)) return false;
  }

  const popularity = meta?.popularity ?? null;
  if (filter.popularityMin != null || filter.popularityMax != null) {
    if (popularity == null) return false;
    if (filter.popularityMin != null && popularity < filter.popularityMin) return false;
    if (filter.popularityMax != null && popularity > filter.popularityMax) return false;
  }

  const plays = meta?.plays ?? null;
  if (filter.playsMin != null || filter.playsMax != null) {
    if (plays == null) return false;
    if (filter.playsMin != null && plays < filter.playsMin) return false;
    if (filter.playsMax != null && plays > filter.playsMax) return false;
  }

  const genreNeedle = filter.genre.trim().toLowerCase();
  if (genreNeedle) {
    const genres = (meta?.genres || []).join(", ").toLowerCase();
    if (!genres.includes(genreNeedle)) return false;
  }

  const textNeedle = filter.text.trim().toLowerCase();
  if (textNeedle) {
    const haystack = [
      meta?.title || item.name || "",
      meta?.artist || "",
      meta?.album || "",
      ...(item.artists || []).map((a) => a?.name || ""),
    ]
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(textNeedle)) return false;
  }

  return true;
}
