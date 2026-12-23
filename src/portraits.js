// src/portraits.js — DEC-832: which face a speaker shows. The ONE place a name becomes a picture: the dialogue card
// (dialogue-view.js), a giver's offer panel (job-card.js) and the map's offer card (map2d.js) all ask here.
// Rendered by assets/models/src/portraits.py; fetched by URL (vite.config.js copies assets/portraits/ into dist/).

/** Speakers with a face of their own. "Larry" is how the offer board names him, "Phone" is the ring card. */
export const CAST = { 'Mom': 'mom', 'Uncle Larry': 'larry', 'Larry': 'larry', 'Katie': 'katie', 'The manager': 'manager',
  'Dell': 'dell', 'Dell Marrow': 'dell', 'Phone': 'phone',
  'The camp foreman': 'm7' }   // ponytail: a pool face (bald, grey beard, overalls) until he gets his own in portraits.py
/** Everybody else: m0..m9 and f0..f9. */
export const POOL_N = 10

/** The portrait for a name: the cast's own, else one of the pool by a hash of the name, so a name always wears the same
 *  face. `sex` ('male' / 'female') is what offer-board.js rolled the name with; without it either pool may answer. */
export function portraitUrl (name, sex = null) {
  let h = 2166136261   // FNV-1a: a small, stable string hash
  for (const c of String(name)) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0
  h = (h ^ (h >>> 15)) >>> 0   // its low bits alone are weak
  const pool = sex ? sex[0] : 'mf'[(h >>> 8) & 1]
  return `assets/portraits/${CAST[name] ?? pool + h % POOL_N}.png`
}
