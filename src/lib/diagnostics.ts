import { debugLog, getDiagnosticSnapshot, setDiagnosticSnapshot, type DiagnosticSnapshot } from "./debug";
import { probeExtendedMetadata } from "./extended-metadata";
import { ensureTrackMetadata, getTrackMeta } from "./metadata";
import { getTrackUriFromRow } from "./tracklist";

function hasAuthToken() {
  try {
    return !!Spicetify.Platform.AuthorizationAPI?.getState?.()?.token?.accessToken;
  } catch {
    return false;
  }
}

export async function collectDiagnostics(tracklist?: Element | null): Promise<DiagnosticSnapshot> {
  const root = tracklist || document.querySelector(".main-trackList-indexable");
  const rows = root ? root.querySelectorAll(".main-trackList-trackListRow") : [];
  const uris: string[] = [];
  rows.forEach((row) => {
    const uri = getTrackUriFromRow(row);
    if (uri) uris.push(uri);
  });

  const snapshot: DiagnosticSnapshot = {
    at: new Date().toLocaleString(),
    rows: rows.length,
    urisFound: uris.length,
    sampleUri: uris[0] || null,
    dataCells: root ? root.querySelectorAll(".ptc-data-cell").length : 0,
    authToken: hasAuthToken(),
    extendedMetadata: uris[0] ? await probeExtendedMetadata(uris[0]) : false,
    graphqlGetTrack: !!Spicetify.GraphQL?.Definitions?.getTrack,
  };

  debugLog(`diag rows=${snapshot.rows} uris=${snapshot.urisFound} cells=${snapshot.dataCells}`);

  if (uris[0]) {
    try {
      await ensureTrackMetadata([uris[0]]);
      const meta = getTrackMeta(uris[0]);
      snapshot.probe = {
        uri: uris[0],
        popularity: meta?.popularity ?? null,
        plays: meta?.plays ?? null,
        genres: meta?.genres?.length ?? 0,
      };
      debugLog(
        `probe ${uris[0]} pop=${snapshot.probe.popularity} plays=${snapshot.probe.plays} genres=${snapshot.probe.genres}`
      );
    } catch (e) {
      snapshot.probe = {
        uri: uris[0],
        popularity: null,
        plays: null,
        genres: 0,
        error: String(e),
      };
      debugLog(`probe failed: ${e}`);
    }
  }

  setDiagnosticSnapshot(snapshot);
  return snapshot;
}

export function summarizeBatch(
  requested: number,
  counts: { popularity: number; plays: number; genres: number }
) {
  const snap = getDiagnosticSnapshot();
  const next: DiagnosticSnapshot = {
    ...(snap || {
      at: new Date().toLocaleString(),
      rows: 0,
      urisFound: 0,
      sampleUri: null,
      dataCells: 0,
      authToken: hasAuthToken(),
      extendedMetadata: false,
      graphqlGetTrack: !!Spicetify.GraphQL?.Definitions?.getTrack,
    }),
    batch: { requested, ...counts },
  };
  setDiagnosticSnapshot(next);
  debugLog(`batch ${counts.popularity}/${requested} pop, ${counts.plays}/${requested} plays, ${counts.genres}/${requested} genres`);
}
