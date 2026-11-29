<script lang="ts">
  import { Button } from "$lib/components/ui/button";
  import {
    addItem,
    createCollection,
    DEFAULT_COLLECTION_ID,
    emptyFavorites,
    hasItem,
    MAX_NAME_LENGTH,
    newCollectionId,
    removeItem,
    validateName,
    type Change,
    type FavoritesData,
    type FavoriteTarget,
  } from "$lib/favorites";
  import {
    getFavoritesStorage,
    loadFavorites,
    onFavoritesChange,
    UNAVAILABLE_MESSAGE,
    updateFavorites,
  } from "$lib/favoritesStorage";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import StarIcon from "@lucide/svelte/icons/star";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { onMount, tick } from "svelte";

  // Adds the current page, or the whole issue, to the favorites and to the
  // personal collections. Placed next to the share button of the reader.
  let { issueId, page }: { issueId: string; page: number } = $props();

  let storage: ReturnType<typeof getFavoritesStorage> = null;
  let data = $state.raw<FavoritesData>(emptyFavorites());
  // Known once mounted. Until then, the buttons do nothing.
  let mounted = $state(false);
  let available = $state(true);
  // Native popover, like the shortcuts help of the reader: no library to
  // load in the reader for a small menu
  let menu = $state<HTMLElement | null>(null);
  let menuToggle = $state<HTMLButtonElement | null>(null);
  // What the popover adds: the current page or the whole issue
  let scope = $state<"page" | "issue">("page");
  let newName = $state("");
  let nameError = $state("");
  // Failed write or unavailable storage, shown in the popover
  let error = $state("");
  let announcement = $state("");

  const pageTarget: FavoriteTarget = $derived({ issueId, page });
  const target: FavoriteTarget = $derived(
    scope === "page" ? pageTarget : { issueId, page: null },
  );
  const pageInFavorites = $derived(
    hasItem(data, DEFAULT_COLLECTION_ID, pageTarget),
  );
  const scopes = $derived([
    { value: "page", label: `Cette page (${page})` },
    { value: "issue", label: "Tout le numéro" },
  ] as const);
  const targetLabel = $derived(
    target.page === null ? "Numéro" : `Page ${target.page}`,
  );

  async function announce(message: string) {
    // Cleared first, so that the same message is announced again
    announcement = "";
    await tick();
    announcement = message;
  }

  // Applies `change` to the stored favorites. Returns whether it was saved.
  function apply(change: (data: FavoritesData) => Change, message: string) {
    const result = updateFavorites(storage, change);
    data = result.data;
    if (result.ok) {
      error = "";
      void announce(message);
      return true;
    }
    // Shown in the popover, as an alert
    error = result.error;
    return false;
  }

  function setInCollection(
    collectionId: string,
    name: string,
    item: FavoriteTarget,
    add: boolean,
  ) {
    const label = item.page === null ? "Numéro" : `Page ${item.page}`;
    return apply(
      (current) =>
        add
          ? addItem(current, collectionId, item, Date.now())
          : removeItem(current, collectionId, item),
      add
        ? `${label} ajouté${item.page === null ? "" : "e"} à « ${name} »`
        : `${label} retiré${item.page === null ? "" : "e"} de « ${name} »`,
    );
  }

  function toggleFavorite() {
    if (!mounted) return;
    if (!available) {
      error = UNAVAILABLE_MESSAGE;
      openMenu();
      return;
    }
    const saved = setInCollection(
      DEFAULT_COLLECTION_ID,
      "Favoris",
      pageTarget,
      !pageInFavorites,
    );
    // Shows why it failed
    if (!saved) openMenu();
  }

  function create(event: SubmitEvent) {
    event.preventDefault();
    const valid = validateName(data, newName);
    if (!valid.ok) {
      nameError = valid.error;
      return;
    }
    const id = newCollectionId(
      data,
      `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    );
    const item = target;
    const saved = apply(
      (current) => {
        const created = createCollection(current, valid.name, id);
        return created.ok
          ? addItem(created.data, id, item, Date.now())
          : created;
      },
      `Collection « ${valid.name} » créée, ${
        item.page === null ? "numéro ajouté" : `page ${item.page} ajoutée`
      }`,
    );
    if (saved) {
      newName = "";
      nameError = "";
    }
  }

  // Keys typed in the popover stay there, rather than turning the page of
  // the reader behind it. Escape and Tab are left to the popover.
  function keepKeys(event: KeyboardEvent) {
    if (event.key !== "Escape" && event.key !== "Tab") event.stopPropagation();
  }

  function openMenu() {
    if (menu && !menu.matches(":popover-open")) menu.showPopover();
  }

  // Places the menu under the toggle, aligned on its right edge and kept in
  // the viewport, or above it when there is no room below
  function placeMenu() {
    if (!menu || !menuToggle) return;
    const margin = 16;
    const gap = 4;
    const anchor = menuToggle.getBoundingClientRect();
    // Before opening, the menu has no size yet: its width is known from its
    // classes, and the next call (once open) checks the room below
    const open = menu.matches(":popover-open");
    const box = {
      width: open
        ? menu.offsetWidth
        : Math.min(320, document.documentElement.clientWidth - 32),
      height: open ? menu.offsetHeight : 0,
    };
    const left = Math.min(
      Math.max(anchor.right - box.width, margin),
      window.innerWidth - margin - box.width,
    );
    let top = anchor.bottom + gap;
    if (
      top + box.height > window.innerHeight - margin &&
      anchor.top - gap - box.height >= margin
    ) {
      top = anchor.top - gap - box.height;
    }
    menu.style.left = `${Math.max(left, margin)}px`;
    menu.style.top = `${top}px`;
  }

  function handleToggle(event: ToggleEvent) {
    if (event.newState === "open") {
      placeMenu();
      window.addEventListener("scroll", placeMenu, { passive: true });
      window.addEventListener("resize", placeMenu);
      // Moves the focus into the menu, on its first field
      menu
        ?.querySelector<HTMLElement>("input:checked, input, button, a")
        ?.focus();
      return;
    }
    removeListeners();
    // Opened from the star button, or closed while the focus was inside:
    // back to the toggle rather than to the start of the page
    const active = document.activeElement;
    if (!active || active === document.body || menu?.contains(active)) {
      menuToggle?.focus();
    }
  }

  function removeListeners() {
    window.removeEventListener("scroll", placeMenu);
    window.removeEventListener("resize", placeMenu);
  }

  onMount(() => {
    storage = getFavoritesStorage();
    available = storage !== null;
    data = loadFavorites(storage).data;
    mounted = true;
    const stopListening = onFavoritesChange(
      storage,
      (loaded) => (data = loaded.data),
    );
    return () => {
      stopListening();
      removeListeners();
    };
  });
</script>

<div role="group" aria-label="Favoris" class="inline-flex">
  <Button
    variant="outline"
    size="sm"
    onclick={toggleFavorite}
    aria-pressed={pageInFavorites}
    title={pageInFavorites
      ? "Retirer cette page des favoris"
      : "Ajouter cette page aux favoris"}
    class="rounded-r-none"
  >
    <StarIcon
      aria-hidden="true"
      class={pageInFavorites ? "fill-yellow-400 text-yellow-500" : ""}
    />
    <span class="sr-only sm:not-sr-only">Favori</span>
    <span class="sr-only">: page {page}</span>
  </Button>
  <Button
    bind:ref={menuToggle}
    variant="outline"
    size="icon-sm"
    popovertarget="favorite-menu"
    title="Ajouter à une collection"
    class="-ml-px rounded-l-none"
  >
    <ChevronDownIcon aria-hidden="true" />
    <span class="sr-only">Ajouter la page ou le numéro à une collection</span>
  </Button>
  <div
    id="favorite-menu"
    popover
    bind:this={menu}
    onbeforetoggle={(event) => {
      if (event.newState === "open") placeMenu();
    }}
    ontoggle={handleToggle}
    onkeydown={keepKeys}
    role="dialog"
    tabindex="-1"
    aria-labelledby="favorite-popover-title"
    class="fixed inset-auto m-0 w-80 max-w-[calc(100vw-2rem)] rounded-xl border bg-popover p-4 text-sm text-popover-foreground shadow-lg"
  >
    <h2 id="favorite-popover-title" class="mb-3 font-semibold">
      Enregistrer dans une collection
    </h2>
    {#if error}
      <p
        role="alert"
        class="mb-3 flex gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-2 text-destructive dark:text-red-300"
      >
        <TriangleAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{error}</span>
      </p>
    {/if}
    {#if available}
      <fieldset class="mb-3">
        <legend class="sr-only">Élément à enregistrer</legend>
        <div class="inline-flex w-full">
          {#each scopes as option (option.value)}
            <label
              class="flex h-7 flex-1 cursor-pointer items-center justify-center rounded-none border border-border px-2 text-[0.8rem] font-medium whitespace-nowrap not-first:-ml-px first:rounded-l-lg last:rounded-r-lg has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-3 has-focus-visible:ring-ring/50 dark:border-input"
            >
              <input
                type="radio"
                name="favorite-scope"
                value={option.value}
                bind:group={scope}
                class="sr-only"
              />
              {option.label}
            </label>
          {/each}
        </div>
      </fieldset>
      <fieldset class="mb-3">
        <legend class="mb-1 text-xs font-medium text-muted-foreground">
          {targetLabel} dans :
        </legend>
        <ul class="max-h-48 overflow-y-auto">
          {#each data.collections as collection (collection.id)}
            {@const checked = hasItem(data, collection.id, target)}
            <li>
              <label
                class="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 hover:bg-muted"
              >
                <input
                  type="checkbox"
                  {checked}
                  onchange={(e) => {
                    const saved = setInCollection(
                      collection.id,
                      collection.name,
                      target,
                      e.currentTarget.checked,
                    );
                    if (!saved) e.currentTarget.checked = checked;
                  }}
                  class="size-4 shrink-0 accent-primary"
                />
                <span class="min-w-0 break-words">{collection.name}</span>
              </label>
            </li>
          {/each}
        </ul>
      </fieldset>
      <form onsubmit={create} class="mb-3">
        <label
          for="favorite-new-collection"
          class="mb-1 block text-xs font-medium text-muted-foreground"
        >
          Nouvelle collection
        </label>
        <div class="flex gap-2">
          <input
            id="favorite-new-collection"
            type="text"
            bind:value={newName}
            oninput={() => (nameError = "")}
            maxlength={MAX_NAME_LENGTH}
            placeholder="Nom de la collection"
            autocomplete="off"
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? "favorite-name-error" : undefined}
            class="h-7 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm dark:bg-input/30"
          />
          <Button type="submit" size="sm">Créer</Button>
        </div>
        {#if nameError}
          <p
            id="favorite-name-error"
            class="mt-1 text-xs text-destructive dark:text-red-300"
          >
            {nameError}
          </p>
        {/if}
      </form>
    {/if}
    <a
      href="/favoris"
      class="text-sm underline underline-offset-4 hover:text-muted-foreground"
    >
      Voir mes favoris
    </a>
  </div>
</div>
<span class="sr-only" aria-live="polite">{announcement}</span>
