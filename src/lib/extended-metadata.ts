/**
 * Spotify extended-metadata client.
 *
 * Spotify 1.3.x no longer exposes protobufjs on `window` and the old
 * `spotify.mdata_esperanto.proto.MetadataService` webpack module is gone, so the
 * request/response messages are encoded and decoded by hand here. The wire
 * format is small enough that a full protobuf runtime is not needed.
 *
 * Payloads used:
 *  - kind 6   → descriptor concepts (genres) with scores
 *  - kind 10  → spotify.metadata.Track (name, artists, album, duration, popularity)
 *  - kind 185 → OnPlatformReputationTrait (playcount)
 */

interface Field {
  field: number;
  wire: number;
  num?: number;
  bytes?: Uint8Array;
}

export interface TrackMetadataPayload {
  name: string | null;
  album: string | null;
  artists: string[];
  durationMs: number | null;
  popularity: number | null;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function encodeVarint(value: number): number[] {
  const out: number[] = [];
  let v = Math.max(0, Math.floor(value));
  while (v > 0x7f) {
    out.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return out;
}

function key(field: number, wire: number) {
  return encodeVarint((field << 3) | wire);
}

function bytesField(field: number, data: Uint8Array): number[] {
  return [...key(field, 2), ...encodeVarint(data.length), ...data];
}

function stringField(field: number, value: string): number[] {
  return bytesField(field, textEncoder.encode(value));
}

function varintField(field: number, value: number): number[] {
  return [...key(field, 0), ...encodeVarint(value)];
}

function nestedField(field: number, body: number[]): number[] {
  return bytesField(field, new Uint8Array(body));
}

function decodeFields(buf: Uint8Array): Field[] {
  const out: Field[] = [];
  let i = 0;

  const readVarint = () => {
    let result = 0;
    let shift = 0;
    let byte = 0;
    do {
      if (i >= buf.length) throw new Error("truncated varint");
      byte = buf[i++];
      result += (byte & 0x7f) * 2 ** shift;
      shift += 7;
    } while (byte & 0x80);
    return result;
  };

  while (i < buf.length) {
    const tag = readVarint();
    const field = tag >>> 3;
    const wire = tag & 7;
    if (wire === 0) {
      out.push({ field, wire, num: readVarint() });
    } else if (wire === 1) {
      const view = new DataView(buf.buffer, buf.byteOffset + i, 8);
      out.push({ field, wire, num: view.getFloat64(0, true) });
      i += 8;
    } else if (wire === 2) {
      const len = readVarint();
      out.push({ field, wire, bytes: buf.subarray(i, i + len) });
      i += len;
    } else if (wire === 5) {
      const view = new DataView(buf.buffer, buf.byteOffset + i, 4);
      out.push({ field, wire, num: view.getFloat32(0, true) });
      i += 4;
    } else {
      throw new Error(`unsupported wire type ${wire}`);
    }
  }
  return out;
}

function firstField(nodes: Field[], field: number) {
  return nodes.find((n) => n.field === field);
}

function firstBytes(nodes: Field[], field: number) {
  const node = nodes.find((n) => n.field === field && n.bytes);
  return node?.bytes ?? null;
}

function firstNum(nodes: Field[], field: number) {
  const node = nodes.find((n) => n.field === field && n.num != null);
  return node?.num ?? null;
}

function allBytes(nodes: Field[], field: number) {
  return nodes.filter((n) => n.field === field && n.bytes).map((n) => n.bytes as Uint8Array);
}

function decodeText(bytes: Uint8Array | null) {
  if (!bytes || !bytes.length) return null;
  return textDecoder.decode(bytes);
}

interface ExtensionEntry {
  uri: string;
  payload: Uint8Array;
}

function readResponses(nodes: Field[]): Field[][] {
  const responses: Field[][] = [];
  for (const node of nodes) {
    if (node.field !== 2 || !node.bytes) continue;
    const inner = decodeFields(node.bytes);
    const repeated = inner.filter((n) => n.field === 3 && n.bytes);
    if (repeated.length) {
      for (const entry of repeated) responses.push(decodeFields(entry.bytes as Uint8Array));
    } else if (inner.some((n) => n.field === 2 && n.bytes)) {
      // Single-entity response: the envelope payload is the response itself.
      responses.push(inner);
    }
  }
  return responses;
}

function readEntries(nodes: Field[]): ExtensionEntry[] {
  const entries: ExtensionEntry[] = [];
  for (const response of readResponses(nodes)) {
    const uri = decodeText(firstBytes(response, 2));
    const wrapperBytes = firstBytes(response, 3);
    if (!uri || !wrapperBytes) continue;
    const payload = firstBytes(decodeFields(wrapperBytes), 2);
    if (!payload) continue;
    entries.push({ uri, payload });
  }
  return entries;
}

interface ProductState {
  country: string;
  catalogue: string;
}

let productState: ProductState | null = null;

async function ensureProductState(): Promise<ProductState> {
  if (productState) return productState;
  try {
    const values = await Spicetify.Platform.ProductStateAPI?.getValues?.();
    productState = {
      country: values?.country || "US",
      catalogue: values?.catalogue || "premium",
    };
  } catch {
    productState = { country: "US", catalogue: "premium" };
  }
  return productState;
}

function getAuthToken() {
  try {
    return Spicetify.Platform.AuthorizationAPI?.getState?.()?.token?.accessToken || null;
  } catch {
    return null;
  }
}

async function waitForAuthToken(attempts = 25) {
  for (let i = 0; i < attempts; i++) {
    const token = getAuthToken();
    if (token) return token;
    await new Promise((r) => setTimeout(r, 200));
  }
  return null;
}

function buildRequest(
  uris: string[],
  extensionKind: number,
  state: ProductState
): Uint8Array {
  const taskId = new Uint8Array(16);
  crypto.getRandomValues(taskId);

  const header = [
    ...stringField(1, state.country),
    ...stringField(2, state.catalogue),
    ...bytesField(3, taskId),
  ];

  const body: number[] = [...nestedField(1, header)];
  for (const uri of uris) {
    const query = [...varintField(1, extensionKind)];
    const request = [...stringField(1, uri), ...nestedField(2, query)];
    body.push(...nestedField(2, request));
  }
  return new Uint8Array(body);
}

async function postExtendedMetadata(uris: string[], extensionKind: number) {
  const token = await waitForAuthToken();
  if (!token) return null;

  const state = await ensureProductState();
  const body = buildRequest(uris, extensionKind, state);

  const headers: Record<string, string> = {
    "Content-Type": "application/protobuf",
    Authorization: `Bearer ${token}`,
  };
  if (Spicetify.Platform?.version) headers["Spotify-App-Version"] = Spicetify.Platform.version;
  const platform = Spicetify.Platform?.PlatformData?.app_platform;
  if (platform) headers["App-Platform"] = platform;

  try {
    const res = await fetch("https://spclient.wg.spotify.com/extended-metadata/v0/extended-metadata", {
      method: "POST",
      body: body as unknown as BodyInit,
      headers,
    });
    if (!res.ok) {
      console.warn("[Playlist Columns] extended-metadata failed", res.status);
      return null;
    }
    return decodeFields(new Uint8Array(await res.arrayBuffer()));
  } catch (e) {
    console.warn("[Playlist Columns] extended-metadata request failed", e);
    return null;
  }
}

const BATCH_SIZE = 100;
const KIND_GENRES = 6;
const KIND_TRACK = 10;
const KIND_PLAYS = 185;

async function batchByKind(uris: string[], kind: number) {
  const valid = uris.filter((u) => u.startsWith("spotify:track:"));
  const results = new Map<string, Uint8Array>();
  for (let i = 0; i < valid.length; i += BATCH_SIZE) {
    const chunk = valid.slice(i, i + BATCH_SIZE);
    const nodes = await postExtendedMetadata(chunk, kind);
    if (!nodes) continue;
    for (const entry of readEntries(nodes)) results.set(entry.uri, entry.payload);
  }
  return results;
}

function titleCase(name: string) {
  if (name !== name.toLowerCase()) return name;
  return name.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function parseGenrePayload(payload: Uint8Array): string[] {
  const ranked = new Map<string, number>();
  for (const bytes of allBytes(decodeFields(payload), 1)) {
    const descriptor = decodeFields(bytes);
    const name = decodeText(firstBytes(descriptor, 5) || firstBytes(descriptor, 1));
    if (!name) continue;
    const label = titleCase(name.trim());
    const score = firstNum(descriptor, 2) ?? 0;
    const existing = ranked.get(label.toLowerCase());
    if (existing == null || existing < score) ranked.set(label.toLowerCase(), score);
  }
  return [...ranked.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name]) => titleCase(name));
}

export function parseTrackPayload(payload: Uint8Array): TrackMetadataPayload {
  const nodes = decodeFields(payload);
  const albumBytes = firstBytes(nodes, 3);
  const album = albumBytes ? decodeText(firstBytes(decodeFields(albumBytes), 2)) : null;
  const artists = allBytes(nodes, 4)
    .map((bytes) => decodeText(firstBytes(decodeFields(bytes), 2)))
    .filter((name): name is string => Boolean(name));

  return {
    name: decodeText(firstBytes(nodes, 2)),
    album,
    artists,
    durationMs: firstNum(nodes, 7),
    popularity: firstNum(nodes, 8),
  };
}

export function parsePlaycountPayload(payload: Uint8Array): number | null {
  const trait = firstBytes(decodeFields(payload), 2);
  if (!trait) return null;
  return firstNum(decodeFields(trait), 3);
}

export async function fetchPopularityBatch(uris: string[]) {
  const results = new Map<string, number>();
  const payloads = await batchByKind(uris, KIND_TRACK);
  payloads.forEach((payload, uri) => {
    const popularity = parseTrackPayload(payload).popularity;
    if (popularity != null) results.set(uri, popularity);
  });
  return results;
}

export async function fetchPlayCountsBatch(uris: string[]) {
  const results = new Map<string, number>();
  const payloads = await batchByKind(uris, KIND_PLAYS);
  payloads.forEach((payload, uri) => {
    const plays = parsePlaycountPayload(payload);
    if (plays != null) results.set(uri, plays);
  });
  return results;
}

export async function fetchGenresBatch(uris: string[]) {
  const results = new Map<string, string[]>();
  const payloads = await batchByKind(uris, KIND_GENRES);
  payloads.forEach((payload, uri) => {
    const genres = parseGenrePayload(payload);
    if (genres.length) results.set(uri, genres);
  });
  return results;
}

export async function fetchTrackMetadataBatch(uris: string[]) {
  const results = new Map<string, TrackMetadataPayload>();
  const payloads = await batchByKind(uris, KIND_TRACK);
  payloads.forEach((payload, uri) => {
    results.set(uri, parseTrackPayload(payload));
  });
  return results;
}

/** One-shot request used by the diagnostics panel. */
export async function probeExtendedMetadata(uri?: string) {
  if (!uri) return false;
  const nodes = await postExtendedMetadata([uri], KIND_TRACK);
  if (!nodes) return false;
  return readEntries(nodes).length > 0;
}
