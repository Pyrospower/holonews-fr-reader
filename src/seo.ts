// Metadata helpers shared by the layout and the pages: descriptions written
// from facts the site already shows (titles, dates, page counts, talent
// names), never from the transcription text.

export const SITE_NAME = "HoloNews FR Reader";

// Serializes structured data for a <script type="application/ld+json">.
// JSON.stringify doesn't escape "<", so a title containing "</script>" would
// close the element: escape the characters that matter in HTML.
export function serializeJsonLd(data: unknown) {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

// "/issues/x/" → "/issues/x", "" → "/": the internal links have no trailing
// slash, the canonical URL follows them.
export function canonicalPath(pathname: string) {
  return pathname.replace(/\/+$/, "") || "/";
}

export function formatDate(date: Date) {
  return date.toLocaleDateString("fr-FR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export const plural = (count: number, word: string) =>
  `${count} ${word}${count > 1 ? "s" : ""}`;

// "A", "A et B", "A, B et C"
export function joinNames(names: string[]) {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} et ${names.at(-1)}`;
}

// Talents of an issue, most mentioned (number of pages) first, then in order
// of first mention
export function issueTalents<T extends { slug: string; name: string }>(
  pages: Record<number, T[]>,
) {
  const counts = new Map<string, { talent: T; count: number }>();
  const ordered = Object.entries(pages).sort(([a], [b]) => +a - +b);
  for (const [, talents] of ordered) {
    for (const talent of talents) {
      const entry = counts.get(talent.slug) ?? { talent, count: 0 };
      entry.count++;
      counts.set(talent.slug, entry);
    }
  }
  // Map keeps insertion order and sort is stable: ties stay in mention order
  return [...counts.values()]
    .sort((a, b) => b.count - a.count)
    .map(({ talent }) => talent);
}

const MAX_NAMES = 4;

export function issueDescription(options: {
  date: Date;
  pageCount: number;
  talentNames: string[];
}) {
  const { date, pageCount, talentNames } = options;
  let description = `Numéro d'HoloNews traduit en français, publié le ${formatDate(date)} : ${plural(pageCount, "page")} à lire en ligne`;
  if (talentNames.length > 0) {
    const shown = talentNames.slice(0, MAX_NAMES);
    const others = talentNames.length - shown.length;
    const names =
      others > 0
        ? `${shown.join(", ")} et ${plural(others, "autre")}`
        : joinNames(shown);
    description += `, avec ${names}`;
  }
  return `${description}.`;
}

export function talentDescription(options: {
  name: string;
  branch: string;
  unit: string;
  pageCount: number;
  issueCount: number;
}) {
  const { name, branch, unit, pageCount, issueCount } = options;
  return `Les pages des numéros d'HoloNews traduits en français qui mentionnent ${name} (${branch}, ${unit}) : ${plural(pageCount, "page")} dans ${plural(issueCount, "numéro")}.`;
}

export function breadcrumbList(
  site: URL,
  items: [name: string, path: string][],
) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map(([name, path], index) => ({
      "@type": "ListItem",
      position: index + 1,
      name,
      item: new URL(path, site).href,
    })),
  };
}
