/** where the site's files live: "/" or a folder (GitHub Pages). Absolute, since a url() in a style resolves against its stylesheet. */
export const BASE = typeof document === 'undefined' ? '/' : new URL(import.meta.env.BASE_URL, document.baseURI).pathname;
