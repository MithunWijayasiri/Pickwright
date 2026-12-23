// Site root without a trailing slash: '' on Vercel, '/Pickwright' on GitHub Pages.
export const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
