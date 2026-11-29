// Favorites in localStorage, shared by the reader control, the /favoris page
// and the home page listing. The rules are in src/favorites.ts.

import {
  emptyFavorites,
  FAVORITES_KEY,
  parseStoredFavorites,
  serializeFavorites,
  type Change,
  type FavoritesData,
  type StoredStatus,
} from "./favorites";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

// Copy of unreadable stored favorites, kept before they are replaced so that
// they can still be recovered by hand
export const BACKUP_KEY = `${FAVORITES_KEY}:backup`;
const PROBE_KEY = `${FAVORITES_KEY}:probe`;

export const UNAVAILABLE_MESSAGE =
  "Les favoris ne peuvent pas être enregistrés sur cet appareil : le stockage du navigateur est désactivé ou indisponible (navigation privée, cookies bloqués…).";
export const WRITE_ERROR_MESSAGE =
  "L'enregistrement a échoué : le stockage du navigateur est plein ou bloqué. Rien n'a été modifié.";

// localStorage, or null when it cannot be written to (disabled, blocked
// cookies, some private modes): favorites cannot be kept then.
export function getFavoritesStorage(): StorageLike | null {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return null;
    storage.setItem(PROBE_KEY, "1");
    storage.removeItem(PROBE_KEY);
    return storage;
  } catch {
    return null;
  }
}

export interface LoadedFavorites {
  data: FavoritesData;
  status: StoredStatus;
}

// Reads the stored favorites, never throwing. Unreadable data is copied to
// BACKUP_KEY before anything replaces it.
export function loadFavorites(storage: StorageLike | null): LoadedFavorites {
  if (!storage) return { data: emptyFavorites(), status: "empty" };
  let raw: string | null;
  try {
    raw = storage.getItem(FAVORITES_KEY);
  } catch {
    return { data: emptyFavorites(), status: "empty" };
  }
  const result = parseStoredFavorites(raw);
  if (result.status === "invalid" && raw !== null) {
    try {
      if (storage.getItem(BACKUP_KEY) !== raw) storage.setItem(BACKUP_KEY, raw);
    } catch {
      // Nothing more can be done
    }
  }
  return result;
}

export type SaveResult =
  | { ok: true; data: FavoritesData }
  // `data`: what is stored, unchanged
  | { ok: false; error: string; data: FavoritesData };

// Applies `change` to the favorites as currently stored (read again just
// before, so that a change made in another tab is not overwritten) and
// stores the result.
export function updateFavorites(
  storage: StorageLike | null,
  change: (data: FavoritesData) => Change,
): SaveResult {
  const current = loadFavorites(storage).data;
  if (!storage) return { ok: false, error: UNAVAILABLE_MESSAGE, data: current };
  const result = change(current);
  if (!result.ok) return { ok: false, error: result.error, data: current };
  try {
    storage.setItem(FAVORITES_KEY, serializeFavorites(result.data));
  } catch {
    return { ok: false, error: WRITE_ERROR_MESSAGE, data: current };
  }
  return { ok: true, data: result.data };
}

// Calls `listener` when the favorites change in another tab. Returns the
// function that stops listening.
export function onFavoritesChange(
  storage: StorageLike | null,
  listener: (loaded: LoadedFavorites) => void,
) {
  const handle = (event: StorageEvent) => {
    // key is null when the whole storage is cleared
    if (event.key === FAVORITES_KEY || event.key === null) {
      listener(loadFavorites(storage));
    }
  };
  window.addEventListener("storage", handle);
  return () => window.removeEventListener("storage", handle);
}
