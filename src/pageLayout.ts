// Page layouts of the issue reader (src/components/IssueViewer.svelte):
// one page at a time, double page (spreads, like an open magazine) or every
// page one under the other. Independent from the reading mode. Pure helpers,
// kept out of the components so they can be unit tested.

import type { PageTranscription, TranscriptionBlock } from "./transcriptions";

export const PAGE_LAYOUTS = ["single", "double", "scroll"] as const;
export type PageLayout = (typeof PAGE_LAYOUTS)[number];
export const DEFAULT_PAGE_LAYOUT: PageLayout = "single";

// Below this viewport width (Tailwind's `lg`), two pages side by side are too
// small to read: the double page falls back to a single page, without
// changing the stored preference.
export const DOUBLE_PAGE_MIN_WIDTH = 1024;

export function parsePageLayout(value: string | null): PageLayout {
  return PAGE_LAYOUTS.find((layout) => layout === value) ?? DEFAULT_PAGE_LAYOUT;
}

// Layout actually shown for the preferred `layout` in a viewport of
// `viewportWidth` CSS pixels
export function effectiveLayout(
  layout: PageLayout,
  viewportWidth: number,
): PageLayout {
  return layout === "double" && viewportWidth < DOUBLE_PAGE_MIN_WIDTH
    ? "single"
    : layout;
}

// Spreads: the cover (page 1) stands alone, then pages pair up 2–3, 4–5…,
// and a last unpaired page stands alone. A spread is identified by its first
// page.
export function spreadStart(page: number) {
  if (page <= 1) return 1;
  return page % 2 === 0 ? page : page - 1;
}

// Pages of the spread that contains `page`, in reading order
export function spreadOf(page: number, pageCount: number) {
  const start = spreadStart(page);
  if (start === 1 || start + 1 > pageCount) return [start];
  return [start, start + 1];
}

export function spreads(pageCount: number) {
  const result: number[][] = [];
  for (
    let page = 1;
    page <= pageCount;
    page = spreadOf(page, pageCount).at(-1)! + 1
  ) {
    result.push(spreadOf(page, pageCount));
  }
  return result;
}

// Pages shown together with `page` in `layout`: its spread in double page,
// the page alone otherwise (in the continuous scroll, the current page)
export function shownPages(
  page: number,
  pageCount: number,
  layout: PageLayout,
) {
  return layout === "double" ? spreadOf(page, pageCount) : [page];
}

// Page to go to for "previous" (-1) or "next" (+1) from `page`, null at the
// ends of the issue. In double page, the first page of the neighbouring
// spread.
export function stepPage(
  page: number,
  direction: 1 | -1,
  pageCount: number,
  layout: PageLayout,
) {
  if (layout !== "double") {
    const target = page + direction;
    return target >= 1 && target <= pageCount ? target : null;
  }
  const spread = spreadOf(page, pageCount);
  const target =
    direction === 1 ? spread.at(-1)! + 1 : spreadStart(spread[0]! - 1);
  if (direction === -1 && spread[0] === 1) return null;
  return target >= 1 && target <= pageCount ? target : null;
}

// Page the reader goes to for a key press in `layout`, null when the key is
// not a navigation shortcut or leads nowhere. The caller filters out
// modified keys and keys typed in fields.
export function layoutPageForKey(
  key: string,
  page: number,
  pageCount: number,
  layout: PageLayout,
) {
  switch (key) {
    case "ArrowLeft":
      return stepPage(page, -1, pageCount, layout) ?? page;
    case "ArrowRight":
      return stepPage(page, 1, pageCount, layout) ?? page;
    case "Home":
      return 1;
    case "End":
      return layout === "double" ? spreadStart(pageCount) : pageCount;
    default:
      return null;
  }
}

// Page counter of the reader: "Page 3 sur 20", "Pages 4–5 sur 20"
export function pagesLabel(pages: readonly number[], pageCount: number) {
  const first = pages[0] ?? 1;
  const last = pages.at(-1) ?? first;
  return first === last
    ? `Page ${first} sur ${pageCount}`
    : `Pages ${first}–${last} sur ${pageCount}`;
}

// Pages whose image to preload while `page` is shown, most useful first:
// the pages of the next spread (or the next page), then of the previous one.
// Nothing in the continuous scroll, where the images load as they come near.
export function pagesToPreloadInLayout(
  page: number,
  pageCount: number,
  layout: PageLayout,
) {
  if (layout === "scroll") return [];
  const next = stepPage(page, 1, pageCount, layout);
  const previous = stepPage(page, -1, pageCount, layout);
  return [
    ...(next === null ? [] : shownPages(next, pageCount, layout)),
    ...(previous === null ? [] : shownPages(previous, pageCount, layout)),
  ];
}

// Vertical extent of a page of the continuous scroll, in viewport
// coordinates (getBoundingClientRect)
export interface PageExtent {
  page: number;
  top: number;
  bottom: number;
}

function visibleHeight(
  extent: PageExtent,
  viewTop: number,
  viewBottom: number,
) {
  return Math.max(
    0,
    Math.min(extent.bottom, viewBottom) - Math.max(extent.top, viewTop),
  );
}

// Page that takes the most room in the visible part of the window (between
// `viewTop` and `viewBottom`, under the sticky header), the earliest one on a
// tie, null when none is visible
export function mostVisiblePage(
  extents: readonly PageExtent[],
  viewTop: number,
  viewBottom: number,
) {
  let best: number | null = null;
  let bestHeight = 0;
  for (const extent of extents) {
    const height = visibleHeight(extent, viewTop, viewBottom);
    if (height > bestHeight) {
      best = extent.page;
      bestHeight = height;
    }
  }
  return best;
}

// Pages with at least one pixel in the visible part of the window
export function visiblePages(
  extents: readonly PageExtent[],
  viewTop: number,
  viewBottom: number,
) {
  return extents
    .filter((extent) => visibleHeight(extent, viewTop, viewBottom) > 0)
    .map((extent) => extent.page);
}

// Change of scroll position that keeps what the reader is looking at in
// place when pages above it change height (an image whose real proportions
// differ from the placeholder ones): the sum of the height changes of the
// pages before the anchor page, the one the reader is looking at.
export function scrollCompensation(
  resized: readonly { page: number; delta: number }[],
  anchorPage: number,
) {
  return resized
    .filter(({ page }) => page < anchorPage)
    .reduce((sum, { delta }) => sum + delta, 0);
}

// Proportions (width / height) assumed for a page image before it loads:
// most pages are portrait PNG of 1600×2304 pixels
export const PLACEHOLDER_RATIO = 1600 / 2304;

// Where a block of a combined transcription comes from: a block of a page,
// or null for the blocks added to separate the pages
export type BlockOrigin = { page: number; block: number } | null;

function isReadable(transcription: PageTranscription | undefined) {
  return (
    transcription !== undefined &&
    transcription.status !== "unavailable" &&
    transcription.blocks.length > 0
  );
}

export const MISSING_TRANSCRIPTION_TEXT =
  "Cette page n'a pas de transcription.";

// The transcriptions of the pages of a spread as one, to read them one after
// the other: each page starts with a "Page N" heading, and a page without a
// transcription says so. A single page is returned as is. `origins` maps
// each block of the result back to its page.
export function combineTranscriptions(
  entries: readonly {
    page: number;
    transcription: PageTranscription | undefined;
  }[],
): { transcription: PageTranscription | undefined; origins: BlockOrigin[] } {
  if (entries.length === 1) {
    const { page, transcription } = entries[0]!;
    return {
      transcription,
      origins: transcription?.blocks.map((_, block) => ({ page, block })) ?? [],
    };
  }
  const readable = entries.filter(({ transcription }) =>
    isReadable(transcription),
  );
  const first = readable[0]?.transcription;
  if (!first) {
    const known = entries.find(
      ({ transcription }) => transcription,
    )?.transcription;
    return {
      transcription: known && {
        status: "unavailable",
        blocks: [],
        lang: known.lang,
      },
      origins: [],
    };
  }
  const blocks: TranscriptionBlock[] = [];
  const origins: BlockOrigin[] = [];
  for (const { page, transcription } of entries) {
    blocks.push({ type: "heading", text: `Page ${page}` });
    origins.push(null);
    if (transcription && isReadable(transcription)) {
      transcription.blocks.forEach((block, index) => {
        blocks.push(block);
        origins.push({ page, block: index });
      });
    } else {
      blocks.push({ type: "other", text: MISSING_TRANSCRIPTION_TEXT });
      origins.push(null);
    }
  }
  const auto = readable.some(
    ({ transcription }) => transcription?.status === "auto",
  );
  return {
    transcription: {
      status: auto ? "auto" : "corrected",
      blocks,
      lang: first.lang,
    },
    origins,
  };
}

// Per-block values of the pages (search matches) laid out like the blocks of
// a combined transcription, `empty` for the added blocks
export function combineByOrigin<T>(
  origins: readonly BlockOrigin[],
  valueOf: (page: number, block: number) => T | undefined,
  empty: T,
): T[] {
  return origins.map((origin) =>
    origin ? (valueOf(origin.page, origin.block) ?? empty) : empty,
  );
}
