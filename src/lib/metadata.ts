import type { TrackMeta } from "./types";
import { debugLog } from "./debug";
import { summarizeBatch } from "./diagnostics";
import { formatDjKey, fetchAudioFeatures } from "./dj-metadata";
import {
  fetchGenresBatch,
  fetchPlayCountsBatch,
  fetchTrackMetadataBatch,
} from "./extended-metadata";
import { getSettings } from "./settings";

const trackCache = new Map<string, TrackMeta>();

interface GraphQLTrackData {
  playcount?: number;
  popularity?: number;
}

async function fetchGraphQLTrackData(uris: string[]) {
  const results = new Map<string, GraphQLTrackData>();
  const def = Spicetify.GraphQL.Definitions.getTrack;
  if (!def) return results;
  await Promise.all(
    uris.map(async (uri) => {
      try {
        const res = await Spicetify.GraphQL.Request(def, { uri });
        const tu = res?.data?.trackUnion;
        if (!tu) return;
        const entry: GraphQLTrackData = {};
        if (tu.playcount != null) entry.playcount = parseInt(String(tu.playcount), 10) || 0;
        if (tu.popularity != null) entry.popularity = Number(tu.popularity);
        results.set(uri, entry);
      } catch {
        // per-track
      }
    })
  );
  return results;
}

function trackIdFromUri(uri: string) {
  return uri?.split(":")[2] || null;
}

function emptyMeta(uri: string, complete = false): TrackMeta {
  return {
    uri,
    title: "",
    artist: "",
    album: "",
    popularity: null,
    plays: null,
    genres: [],
    complete,
  };
}

export function formatPlays(n: number | null | undefined) {
  if (n == null || Number.isNaN(n)) return "—";
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function formatGenre(genres: string[]) {
  if (!genres?.length) return "—";
  return genres.slice(0, 2).join(", ");
}

export function getTrackMeta(uri: string) {
  return trackCache.get(uri);
}

export function getTrackCache() {
  return trackCache;
}

export function applyPlaylistContext(items: { uri?: string; addedAt?: string }[]) {
  for (const item of items) {
    if (!item.uri) continue;
    const addedAtMs = item.addedAt ? new Date(item.addedAt).getTime() : undefined;
    if (!addedAtMs || Number.isNaN(addedAtMs)) continue;
    const existing = trackCache.get(item.uri);
    if (existing) {
      existing.dateAddedMs = addedAtMs;
    } else {
      trackCache.set(item.uri, { ...emptyMeta(item.uri, false), dateAddedMs: addedAtMs });
    }
  }
}

export async function ensureTrackMetadata(uris: string[]) {
  const missing = uris.filter((u) => u && !trackCache.get(u)?.complete);
  if (!missing.length) return;

  const trackUris = missing.filter((u) => u.startsWith("spotify:track:"));
  missing
    .filter((u) => u.startsWith("spotify:local:"))
    .forEach((uri) => trackCache.set(uri, emptyMeta(uri, true)));

  if (!trackUris.length) return;

  const trackIds = [...new Set(trackUris.map(trackIdFromUri).filter((id): id is string => Boolean(id)))];
  const needDj = getSettings().columns.dj !== false;

  const [playCounts, genreMap, trackMetadata, audioFeatures] = await Promise.all([
    fetchPlayCountsBatch(trackUris),
    fetchGenresBatch(trackUris),
    fetchTrackMetadataBatch(trackUris),
    needDj ? fetchAudioFeatures(trackIds) : Promise.resolve(new Map()),
  ]);

  const missingPlays = trackUris.filter((u) => !playCounts.has(u));
  const gqlData = missingPlays.length ? await fetchGraphQLTrackData(missingPlays) : new Map();
  gqlData.forEach((data, uri) => {
    if (data.playcount != null) playCounts.set(uri, data.playcount);
    if (data.popularity != null && !trackMetadata.get(uri)?.popularity) {
      const existing = trackMetadata.get(uri);
      if (existing) existing.popularity = data.popularity;
    }
  });

  let filled = 0;
  for (const uri of trackUris) {
    const id = trackIdFromUri(uri);
    if (!id) continue;

    const meta = trackMetadata.get(uri);
    const cached = trackCache.get(uri);
    const popularity = meta?.popularity ?? null;
    const plays = playCounts.get(uri) ?? null;
    const genres = genreMap.get(uri) || [];
    const audio = audioFeatures.get(id);
    const djKey = audio ? formatDjKey(audio.key ?? -1, audio.mode ?? -1) : null;
    const djBpm = audio?.tempo ?? null;

    if (popularity != null || plays != null || genres.length > 0 || djBpm != null) filled++;

    trackCache.set(uri, {
      uri,
      id,
      title: meta?.name || cached?.title || "",
      artist: meta?.artists?.join(", ") || cached?.artist || "",
      album: meta?.album || cached?.album || "",
      popularity,
      plays,
      genres,
      djKey,
      djBpm,
      durationMs: meta?.durationMs ?? cached?.durationMs,
      dateAddedMs: cached?.dateAddedMs,
      complete: true,
    });
  }

  if (filled === 0 && trackUris.length > 0) {
    debugLog(`batch empty for ${trackUris.length} tracks`);
    console.warn(
      "[Playlist Columns] No metadata loaded for batch — open Columns → Diagnostics"
    );
  }

  summarizeBatch(trackUris.length, {
    popularity: trackUris.filter((u) => (trackCache.get(u)?.popularity ?? null) != null).length,
    plays: trackUris.filter((u) => (trackCache.get(u)?.plays ?? null) != null).length,
    genres: trackUris.filter((u) => (trackCache.get(u)?.genres?.length ?? 0) > 0).length,
  });
}
