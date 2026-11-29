import { getMentionIndex } from "$lib/talentMentions";
import type { APIRoute } from "astro";
import { getCollection } from "astro:content";

// Sitemap of the indexable pages, built from the content collections rather
// than with @astrojs/sitemap so that each issue gets its publication date as
// <lastmod>. Left out: /search (noindex), the 404 page and /search-index.json.
// A new indexable page must be added to STATIC_PAGES.
const STATIC_PAGES = ["/about"];

interface SitemapEntry {
  path: string;
  lastmod?: Date | undefined;
}

const latest = (dates: Date[]) =>
  dates.length > 0
    ? new Date(Math.max(...dates.map((date) => date.getTime())))
    : undefined;

const escapeXml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

export const GET: APIRoute = async ({ site }) => {
  if (!site) throw new Error("`site` must be set in astro.config.mjs");
  const issues = await getCollection("issues");
  const { talents } = await getMentionIndex();

  // Lists change when a new issue is published: the latest relevant issue
  // date is their last real change of content
  const entries: SitemapEntry[] = [
    { path: "/", lastmod: latest(issues.map((issue) => issue.data.date)) },
    ...STATIC_PAGES.map((path) => ({ path })),
    ...issues
      .toSorted((a, b) => b.data.date.getTime() - a.data.date.getTime())
      .map((issue) => ({
        path: `/issues/${issue.id}`,
        lastmod: issue.data.date,
      })),
    {
      path: "/talents",
      lastmod: latest(
        talents.flatMap((mentions) =>
          mentions.issues.map(({ issue }) => issue.data.date),
        ),
      ),
    },
    ...talents.map((mentions) => ({
      path: `/talents/${mentions.talent.slug}`,
      lastmod: latest(mentions.issues.map(({ issue }) => issue.data.date)),
    })),
  ];

  const urls = entries.map(({ path, lastmod }) => {
    const loc = `<loc>${escapeXml(new URL(path, site).href)}</loc>`;
    const date = lastmod
      ? `<lastmod>${lastmod.toISOString().slice(0, 10)}</lastmod>`
      : "";
    return `  <url>${loc}${date}</url>`;
  });
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
};
