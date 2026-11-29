<script lang="ts">
  import PageImage from "$lib/components/PageImage.svelte";
  import PageTalents from "$lib/components/PageTalents.svelte";
  import TranscriptionPanel from "$lib/components/TranscriptionPanel.svelte";
  import * as Card from "$lib/components/ui/card";
  import {
    mostVisiblePage,
    PLACEHOLDER_RATIO,
    scrollCompensation,
    visiblePages,
  } from "$lib/pageLayout";
  import type { ReadingMode } from "$lib/reader";
  import type { MatchRange } from "$lib/search";
  import type { SpeechControls } from "$lib/speechPlayer";
  import type { TalentLink } from "$lib/talentMentions";
  import type {
    PageTranscription,
    TranscriptionBlock,
  } from "$lib/transcriptions";
  import { stickyHeights, stickyTop } from "$lib/stickyTop";
  import { cn } from "$lib/utils";
  import { onMount, tick, type ComponentProps } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  // Continuous vertical scroll of the reader
  // (src/components/IssueViewer.svelte): every page of the issue one under
  // the other. Reports the page the reader is looking at, and keeps it in
  // place when pages above it change height.

  type Area = NonNullable<TranscriptionBlock["bbox"]>;

  let {
    images,
    title,
    mode,
    page,
    transcriptions,
    issueHasTranscriptions,
    textSize,
    ontextsizechange,
    talents,
    matchesFor,
    areasFor,
    speakingAreaFor,
    textLayerFor,
    speechFor,
    onpagechange,
    onvisiblechange,
  }: {
    images: string[];
    title: string;
    mode: ReadingMode;
    // Current page when the component mounts, scrolled to
    page: number;
    transcriptions: Record<number, PageTranscription>;
    issueHasTranscriptions: boolean;
    textSize: number;
    ontextsizechange: (size: number) => void;
    talents: Record<number, TalentLink[]>;
    // Search matches of a page, per block
    matchesFor: (page: number) => MatchRange[][] | undefined;
    // Areas of the blocks of a page that contain a search match
    areasFor: (page: number) => Area[];
    // Area of the block of a page being read aloud
    speakingAreaFor: (page: number) => TranscriptionBlock["bbox"];
    // Selectable text over the image of a page, see TextLayer.svelte
    textLayerFor: (
      page: number,
    ) => ComponentProps<typeof PageImage>["text"];
    speechFor: (page: number) => SpeechControls | undefined;
    // The page taking the most room on screen changed
    onpagechange: (page: number) => void;
    // Pages at least partly on screen, not reported while scrolling to a
    // page
    onvisiblechange: (pages: number[]) => void;
  } = $props();

  const pages = $derived(images.map((_, index) => index + 1));

  // Measured proportions (width / height) of the page images, by page. Until
  // an image loads, its space is reserved with PLACEHOLDER_RATIO.
  const ratios = $state<Record<number, number>>({});
  // Proportions of the box shown when an image fails to load (PageImage)
  const FAILED_RATIO = 3 / 4;
  // Pages close enough to the visible area for their image to be mounted.
  // Images further away are unmounted: an issue has up to about 30 large
  // pages, some of them animated.
  const near = new SvelteSet<number>();
  // In Texte, pages without a transcription whose image was asked for
  const imagesShown = new SvelteSet<number>();

  const items = new Map<number, HTMLElement>();
  const heights = new Map<number, number>();
  // Page the reader is looking at, kept in place when the pages above it
  // change height. Not reactive: only read by the observers.
  let anchorPage = 1;
  let reportedPage = 0;
  // Page being scrolled to smoothly, null otherwise
  let scrollTarget: number | null = null;
  let scrollTargetTimeout: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  // Nothing is reported before the first page is in place
  let ready = false;

  // Heights of the sticky bars, as CSS variables of the document: the
  // search sticks under the header (--reader-header), the image of a page
  // in Mixte under both (--reader-top)
  function updateStickyHeights() {
    const root = document.documentElement;
    const { header, top } = stickyHeights();
    root.style.setProperty("--reader-header", `${header}px`);
    root.style.setProperty("--reader-top", `${top}px`);
  }

  // Visible part of the window, under the sticky header and search
  function viewArea() {
    return { top: stickyTop(), bottom: window.innerHeight };
  }

  function measure() {
    if (!ready) return;
    const { top, bottom } = viewArea();
    const extents = [...items]
      .sort(([a], [b]) => a - b)
      .map(([page, node]) => {
        const rect = node.getBoundingClientRect();
        return { page, top: rect.top, bottom: rect.bottom };
      });
    const current = mostVisiblePage(extents, top, bottom);
    if (current === null) return;
    anchorPage = current;
    if (current !== reportedPage) {
      reportedPage = current;
      onpagechange(current);
    }
    if (scrollTarget === null) {
      onvisiblechange(visiblePages(extents, top, bottom));
    }
  }

  function scheduleMeasure() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      measure();
    });
  }

  // Distance from the top of the visible area at which a page scrolled to
  // starts
  const PAGE_MARGIN = 8;

  // Scroll needed for `node` to start under the sticky bars, where they
  // are once stuck (the search is still in the flow at the top of the page)
  function pageOffset(node: HTMLElement) {
    return (
      node.getBoundingClientRect().top - stickyHeights().top - PAGE_MARGIN
    );
  }

  function endScrollToPage() {
    clearTimeout(scrollTargetTimeout);
    if (scrollTarget === null) return;
    // Pages that changed height during the scroll may have moved the
    // target: put it in place
    const node = items.get(scrollTarget);
    scrollTarget = null;
    const offset = node ? pageOffset(node) : 0;
    if (Math.abs(offset) > 2) {
      window.scrollBy({ top: offset, behavior: "instant" });
    }
    measure();
  }

  // Scrolls so that `target` starts under the header. Smoothly unless the
  // reader prefers reduced motion.
  export function scrollToPage(target: number, smooth = true) {
    const node = items.get(target);
    if (!node) return;
    const top = window.scrollY + pageOffset(node);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const behavior = smooth && !reduce.matches ? "smooth" : "instant";
    clearTimeout(scrollTargetTimeout);
    if (behavior === "smooth" && Math.abs(top - window.scrollY) > 1) {
      scrollTarget = target;
      // In case "scrollend" never comes (older browsers)
      scrollTargetTimeout = setTimeout(endScrollToPage, 1500);
    } else {
      scrollTarget = null;
    }
    window.scrollTo({ top, behavior });
    if (scrollTarget === null) {
      anchorPage = target;
      measure();
    }
  }

  // Page the reader is on or being taken to, the base of previous/next
  export function targetPage() {
    return scrollTarget ?? reportedPage;
  }

  const resizeObserver =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver((entries) => {
          const resized: { page: number; delta: number }[] = [];
          for (const entry of entries) {
            const node = entry.target as HTMLElement;
            const page = Number(node.dataset["page"]);
            const height =
              entry.borderBoxSize[0]?.blockSize ?? node.offsetHeight;
            const before = heights.get(page);
            heights.set(page, height);
            if (before !== undefined && before !== height) {
              resized.push({ page, delta: height - before });
            }
          }
          // Called after layout and before paint: the reader never sees the
          // page move. Not while scrolling to a page, which a scroll would
          // interrupt: endScrollToPage puts the target in place.
          const delta = scrollCompensation(resized, anchorPage);
          if (delta !== 0 && scrollTarget === null) {
            window.scrollBy({ top: delta, behavior: "instant" });
          }
          scheduleMeasure();
        });

  const nearObserver =
    typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              const node = entry.target as HTMLElement;
              const page = Number(node.dataset["page"]);
              if (entry.isIntersecting) near.add(page);
              else near.delete(page);
            }
          },
          { rootMargin: "150% 0px" },
        );

  function register(page: number) {
    return (node: HTMLElement) => {
      items.set(page, node);
      resizeObserver?.observe(node);
      if (nearObserver) nearObserver.observe(node);
      else near.add(page);
      return () => {
        items.delete(page);
        heights.delete(page);
        resizeObserver?.unobserve(node);
        nearObserver?.unobserve(node);
      };
    };
  }

  function recordRatio(page: number, image: HTMLImageElement | null) {
    ratios[page] =
      image && image.naturalWidth > 0 && image.naturalHeight > 0
        ? image.naturalWidth / image.naturalHeight
        : FAILED_RATIO;
  }

  onMount(() => {
    // The browser's own scroll anchoring would add its correction to the
    // one of the resize observer
    const root = document.documentElement;
    const overflowAnchor = root.style.overflowAnchor;
    root.style.overflowAnchor = "none";
    // The search gets taller with its results
    const stickyObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(updateStickyHeights);
    const onResize = () => scheduleMeasure();
    window.addEventListener("scroll", scheduleMeasure, { passive: true });
    window.addEventListener("scrollend", endScrollToPage);
    window.addEventListener("resize", onResize);

    // Once the reader around has switched to this layout (sticky search),
    // go to the page that was current. The first page is where the reader
    // already is: no jump past the title.
    const initialPage = page;
    let destroyed = false;
    void tick().then(() => {
      if (destroyed) return;
      updateStickyHeights();
      for (const bar of document.querySelectorAll(
        "header, [data-reader-sticky]",
      )) {
        stickyObserver?.observe(bar);
      }
      ready = true;
      if (initialPage > 1) scrollToPage(initialPage, false);
      else measure();
    });

    return () => {
      destroyed = true;
      root.style.overflowAnchor = overflowAnchor;
      root.style.removeProperty("--reader-header");
      root.style.removeProperty("--reader-top");
      stickyObserver?.disconnect();
      window.removeEventListener("scroll", scheduleMeasure);
      window.removeEventListener("scrollend", endScrollToPage);
      window.removeEventListener("resize", onResize);
      cancelAnimationFrame(frame);
      clearTimeout(scrollTargetTimeout);
      resizeObserver?.disconnect();
      nearObserver?.disconnect();
    };
  });
</script>

{#snippet pageImage(page: number, className: string)}
  <!-- Reserves the height of the image before it loads -->
  <div
    class={cn(
      "relative mx-auto w-full",
      ratios[page] === undefined && "bg-muted",
      className,
    )}
    style:aspect-ratio={String(ratios[page] ?? PLACEHOLDER_RATIO)}
  >
    {#if near.has(page)}
      <PageImage
        src={images[page - 1] ?? ""}
        alt={`Page ${page} de ${title}`}
        class="w-full"
        matches={areasFor(page)}
        speaking={speakingAreaFor(page)}
        text={textLayerFor(page)}
        onload={(image) => recordRatio(page, image)}
      />
    {/if}
  </div>
{/snippet}

<ol
  aria-label="Pages du numéro"
  class="space-y-8"
>
  {#each pages as page (page)}
    <li
      data-page={page}
      aria-labelledby={`scroll-page-${page}`}
      {@attach register(page)}
    >
      <h2
        id={`scroll-page-${page}`}
        class="mb-2 text-center text-sm text-muted-foreground tabular-nums"
      >
        Page {page}
      </h2>
      {#if mode === "original"}
        <Card.Root class="mx-auto py-0">
          <Card.Content class="p-0">
            {@render pageImage(page, "sm:w-1/2")}
          </Card.Content>
        </Card.Root>
      {:else if mode === "mixed"}
        <!-- overflow-clip rather than hidden, so that the image can stick -->
        <Card.Root class="overflow-clip py-0">
          <Card.Content class="grid p-0 md:grid-cols-2">
            <!-- On desktop, the image stays in view along a long text -->
            {@render pageImage(
              page,
              "self-start md:sticky md:top-[calc(var(--reader-top)+0.5rem)]",
            )}
            <div class="border-t md:border-t-0 md:border-l">
              <TranscriptionPanel
                {page}
                transcription={transcriptions[page]}
                {issueHasTranscriptions}
                {textSize}
                {ontextsizechange}
                variant="text"
                matches={matchesFor(page)}
                speech={speechFor(page)}
              />
            </div>
          </Card.Content>
        </Card.Root>
      {:else if imagesShown.has(page)}
        <p class="mb-2 text-center text-sm text-muted-foreground">
          Cette page n'a pas de transcription, voici son image.
        </p>
        <Card.Root class="mx-auto py-0">
          <Card.Content class="p-0">
            {@render pageImage(page, "sm:w-1/2")}
          </Card.Content>
        </Card.Root>
      {:else}
        <Card.Root class="py-0">
          <Card.Content class="p-0">
            <TranscriptionPanel
              {page}
              transcription={transcriptions[page]}
              {issueHasTranscriptions}
              {textSize}
              {ontextsizechange}
              variant="text"
              matches={matchesFor(page)}
              speech={speechFor(page)}
              onshoworiginal={() => imagesShown.add(page)}
            />
          </Card.Content>
        </Card.Root>
      {/if}
      <PageTalents
        talents={talents[page] ?? []}
        heading="Talents sur cette page :"
        id={`page-talents-${page}`}
        class="mt-3"
      />
    </li>
  {/each}
</ol>
