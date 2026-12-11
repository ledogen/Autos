// src/version.js — build marker shown in the debug panel and written into the run log's header (QUAL-04, QUAL-40 MAIN-05).
//
// `__BUILD__` is a literal vite.config.js substitutes at build time ("2026-06-30 14:23 UTC"), so a stale cached bundle
// reads its own stale stamp, which is the signal wanted. Nothing defines it under `npm run dev` or the pure-node gates: 'dev'.
export const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev'
