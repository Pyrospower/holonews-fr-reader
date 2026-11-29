import { describe, expect, test } from "bun:test";

import {
  addItem,
  countItems,
  createCollection,
  DEFAULT_COLLECTION_ID,
  deleteCollection,
  emptyFavorites,
  EXPORT_FORMAT,
  exportFavorites,
  exportFileName,
  favoriteIssueIds,
  FAVORITES_KEY,
  hasItem,
  isAvailable,
  MAX_COLLECTIONS,
  MAX_ITEMS_PER_COLLECTION,
  MAX_NAME_LENGTH,
  mergeFavorites,
  moveItem,
  newCollectionId,
  normalizeName,
  parseImport,
  parseStoredFavorites,
  removeItem,
  renameCollection,
  serializeFavorites,
  validateFavorites,
  validateName,
  type Change,
  type FavoritesData,
} from "./favorites";
import {
  BACKUP_KEY,
  loadFavorites,
  UNAVAILABLE_MESSAGE,
  updateFavorites,
  WRITE_ERROR_MESSAGE,
} from "./favoritesStorage";

const unwrap = (change: Change) => {
  if (!change.ok) throw new Error(change.error);
  return change.data;
};

const page = (issueId: string, n: number | null) => ({ issueId, page: n });

// Favoris with page 3 of "a" and issue "b", and "Soirée" with page 1 of "a"
function sample(): FavoritesData {
  let data = emptyFavorites();
  data = unwrap(addItem(data, DEFAULT_COLLECTION_ID, page("a", 3), 1));
  data = unwrap(addItem(data, DEFAULT_COLLECTION_ID, page("b", null), 2));
  data = unwrap(createCollection(data, "Soirée", "c-1"));
  return unwrap(addItem(data, "c-1", page("a", 1), 3));
}

const catalog = { a: 10, b: 5 };

describe("items", () => {
  test("adds, finds and removes pages and whole issues", () => {
    const data = sample();
    expect(hasItem(data, DEFAULT_COLLECTION_ID, page("a", 3))).toBe(true);
    expect(hasItem(data, DEFAULT_COLLECTION_ID, page("a", null))).toBe(false);
    expect(hasItem(data, DEFAULT_COLLECTION_ID, page("b", null))).toBe(true);
    expect(hasItem(data, "missing", page("a", 3))).toBe(false);
    const removed = unwrap(
      removeItem(data, DEFAULT_COLLECTION_ID, page("a", 3)),
    );
    expect(hasItem(removed, DEFAULT_COLLECTION_ID, page("a", 3))).toBe(false);
    // The original is left untouched
    expect(hasItem(data, DEFAULT_COLLECTION_ID, page("a", 3))).toBe(true);
  });

  test("does not add an item twice", () => {
    const data = unwrap(
      addItem(sample(), DEFAULT_COLLECTION_ID, page("a", 3), 9),
    );
    expect(data.collections[0]!.items).toHaveLength(2);
  });

  test("refuses to add beyond the limit or to a missing collection", () => {
    let data = emptyFavorites();
    data.collections[0]!.items = Array.from(
      { length: MAX_ITEMS_PER_COLLECTION },
      (_, index) => ({ issueId: "a", page: index + 1, addedAt: 0 }),
    );
    expect(addItem(data, DEFAULT_COLLECTION_ID, page("b", 1), 0).ok).toBe(
      false,
    );
    data = emptyFavorites();
    expect(addItem(data, "missing", page("b", 1), 0)).toEqual({
      ok: false,
      error: "Cette collection n'existe plus.",
    });
  });

  test("moves items, clamping the position", () => {
    let data = sample();
    data = unwrap(addItem(data, DEFAULT_COLLECTION_ID, page("a", 5), 4));
    const order = (d: FavoritesData) =>
      d.collections[0]!.items.map((item) => `${item.issueId}${item.page}`);
    expect(order(data)).toEqual(["a3", "bnull", "a5"]);
    expect(order(unwrap(moveItem(data, DEFAULT_COLLECTION_ID, 2, 0)))).toEqual([
      "a5",
      "a3",
      "bnull",
    ]);
    expect(order(unwrap(moveItem(data, DEFAULT_COLLECTION_ID, 0, 1)))).toEqual([
      "bnull",
      "a3",
      "a5",
    ]);
    expect(order(unwrap(moveItem(data, DEFAULT_COLLECTION_ID, 0, 99)))).toEqual(
      ["bnull", "a5", "a3"],
    );
    expect(order(unwrap(moveItem(data, DEFAULT_COLLECTION_ID, 7, 0)))).toEqual(
      order(data),
    );
  });

  test("lists the favorite issues and counts the items", () => {
    expect([...favoriteIssueIds(sample())].sort()).toEqual(["a", "b"]);
    expect(favoriteIssueIds(emptyFavorites()).size).toBe(0);
    expect(countItems(sample())).toBe(3);
  });

  test("tells whether an item still exists", () => {
    expect(isAvailable(page("a", 10), catalog)).toBe(true);
    expect(isAvailable(page("a", 11), catalog)).toBe(false);
    expect(isAvailable(page("b", null), catalog)).toBe(true);
    expect(isAvailable(page("gone", null), catalog)).toBe(false);
    expect(isAvailable(page("toString", null), catalog)).toBe(false);
  });
});

describe("collection names", () => {
  test("normalizes whitespace and length", () => {
    expect(normalizeName("  À   lire \n plus tard ")).toBe("À lire plus tard");
    expect(Array.from(normalizeName("é".repeat(100)))).toHaveLength(
      MAX_NAME_LENGTH,
    );
  });

  test("refuses empty, too long and duplicated names", () => {
    const data = sample();
    expect(validateName(data, "   ").ok).toBe(false);
    expect(validateName(data, "x".repeat(MAX_NAME_LENGTH + 1)).ok).toBe(false);
    expect(validateName(data, "x".repeat(MAX_NAME_LENGTH))).toEqual({
      ok: true,
      name: "x".repeat(MAX_NAME_LENGTH),
    });
    expect(validateName(data, "favoris")).toEqual({
      ok: false,
      error: "Une collection porte déjà ce nom.",
    });
    expect(validateName(data, " SOIREE ").ok).toBe(false);
    // Renaming a collection to its own name with another case is fine
    expect(validateName(data, "SOIRÉE", "c-1")).toEqual({
      ok: true,
      name: "SOIRÉE",
    });
  });

  test("generates unused ids", () => {
    const data = sample();
    expect(newCollectionId(data, "abc")).toBe("c-abc");
    expect(newCollectionId(data, "1")).toBe("c-1-2");
    expect(newCollectionId(data, "!!")).toBe("c-x");
  });
});

describe("collections", () => {
  test("creates, renames and deletes", () => {
    let data = unwrap(createCollection(sample(), "  Mes   pages ", "c-2"));
    expect(data.collections.map((c) => c.name)).toEqual([
      "Favoris",
      "Soirée",
      "Mes pages",
    ]);
    data = unwrap(renameCollection(data, "c-2", "Plus tard"));
    expect(data.collections[2]!.name).toBe("Plus tard");
    expect(renameCollection(data, "c-2", "soirée").ok).toBe(false);
    data = unwrap(deleteCollection(data, "c-1"));
    expect(data.collections.map((c) => c.id)).toEqual(["favoris", "c-2"]);
    expect(deleteCollection(data, "c-1").ok).toBe(false);
  });

  test("protects the default collection", () => {
    expect(deleteCollection(sample(), DEFAULT_COLLECTION_ID).ok).toBe(false);
    expect(renameCollection(sample(), DEFAULT_COLLECTION_ID, "Autre").ok).toBe(
      false,
    );
  });

  test("refuses duplicated ids and too many collections", () => {
    expect(createCollection(sample(), "Autre", "c-1").ok).toBe(false);
    expect(createCollection(sample(), "Autre", "bad id").ok).toBe(false);
    let data = emptyFavorites();
    for (let index = 1; index < MAX_COLLECTIONS; index++) {
      data = unwrap(createCollection(data, `C${index}`, `c-${index}`));
    }
    expect(createCollection(data, "Encore", "c-x").ok).toBe(false);
  });
});

describe("parseStoredFavorites", () => {
  test("reads what was stored", () => {
    const data = sample();
    expect(parseStoredFavorites(serializeFavorites(data))).toEqual({
      data,
      status: "ok",
    });
  });

  test("starts empty without storage", () => {
    expect(parseStoredFavorites(null)).toEqual({
      data: emptyFavorites(),
      status: "empty",
    });
  });

  test("falls back on unreadable data", () => {
    for (const value of ["", "not json", "[]", "null", "3", '{"a":1}']) {
      expect(parseStoredFavorites(value).data).toEqual(emptyFavorites());
    }
    expect(parseStoredFavorites("{oops").status).toBe("invalid");
    expect(parseStoredFavorites('{"version":1}').status).toBe("invalid");
  });

  test("keeps the valid part of damaged data", () => {
    const { data, status } = parseStoredFavorites(
      JSON.stringify({
        version: 1,
        collections: [
          null,
          {
            id: "c-1",
            name: "  Soirée ",
            items: [
              { issueId: "a", page: 2, addedAt: 5 },
              { issueId: "a", page: 2, addedAt: 6 },
              { issueId: "a", page: 0 },
              { issueId: "a", page: 2.5 },
              { issueId: "", page: 1 },
              { issueId: 3, page: 1 },
              { issueId: "b" },
              "a",
            ],
          },
          { id: "c-1", name: "Soirée", items: "nope" },
          { id: "bad id!", name: "", items: [] },
          { id: "c-9", name: "FAVORIS", items: [] },
          { id: "favoris", name: "Mes favoris", items: [{ issueId: "z" }] },
          { id: "favoris", items: [{ issueId: "y" }] },
        ],
      }),
    );
    expect(status).toBe("repaired");
    expect(data.collections).toEqual([
      {
        id: "favoris",
        name: "Favoris",
        items: [{ issueId: "z", page: null, addedAt: 0 }],
      },
      {
        id: "c-1",
        name: "Soirée",
        items: [
          { issueId: "a", page: 2, addedAt: 5 },
          { issueId: "b", page: null, addedAt: 0 },
        ],
      },
      { id: "c-2", name: "Soirée (2)", items: [] },
      { id: "c-3", name: "Collection sans nom", items: [] },
      { id: "c-9", name: "FAVORIS (2)", items: [] },
    ]);
  });

  test("reads data without a version, or from a newer version", () => {
    const collections = [{ id: "favoris", name: "Favoris", items: [] }];
    expect(parseStoredFavorites(JSON.stringify({ collections }))).toEqual({
      data: emptyFavorites(),
      status: "repaired",
    });
    expect(
      parseStoredFavorites(JSON.stringify({ version: 2, collections })).status,
    ).toBe("repaired");
  });

  test("bounds the number of collections", () => {
    const collections = Array.from({ length: MAX_COLLECTIONS + 5 }, (_, i) => ({
      id: `c-${i}`,
      name: `C${i}`,
      items: [{ issueId: "a", page: 1 }],
    }));
    const result = validateFavorites({ version: 1, collections })!;
    expect(result.data.collections).toHaveLength(MAX_COLLECTIONS);
    expect(result.droppedItems).toBe(6);
  });
});

describe("export and import", () => {
  const now = new Date("2026-11-29T10:00:00Z");

  test("round-trips an export", () => {
    const text = exportFavorites(sample(), now);
    expect(JSON.parse(text)).toMatchObject({
      format: EXPORT_FORMAT,
      version: 1,
      exportedAt: "2026-11-29T10:00:00.000Z",
    });
    expect(parseImport(text, catalog)).toEqual({
      ok: true,
      data: sample(),
      droppedItems: 0,
    });
    expect(exportFileName(now)).toBe("holonews-favoris-2026-11-29.json");
  });

  test("leaves out items of unknown issues and pages", () => {
    const data = sample();
    data.collections[0]!.items.push(
      { issueId: "gone", page: null, addedAt: 0 },
      { issueId: "b", page: 6, addedAt: 0 },
    );
    const result = parseImport(exportFavorites(data, now), catalog);
    expect(result).toEqual({ ok: true, data: sample(), droppedItems: 2 });
  });

  test("rejects malformed files with a clear error", () => {
    const cases: [string, string][] = [
      ["{", "Ce fichier n'est pas un fichier JSON valide."],
      ["", "Ce fichier n'est pas un fichier JSON valide."],
      ["[1,2]", "Ce fichier ne contient pas de collections de favoris."],
      [
        '{"collections":3}',
        "Ce fichier ne contient pas de collections de favoris.",
      ],
      [
        '{"format":"other","collections":[]}',
        "Ce fichier n'est pas un export de favoris de HoloNews FR Reader.",
      ],
      [
        `{"format":"${EXPORT_FORMAT}","version":2,"collections":[]}`,
        "Ce fichier vient d'une version plus récente du site et ne peut pas être lu.",
      ],
    ];
    for (const [text, error] of cases) {
      expect(parseImport(text, catalog)).toEqual({ ok: false, error });
    }
    expect(parseImport(" ".repeat(1_000_001), catalog).ok).toBe(false);
  });

  test("merges by collection name without duplicates", () => {
    let imported = emptyFavorites();
    imported = unwrap(
      addItem(imported, DEFAULT_COLLECTION_ID, page("a", 3), 7),
    );
    imported = unwrap(
      addItem(imported, DEFAULT_COLLECTION_ID, page("a", 4), 7),
    );
    imported = unwrap(createCollection(imported, "SOIREE", "c-1"));
    imported = unwrap(addItem(imported, "c-1", page("b", 2), 7));
    imported = unwrap(createCollection(imported, "Nouvelle", "c-2"));
    imported = unwrap(addItem(imported, "c-2", page("b", 1), 7));
    // Same id as an existing collection with another name
    imported = unwrap(createCollection(imported, "Autre", "c-x"));
    let current = sample();
    current = unwrap(createCollection(current, "Déjà", "c-x"));

    const { data, droppedItems } = mergeFavorites(current, imported);
    expect(droppedItems).toBe(0);
    expect(
      data.collections.map((c) => [
        c.id,
        c.name,
        c.items.map((item) => `${item.issueId}${item.page}`),
      ]),
    ).toEqual([
      ["favoris", "Favoris", ["a3", "bnull", "a4"]],
      ["c-1", "Soirée", ["a1", "b2"]],
      ["c-x", "Déjà", []],
      ["c-2", "Nouvelle", ["b1"]],
      ["c-x-2", "Autre", []],
    ]);
    // Inputs are left untouched
    expect(current.collections[0]!.items).toHaveLength(2);
  });
});

describe("storage", () => {
  function memoryStorage(initial: Record<string, string> = {}) {
    const map = new Map(Object.entries(initial));
    return {
      map,
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
      removeItem: (key: string) => void map.delete(key),
    };
  }

  test("reads, updates and stores", () => {
    const storage = memoryStorage();
    expect(loadFavorites(storage).status).toBe("empty");
    const result = updateFavorites(storage, (data) =>
      addItem(data, DEFAULT_COLLECTION_ID, page("a", 2), 1),
    );
    expect(result.ok).toBe(true);
    expect(loadFavorites(storage)).toEqual({
      data: result.data,
      status: "ok",
    });
  });

  test("applies changes to the latest stored data", () => {
    const storage = memoryStorage();
    // Another tab stored an item since this one loaded
    storage.setItem(FAVORITES_KEY, serializeFavorites(sample()));
    const result = updateFavorites(storage, (data) =>
      addItem(data, DEFAULT_COLLECTION_ID, page("b", 1), 1),
    );
    expect(countItems(result.data)).toBe(4);
  });

  test("backs up unreadable data before replacing it", () => {
    const storage = memoryStorage({ [FAVORITES_KEY]: "{broken" });
    expect(loadFavorites(storage).status).toBe("invalid");
    expect(storage.map.get(BACKUP_KEY)).toBe("{broken");
    updateFavorites(storage, (data) => ({ ok: true, data }));
    expect(storage.map.get(BACKUP_KEY)).toBe("{broken");
    expect(loadFavorites(storage).status).toBe("ok");
  });

  test("reports refused changes and failed writes", () => {
    const storage = memoryStorage();
    expect(
      updateFavorites(storage, (data) => deleteCollection(data, "favoris")),
    ).toMatchObject({ ok: false });
    const full = {
      ...memoryStorage(),
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(
      updateFavorites(full, (data) =>
        addItem(data, DEFAULT_COLLECTION_ID, page("a", 1), 0),
      ),
    ).toEqual({
      ok: false,
      error: WRITE_ERROR_MESSAGE,
      data: emptyFavorites(),
    });
    expect(updateFavorites(null, (data) => ({ ok: true, data }))).toEqual({
      ok: false,
      error: UNAVAILABLE_MESSAGE,
      data: emptyFavorites(),
    });
  });

  test("survives a throwing storage", () => {
    const throwing = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("SecurityError");
      },
      removeItem: () => {},
    };
    expect(loadFavorites(throwing).data).toEqual(emptyFavorites());
    expect(loadFavorites(null).data).toEqual(emptyFavorites());
  });
});
