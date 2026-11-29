// @ts-check
import { readdirSync, readFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import svelte from "@astrojs/svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import { slug } from "github-slugger";

// Production origin (homepage of the GitHub repository), used for canonical
// URLs, Open Graph, the sitemap and robots.txt. Deploy previews keep it.
const SITE = "https://holonews-fr-reader.vercel.app";

// Pages marked noindex, left out of the sitemap (the 404 page already is)
const NOINDEX_PATHS = ["/search"];

// Publication date of each issue page, used as <lastmod> in the sitemap.
// The path follows the id Astro gives to the entries of the `issues`
// collection: the file name without extension, slugified.
const ISSUES_DIR = "./src/data/issues";
const issueDates = new Map(
  readdirSync(ISSUES_DIR).flatMap((file) => {
    const date = /^date:\s*"?([^"\n]+)"?\s*$/m.exec(
      readFileSync(join(ISSUES_DIR, file), "utf8"),
    )?.[1];
    if (!date) return [];
    const path = `/issues/${slug(basename(file, extname(file)))}`;
    /** @type {[string, string][]} */
    const entry = [[path, new Date(date).toISOString()]];
    return entry;
  }),
);

// Same form as the canonical URLs: no trailing slash, except for the home page
const canonicalPath = (/** @type {string} */ url) =>
  new URL(url).pathname.replace(/(.)\/$/, "$1");

// https://astro.build/config
export default defineConfig({
  site: SITE,
  integrations: [
    svelte(),
    mdx(),
    sitemap({
      filter: (page) => !NOINDEX_PATHS.includes(canonicalPath(page)),
      serialize(item) {
        const path = canonicalPath(item.url);
        const lastmod = issueDates.get(decodeURI(path));
        return {
          ...item,
          url: new URL(path, SITE).href,
          ...(lastmod ? { lastmod } : {}),
        };
      },
    }),
  ],
  image: {
    domains: ["i.redd.it", "preview.redd.it"],
  },
  vite: {
    plugins: [tailwindcss()],
    resolve: {
      noExternal: ["@lucide/svelte", "bits-ui"],
    },
  },
});
