#!/usr/bin/env node
/* INFRA-10 check: the decision records in .planning/decisions/ are well-formed.
 * DEC-102 as amended 2026-12-24: a record is amended in place when the owner rules again on its subject, so nothing is
 * frozen any more; records on one subject may be combined, the combined one listing the ids it took in under `absorbs:`.
 *   node tools/dashboard/decisions.check.mjs */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = join(ROOT, '.planning', 'decisions');
const AREAS = ['story', 'economy', 'world', 'roads', 'physics', 'perf', 'assets', 'ui', 'process', 'repo'];
const STATUSES = ['draft', 'standing', 'superseded'];

const bad = [];
const recs = new Map();
for (const name of existsSync(DIR) ? readdirSync(DIR).filter((n) => /^dec-.*\.md$/.test(n)).sort() : []) {
  const text = readFileSync(join(DIR, name), 'utf8');
  const fm = Object.fromEntries([...(/^---\n([\s\S]*?)\n---/.exec(text)?.[1] || '').matchAll(/^([\w-]+):[ \t]*(.*)$/gm)]
    .map(([, k, v]) => [k, v.replace(/\s+#.*$/, '').trim()]));
  const err = (msg) => bad.push(`${name}: ${msg}`);
  const num = /^dec-(\d{3})-[a-z0-9-]+\.md$/.exec(name)?.[1];
  if (!num) err('file name is not dec-NNN-<slug>.md');
  if (fm.id !== `DEC-${num}`) err(`id "${fm.id}" does not match the file name`);
  if (recs.has(fm.id)) err(`duplicate id ${fm.id}`);
  if (!STATUSES.includes(fm.status)) err(`status "${fm.status}" is not one of ${STATUSES.join(' / ')}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fm.decided || '')) err(`decided "${fm.decided}" is not a date`);
  if (fm.status !== 'superseded' && !AREAS.includes(fm.area)) err(`area "${fm.area}" is not one of ${AREAS.join(' / ')}`);   // a superseded record is frozen as written (DEC-755's invalid area, fixed by DEC-761)
  if (!fm.governs) err('governs is empty');
  for (const label of ['Ruling', 'Why', 'Replaces', 'Source']) if (!text.includes(`**${label}.**`)) err(`no **${label}.** line`);
  if (!new RegExp(`^# ${fm.id}: \\S`, 'm').test(text)) err('no "# DEC-NNN: title" heading');
  recs.set(fm.id, { name, ...fm });
}

// DEC-102 (amended 2026-12-24): a combined record lists the ids it took in under `absorbs:`; each such id has no file of its own.
for (const r of recs.values()) for (const id of (r.absorbs || '').split(',').map((x) => x.trim()).filter(Boolean)) {
  if (!/^DEC-\d{3}$/.test(id)) bad.push(`${r.name}: absorbs "${id}" is not a DEC id`);
  else if (recs.has(id)) bad.push(`${r.name}: absorbs ${id}, which still has its own file`);
}

for (const r of recs.values()) {
  if (r.supersedes) {
    const old = recs.get(r.supersedes);
    if (!old) bad.push(`${r.name}: supersedes ${r.supersedes}, which does not exist`);
    else if (old.status !== 'superseded') bad.push(`${old.name}: superseded by ${r.id} but its status is "${old.status}"`);
  }
  if (r.status === 'superseded' && ![...recs.values()].some((x) => x.supersedes === r.id)) {
    bad.push(`${r.name}: status superseded, but no record supersedes it`);
  }
}

const n = (st) => [...recs.values()].filter((r) => r.status === st).length;
console.log(`${recs.size} records: ${n('standing')} standing, ${n('draft')} draft, ${n('superseded')} superseded`);
if (bad.length) { console.error(bad.map((b) => `  FAIL ${b}`).join('\n')); process.exit(1); }
console.log('ok');
