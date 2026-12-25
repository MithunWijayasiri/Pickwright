import type { MarkdownInstance } from 'astro';

const files = import.meta.glob<MarkdownInstance<{ date: string }>>('./changelog/*.md', { eager: true });

/** Every release with notes, newest first. */
export const releases = Object.entries(files)
  .map(([path, { frontmatter, Content }]) => ({
    version: path.slice(path.lastIndexOf('/') + 1, -'.md'.length),
    date: frontmatter.date,
    Content,
  }))
  .sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }));
