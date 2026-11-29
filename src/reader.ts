// Pure helpers for the issue reader (src/components/IssueViewer.svelte), kept
// out of the components so they can be unit tested.

export const READING_MODES = ["original", "mixed", "text"] as const;
export type ReadingMode = (typeof READING_MODES)[number];
export const DEFAULT_READING_MODE: ReadingMode = "original";

// Font sizes of the transcription text, in rem. The stored preference is an
// index in this list.
export const TEXT_SIZES = [0.875, 1, 1.125, 1.25, 1.5] as const;
export const DEFAULT_TEXT_SIZE = 1;

// Shared by every issue. Also read by the inline script of
// src/pages/issues/[...id].astro, before hydration.
export const STORAGE_KEYS = {
  mode: "holonews-reader:mode",
  textSize: "holonews-reader:text-size",
  speechRate: "holonews-reader:speech-rate",
  // Page layout, see src/pageLayout.ts
  layout: "holonews-reader:layout",
  // Selectable text over the page images, see src/textLayer.ts
  textLayer: "holonews-reader:text-layer",
  // Last page read of each issue, see parseProgress. Also read by the home
  // page listing (src/components/IssueListing.astro).
  progress: "holonews-reader:progress",
} as const;

export const PAGE_PARAM = "page";

// Returns the 1-based page number in `value` if it is a valid page of an issue
// of `pageCount` pages, null otherwise (missing, not an integer, out of range).
export function parsePageParam(value: string | null, pageCount: number) {
  if (value === null || !/^\d+$/.test(value)) return null;
  const page = Number(value);
  return page >= 1 && page <= pageCount ? page : null;
}

export function parseReadingMode(value: string | null): ReadingMode {
  return READING_MODES.find((mode) => mode === value) ?? DEFAULT_READING_MODE;
}

export function parseTextSize(value: string | null) {
  if (value === null || !/^\d+$/.test(value)) return DEFAULT_TEXT_SIZE;
  const index = Number(value);
  return index < TEXT_SIZES.length ? index : DEFAULT_TEXT_SIZE;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

// localStorage can be missing or throw (private browsing, blocked cookies,
// quota): the reader must keep working with the defaults.
function getStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function readPreference(
  key: string,
  storage: StorageLike | null = getStorage(),
) {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writePreference(
  key: string,
  value: string,
  storage: StorageLike | null = getStorage(),
) {
  try {
    storage?.setItem(key, value);
  } catch {
    // Not persisted, the preference still applies to the current page.
  }
}

// Whether an arrow key pressed on `target` belongs to the element (text
// field, select, editable content) rather than to the page navigation.
export function isEditableTarget(target: EventTarget | null) {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
  );
}

// Reading progress: the last page read of each issue, stored as one JSON
// object keyed by issue id: { "<issue-id>": { "page": 7, "at": <ms> } }.
export type ReadingProgress = Record<string, { page: number; at: number }>;

// Enough for every issue of the archive, while bounding the stored size
export const MAX_PROGRESS_ENTRIES = 200;

// Reads the stored progress, dropping anything malformed (hand-edited
// storage, older formats) rather than failing.
export function parseProgress(value: string | null): ReadingProgress {
  if (value === null) return {};
  let data: unknown;
  try {
    data = JSON.parse(value);
  } catch {
    return {};
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return {};
  }
  const progress: ReadingProgress = {};
  for (const [id, entry] of Object.entries(data)) {
    if (typeof entry !== "object" || entry === null) continue;
    const { page, at } = entry as Record<string, unknown>;
    if (!Number.isInteger(page) || (page as number) < 1) continue;
    progress[id] = {
      page: page as number,
      at: typeof at === "number" && Number.isFinite(at) ? at : 0,
    };
  }
  return progress;
}

// Returns the progress with `page` recorded as the last page read of
// `issueId`, keeping only the most recently read issues.
export function recordProgress(
  progress: ReadingProgress,
  issueId: string,
  page: number,
  now: number,
): ReadingProgress {
  const entries = Object.entries({ ...progress, [issueId]: { page, at: now } })
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, MAX_PROGRESS_ENTRIES);
  return Object.fromEntries(entries);
}

// The page to offer to resume `issueId` at, null when there is nothing worth
// resuming (never opened, stopped on the first page, or no longer a page of
// the issue).
export function resumablePage(
  progress: ReadingProgress,
  issueId: string,
  pageCount: number,
) {
  const page = progress[issueId]?.page;
  return page !== undefined && page > 1 && page <= pageCount ? page : null;
}

// Short description of the progress in an issue for the home page listing,
// null when the issue has not been started.
export function progressLabel(page: number | undefined, pageCount: number) {
  if (page === undefined || page <= 1 || page > pageCount) return null;
  return page === pageCount
    ? "Lu jusqu'à la dernière page"
    : `Page ${page} sur ${pageCount}`;
}

// URL to share for `page` of the issue open at `href`: the page is kept but
// not the search, which belongs to the person who searched.
export function pageShareUrl(href: string, page: number, queryParam = "q") {
  const url = new URL(href);
  url.searchParams.delete(queryParam);
  url.searchParams.set(PAGE_PARAM, String(page));
  url.hash = "";
  return url.toString();
}

// Page the reader goes to for a key press, null when the key is not a
// navigation shortcut. The caller filters out modified keys and keys typed
// in fields.
export function pageForKey(
  key: string,
  currentPage: number,
  pageCount: number,
) {
  switch (key) {
    case "ArrowLeft":
      return Math.max(currentPage - 1, 1);
    case "ArrowRight":
      return Math.min(currentPage + 1, pageCount);
    case "Home":
      return 1;
    case "End":
      return pageCount;
    default:
      return null;
  }
}
