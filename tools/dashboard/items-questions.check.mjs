#!/usr/bin/env node
/* INFRA-16 check: the Items tab's question data agrees with the game's rows.
 *   node tools/dashboard/items-questions.check.mjs */
import assert from 'node:assert/strict';
import { ITEMS as GAME } from '../../data/items.js';
import { LIVE, REWARD_POOLS, STOCK, ITEMS } from './items-questions.js';

const stock = new Set(STOCK.flatMap((g) => g[1].map((r) => r[0])));
const bad = [
  ...LIVE.filter((id) => !(id in GAME)).map((id) => `LIVE ${id} is not a data/items.js row`),
  ...REWARD_POOLS.filter(([id]) => !stock.has(id)).map(([id]) => `reward pool ${id} has no STOCK row`),
];
const names = ITEMS.map((i) => i.key || i.name);
for (const n of names) if (names.indexOf(n) !== names.lastIndexOf(n)) bad.push(`duplicate item ${n}`);
assert.deepEqual(bad, [], bad.join('\n'));
console.log(`items-questions: PASS (${ITEMS.length} items, ${LIVE.length} live, ${REWARD_POOLS.length} reward pools)`);
