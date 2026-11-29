// @ts-check
import mdx from "@astrojs/mdx";
import svelte from "@astrojs/svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

// https://astro.build/config
export default defineConfig({
  // Production origin (homepage of the GitHub repository), used for canonical
  // URLs, Open Graph, the sitemap and robots.txt. Deploy previews keep it.
  site: "https://holonews-fr-reader.vercel.app",
  integrations: [svelte(), mdx()],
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
