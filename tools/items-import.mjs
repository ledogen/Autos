#!/usr/bin/env node
/* INFRA-16, one-shot: the item setup artifact's `answers` collection -> the tracker's items/ files.
 *   node tools/items-import.mjs <export-dir> <data-root> [--dry]
 * <export-dir> holds one JSON file per artifact doc, named <docId>.json, each `{...answers, _at}`.
 * Writes <data-root>/items/<docId>.json = {answers, at}. Thumbnail verdicts keep only the LATEST round per
 * item (owner, 2026-11-25: drop old rounds). A doc answered before the last fold (2026-11-08T20:00Z) also
 * gets <docId>.taken.json = {at}, so it opens as read. Re-running overwrites the same files. */
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const [src, root] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const dry = process.argv.includes('--dry');
if (!src || !root) { console.error('usage: node tools/items-import.mjs <export-dir> <data-root> [--dry]'); process.exit(2); }
const FOLDED = '2026-11-08T20:00:00Z';
const THUMB = /^thumb_(.+?)(?:_r(\d+))?$/;

const docs = {};
for (const f of readdirSync(src).filter((x) => x.endsWith('.json'))) docs[f.slice(0, -5)] = JSON.parse(readFileSync(join(src, f), 'utf8'));
const latest = {};   // item id -> highest thumb round seen
for (const id of Object.keys(docs)) { const m = THUMB.exec(id); if (m) latest[m[1]] = Math.max(latest[m[1]] || 0, +(m[2] || 1)); }
const out = join(root, 'items');
if (!dry) mkdirSync(out, { recursive: true });
let kept = 0, dropped = 0, taken = 0;
for (const [id, { _at, ...answers }] of Object.entries(docs)) {
  const m = THUMB.exec(id);
  if (m && +(m[2] || 1) !== latest[m[1]]) { dropped++; continue; }
  const at = _at || new Date(0).toISOString();
  if (!dry) writeFileSync(join(out, id + '.json'), JSON.stringify({ answers, at }, null, 1) + '\n');
  kept++;
  if (at < FOLDED) {
    taken++;
    if (!dry) writeFileSync(join(out, id + '.taken.json'), JSON.stringify({ at }, null, 1) + '\n');
  }
}
console.log(`${dry ? 'would write' : 'wrote'} ${kept} docs (${taken} already folded -> taken), dropped ${dropped} old thumbnail rounds`);
