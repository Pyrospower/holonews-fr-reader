<script lang="ts">
  import { copyText } from "$lib/clipboard";
  import PageImage from "$lib/components/PageImage.svelte";
  import IssueSearch from "$lib/components/IssueSearch.svelte";
  import PageLayoutSelector from "$lib/components/PageLayoutSelector.svelte";
  import PageTalents from "$lib/components/PageTalents.svelte";
  import ReadingModeSelector from "$lib/components/ReadingModeSelector.svelte";
  import ScrollReader from "$lib/components/ScrollReader.svelte";
  import TranscriptionPanel from "$lib/components/TranscriptionPanel.svelte";
  import { Button } from "$lib/components/ui/button";
  import * as Card from "$lib/components/ui/card";
  import {
    DEFAULT_READING_MODE,
    DEFAULT_TEXT_SIZE,
    isEditableTarget,
    PAGE_PARAM,
    pageShareUrl,
    parsePageParam,
    parseProgress,
    parseReadingMode,
    parseTextSize,
    readPreference,
    recordProgress,
    resumablePage,
    STORAGE_KEYS,
    TEXT_SIZES,
    writePreference,
    type ReadingMode,
  } from "$lib/reader";
  import {
    findPageMatches,
    matchingPages,
    parseQuery,
    QUERY_PARAM,
  } from "$lib/search";
  import {
    combineByOrigin,
    combineTranscriptions,
    DEFAULT_PAGE_LAYOUT,
    effectiveLayout,
    layoutPageForKey,
    pagesLabel,
    pagesToPreloadInLayout,
    parsePageLayout,
    shownPages,
    stepPage,
    type PageLayout,
  } from "$lib/pageLayout";
  import { canPreload, type ConnectionInfo } from "$lib/preload";
  import { DEFAULT_SPEECH_RATE, parseSpeechRate } from "$lib/speech";
  import {
    IDLE_SPEECH,
    SpeechPlayer,
    type SpeechControls,
    type SpeechState,
  } from "$lib/speechPlayer";
  import { swipe, type SwipeDirection } from "$lib/swipe";
  import type { TalentLink } from "$lib/talentMentions";
  import { DEFAULT_TEXT_LAYER, parseTextLayer } from "$lib/textLayer";
  import type { PageTranscription } from "$lib/transcriptions";
  import { cn } from "$lib/utils";
  import type { CollectionEntry } from "astro:content";
  import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import HistoryIcon from "@lucide/svelte/icons/history";
  import KeyboardIcon from "@lucide/svelte/icons/keyboard";
  import ScanTextIcon from "@lucide/svelte/icons/scan-text";
  import Share2Icon from "@lucide/svelte/icons/share-2";
  import XIcon from "@lucide/svelte/icons/x";
  import { onDestroy, onMount, tick } from "svelte";

  let {
    issue,
    transcriptions,
    talents = {},
  }: {
    issue: CollectionEntry<"issues">;
    // Keyed by 1-based page number. Pages without a transcription are missing.
    transcriptions: Record<number, PageTranscription>;
    // Talents mentioned on each page, keyed by 1-based page number. Pages
    // without any are missing.
    talents?: Record<number, TalentLink[]>;
  } = $props();

  // Development aid: in Mixte, hovering a text block outlines its bbox on the
  // image. Statically false in production builds, so the code is dropped.
  const DEV = import.meta.env.DEV;

  // The page is prerendered with the defaults. The URL and the stored
  // preferences are only read once mounted, to keep hydration consistent.
  let currentPage = $state(1);
  let mode = $state<ReadingMode>(DEFAULT_READING_MODE);
  // Preferred page layout, see src/pageLayout.ts
  let layout = $state<PageLayout>(DEFAULT_PAGE_LAYOUT);
  let viewportWidth = $state(0);
  let textSize = $state(DEFAULT_TEXT_SIZE);
  // Selectable text over the page images, see src/textLayer.ts
  let textLayer = $state(DEFAULT_TEXT_LAYER);
  // In Texte, page whose image was asked for because it has no transcription
  let imageShownFor = $state<number | null>(null);
  let hoveredBlock = $state<number | null>(null);
  // Search in the issue, mirrored in ?q=
  let query = $state("");
  // Read aloud, only when the browser has speechSynthesis (known once mounted)
  let speechPlayer = $state<SpeechPlayer | null>(null);
  let speechState = $state<SpeechState>(IDLE_SPEECH);
  let speechRate = $state(DEFAULT_SPEECH_RATE);
  // Page where the last reading of this issue stopped, offered when the
  // issue is opened without a page (see onMount)
  let resumeOffer = $state<number | null>(null);
  // Feedback of the share button. "manual": the link could not be copied,
  // it is shown to be copied by hand.
  let shareState = $state<"idle" | "copied" | "manual">("idle");
  let shareUrl = $state("");
  let shortcutsHelp = $state<HTMLElement | null>(null);
  let mounted = $state(false);
  // Continuous scroll: the list of pages, and the page whose transcription
  // is being read aloud
  let scroller = $state<ScrollReader | null>(null);
  let speechPage = $state<number | null>(null);

  // Listed in the help popover. `labels` name the keys for screen readers.
  const SHORTCUTS = [
    {
      keys: ["←", "→"],
      labels: ["Flèche gauche", "Flèche droite"],
      text: "Page précédente ou suivante",
    },
    { keys: ["Début"], labels: ["Début"], text: "Première page" },
    { keys: ["Fin"], labels: ["Fin"], text: "Dernière page" },
    {
      keys: ["?"],
      labels: ["Point d'interrogation"],
      text: "Afficher cette aide",
    },
  ];

  const maxPage = $derived(issue.data.images.length);
  // Layout actually shown: the page is prerendered in single page, and the
  // double page needs a wide screen
  const shownLayout = $derived(
    mounted ? effectiveLayout(layout, viewportWidth) : DEFAULT_PAGE_LAYOUT,
  );
  // Pages shown together: the spread of the current page in double page
  const spread = $derived(shownPages(currentPage, maxPage, shownLayout));
  const transcription = $derived(transcriptions[currentPage]);
  // The transcriptions of the pages shown, one after the other. The
  // transcription of the current page in single page.
  const combined = $derived(
    combineTranscriptions(
      spread.map((page) => ({ page, transcription: transcriptions[page] })),
    ),
  );
  const pageTalents = $derived(
    spread.length === 1
      ? (talents[currentPage] ?? [])
      : [
          ...new Map(
            spread
              .flatMap((page) => talents[page] ?? [])
              .map((talent) => [talent.slug, talent]),
          ).values(),
        ],
  );
  const issueHasTranscriptions = $derived(
    Object.keys(transcriptions).length > 0,
  );
  const terms = $derived(parseQuery(query));
  const foundPages = $derived(matchingPages(transcriptions, terms));
  // Matches of each found page, per block
  const matchesByPage = $derived(
    Object.fromEntries(
      foundPages.map((page) => [
        page,
        findPageMatches(
          (transcriptions[page]?.blocks ?? []).map((block) => block.text),
          terms,
        ),
      ]),
    ) as Record<number, ReturnType<typeof findPageMatches>>,
  );
  // Matches of the pages shown, per block of their combined transcription
  const pageMatches = $derived(
    spread.length === 1
      ? matchesByPage[currentPage]
      : spread.some((page) => matchesByPage[page])
        ? combineByOrigin(
            combined.origins,
            (page, block) => matchesByPage[page]?.[block],
            [],
          )
        : undefined,
  );
  function matchedAreasFor(page: number) {
    const matches = matchesByPage[page];
    return (
      transcriptions[page]?.blocks.flatMap((block, index) =>
        block.bbox && matches?.[index]?.length ? [block.bbox] : [],
      ) ?? []
    );
  }
  // Area of the block being read aloud on the image of `page`
  function speakingAreaFor(page: number) {
    const block = speechState.block;
    if (block === null) return undefined;
    if (shownLayout === "scroll") {
      return speechPage === page
        ? transcriptions[page]?.blocks[block]?.bbox
        : undefined;
    }
    const origin = combined.origins[block];
    return origin?.page === page
      ? transcriptions[page]?.blocks[origin.block]?.bbox
      : undefined;
  }
  // Commands of the transcription toolbar, undefined without speechSynthesis
  const speech: SpeechControls | undefined = $derived(
    speechPlayer
      ? {
          state: speechState,
          rate: speechRate,
          play: (from?: number) => {
            const text = combined.transcription;
            if (!text) return;
            speechPage = currentPage;
            speechPlayer?.play(text.blocks, text.lang, from);
          },
          pause: () => speechPlayer?.pause(),
          resume: () => speechPlayer?.resume(),
          stop: () => speechPlayer?.stop(),
          setRate: setSpeechRate,
        }
      : undefined,
  );
  // In the continuous scroll, each page has its own commands. Only the page
  // being read shows the reading state.
  function speechFor(page: number): SpeechControls | undefined {
    if (!speechPlayer) return undefined;
    return {
      state: speechPage === page ? speechState : IDLE_SPEECH,
      rate: speechRate,
      play: (from?: number) => readPageAloud(page, from),
      pause: () => speechPlayer?.pause(),
      resume: () => speechPlayer?.resume(),
      stop: () => speechPlayer?.stop(),
      setRate: setSpeechRate,
    };
  }
  // Text layer over the image of `page`. Screen readers only get it when
  // the transcription is not next to the image (Original, or an image shown
  // instead of the text), so that they never hear the text twice.
  function textLayerFor(page: number) {
    const text = transcriptions[page];
    if (!textLayer || !text || text.status === "unavailable") return undefined;
    return { blocks: text.blocks, lang: text.lang, exposed: mode !== "mixed" };
  }

  function setTextLayer(value: boolean) {
    textLayer = value;
    writePreference(STORAGE_KEYS.textLayer, value ? "on" : "off");
  }

  const highlight = $derived(
    DEV && hoveredBlock !== null
      ? transcription?.blocks[hoveredBlock]?.bbox
      : undefined,
  );

  function readPageAloud(page: number, from?: number) {
    const text = transcriptions[page];
    if (!text) return;
    speechPage = page;
    speechPlayer?.play(text.blocks, text.lang, from);
  }

  function isReadable(page: number) {
    const text = transcriptions[page];
    return !!text && text.status !== "unavailable" && text.blocks.length > 0;
  }

  // In the continuous scroll, a reading that reaches the end of its page
  // goes on with the next page that has a transcription, brought into view
  function handleSpeechFinished() {
    if (shownLayout !== "scroll" || speechPage === null || mode === "original") {
      return;
    }
    let next = speechPage + 1;
    while (next <= maxPage && !isReadable(next)) next++;
    if (next > maxPage) {
      speechPage = null;
      return;
    }
    scroller?.scrollToPage(next);
    readPageAloud(next);
  }

  // Pages on screen in the continuous scroll: the reading stops once its
  // page has been scrolled away
  function handleVisiblePages(pages: number[]) {
    if (speechPage === null || speechState.status === "idle") return;
    if (!pages.includes(speechPage)) speechPlayer?.stop();
  }

  let queryUrlTimeout: ReturnType<typeof setTimeout> | undefined;

  function syncUrl() {
    clearTimeout(queryUrlTimeout);
    const url = new URL(window.location.href);
    url.searchParams.set(PAGE_PARAM, String(currentPage));
    const trimmed = query.trim();
    if (trimmed) {
      url.searchParams.set(QUERY_PARAM, trimmed);
    } else {
      url.searchParams.delete(QUERY_PARAM);
    }
    // Replace rather than push: one history entry per issue, not per page
    window.history.replaceState(window.history.state, "", url);
  }

  function goToPage(page: number) {
    if (page < 1 || page > maxPage) return;
    // In the continuous scroll, the current page follows the scrolling
    if (shownLayout === "scroll") {
      resumeOffer = null;
      scroller?.scrollToPage(page);
      return;
    }
    // In double page, a page of the spread shown is already there
    if (spread.includes(page)) return;
    currentPage = page;
    hoveredBlock = null;
    // The reading belongs to the page
    speechPlayer?.stop();
    syncUrl();
    saveProgress(page);
    // Moving through the issue answers the offer to resume
    resumeOffer = null;
    setShareState("idle");
  }

  // Remembers `page` as the last page read of the issue. Read again before
  // each write, to keep what other tabs recorded for other issues.
  function saveProgress(page: number) {
    const progress = parseProgress(readPreference(STORAGE_KEYS.progress));
    writePreference(
      STORAGE_KEYS.progress,
      JSON.stringify(recordProgress(progress, issue.id, page, Date.now())),
    );
  }

  // The page most visible in the continuous scroll changed: it becomes the
  // current page. The URL and the reading progress follow at most every
  // 300 ms, browsers throttle history updates.
  let scrollSyncTimeout: ReturnType<typeof setTimeout> | undefined;

  function handleScrolledTo(page: number) {
    if (page === currentPage) return;
    currentPage = page;
    // Scrolling through the issue answers the offer to resume
    resumeOffer = null;
    setShareState("idle");
    if (scrollSyncTimeout !== undefined) return;
    scrollSyncTimeout = setTimeout(() => {
      scrollSyncTimeout = undefined;
      syncUrl();
      saveProgress(currentPage);
    }, 300);
  }

  function resume() {
    if (resumeOffer !== null) goToPage(resumeOffer);
    resumeOffer = null;
  }

  let shareTimeout: ReturnType<typeof setTimeout> | undefined;

  function setShareState(state: typeof shareState) {
    clearTimeout(shareTimeout);
    shareState = state;
    if (state === "copied") {
      shareTimeout = setTimeout(() => (shareState = "idle"), 2000);
    }
  }

  // Shares the link of the current page, without the search: the share
  // sheet of the system when there is one, otherwise the clipboard,
  // otherwise the link shown to be copied by hand
  async function share() {
    shareUrl = pageShareUrl(window.location.href, currentPage, QUERY_PARAM);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `${issue.data.title}, page ${currentPage}`,
          url: shareUrl,
        });
        return;
      } catch (error) {
        // Closing the share sheet is not a failure
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      }
    }
    try {
      await copyText(shareUrl);
      setShareState("copied");
    } catch {
      setShareState("manual");
    }
  }

  // Previous (-1) or next (+1) page, or spread in double page. In the
  // continuous scroll, from the page being scrolled to if any, so that
  // repeated presses keep going.
  function step(direction: 1 | -1) {
    const from =
      shownLayout === "scroll"
        ? (scroller?.targetPage() || currentPage)
        : currentPage;
    const page = stepPage(from, direction, maxPage, shownLayout);
    if (page !== null) goToPage(page);
  }

  function handleSwipe(direction: SwipeDirection) {
    // Scrolling does the job in the continuous scroll
    if (shownLayout === "scroll") return;
    step(direction === "next" ? 1 : -1);
  }

  // Preloads the images of the next and previous pages (or spreads) with
  // the same URL as the <img> of the reader, so that changing page hits the
  // cache
  const preloaded = new Set<string>();
  $effect(() => {
    // Wait for the page restored from the URL, and only when an image shows
    if (!mounted || (mode === "text" && imageShownFor !== currentPage)) return;
    const connection = (
      navigator as Navigator & { connection?: ConnectionInfo }
    ).connection;
    if (!canPreload(connection)) return;
    for (const page of pagesToPreloadInLayout(
      currentPage,
      maxPage,
      shownLayout,
    )) {
      const src = issue.data.images[page - 1];
      if (!src || preloaded.has(src)) continue;
      preloaded.add(src);
      const image = new Image();
      image.decoding = "async";
      image.fetchPriority = "low";
      image.src = src;
    }
  });

  function handlePrevPage() {
    step(-1);
  }

  function handleNextPage() {
    step(1);
  }

  function setQuery(value: string) {
    query = value;
    // While typing, update the URL once the input pauses (browsers throttle
    // history updates). Clearing applies at once.
    clearTimeout(queryUrlTimeout);
    if (value.trim()) {
      queryUrlTimeout = setTimeout(syncUrl, 300);
    } else {
      syncUrl();
    }
  }

  onDestroy(() => {
    clearTimeout(queryUrlTimeout);
    clearTimeout(shareTimeout);
    clearTimeout(scrollSyncTimeout);
    speechPlayer?.destroy();
  });

  function setLayout(value: PageLayout) {
    const before = shownLayout;
    layout = value;
    writePreference(STORAGE_KEYS.layout, value);
    const after = shownLayout;
    if (after === before) return;
    // What is read aloud depends on the pages shown
    speechPlayer?.stop();
    speechPage = null;
    imageShownFor = null;
    hoveredBlock = null;
    if (before === "scroll") {
      clearTimeout(scrollSyncTimeout);
      scrollSyncTimeout = undefined;
      syncUrl();
      saveProgress(currentPage);
      // Back to the top of the reader, which got much shorter
      void tick().then(() => {
        const reader = document.querySelector("[data-reader]");
        if (reader && reader.getBoundingClientRect().top < 0) {
          reader.scrollIntoView({ block: "start", behavior: "instant" });
        }
      });
    }
    // Entering the continuous scroll: ScrollReader scrolls to the current
    // page when it mounts
  }

  function setMode(value: ReadingMode) {
    mode = value;
    imageShownFor = null;
    hoveredBlock = null;
    // Original shows no text to follow along. Between Mixte and Texte the
    // reading goes on.
    if (value === "original") speechPlayer?.stop();
    writePreference(STORAGE_KEYS.mode, value);
  }

  function setSpeechRate(value: number) {
    speechRate = value;
    speechPlayer?.setRate(value);
    writePreference(STORAGE_KEYS.speechRate, String(value));
  }

  function setTextSize(value: number) {
    textSize = Math.min(Math.max(value, 0), TEXT_SIZES.length - 1);
    writePreference(STORAGE_KEYS.textSize, String(textSize));
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.repeat || e.defaultPrevented) return;
    // Leave modified keys (text selection, browser shortcuts) and keys typed
    // in a field to the browser
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (isEditableTarget(e.target)) return;
    // "?" needs Shift on most layouts
    if (e.key === "?") {
      e.preventDefault();
      shortcutsHelp?.togglePopover();
      return;
    }
    if (e.shiftKey) return;
    const from =
      shownLayout === "scroll"
        ? (scroller?.targetPage() || currentPage)
        : currentPage;
    const page = layoutPageForKey(e.key, from, maxPage, shownLayout);
    if (page === null) return;
    e.preventDefault();
    goToPage(page);
  }

  onMount(() => {
    const params = new URLSearchParams(window.location.search);
    const param = params.get(PAGE_PARAM);
    query = params.get(QUERY_PARAM) ?? "";
    if (param !== null) {
      const page = parsePageParam(param, maxPage);
      currentPage = page ?? 1;
      // Normalizes an invalid value to the page actually shown
      syncUrl();
      if (page !== null) saveProgress(page);
    } else if (foundPages[0] !== undefined) {
      // A search without a page starts on the first page found
      currentPage = foundPages[0];
      syncUrl();
      saveProgress(currentPage);
    } else if (!query.trim()) {
      // Without a page nor a search, offer to resume where the last reading
      // stopped rather than jumping there: a link to the issue shared by
      // someone else is expected to open on its first page
      resumeOffer = resumablePage(
        parseProgress(readPreference(STORAGE_KEYS.progress)),
        issue.id,
        maxPage,
      );
    }
    mode = parseReadingMode(readPreference(STORAGE_KEYS.mode));
    layout = parsePageLayout(readPreference(STORAGE_KEYS.layout));
    textSize = parseTextSize(readPreference(STORAGE_KEYS.textSize));
    textLayer = parseTextLayer(readPreference(STORAGE_KEYS.textLayer));
    speechRate = parseSpeechRate(readPreference(STORAGE_KEYS.speechRate));

    if ("speechSynthesis" in window && "SpeechSynthesisUtterance" in window) {
      speechPlayer = new SpeechPlayer(
        window.speechSynthesis,
        (text) => new SpeechSynthesisUtterance(text),
        (state) => (speechState = state),
        handleSpeechFinished,
      );
      speechPlayer.setRate(speechRate);
    }
    mounted = true;

    // Shows the viewer, hidden before hydration when the restored state
    // differs from the prerendered one (see src/pages/issues/[...id].astro)
    void tick().then(() =>
      document.documentElement.classList.remove("reader-pending"),
    );
  });
</script>

{#snippet originalPage()}
  <!-- One page, or the two pages of a spread side by side -->
  <Card.Root class="mx-auto py-0">
    <Card.Content class={cn("p-0", spread.length > 1 && "grid grid-cols-2")}>
      {#each spread as page, index (index)}
        <PageImage
          src={issue.data.images[page - 1] ?? ""}
          alt={`Page ${page} de ${issue.data.title}`}
          class={spread.length > 1 ? "w-full" : "w-full sm:w-1/2"}
          matches={matchedAreasFor(page)}
          speaking={mode === "original" ? undefined : speakingAreaFor(page)}
          text={textLayerFor(page)}
        />
      {/each}
    </Card.Content>
  </Card.Root>
{/snippet}

<div data-reader>
  <div class="mb-4 flex flex-wrap justify-center gap-x-3 gap-y-2">
    <ReadingModeSelector {mode} onchange={setMode} />
    <PageLayoutSelector layout={shownLayout} onchange={setLayout} />
    <Button
      variant={textLayer ? "default" : "outline"}
      aria-pressed={textLayer}
      onclick={() => setTextLayer(!textLayer)}
      title="Texte sélectionnable sur l'image"
    >
      <ScanTextIcon aria-hidden="true" />
      <span class="sr-only sm:not-sr-only">Texte sélectionnable</span>
      <span class="sr-only">sur l'image</span>
    </Button>
  </div>

  {#if issueHasTranscriptions}
    <!-- In the continuous scroll, the search stays in view under the header:
         its previous and next found pages are relative to the page read -->
    <div
      data-reader-sticky={shownLayout === "scroll" || undefined}
      class={cn(
        "mb-4",
        shownLayout === "scroll" &&
          "sticky top-(--reader-header) z-10 bg-background py-2",
      )}
    >
      <IssueSearch
        {query}
        onquerychange={setQuery}
        pages={foundPages}
        active={terms.length > 0}
        {currentPage}
        shownPages={spread}
        ongotopage={goToPage}
      />
    </div>
  {/if}

  <!-- Horizontal swipes on the page change page, see src/swipe.ts -->
  <div {@attach swipe(handleSwipe)}>
    {#if shownLayout === "scroll"}
      <ScrollReader
        bind:this={scroller}
        images={issue.data.images}
        title={issue.data.title}
        {mode}
        page={currentPage}
        {transcriptions}
        {issueHasTranscriptions}
        {textSize}
        ontextsizechange={setTextSize}
        {talents}
        matchesFor={(page) => matchesByPage[page]}
        areasFor={matchedAreasFor}
        {speakingAreaFor}
        {textLayerFor}
        {speechFor}
        onpagechange={handleScrolledTo}
        onvisiblechange={handleVisiblePages}
      />
    {:else if mode === "original"}
      {@render originalPage()}
    {:else if mode === "mixed" && spread.length > 1}
      <!-- Double page: the two pages side by side, their transcriptions one
           after the other below -->
      <Card.Root class="py-0">
        <Card.Content class="p-0">
          <div class="grid grid-cols-2">
            {#each spread as page, index (index)}
              <PageImage
                src={issue.data.images[page - 1] ?? ""}
                alt={`Page ${page} de ${issue.data.title}`}
                class="w-full"
                matches={matchedAreasFor(page)}
                speaking={speakingAreaFor(page)}
                text={textLayerFor(page)}
              />
            {/each}
          </div>
          <div class="border-t">
            <TranscriptionPanel
              page={currentPage}
              transcription={combined.transcription}
              {issueHasTranscriptions}
              {textSize}
              ontextsizechange={setTextSize}
              variant="text"
              matches={pageMatches}
              {speech}
            />
          </div>
        </Card.Content>
      </Card.Root>
    {:else if mode === "mixed"}
      <Card.Root class="py-0">
        <Card.Content class="grid p-0 md:grid-cols-2">
          <PageImage
            src={issue.data.images[currentPage - 1] ?? ""}
            alt={`Page ${currentPage} de ${issue.data.title}`}
            class="w-full"
            {highlight}
            matches={matchedAreasFor(currentPage)}
            speaking={speakingAreaFor(currentPage)}
            text={textLayerFor(currentPage)}
          />
          <!-- On desktop, the text column takes the height of the image and
               scrolls on its own -->
          <div class="relative border-t md:min-h-96 md:border-t-0 md:border-l">
            <TranscriptionPanel
              page={currentPage}
              {transcription}
              {issueHasTranscriptions}
              {textSize}
              ontextsizechange={setTextSize}
              variant="mixed"
              onblockhover={DEV ? (index) => (hoveredBlock = index) : undefined}
              matches={pageMatches}
              {speech}
              class="md:absolute md:inset-0"
            />
          </div>
        </Card.Content>
      </Card.Root>
    {:else if imageShownFor === currentPage}
      <p class="mb-2 text-center text-sm text-muted-foreground">
        {spread.length > 1
          ? "Ces pages n'ont pas de transcription, voici leurs images."
          : "Cette page n'a pas de transcription, voici son image."}
      </p>
      {@render originalPage()}
    {:else}
      <Card.Root class="py-0">
        <Card.Content class="p-0">
          <TranscriptionPanel
            page={currentPage}
            transcription={combined.transcription}
            {issueHasTranscriptions}
            {textSize}
            ontextsizechange={setTextSize}
            variant="text"
            matches={pageMatches}
            {speech}
            onshoworiginal={() => (imageShownFor = currentPage)}
          />
        </Card.Content>
      </Card.Root>
    {/if}
  </div>

  <!-- In the continuous scroll, it stays at the bottom of the window along
       the pages -->
  <div
    class={cn(
      "relative flex justify-between items-center gap-2 p-4",
      shownLayout === "scroll" &&
        "sticky bottom-0 z-10 border-t bg-background",
    )}
  >
    <Button
      variant="outline"
      size="icon"
      onclick={handlePrevPage}
      disabled={stepPage(currentPage, -1, maxPage, shownLayout) === null}
    >
      <ChevronLeftIcon class="w-4 h-4" />
      <span class="sr-only">Page précédente</span>
    </Button>
    <div class="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
      <span class="tabular-nums">{pagesLabel(spread, maxPage)}</span>
      <div class="flex gap-1">
        <div class="relative">
          <Button
            variant="outline"
            size="sm"
            onclick={share}
            title="Partager le lien de cette page"
          >
            <Share2Icon aria-hidden="true" />
            <span class="sr-only sm:not-sr-only">Partager</span>
            <span class="sr-only">le lien de cette page</span>
          </Button>
          {#if shareState === "copied"}
            <span
              class="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 rounded-md bg-foreground px-2 py-1 text-xs whitespace-nowrap text-background shadow"
              aria-hidden="true"
            >
              Lien copié
            </span>
          {/if}
        </div>
        <Button
          variant="outline"
          size="icon-sm"
          popovertarget="reader-shortcuts"
          title="Raccourcis clavier et gestes"
        >
          <KeyboardIcon aria-hidden="true" />
          <span class="sr-only">Raccourcis clavier et gestes</span>
        </Button>
      </div>
    </div>
    <span class="sr-only" aria-live="polite">
      {shareState === "copied" ? "Lien de la page copié" : ""}
    </span>
    {#if shareState === "manual"}
      <!-- Copying failed (no clipboard access): the link to copy by hand -->
      <div
        class={cn(
          "absolute inset-x-4 top-full z-10 -mt-2 rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg",
          shownLayout === "scroll" && "top-auto bottom-full mt-0 mb-2",
        )}
      >
        <div class="mb-2 flex items-center justify-between gap-2">
          <label for="share-url" class="text-sm font-medium">
            Copiez le lien de cette page :
          </label>
          <Button
            variant="ghost"
            size="icon-xs"
            onclick={() => setShareState("idle")}
            title="Fermer"
          >
            <XIcon aria-hidden="true" />
            <span class="sr-only">Fermer</span>
          </Button>
        </div>
        <input
          id="share-url"
          type="text"
          readonly
          value={shareUrl}
          {@attach (node) => {
            node.focus();
            node.select();
          }}
          onfocus={(e) => e.currentTarget.select()}
          class="h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
        />
      </div>
    {/if}
    <Button
      variant="outline"
      size="icon"
      onclick={handleNextPage}
      disabled={stepPage(currentPage, 1, maxPage, shownLayout) === null}
    >
      <ChevronRightIcon class="w-4 h-4" />
      <span class="sr-only">Page suivante</span>
    </Button>
  </div>

  <!-- In the continuous scroll, each page lists its own talents -->
  {#if shownLayout !== "scroll"}
    <PageTalents
      talents={pageTalents}
      heading={spread.length > 1
        ? "Talents sur ces pages :"
        : "Talents sur cette page :"}
      id="page-talents"
      class="mb-6"
    />
  {/if}

  <Card.Root>
    <Card.Content class="p-4">
      <h3 class="text-lg font-semibold mb-2">Navigation rapide</h3>
      <div class="flex flex-wrap space-x-2 gap-y-4">
        {#each issue.data.images as image, index}
          <button
            onclick={() => goToPage(index + 1)}
            aria-current={spread.includes(index + 1) ? "page" : undefined}
            class={`relative w-16 h-16 shrink-0 overflow-hidden rounded cursor-pointer ${spread.includes(index + 1) ? "ring-2 ring-primary" : ""}`}
          >
            {#if foundPages.includes(index + 1)}
              <span
                class="absolute top-1 left-1 size-2.5 rounded-full bg-yellow-400 ring-2 ring-background"
                aria-hidden="true"
              ></span>
              <span class="sr-only">Contient la recherche :</span>
            {/if}
            <img
              src={image}
              alt={`Page ${index + 1}`}
              class="w-full h-full object-cover"
              decoding="async"
              loading="lazy"
            />
            <span
              class="absolute bottom-0 right-0 bg-background text-foreground text-xs px-1 rounded-tl"
            >
              {index + 1}
            </span>
          </button>
        {/each}
      </div>
    </Card.Content>
  </Card.Root>

  <div
    id="reader-shortcuts"
    popover
    bind:this={shortcutsHelp}
    aria-labelledby="reader-shortcuts-title"
    class="m-auto w-80 max-w-[calc(100vw-2rem)] rounded-xl border bg-popover p-4 text-sm text-popover-foreground shadow-lg backdrop:bg-black/30"
  >
    <div class="mb-3 flex items-center justify-between gap-2">
      <h2 id="reader-shortcuts-title" class="font-semibold">
        Raccourcis clavier
      </h2>
      <Button
        variant="ghost"
        size="icon-xs"
        popovertarget="reader-shortcuts"
        popovertargetaction="hide"
        title="Fermer"
      >
        <XIcon aria-hidden="true" />
        <span class="sr-only">Fermer</span>
      </Button>
    </div>
    <dl class="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
      {#each SHORTCUTS as shortcut (shortcut.text)}
        <dt class="flex gap-1">
          {#each shortcut.keys as key, index (key)}
            <kbd
              aria-label={shortcut.labels[index]}
              class="inline-flex h-6 min-w-6 items-center justify-center rounded border border-border bg-muted px-1.5 font-sans text-xs font-medium"
            >
              {key}
            </kbd>
          {/each}
        </dt>
        <dd class="text-muted-foreground">{shortcut.text}</dd>
      {/each}
    </dl>
    <h2 class="mt-4 mb-1 font-semibold">Écran tactile</h2>
    <p class="text-muted-foreground">
      {#if shownLayout === "scroll"}
        Faites défiler les pages vers le haut ou vers le bas.
      {:else}
        Balayez la page vers la gauche pour passer à la suivante, vers la droite
        pour revenir à la précédente.
      {/if}
    </p>
  </div>

  {#if resumeOffer !== null}
    <!-- Fixed, so that it shifts nothing when it appears after hydration -->
    <div
      role="region"
      aria-label="Reprendre la lecture"
      class="fixed inset-x-4 bottom-4 z-20 mx-auto flex max-w-md items-center gap-3 rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg"
    >
      <HistoryIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <p class="min-w-0 flex-1 text-sm">
        Votre lecture s'était arrêtée à la page {resumeOffer}.
      </p>
      <Button size="sm" onclick={resume}>Reprendre</Button>
      <Button
        variant="ghost"
        size="icon-sm"
        onclick={() => (resumeOffer = null)}
        title="Ignorer"
      >
        <XIcon aria-hidden="true" />
        <span class="sr-only">Ignorer et rester sur la page 1</span>
      </Button>
    </div>
  {/if}
</div>

<svelte:window
  bind:innerWidth={viewportWidth}
  onkeydown={handleKeydown}
  onpagehide={() => speechPlayer?.stop()}
/>
