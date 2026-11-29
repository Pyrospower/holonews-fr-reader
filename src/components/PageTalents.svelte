<script lang="ts">
  import type { TalentLink } from "$lib/talentMentions";
  import { cn } from "$lib/utils";

  let {
    talents,
    heading,
    id,
    class: className,
  }: {
    talents: TalentLink[];
    heading: string;
    // Id of the heading, unique in the page
    id: string;
    class?: string;
  } = $props();
</script>

{#if talents.length > 0}
  <section
    aria-labelledby={id}
    class={cn(
      "flex flex-wrap items-center justify-center gap-x-3 gap-y-2 px-4",
      className,
    )}
  >
    <h2 {id} class="text-sm text-muted-foreground">{heading}</h2>
    <ul class="flex flex-wrap justify-center gap-2">
      {#each talents as talent (talent.slug)}
        <li>
          <a
            href={`/talents/${talent.slug}`}
            class="inline-flex h-7 items-center rounded-full border border-border bg-background px-3 text-sm font-medium transition-colors outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:border-input dark:bg-input/30 dark:hover:bg-input/50"
          >
            {talent.name}
          </a>
        </li>
      {/each}
    </ul>
  </section>
{/if}
