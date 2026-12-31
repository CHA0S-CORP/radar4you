/** How long browsers and anything in between may keep a file. Service workers must never be kept, or a fix to an alert could take hours to arrive. */
export const cacheFor = (path) => (path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : path === '/' || path.endsWith('.html') || path.endsWith('-sw.js') ? 'no-cache' : undefined);
