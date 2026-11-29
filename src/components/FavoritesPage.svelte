<script lang="ts">
  import * as AlertDialog from "$lib/components/ui/alert-dialog";
  import { Button } from "$lib/components/ui/button";
  import {
    countItems,
    createCollection,
    DEFAULT_COLLECTION_ID,
    deleteCollection,
    emptyFavorites,
    exportFavorites,
    exportFileName,
    findCollection,
    isAvailable,
    MAX_NAME_LENGTH,
    mergeFavorites,
    moveItem,
    newCollectionId,
    parseImport,
    removeItem,
    renameCollection,
    type Change,
    type FavoriteCollection,
    type FavoriteItem,
    type FavoritesData,
    type IssueSummary,
    type StoredStatus,
  } from "$lib/favorites";
  import {
    getFavoritesStorage,
    loadFavorites,
    onFavoritesChange,
    UNAVAILABLE_MESSAGE,
    updateFavorites,
  } from "$lib/favoritesStorage";
  import { PAGE_PARAM } from "$lib/reader";
  import ArrowDownIcon from "@lucide/svelte/icons/arrow-down";
  import ArrowUpIcon from "@lucide/svelte/icons/arrow-up";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import StarIcon from "@lucide/svelte/icons/star";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import UploadIcon from "@lucide/svelte/icons/upload";
  import XIcon from "@lucide/svelte/icons/x";
  import { onMount, tick } from "svelte";

  // Issues of the site, listed at build time
  let { issues }: { issues: IssueSummary[] } = $props();

  const issuesById = $derived(new Map(issues.map((issue) => [issue.id, issue])));
  const catalog = $derived(
    Object.fromEntries(issues.map((issue) => [issue.id, issue.pageCount])),
  );

  let storage: ReturnType<typeof getFavoritesStorage> = null;
  let data = $state.raw<FavoritesData>(emptyFavorites());
  // The stored favorites are only read once mounted: the prerendered page
  // shows a loading message instead of an empty list
  let mounted = $state(false);
  let available = $state(true);
  let loadStatus = $state<StoredStatus>("empty");
  let announcement = $state("");
  // Refused change or failed write
  let error = $state("");

  let newName = $state("");
  let newNameError = $state("");
  let renamingId = $state<string | null>(null);
  let renameValue = $state("");
  let renameError = $state("");
  let deleting = $state<FavoriteCollection | null>(null);
  // Collection deleted by the confirmation, to move the focus after it
  let deletedId: string | null = null;

  let fileInput = $state<HTMLInputElement | null>(null);
  let importError = $state("");
  let pendingImport = $state<{
    fileName: string;
    data: FavoritesData;
    droppedItems: number;
  } | null>(null);

  const total = $derived(countItems(data));
  const renaming = $derived(
    renamingId === null ? undefined : findCollection(data, renamingId),
  );

  const plural = (count: number, word: string) =>
    `${count} ${word}${count > 1 ? "s" : ""}`;

  function itemLabel(item: FavoriteItem) {
    const title = issuesById.get(item.issueId)?.title ?? "Numéro introuvable";
    return item.page === null ? title : `${title}, page ${item.page}`;
  }

  function readerHref(item: FavoriteItem) {
    const href = `/issues/${encodeURIComponent(item.issueId)}`;
    return item.page === null
      ? href
      : `${href}?${new URLSearchParams({ [PAGE_PARAM]: String(item.page) })}`;
  }

  const itemDomId = (collectionId: string, item: FavoriteItem) =>
    `item-${collectionId}-${item.issueId}-${item.page ?? "all"}`.replace(
      /[^\w-]/g,
      "_",
    );

  async function announce(message: string) {
    announcement = "";
    await tick();
    announcement = message;
  }

  function apply(change: (data: FavoritesData) => Change, message: string) {
    const result = updateFavorites(storage, change);
    data = result.data;
    if (result.ok) {
      error = "";
      void announce(message);
      return true;
    }
    error = result.error;
    return false;
  }

  function focusSoon(selector: string) {
    void tick().then(() =>
      document.querySelector<HTMLElement>(selector)?.focus(),
    );
  }

  function create(event: SubmitEvent) {
    event.preventDefault();
    const id = newCollectionId(
      data,
      `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    );
    const result = createCollection(data, newName, id);
    if (!result.ok) {
      newNameError = result.error;
      return;
    }
    const name = findCollection(result.data, id)?.name ?? newName;
    const saved = apply(
      (current) => createCollection(current, newName, id),
      `Collection « ${name} » créée`,
    );
    if (saved) {
      newName = "";
      newNameError = "";
    }
  }

  function startRename(collection: FavoriteCollection) {
    renamingId = collection.id;
    renameValue = collection.name;
    renameError = "";
    focusSoon(`#rename-${collection.id}`);
  }

  function stopRename() {
    const id = renamingId;
    renamingId = null;
    renameError = "";
    if (id) focusSoon(`[data-rename="${id}"]`);
  }

  function rename(event: SubmitEvent) {
    event.preventDefault();
    const id = renamingId;
    if (!id) return;
    const result = renameCollection(data, id, renameValue);
    if (!result.ok) {
      renameError = result.error;
      return;
    }
    const name = findCollection(result.data, id)?.name ?? renameValue;
    const saved = apply(
      (current) => renameCollection(current, id, renameValue),
      `Collection renommée en « ${name} »`,
    );
    if (saved) {
      stopRename();
    }
  }

  function confirmDelete() {
    const collection = deleting;
    if (!collection) return;
    if (
      apply(
        (current) => deleteCollection(current, collection.id),
        `Collection « ${collection.name} » supprimée`,
      )
    ) {
      deletedId = collection.id;
    }
    deleting = null;
  }

  function move(collection: FavoriteCollection, index: number, offset: -1 | 1) {
    const item = collection.items[index];
    if (!item) return;
    const to = index + offset;
    if (to < 0 || to >= collection.items.length) return;
    const saved = apply(
      (current) => moveItem(current, collection.id, index, to),
      `« ${itemLabel(item)} » déplacé en position ${to + 1} sur ${collection.items.length}`,
    );
    if (!saved) return;
    // Keeps the focus on the moved item, on the other button when this one
    // gets disabled at the top or bottom of the list
    void tick().then(() => {
      const row = document.getElementById(itemDomId(collection.id, item));
      const same = row?.querySelector<HTMLButtonElement>(
        `[data-move="${offset}"]`,
      );
      const other = row?.querySelector<HTMLButtonElement>(
        `[data-move="${-offset}"]`,
      );
      (same && !same.disabled ? same : other)?.focus();
    });
  }

  function remove(collection: FavoriteCollection, index: number) {
    const item = collection.items[index];
    if (!item) return;
    const saved = apply(
      (current) => removeItem(current, collection.id, item),
      `« ${itemLabel(item)} » retiré de « ${collection.name} »`,
    );
    if (!saved) return;
    // The focus goes to the next item, the previous one, or the collection
    const next = collection.items[index + 1] ?? collection.items[index - 1];
    focusSoon(
      next
        ? `#${itemDomId(collection.id, next)} [data-remove]`
        : `#collection-${collection.id}-title`,
    );
  }

  function exportFile() {
    const now = new Date();
    const blob = new Blob([exportFavorites(data, now)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = exportFileName(now);
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    void announce("Fichier d'export téléchargé");
  }

  async function readImport(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    // Allows choosing the same file again
    input.value = "";
    if (!file) return;
    importError = "";
    let text: string;
    try {
      text = await file.text();
    } catch {
      importError = "Ce fichier n'a pas pu être lu.";
      return;
    }
    const result = parseImport(text, catalog);
    if (!result.ok) {
      importError = `Import impossible : ${result.error} Vos favoris n'ont pas été modifiés.`;
      return;
    }
    pendingImport = {
      fileName: file.name,
      data: result.data,
      droppedItems: result.droppedItems,
    };
  }

  function confirmImport(mode: "merge" | "replace") {
    const pending = pendingImport;
    pendingImport = null;
    if (!pending) return;
    const imported = pending.data;
    let dropped = pending.droppedItems;
    apply(
      (current) => {
        if (mode === "replace") return { ok: true, data: imported };
        const merged = mergeFavorites(current, imported);
        dropped += merged.droppedItems;
        return { ok: true, data: merged.data };
      },
      dropped
        ? `Import terminé, éléments ignorés : ${dropped}`
        : "Import terminé",
    );
  }

  onMount(() => {
    storage = getFavoritesStorage();
    available = storage !== null;
    const loaded = loadFavorites(storage);
    data = loaded.data;
    loadStatus = loaded.status;
    mounted = true;
    return onFavoritesChange(storage, (changed) => {
      data = changed.data;
      // Deleted in another tab while being renamed
      if (renamingId && !findCollection(changed.data, renamingId)) {
        renamingId = null;
      }
    });
  });
</script>

<span class="sr-only" aria-live="polite">{announcement}</span>

{#if !mounted}
  <p class="text-muted-foreground">
    Chargement de vos favoris…
  </p>
{:else}
  {#if !available}
    <p
      role="alert"
      class="mb-6 flex gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive dark:text-red-300"
    >
      <TriangleAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{UNAVAILABLE_MESSAGE}</span>
    </p>
  {:else if loadStatus === "invalid"}
    <p class="mb-6 flex gap-2 rounded-xl border p-3 text-sm text-muted-foreground">
      <TriangleAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        Les favoris enregistrés dans ce navigateur étaient illisibles : la liste
        repart de zéro. Une copie des données illisibles est conservée dans le
        navigateur.
      </span>
    </p>
  {:else if loadStatus === "repaired"}
    <p class="mb-6 flex gap-2 rounded-xl border p-3 text-sm text-muted-foreground">
      <TriangleAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        Certains favoris enregistrés étaient invalides et ont été ignorés.
      </span>
    </p>
  {/if}

  {#if error}
    <p
      role="alert"
      class="mb-6 flex gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive dark:text-red-300"
    >
      <TriangleAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span class="flex-1">{error}</span>
      <Button
        variant="ghost"
        size="icon-xs"
        onclick={() => (error = "")}
        title="Fermer"
      >
        <XIcon aria-hidden="true" />
        <span class="sr-only">Fermer le message</span>
      </Button>
    </p>
  {/if}

  {#if available}
    <div class="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <form onsubmit={create} class="min-w-0 sm:max-w-sm sm:flex-1">
        <label for="new-collection" class="mb-1 block text-sm font-medium">
          Nouvelle collection
        </label>
        <div class="flex gap-2">
          <input
            id="new-collection"
            type="text"
            bind:value={newName}
            oninput={() => (newNameError = "")}
            maxlength={MAX_NAME_LENGTH}
            placeholder="Nom de la collection"
            autocomplete="off"
            aria-invalid={newNameError ? true : undefined}
            aria-describedby={newNameError ? "new-collection-error" : undefined}
            class="h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm dark:bg-input/30"
          />
          <Button type="submit">
            <PlusIcon aria-hidden="true" />
            Créer
          </Button>
        </div>
        {#if newNameError}
          <p id="new-collection-error" class="mt-1 text-sm text-destructive dark:text-red-300">
            {newNameError}
          </p>
        {/if}
      </form>
      <div class="flex flex-wrap gap-2 sm:pt-6">
        <Button variant="outline" onclick={exportFile}>
          <DownloadIcon aria-hidden="true" />
          Exporter
        </Button>
        <Button variant="outline" onclick={() => fileInput?.click()}>
          <UploadIcon aria-hidden="true" />
          Importer
        </Button>
        <input
          bind:this={fileInput}
          type="file"
          accept="application/json,.json"
          onchange={readImport}
          class="hidden"
          tabindex="-1"
          aria-hidden="true"
        />
      </div>
    </div>

    {#if importError}
      <p
        role="alert"
        class="mb-6 flex gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive dark:text-red-300"
      >
        <TriangleAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span class="flex-1">{importError}</span>
        <Button
          variant="ghost"
          size="icon-xs"
          onclick={() => (importError = "")}
          title="Fermer"
        >
          <XIcon aria-hidden="true" />
          <span class="sr-only">Fermer le message</span>
        </Button>
      </p>
    {/if}
  {/if}

  {#if total === 0}
    <div class="mb-8 rounded-xl border border-dashed p-6 text-center">
      <StarIcon class="mx-auto mb-3 size-8 text-muted-foreground" aria-hidden="true" />
      <p class="mb-2 font-medium">Vous n'avez pas encore de favoris.</p>
      <p class="mx-auto max-w-prose text-sm text-muted-foreground">
        Dans le lecteur, sous la page, le bouton
        <span class="font-medium text-foreground">Favori</span> ajoute la page en
        cours à vos favoris. La flèche à côté permet d'ajouter le numéro entier
        ou de choisir une autre collection.
      </p>
      <a
        href="/"
        class="mt-4 inline-block text-sm underline underline-offset-4 hover:text-muted-foreground"
      >
        Parcourir les numéros
      </a>
    </div>
  {/if}

  {#each data.collections as collection (collection.id)}
    {@const titleId = `collection-${collection.id}-title`}
    <section
      aria-labelledby={titleId}
      class="mb-6 overflow-hidden rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10"
    >
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-muted/50 px-4 py-3">
        {#if renaming?.id === collection.id}
          <form onsubmit={rename} class="w-full">
            <label for={`rename-${collection.id}`} class="sr-only">
              Nouveau nom de la collection « {collection.name} »
            </label>
            <div class="flex flex-wrap gap-2">
              <input
                id={`rename-${collection.id}`}
                type="text"
                bind:value={renameValue}
                oninput={() => (renameError = "")}
                onkeydown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    stopRename();
                  }
                }}
                maxlength={MAX_NAME_LENGTH}
                autocomplete="off"
                aria-invalid={renameError ? true : undefined}
                aria-describedby={renameError
                  ? `rename-${collection.id}-error`
                  : undefined}
                class="h-8 min-w-0 flex-1 basis-48 rounded-lg border border-input bg-background px-2.5 py-1 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm dark:bg-input/30"
              />
              <div class="flex gap-2">
                <Button type="submit">Enregistrer</Button>
                <Button variant="outline" onclick={stopRename}>Annuler</Button>
              </div>
            </div>
            {#if renameError}
              <p id={`rename-${collection.id}-error`} class="mt-1 text-sm text-destructive dark:text-red-300">
                {renameError}
              </p>
            {/if}
          </form>
        {:else}
          <h2
            id={titleId}
            tabindex="-1"
            class="min-w-0 text-lg font-semibold break-words outline-none"
          >
            {collection.name}
            <span class="text-sm font-normal text-muted-foreground">
              ({plural(collection.items.length, "élément")})
            </span>
          </h2>
          {#if available && collection.id !== DEFAULT_COLLECTION_ID}
            <div class="flex gap-1">
              <Button
                variant="ghost"
                size="sm"
                data-rename={collection.id}
                onclick={() => startRename(collection)}
              >
                <PencilIcon aria-hidden="true" />
                Renommer
                <span class="sr-only">la collection « {collection.name} »</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onclick={() => (deleting = collection)}
                class="text-destructive hover:text-destructive dark:text-red-300"
              >
                <Trash2Icon aria-hidden="true" />
                Supprimer
                <span class="sr-only">la collection « {collection.name} »</span>
              </Button>
            </div>
          {/if}
        {/if}
      </div>

      {#if collection.items.length === 0}
        <p class="px-4 py-4 text-sm text-muted-foreground">
          Cette collection est vide.
        </p>
      {:else}
        <ol class="divide-y">
          {#each collection.items as item, index (`${item.issueId}/${item.page}`)}
            {@const issue = issuesById.get(item.issueId)}
            {@const label = itemLabel(item)}
            <li
              id={itemDomId(collection.id, item)}
              class="flex items-center gap-3 px-4 py-3"
            >
              {#if issue && isAvailable(item, catalog)}
                <img
                  src={issue.cover}
                  alt=""
                  width="48"
                  height="64"
                  loading="lazy"
                  decoding="async"
                  class="h-16 w-12 shrink-0 rounded object-cover ring-1 ring-foreground/10"
                />
                <div class="min-w-0 flex-1">
                  <a
                    href={readerHref(item)}
                    class="font-medium break-words underline-offset-4 hover:underline"
                  >
                    {issue.title}
                  </a>
                  <p class="text-sm text-muted-foreground">
                    {item.page === null
                      ? `Numéro entier · ${plural(issue.pageCount, "page")}`
                      : `Page ${item.page} sur ${issue.pageCount}`}
                    <span aria-hidden="true">·</span>
                    <time datetime={issue.date}>{issue.dateLabel}</time>
                  </p>
                </div>
              {:else}
                <div
                  class="grid h-16 w-12 shrink-0 place-items-center rounded bg-muted text-muted-foreground"
                  aria-hidden="true"
                >
                  <TriangleAlertIcon class="size-4" />
                </div>
                <div class="min-w-0 flex-1">
                  <p class="font-medium">
                    {issue ? `Page ${item.page} introuvable` : "Numéro introuvable"}
                  </p>
                  <p class="text-sm wrap-anywhere text-muted-foreground">
                    {issue?.title ?? item.issueId} n'est plus disponible sur le site.
                  </p>
                </div>
              {/if}
              {#if available}
                <div class="flex shrink-0 flex-col gap-1 min-[420px]:flex-row">
                  <div class="flex gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      data-move="-1"
                      disabled={index === 0}
                      onclick={() => move(collection, index, -1)}
                      title="Monter"
                    >
                      <ArrowUpIcon aria-hidden="true" />
                      <span class="sr-only">Monter « {label} »</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      data-move="1"
                      disabled={index === collection.items.length - 1}
                      onclick={() => move(collection, index, 1)}
                      title="Descendre"
                    >
                      <ArrowDownIcon aria-hidden="true" />
                      <span class="sr-only">Descendre « {label} »</span>
                    </Button>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    data-remove
                    onclick={() => remove(collection, index)}
                    title="Retirer"
                    class="self-end"
                  >
                    <XIcon aria-hidden="true" />
                    <span class="sr-only">Retirer « {label} » de « {collection.name} »</span>
                  </Button>
                </div>
              {/if}
            </li>
          {/each}
        </ol>
      {/if}
    </section>
  {/each}

  <p class="text-sm text-muted-foreground">
    Vos favoris sont enregistrés uniquement dans ce navigateur. Exportez-les
    pour les sauvegarder ou les retrouver sur un autre appareil.
  </p>
{/if}

<AlertDialog.Root
  open={deleting !== null}
  onOpenChange={(value) => {
    if (!value) deleting = null;
  }}
>
  <AlertDialog.Content
    onCloseAutoFocus={(event) => {
      // The collection and its buttons are gone: go to the default one
      if (deletedId) {
        event.preventDefault();
        deletedId = null;
        document
          .getElementById(`collection-${DEFAULT_COLLECTION_ID}-title`)
          ?.focus();
      }
    }}
  >
    <AlertDialog.Header>
      <AlertDialog.Title>
        Supprimer la collection « {deleting?.name} » ?
      </AlertDialog.Title>
      <AlertDialog.Description>
        {#if deleting?.items.length}
          La collection et ses {plural(deleting.items.length, "élément")}
          seront supprimés. Cette action est définitive.
        {:else}
          Cette action est définitive.
        {/if}
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Annuler</AlertDialog.Cancel>
      <AlertDialog.Action variant="destructive" onclick={confirmDelete}>
        Supprimer
      </AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root
  open={pendingImport !== null}
  onOpenChange={(value) => {
    if (!value) pendingImport = null;
  }}
>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Importer des favoris</AlertDialog.Title>
      <AlertDialog.Description>
        {#if pendingImport}
          Le fichier « {pendingImport.fileName} » contient
          {plural(pendingImport.data.collections.length, "collection")} et
          {plural(countItems(pendingImport.data), "élément")}.
          {#if pendingImport.droppedItems}
            Éléments ignorés (invalides ou introuvables sur le site) :
            {pendingImport.droppedItems}.
          {/if}
        {/if}
      </AlertDialog.Description>
    </AlertDialog.Header>
    <ul class="list-disc space-y-1 pl-5 text-muted-foreground">
      <li>
        <span class="font-medium text-foreground">Fusionner</span> ajoute ce qui
        manque à vos collections actuelles.
      </li>
      <li>
        <span class="font-medium text-foreground">Remplacer</span> efface vos
        collections actuelles et les remplace par celles du fichier.
      </li>
    </ul>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Annuler</AlertDialog.Cancel>
      <AlertDialog.Action
        variant="destructive"
        onclick={() => confirmImport("replace")}
      >
        Remplacer
      </AlertDialog.Action>
      <AlertDialog.Action onclick={() => confirmImport("merge")}>
        Fusionner
      </AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
