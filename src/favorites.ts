// Favorites and personal collections: pure helpers, kept out of the
// components so they can be unit tested. The storage is handled by
// src/favoritesStorage.ts.
//
// Stored as one JSON object under FAVORITES_KEY:
// { "version": 1, "collections": [{ "id", "name", "items": [...] }] }
// The first collection is always the built-in "Favoris". An item is a whole
// issue (page null) or a page of an issue.

export const FAVORITES_KEY = "holonews-reader:favorites";
export const FAVORITES_VERSION = 1;
// Identifies an exported file
export const EXPORT_FORMAT = "holonews-fr-reader/favorites";

export const DEFAULT_COLLECTION_ID = "favoris";
export const DEFAULT_COLLECTION_NAME = "Favoris";

// Bounds that keep the stored data small and the page usable
export const MAX_NAME_LENGTH = 60;
export const MAX_COLLECTIONS = 50;
export const MAX_ITEMS_PER_COLLECTION = 500;
export const MAX_IMPORT_SIZE = 1_000_000;

const MAX_ISSUE_ID_LENGTH = 200;
const COLLECTION_ID_PATTERN = /^[\w-]{1,64}$/;

export interface FavoriteTarget {
  issueId: string;
  // 1-based page number, null for the whole issue
  page: number | null;
}

export interface FavoriteItem extends FavoriteTarget {
  // Milliseconds since the epoch, 0 when unknown
  addedAt: number;
}

export interface FavoriteCollection {
  id: string;
  name: string;
  items: FavoriteItem[];
}

export interface FavoritesData {
  version: typeof FAVORITES_VERSION;
  collections: FavoriteCollection[];
}

// Page count of each known issue, keyed by issue id
export type IssueCatalog = Readonly<Record<string, number>>;

// What the /favoris page shows of an issue, provided at build time
export interface IssueSummary {
  id: string;
  title: string;
  // ISO date and its French label
  date: string;
  dateLabel: string;
  // Small image of the cover
  cover: string;
  pageCount: number;
}

// Result of an operation: the new data, or why it was refused (in French,
// shown as is in the interface)
export type Change =
  { ok: true; data: FavoritesData } | { ok: false; error: string };

export function emptyFavorites(): FavoritesData {
  return {
    version: FAVORITES_VERSION,
    collections: [
      { id: DEFAULT_COLLECTION_ID, name: DEFAULT_COLLECTION_NAME, items: [] },
    ],
  };
}

export function sameTarget(a: FavoriteTarget, b: FavoriteTarget) {
  return a.issueId === b.issueId && a.page === b.page;
}

const targetKey = (target: FavoriteTarget) =>
  `${target.issueId}\u0000${target.page ?? ""}`;

// Trims and collapses the whitespace of a collection name, cut to the
// maximum length
export function normalizeName(name: string) {
  return Array.from(name.replace(/\s+/g, " ").trim())
    .slice(0, MAX_NAME_LENGTH)
    .join("")
    .trim();
}

// Two names that only differ by case or accents are the same name
export function nameKey(name: string) {
  return normalizeName(name)
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("fr");
}

// The name to save for a new or renamed collection, or why it is refused.
// `exceptId` is the collection being renamed.
export function validateName(
  data: FavoritesData,
  name: string,
  exceptId?: string,
): { ok: true; name: string } | { ok: false; error: string } {
  const trimmed = name.replace(/\s+/g, " ").trim();
  if (!trimmed) return { ok: false, error: "Donnez un nom à la collection." };
  if (Array.from(trimmed).length > MAX_NAME_LENGTH) {
    return {
      ok: false,
      error: `Le nom ne doit pas dépasser ${MAX_NAME_LENGTH} caractères.`,
    };
  }
  const key = nameKey(trimmed);
  if (
    data.collections.some(
      (collection) =>
        collection.id !== exceptId && nameKey(collection.name) === key,
    )
  ) {
    return { ok: false, error: "Une collection porte déjà ce nom." };
  }
  return { ok: true, name: trimmed };
}

// A collection id not used in `data`, built from `seed` (any string, made
// unique by the caller, for instance from the time and a random number)
export function newCollectionId(data: FavoritesData, seed: string) {
  const base = `c-${seed.replace(/[^\w-]/g, "").slice(0, 40) || "x"}`;
  const taken = new Set(data.collections.map((collection) => collection.id));
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

export function findCollection(data: FavoritesData, id: string) {
  return data.collections.find((collection) => collection.id === id);
}

export function hasItem(
  data: FavoritesData,
  collectionId: string,
  target: FavoriteTarget,
) {
  return (
    findCollection(data, collectionId)?.items.some((item) =>
      sameTarget(item, target),
    ) ?? false
  );
}

// Ids of the issues with at least one item (whole issue or page) in any
// collection
export function favoriteIssueIds(data: FavoritesData) {
  return new Set(
    data.collections.flatMap((collection) =>
      collection.items.map((item) => item.issueId),
    ),
  );
}

export function countItems(data: FavoritesData) {
  return data.collections.reduce(
    (total, collection) => total + collection.items.length,
    0,
  );
}

function updateCollection(
  data: FavoritesData,
  collectionId: string,
  update: (collection: FavoriteCollection) => FavoriteCollection | string,
): Change {
  const index = data.collections.findIndex(
    (collection) => collection.id === collectionId,
  );
  const collection = data.collections[index];
  if (!collection) {
    return { ok: false, error: "Cette collection n'existe plus." };
  }
  const updated = update(collection);
  if (typeof updated === "string") return { ok: false, error: updated };
  const collections = data.collections.slice();
  collections[index] = updated;
  return { ok: true, data: { ...data, collections } };
}

// Adds `target` at the end of the collection, unchanged if already there
export function addItem(
  data: FavoritesData,
  collectionId: string,
  target: FavoriteTarget,
  now: number,
): Change {
  return updateCollection(data, collectionId, (collection) => {
    if (collection.items.some((item) => sameTarget(item, target))) {
      return collection;
    }
    if (collection.items.length >= MAX_ITEMS_PER_COLLECTION) {
      return `Cette collection est pleine (${MAX_ITEMS_PER_COLLECTION} éléments au plus).`;
    }
    return {
      ...collection,
      items: [
        ...collection.items,
        { issueId: target.issueId, page: target.page, addedAt: now },
      ],
    };
  });
}

export function removeItem(
  data: FavoritesData,
  collectionId: string,
  target: FavoriteTarget,
): Change {
  return updateCollection(data, collectionId, (collection) => ({
    ...collection,
    items: collection.items.filter((item) => !sameTarget(item, target)),
  }));
}

// Moves the item at `from` to the position `to` (clamped to the list)
export function moveItem(
  data: FavoritesData,
  collectionId: string,
  from: number,
  to: number,
): Change {
  return updateCollection(data, collectionId, (collection) => {
    const items = collection.items.slice();
    const [item] = items.splice(from, 1);
    if (!item) return collection;
    items.splice(Math.min(Math.max(to, 0), items.length), 0, item);
    return { ...collection, items };
  });
}

export function createCollection(
  data: FavoritesData,
  name: string,
  id: string,
): Change {
  if (data.collections.length >= MAX_COLLECTIONS) {
    return {
      ok: false,
      error: `Vous avez atteint le nombre maximal de collections (${MAX_COLLECTIONS}).`,
    };
  }
  if (!COLLECTION_ID_PATTERN.test(id) || findCollection(data, id)) {
    return { ok: false, error: "Impossible de créer la collection." };
  }
  const valid = validateName(data, name);
  if (!valid.ok) return valid;
  return {
    ok: true,
    data: {
      ...data,
      collections: [...data.collections, { id, name: valid.name, items: [] }],
    },
  };
}

export function renameCollection(
  data: FavoritesData,
  id: string,
  name: string,
): Change {
  if (id === DEFAULT_COLLECTION_ID) {
    return {
      ok: false,
      error: "La collection Favoris ne peut pas être renommée.",
    };
  }
  const valid = validateName(data, name, id);
  if (!valid.ok) return valid;
  return updateCollection(data, id, (collection) => ({
    ...collection,
    name: valid.name,
  }));
}

export function deleteCollection(data: FavoritesData, id: string): Change {
  if (id === DEFAULT_COLLECTION_ID) {
    return {
      ok: false,
      error: "La collection Favoris ne peut pas être supprimée.",
    };
  }
  if (!findCollection(data, id)) {
    return { ok: false, error: "Cette collection n'existe plus." };
  }
  return {
    ok: true,
    data: {
      ...data,
      collections: data.collections.filter(
        (collection) => collection.id !== id,
      ),
    },
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function parseItem(value: unknown, catalog?: IssueCatalog) {
  if (!isRecord(value)) return null;
  const { issueId, page, addedAt } = value;
  if (
    typeof issueId !== "string" ||
    !issueId ||
    issueId.length > MAX_ISSUE_ID_LENGTH
  ) {
    return null;
  }
  if (page !== null && page !== undefined) {
    if (!Number.isInteger(page) || (page as number) < 1) return null;
  }
  const item: FavoriteItem = {
    issueId,
    page: (page as number | null | undefined) ?? null,
    addedAt:
      typeof addedAt === "number" && Number.isFinite(addedAt) && addedAt >= 0
        ? addedAt
        : 0,
  };
  if (catalog && !isAvailable(item, catalog)) return null;
  return item;
}

// Whether the issue (and page) of `target` still exists
export function isAvailable(target: FavoriteTarget, catalog: IssueCatalog) {
  const pageCount = Object.hasOwn(catalog, target.issueId)
    ? catalog[target.issueId]
    : undefined;
  return (
    pageCount !== undefined &&
    (target.page === null || target.page <= pageCount)
  );
}

export interface Validation {
  data: FavoritesData;
  // Whether anything had to be dropped or fixed
  repaired: boolean;
  // Items left out (malformed, duplicated, beyond the limits, or not in the
  // catalog when one is given)
  droppedItems: number;
}

// Reads favorites from untrusted data (storage edited by hand, older or
// newer formats, imported file), keeping whatever is valid. Returns null
// when `value` does not look like favorites at all. With a catalog, items
// whose issue or page does not exist are left out.
export function validateFavorites(
  value: unknown,
  catalog?: IssueCatalog,
): Validation | null {
  if (!isRecord(value) || !Array.isArray(value["collections"])) return null;
  let repaired = value["version"] !== FAVORITES_VERSION;
  let droppedItems = 0;

  const collections: FavoriteCollection[] = [];
  let defaultCollection: FavoriteCollection | undefined;
  const ids = new Set<string>();
  const names = new Set<string>();

  for (const [index, entry] of value["collections"].entries()) {
    if (!isRecord(entry)) {
      repaired = true;
      continue;
    }
    const rawItems = Array.isArray(entry["items"]) ? entry["items"] : [];
    const items: FavoriteItem[] = [];
    const keys = new Set<string>();
    for (const rawItem of rawItems) {
      const item = parseItem(rawItem, catalog);
      if (
        !item ||
        keys.has(targetKey(item)) ||
        items.length >= MAX_ITEMS_PER_COLLECTION
      ) {
        droppedItems++;
        continue;
      }
      keys.add(targetKey(item));
      items.push(item);
    }
    if (items.length !== rawItems.length || !Array.isArray(entry["items"])) {
      repaired = true;
    }

    if (entry["id"] === DEFAULT_COLLECTION_ID) {
      if (defaultCollection) {
        repaired = true;
        droppedItems += items.length;
        continue;
      }
      if (entry["name"] !== DEFAULT_COLLECTION_NAME) repaired = true;
      defaultCollection = {
        id: DEFAULT_COLLECTION_ID,
        name: DEFAULT_COLLECTION_NAME,
        items,
      };
      continue;
    }

    if (collections.length >= MAX_COLLECTIONS - 1) {
      repaired = true;
      droppedItems += items.length;
      continue;
    }

    // Unnamed collections get a name, duplicated names a number
    let name =
      typeof entry["name"] === "string" ? normalizeName(entry["name"]) : "";
    if (!name) name = "Collection sans nom";
    if (name !== entry["name"]) repaired = true;
    const baseName = name;
    for (
      let n = 2;
      names.has(nameKey(name)) ||
      nameKey(name) === nameKey(DEFAULT_COLLECTION_NAME);
      n++
    ) {
      const suffix = ` (${n})`;
      name =
        Array.from(baseName)
          .slice(0, MAX_NAME_LENGTH - suffix.length)
          .join("")
          .trim() + suffix;
      repaired = true;
    }
    names.add(nameKey(name));

    let id =
      typeof entry["id"] === "string" &&
      COLLECTION_ID_PATTERN.test(entry["id"]) &&
      !ids.has(entry["id"])
        ? entry["id"]
        : "";
    if (!id) {
      repaired = true;
      id = `c-${index}`;
      for (let n = 2; ids.has(id) || id === DEFAULT_COLLECTION_ID; n++) {
        id = `c-${index}-${n}`;
      }
    }
    ids.add(id);
    collections.push({ id, name, items });
  }

  if (!defaultCollection) repaired = true;
  return {
    data: {
      version: FAVORITES_VERSION,
      collections: [
        defaultCollection ?? emptyFavorites().collections[0]!,
        ...collections,
      ],
    },
    repaired,
    droppedItems,
  };
}

export type StoredStatus =
  // Nothing stored yet
  | "empty"
  | "ok"
  // Readable, but some of it had to be dropped or fixed
  | "repaired"
  // Unreadable: the favorites start over
  | "invalid";

// Reads the stored favorites. Never throws: unreadable data gives empty
// favorites with the status "invalid".
export function parseStoredFavorites(value: string | null): {
  data: FavoritesData;
  status: StoredStatus;
} {
  if (value === null || value === "") {
    return { data: emptyFavorites(), status: "empty" };
  }
  let json: unknown;
  try {
    json = JSON.parse(value);
  } catch {
    return { data: emptyFavorites(), status: "invalid" };
  }
  const result = validateFavorites(json);
  if (!result) return { data: emptyFavorites(), status: "invalid" };
  return { data: result.data, status: result.repaired ? "repaired" : "ok" };
}

export function serializeFavorites(data: FavoritesData) {
  return JSON.stringify(data);
}

// Content of an exported file
export function exportFavorites(data: FavoritesData, now: Date) {
  return JSON.stringify(
    {
      format: EXPORT_FORMAT,
      version: FAVORITES_VERSION,
      exportedAt: now.toISOString(),
      collections: data.collections,
    },
    null,
    2,
  );
}

export function exportFileName(now: Date) {
  return `holonews-favoris-${now.toISOString().slice(0, 10)}.json`;
}

export type ImportResult =
  | { ok: true; data: FavoritesData; droppedItems: number }
  | { ok: false; error: string };

// Reads an exported file, with the same rules as the stored data. Items of
// issues that do not exist on the site are left out and counted.
export function parseImport(text: string, catalog: IssueCatalog): ImportResult {
  if (text.length > MAX_IMPORT_SIZE) {
    return {
      ok: false,
      error: "Ce fichier est trop volumineux pour être un export de favoris.",
    };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: "Ce fichier n'est pas un fichier JSON valide." };
  }
  if (
    isRecord(json) &&
    json["format"] !== undefined &&
    json["format"] !== EXPORT_FORMAT
  ) {
    return {
      ok: false,
      error: "Ce fichier n'est pas un export de favoris de HoloNews FR Reader.",
    };
  }
  if (
    isRecord(json) &&
    typeof json["version"] === "number" &&
    json["version"] > FAVORITES_VERSION
  ) {
    return {
      ok: false,
      error:
        "Ce fichier vient d'une version plus récente du site et ne peut pas être lu.",
    };
  }
  const result = validateFavorites(json, catalog);
  if (!result) {
    return {
      ok: false,
      error: "Ce fichier ne contient pas de collections de favoris.",
    };
  }
  return { ok: true, data: result.data, droppedItems: result.droppedItems };
}

// Adds the collections and items of `imported` to `current`: a collection
// with the same name (or the default one) receives the items it does not
// have yet, the others are added after the existing ones. What exceeds the
// limits is left out and counted.
export function mergeFavorites(
  current: FavoritesData,
  imported: FavoritesData,
): { data: FavoritesData; droppedItems: number } {
  const collections = current.collections.map((collection) => ({
    ...collection,
    items: collection.items.slice(),
  }));
  let droppedItems = 0;
  for (const source of imported.collections) {
    let target =
      source.id === DEFAULT_COLLECTION_ID
        ? collections[0]
        : collections.find(
            (collection) => nameKey(collection.name) === nameKey(source.name),
          );
    if (!target) {
      if (collections.length >= MAX_COLLECTIONS) {
        droppedItems += source.items.length;
        continue;
      }
      const taken = new Set(collections.map((collection) => collection.id));
      let id = source.id;
      for (let n = 2; taken.has(id); n++) id = `${source.id}-${n}`;
      target = { id, name: source.name, items: [] };
      collections.push(target);
    }
    const keys = new Set(target.items.map(targetKey));
    for (const item of source.items) {
      if (keys.has(targetKey(item))) continue;
      if (target.items.length >= MAX_ITEMS_PER_COLLECTION) {
        droppedItems++;
        continue;
      }
      keys.add(targetKey(item));
      target.items.push(item);
    }
  }
  return { data: { version: FAVORITES_VERSION, collections }, droppedItems };
}
