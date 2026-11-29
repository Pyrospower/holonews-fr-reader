import type { APIRoute } from "astro";

// /search-index.json is the search page's data (the text of every page): not
// a page to index. /search itself is crawlable but marked noindex.
export const GET: APIRoute = ({ site }) => {
  if (!site) throw new Error("`site` must be set in astro.config.mjs");
  const body = [
    "User-agent: *",
    "Allow: /",
    "Disallow: /search-index.json",
    "",
    `Sitemap: ${new URL("/sitemap-index.xml", site).href}`,
    "",
  ].join("\n");
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
