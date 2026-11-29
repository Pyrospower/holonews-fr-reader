<script lang="ts">
  import type { PageLayout } from "$lib/pageLayout";
  import { cn } from "$lib/utils";
  import BookOpenIcon from "@lucide/svelte/icons/book-open";
  import FileIcon from "@lucide/svelte/icons/file";
  import GalleryVerticalEndIcon from "@lucide/svelte/icons/gallery-vertical-end";

  let {
    layout,
    onchange,
  }: {
    // Layout shown, which can differ from the stored preference (double page
    // on a narrow screen)
    layout: PageLayout;
    onchange: (layout: PageLayout) => void;
  } = $props();

  // `short` is shown from `sm` up, `rest` completes it for screen readers.
  // The double page needs a wide screen: its option is only shown from `lg`
  // up (DOUBLE_PAGE_MIN_WIDTH in src/pageLayout.ts), in CSS so that it never
  // shifts the toolbar after hydration.
  const options = [
    {
      value: "single",
      short: "Page",
      rest: " par page",
      icon: FileIcon,
      class: "",
    },
    {
      value: "double",
      short: "Double",
      rest: " page",
      icon: BookOpenIcon,
      class: "hidden lg:inline-flex",
    },
    {
      value: "scroll",
      short: "Défilement",
      rest: " continu",
      icon: GalleryVerticalEndIcon,
      class: "",
    },
  ] as const;
</script>

<!-- Native radio buttons: arrow keys move between the options -->
<div role="radiogroup" aria-label="Disposition des pages" class="inline-flex">
  {#each options as option (option.value)}
    {@const checked = layout === option.value}
    <label
      title={option.short + option.rest}
      class={cn(
        "inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-none border px-2.5 text-sm font-medium whitespace-nowrap transition-all outline-none select-none not-first:-ml-px first:rounded-l-lg last:rounded-r-lg has-focus-visible:z-10 has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/50 [&_svg]:size-4 [&_svg]:shrink-0",
        checked
          ? "border-transparent bg-primary text-primary-foreground"
          : "border-border bg-background hover:bg-muted hover:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        option.class,
      )}
    >
      <input
        type="radio"
        name="page-layout"
        value={option.value}
        {checked}
        onchange={() => onchange(option.value)}
        class="sr-only"
      />
      <option.icon aria-hidden="true" />
      <span class="sr-only sm:not-sr-only">{option.short}</span><span
        class="sr-only">{option.rest}</span
      >
    </label>
  {/each}
</div>
