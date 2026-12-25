import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://mithunwijayasiri.github.io',
  base: process.env.SITE_BASE ?? '/',
  // The default ('jsx') drops line-break spaces between inline elements, joining words.
  compressHTML: true,
  vite: { plugins: [tailwindcss()] },
});
