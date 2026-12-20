/**
 * Local copies of playlists you can't reorder (editorial / someone else's).
 *
 * The copy is a normal playlist in your library, so sorting works on it. The
 * record keeps a fingerprint of the source order, letting the extension tell
 * you when Spotify changed the original and rewrite the copy back to it.
 */

import { fetchRawPlaylistContents, getCurrentViewItems } from "./view-sort";

const COPIES_KEY = "ptc:local-copies";
const PAGE = 100;

export interface LocalCopyRecord {
  copyUri: string;
  sourceUri: string;
  sourceName: string;
  fingerprint: string;
  createdAt: number;
}

interface PlaylistItem {
  uri?: string;
  uid?: string;
  addedAt?: string;
}

export function fingerprintUris(uris: string[]) {
  let hash = 0x811c9dc5;
  for (const uri of uris) {
    for (let i = 0; i < uri.length; i++) {
      hash ^= uri.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    hash ^= 0x2c;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${uris.length}:${hash.toString(16)}`;
}

export function getLocalCopies(): LocalCopyRecord[] {
  try {
    const raw = localStorage.getItem(COPIES_KEY);
    return raw ? (JSON.parse(raw) as LocalCopyRecord[]) : [];
  } catch {
    return [];
  }
}

function saveLocalCopies(records: LocalCopyRecord[]) {
  localStorage.setItem(COPIES_KEY, JSON.stringify(records));
}

export function getCopyRecord(copyUri: string) {
  return getLocalCopies().find((r) => r.copyUri === copyUri) || null;
}

export function getCopyForSource(sourceUri: string) {
  return getLocalCopies().find((r) => r.sourceUri === sourceUri) || null;
}

function upsertRecord(record: LocalCopyRecord) {
  const records = getLocalCopies().filter((r) => r.copyUri !== record.copyUri);
  records.push(record);
  saveLocalCopies(records);
}

async function fetchPlaylistItems(uri: string): Promise<PlaylistItem[]> {
  const items: PlaylistItem[] = [];
  let offset = 0;
  let total = Number.POSITIVE_INFINITY;

  while (items.length < total) {
    const page = await fetchRawPlaylistContents(uri, { limit: PAGE, offset });
    const batch = (page?.items || []) as PlaylistItem[];
    total = page?.totalLength ?? items.length + batch.length;
    if (!batch.length) break;
    items.push(...batch);
    offset += batch.length;
  }
  return items.filter((item) => Boolean(item?.uri));
}

export async function fetchPlaylistUris(uri: string) {
  return (await fetchPlaylistItems(uri)).map((item) => item.uri as string);
}

/** Source URIs in the current visible view order, respecting active sort + filter. */
async function fetchSourceViewUris(uri: string) {
  return (await getCurrentViewItems(uri)).map((item) => item.uri).filter((u): u is string => Boolean(u));
}

async function addAll(playlistUri: string, uris: string[]) {
  for (let i = 0; i < uris.length; i += PAGE) {
    await Spicetify.Platform.PlaylistAPI.add(playlistUri, uris.slice(i, i + PAGE), {});
  }
}

async function clearPlaylist(playlistUri: string) {
  const items = await fetchPlaylistItems(playlistUri);
  for (let i = 0; i < items.length; i += PAGE) {
    await Spicetify.Platform.PlaylistAPI.remove(playlistUri, items.slice(i, i + PAGE));
  }
}

async function getPlaylistName(uri: string) {
  try {
    const meta = await Spicetify.Platform.PlaylistAPI.getMetadata(uri);
    return meta?.name || "Playlist";
  } catch {
    return "Playlist";
  }
}

export interface CreatedCopy {
  copyUri: string;
  count: number;
}

export async function createLocalCopy(
  sourceUri: string,
  opts?: { filterActive?: boolean }
): Promise<CreatedCopy | null> {
  const [sourceName, uris] = await Promise.all([getPlaylistName(sourceUri), fetchSourceViewUris(sourceUri)]);
  if (!uris.length) return null;

  const fingerprint = fingerprintUris(uris);
  const existing = opts?.filterActive
    ? getLocalCopies().find((r) => r.sourceUri === sourceUri && r.fingerprint === fingerprint)
    : getCopyForSource(sourceUri);
  if (existing) {
    try {
      await Spicetify.Platform.PlaylistAPI.getMetadata(existing.copyUri);
      return { copyUri: existing.copyUri, count: 0 };
    } catch {
      saveLocalCopies(getLocalCopies().filter((r) => r.copyUri !== existing.copyUri));
    }
  }

  const copyUri = (await Spicetify.Platform.RootlistAPI.createPlaylist(`${sourceName} (local copy)`, {})) as
    | string
    | null;
  if (!copyUri) return null;

  try {
    await addAll(copyUri, uris);
  } catch (e) {
    console.warn("[Playlist Columns] local copy add failed", e);
    return null;
  }

  upsertRecord({
    copyUri,
    sourceUri,
    sourceName,
    fingerprint,
    createdAt: Date.now(),
  });

  return { copyUri, count: uris.length };
}

export interface CopyState {
  record: LocalCopyRecord;
  changed: boolean;
  sourceCount: number;
}

/** Compare the copy's recorded source fingerprint with the live source playlist. */
export async function checkCopyState(copyUri: string): Promise<CopyState | null> {
  const record = getCopyRecord(copyUri);
  if (!record) return null;
  let sourceUris: string[] = [];
  try {
    sourceUris = await fetchSourceViewUris(record.sourceUri);
  } catch {
    return null;
  }
  return {
    record,
    changed: fingerprintUris(sourceUris) !== record.fingerprint,
    sourceCount: sourceUris.length,
  };
}

export interface RestoreResult {
  count: number;
}

/** Rewrite the copy in the source playlist's current order (or original order if unchanged). */
export async function restoreCopyFromSource(copyUri: string): Promise<RestoreResult | null> {
  const record = getCopyRecord(copyUri);
  if (!record) return null;

  const sourceUris = await fetchSourceViewUris(record.sourceUri);
  if (!sourceUris.length) return null;

  const currentUris = await fetchPlaylistUris(copyUri);
  const same = currentUris.length === sourceUris.length && currentUris.every((uri, i) => uri === sourceUris[i]);

  if (!same) {
    await clearPlaylist(copyUri);
    await addAll(copyUri, sourceUris);
  }

  upsertRecord({ ...record, fingerprint: fingerprintUris(sourceUris) });
  return { count: sourceUris.length };
}
