// "Numéro aléatoire": the static /random page (src/pages/random.astro) picks
// an issue in the browser, since the site has no server to redirect.

export const RANDOM_PATH = "/random";
// Issue to avoid, the one open when the link was followed
export const FROM_PARAM = "from";

// Picks one of `ids`, other than `exclude` when there is another choice.
// `random` returns a number in [0, 1), like Math.random.
export function pickRandomIssue(
  ids: readonly string[],
  exclude: string | null = null,
  random: () => number = Math.random,
) {
  const candidates = ids.filter((id) => id !== exclude);
  const pool = candidates.length > 0 ? candidates : ids;
  if (pool.length === 0) return null;
  const index = Math.min(Math.floor(random() * pool.length), pool.length - 1);
  return pool[index] ?? null;
}

// Issue id of a path of the reader (/issues/<id>, with or without a trailing
// slash), null for any other path
export function issueIdFromPath(pathname: string) {
  const match = /^\/issues\/([^/]+)\/?$/.exec(pathname);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}
