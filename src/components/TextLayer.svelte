<script lang="ts">
  import {
    fitText,
    selectedText,
    TEXT_FIT,
    type TextPoint,
  } from "$lib/textLayer";
  import type { TranscriptionBlock } from "$lib/transcriptions";
  import { onMount } from "svelte";

  // Transparent text over a page image (PageImage.svelte), so that its text
  // can be selected, copied and found with the find-in-page of the browser.
  // Each block of the transcription is laid out in its box, fitted to fill
  // it: see src/textLayer.ts. Blocks without a box are left out.

  let {
    blocks,
    lang,
    exposed,
  }: {
    blocks: TranscriptionBlock[];
    lang: string;
    // Whether screen readers get the text. Not when the transcription is
    // already next to the image, they would hear it twice.
    exposed: boolean;
  } = $props();

  const shown = $derived(
    blocks.flatMap((block) =>
      block.bbox && block.text.trim()
        ? [
            {
              text: block.text,
              bbox: block.bbox,
              heading: block.type === "heading",
            },
          ]
        : [],
    ),
  );

  let root = $state<HTMLElement | null>(null);
  // Size of the layer at the last fit. The sizes are in cqw, so the text
  // scales with the image; fitting again after a resize only corrects the
  // wrapping, which does not scale exactly. The height changes alone when
  // the image of another page loads.
  let fittedSize = { width: 0, height: 0 };
  let fittedAt = 0;
  let refitTimeout: ReturnType<typeof setTimeout> | undefined;

  // Lays the text of each block out in its box: the font size estimated by
  // fitText, refined by measuring, then lines spread over the height of
  // the box. A text that does not wrap is stretched to the width of its
  // box, a wrapped one is justified.
  function fit() {
    const layer = root;
    if (!layer) return;
    const width = layer.clientWidth;
    const height = layer.clientHeight;
    if (!width || !height) return;
    fittedSize = { width, height };
    fittedAt = performance.now();
    // Lines at least as tall as the glyphs of the font, so that the text
    // (and its selection) stays inside its box
    const probe = document.createElement("span");
    probe.style.cssText =
      "position:absolute;font-size:100px;line-height:normal;white-space:pre";
    probe.textContent = "Hg";
    layer.append(probe);
    const lineHeight = Math.max(
      TEXT_FIT.lineHeight,
      probe.offsetHeight / 100,
    );
    probe.remove();
    const nodes = [...layer.querySelectorAll<HTMLElement>("[data-fit]")];
    const items = nodes.map((node, index) => {
      const bbox = shown[index]?.bbox;
      const text = shown[index]?.text ?? "";
      const box = {
        width: (bbox?.width ?? 0) * width,
        height: (bbox?.height ?? 0) * height,
      };
      const estimate = fitText(text, box.width, box.height)?.fontSize ?? 0;
      return {
        node,
        box,
        hardLines: text.split("\n").length,
        // Font sizes known to fit and known not to, around the estimate
        low: estimate * 0.5,
        high: Math.min(estimate * 1.6, box.height / lineHeight),
      };
    });
    for (const { node } of items) {
      node.style.width = "100%";
      node.style.transform = "";
      node.style.whiteSpace = "pre-line";
      node.style.lineHeight = String(lineHeight);
    }
    // Bisection, all blocks at once: one layout per step
    for (let step = 0; step < 8; step++) {
      for (const item of items) {
        item.node.style.fontSize = `${(item.low + item.high) / 2}px`;
      }
      for (const item of items) {
        const size = (item.low + item.high) / 2;
        const fits =
          item.node.offsetHeight <= item.box.height + 0.5 &&
          item.node.scrollWidth <= item.node.clientWidth + 1;
        if (fits) item.low = size;
        else item.high = size;
      }
    }
    for (const item of items) item.node.style.fontSize = `${item.low}px`;
    const lines = items.map((item) =>
      Math.max(
        1,
        Math.round(item.node.offsetHeight / (item.low * lineHeight || 1)),
      ),
    );
    // Natural width of the texts that do not wrap
    items.forEach((item, index) => {
      if (lines[index] === item.hardLines) {
        item.node.style.width = "max-content";
      }
    });
    const naturalWidths = items.map((item) => item.node.offsetWidth);
    items.forEach((item, index) => {
      const { node, box, low } = item;
      const count = lines[index] ?? 1;
      const toCqw = (px: number) => `${(px / width) * 100}cqw`;
      node.style.fontSize = toCqw(low);
      node.style.lineHeight = toCqw(box.height / count);
      const natural = naturalWidths[index] ?? 0;
      if (count === item.hardLines && natural > 0) {
        // Stretched to its box (slightly squeezed if it overflows)
        const scale = Math.min(Math.max(box.width / natural, 0.5), 4);
        node.style.whiteSpace = "pre";
        node.style.width = `${100 / scale}%`;
        node.style.transform = `scaleX(${scale})`;
        node.style.textAlign = "left";
      } else {
        node.style.width = "100%";
        node.style.textAlign = "justify";
      }
    });
  }

  $effect(() => {
    // Fit again when the blocks change (another page in the same image)
    void shown;
    fit();
  });

  onMount(() => {
    if (!root || typeof ResizeObserver === "undefined") return;
    // Called after layout and before paint, so a single resize (the image
    // loading, a rotation) is fitted before it shows. A fit takes a few
    // layouts: while the window is being resized, at most one every 150 ms,
    // the text scaling with the image in between.
    const observer = new ResizeObserver(() => {
      const width = root?.clientWidth ?? 0;
      const height = root?.clientHeight ?? 0;
      if (
        Math.abs(width - fittedSize.width) < 0.5 &&
        Math.abs(height - fittedSize.height) < 0.5
      ) {
        return;
      }
      clearTimeout(refitTimeout);
      if (performance.now() - fittedAt > 150) fit();
      else refitTimeout = setTimeout(fit, 150);
    });
    observer.observe(root);
    return () => {
      observer.disconnect();
      clearTimeout(refitTimeout);
    };
  });

  // Position in the text of the blocks of a boundary of the selection
  function textPoint(node: Node, offset: number): TextPoint | null {
    const layer = root;
    if (!layer || !layer.contains(node)) return null;
    const element = node instanceof Element ? node : node.parentElement;
    const block = element?.closest<HTMLElement>("[data-text-block]");
    if (block && layer.contains(block)) {
      const index = Number(block.dataset["textBlock"]);
      const length = shown[index]?.text.length ?? 0;
      const text = block.querySelector("[data-fit]");
      if (text?.contains(node)) {
        if (node.nodeType === Node.TEXT_NODE) return { block: index, offset };
        return { block: index, offset: offset === 0 ? 0 : length };
      }
      // Start of the block, or its separator after the text
      return {
        block: index,
        offset: node === block && offset === 0 ? 0 : length,
      };
    }
    // Between blocks: before the child `offset` of the layer, which can
    // also hold comments
    if (node === layer) {
      let child: Node | null = layer.childNodes[offset] ?? null;
      while (
        child &&
        !(child instanceof HTMLElement && child.dataset["textBlock"])
      ) {
        child = child.nextSibling;
      }
      if (child instanceof HTMLElement) {
        return { block: Number(child.dataset["textBlock"]), offset: 0 };
      }
      const last = shown.length - 1;
      return { block: last, offset: shown[last]?.text.length ?? 0 };
    }
    return null;
  }

  // Copies the selected text of the blocks in reading order, separated by
  // blank lines, as plain text: the text is transparent, its HTML would
  // paste invisible. A selection that leaves the layer is left to the
  // browser.
  function handleCopy(event: ClipboardEvent) {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    const start = textPoint(range.startContainer, range.startOffset);
    const end = textPoint(range.endContainer, range.endOffset);
    if (!start || !end || !event.clipboardData) return;
    const text = selectedText(
      shown.map((block) => block.text),
      start,
      end,
    );
    event.clipboardData.setData("text/plain", text);
    event.preventDefault();
  }

  // A right click on the text opens the menu of the image ("Enregistrer
  // l'image sous…"), unless it is on a selection to copy: the text lets
  // the click through until the menu opens.
  let passthrough = $state(false);

  // While text is being selected with a mouse, an element covers the gaps
  // between the blocks, placed right after the block where the selection
  // ends: over a gap, the end of the selection stays there instead of
  // jumping to the image (before the layer). The way PDF.js does it.
  function startSelecting(from: Element) {
    const layer = root;
    if (!layer) return;
    const gap = document.createElement("div");
    gap.className =
      "pointer-events-auto absolute inset-0 cursor-text select-none";
    from.after(gap);
    const follow = () => {
      const node = window.getSelection()?.focusNode;
      const element = node instanceof Element ? node : node?.parentElement;
      const block = element?.closest("[data-text-block]");
      if (
        block &&
        block.parentElement === layer &&
        block.nextSibling !== gap
      ) {
        block.after(gap);
      }
    };
    const stop = () => {
      gap.remove();
      document.removeEventListener("selectionchange", follow);
      window.removeEventListener("pointerup", stop, true);
      window.removeEventListener("pointercancel", stop, true);
    };
    document.addEventListener("selectionchange", follow);
    window.addEventListener("pointerup", stop, true);
    window.addEventListener("pointercancel", stop, true);
  }

  function handlePointerDown(event: PointerEvent) {
    if (event.button === 0 && event.pointerType !== "touch") {
      const block =
        event.target instanceof Element &&
        event.target.closest("[data-text-block]");
      if (block) startSelecting(block);
      return;
    }
    if (event.button !== 2 || event.pointerType !== "mouse") return;
    const selection = window.getSelection();
    if (
      selection &&
      !selection.isCollapsed &&
      selection.rangeCount &&
      root &&
      selection.getRangeAt(0).intersectsNode(root)
    ) {
      return;
    }
    passthrough = true;
    const restore = () => {
      clearTimeout(timeout);
      window.removeEventListener("contextmenu", onMenu, true);
      passthrough = false;
    };
    const onMenu = () => setTimeout(restore);
    const timeout = setTimeout(restore, 1500);
    window.addEventListener("contextmenu", onMenu, true);
  }
</script>

<!-- The blocks only catch the pointer on their text: around them, the
     image gets it (dragging the image, its context menu) -->
<div
  bind:this={root}
  data-text-layer
  {lang}
  aria-hidden={exposed ? undefined : "true"}
  class="pointer-events-none absolute inset-0 overflow-hidden font-sans leading-none font-normal text-transparent [container-type:inline-size] selection:bg-blue-500/40 dark:selection:bg-blue-400/45"
  oncopy={handleCopy}
  onpointerdown={handlePointerDown}
>
  {#each shown as block, index (index)}<p
      data-text-block={index}
      role={exposed && block.heading ? "heading" : undefined}
      aria-level={exposed && block.heading ? 3 : undefined}
      class="absolute z-[1] m-0 cursor-text select-text"
      class:pointer-events-auto={!passthrough}
      style:left="{block.bbox.x * 100}%"
      style:top="{block.bbox.y * 100}%"
      style:width="{block.bbox.width * 100}%"
      style:height="{block.bbox.height * 100}%"
    ><span
        data-fit
        class="block origin-top-left [overflow-wrap:anywhere]"
        >{block.text}</span
      >{#if index < shown.length - 1}<!-- With the line break that ends the
           block in the selected text (getSelection().toString()), a blank
           line between blocks, like in the copied text --><span
          class="absolute whitespace-pre">{"\n"}</span
        >{/if}</p>{/each}
</div>
