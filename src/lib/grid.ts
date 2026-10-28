/**
 * Column layout.
 *
 * Spotify 1.3.x renders its own BPM / Key / Waveform columns in the tracklist,
 * so widths are assigned per column identity instead of "N slots → template".
 * Genre is deliberately the widest custom column so full genre lists fit.
 */

const DEFAULT_VARIABLE = "minmax(90px, 1fr)";

const WIDTHS: Record<string, string> = {
  index: "16px",
  title: "minmax(190px, 4fr)",
  album: "minmax(120px, 1.5fr)",
  artist: "minmax(110px, 1.3fr)",
  dateAdded: "minmax(96px, 1fr)",
  bpm: "68px",
  key: "82px",
  waveform: "minmax(128px, 1.7fr)",
  genre: "minmax(190px, 3.6fr)",
  popularity: "92px",
  plays: "92px",
  duration: "minmax(120px, 1fr)",
};

export function classifyHeaderCell(el: Element) {
  if (el.classList.contains("ptc-header-cell")) {
    return el.querySelector(".ptc-col-header")?.getAttribute("data-ptc-column") || "custom";
  }
  if (el.classList.contains("main-trackList-rowSectionIndex")) return "index";
  if (el.classList.contains("main-trackList-rowSectionStart")) return "title";
  if (el.classList.contains("main-trackList-rowSectionEnd")) return "duration";

  const text = (el.textContent || "").trim().toLowerCase();
  if (text === "bpm") return "bpm";
  if (text === "key") return "key";
  if (text.includes("waveform")) return "waveform";
  if (text.includes("date add") || text === "added") return "dateAdded";
  if (text.includes("album")) return "album";
  if (text.includes("artist")) return "artist";
  return "variable";
}

function isVisibleColumn(el: Element) {
  if (el.classList.contains("ptc-native-hidden")) return false;
  if (!el.matches('[role="columnheader"]')) return false;
  return window.getComputedStyle(el).display !== "none";
}

/** Build `grid-template-columns` from the header row's real column order. */
export function getGridTemplate(tracklist: Element) {
  const header = tracklist.querySelector(".main-trackList-trackListHeaderRow");
  if (!header) return null;
  const columns = Array.from(header.children).filter(isVisibleColumn);
  if (!columns.length) return null;

  let variable = 0;
  return columns
    .map((el, index) => {
      const kind = classifyHeaderCell(el);
      const width = WIDTHS[kind] || DEFAULT_VARIABLE;
      if (index === 0) return `[index] ${width}`;
      if (kind === "title") return `[first] ${width}`;
      if (index === columns.length - 1) return `[last] ${width}`;
      variable += 1;
      return `[var${variable}] ${width}`;
    })
    .join(" ");
}

function isPtcOrExternalDj(el: Element) {
  return (
    el.classList.contains("ptc-header-cell") ||
    el.classList.contains("ptc-data-cell") ||
    el.classList.contains("ptc-skeleton-cell") ||
    el.classList.contains("djInfoList") ||
    el.classList.contains("djinfoheader") ||
    !!el.querySelector(".djinfoheader")
  );
}

function isNativeSection(el: Element) {
  return (
    el.classList.contains("main-trackList-rowSectionVariable") ||
    el.classList.contains("main-trackList-rowSectionEnd") ||
    el.classList.contains("main-trackList-rowSectionStart") ||
    el.classList.contains("main-trackList-rowSectionIndex")
  );
}

export function getNativeVisibleColumnCount(row: Element) {
  let count = 0;
  for (const child of Array.from(row.children)) {
    if (isPtcOrExternalDj(child)) continue;
    if (!isNativeSection(child)) continue;
    if (child.classList.contains("ptc-native-hidden")) continue;
    if (window.getComputedStyle(child).display === "none") continue;
    count++;
  }
  return count;
}

/** Custom cells always sit immediately before rowSectionEnd. */
export function getInsertionAnchor(row: Element) {
  return row.querySelector(":scope > .main-trackList-rowSectionEnd");
}

export function cellsImmediatelyBeforeAnchor(row: Element, anchor: Element | null) {
  if (!anchor) return [];
  const out: string[] = [];
  let prev = anchor.previousElementSibling;
  while (prev?.classList.contains("ptc-data-cell")) {
    out.unshift((prev as HTMLElement).dataset.ptcColumn || "?");
    prev = prev.previousElementSibling;
  }
  return out;
}

export function rowCellsAligned(row: Element, visibleIds: string[]) {
  const anchor = getInsertionAnchor(row);
  if (!anchor) return { broken: true, reason: "no anchor" };

  const cells = Array.from(row.querySelectorAll(":scope > .ptc-data-cell")) as HTMLElement[];
  if (cells.length !== visibleIds.length) {
    return { broken: true, reason: `ptc count ${cells.length} != ${visibleIds.length}` };
  }

  const before = cellsImmediatelyBeforeAnchor(row, anchor);
  if (before.join(",") !== visibleIds.join(",")) {
    return { broken: true, reason: `order [${before}] != [${visibleIds}]` };
  }

  return { broken: false };
}
