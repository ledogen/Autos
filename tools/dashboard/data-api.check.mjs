#!/usr/bin/env node
/* INFRA-11 check: the Lanes tab's data routes. Starts the dashboard on a spare port against a temp
 * folder and asserts the page can write exactly what it owns and nothing else.
 *   node tools/dashboard/data-api.check.mjs */
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const dir = mkdtempSync(join(tmpdir(), 'dash-data-'));
// INFRA-17: a fake allowed folder (and a file outside it) for the /file route
const fr = mkdtempSync(join(tmpdir(), 'dash-files-')), out = mkdtempSync(join(tmpdir(), 'dash-outside-'));
mkdirSync(join(fr, 'wip'), { recursive: true }); mkdirSync(join(fr, '.git'));
writeFileSync(join(fr, 'wip', 'sheet.png'), 'png'); writeFileSync(join(fr, 'wip', 'note.md'), '# hi'); writeFileSync(join(fr, 'wip', 'x.sh'), 'echo');
writeFileSync(join(fr, 'wip', '.env.txt'), 's'); writeFileSync(join(fr, '.git', 'config.txt'), 's'); writeFileSync(join(out, 'secret.txt'), 'nope');
symlinkSync(join(out, 'secret.txt'), join(fr, 'wip', 'link.txt'));
const port = 8900 + Math.floor(Math.random() * 90);
const srv = spawn('node', [join(dirname(fileURLToPath(import.meta.url)), 'index.mjs'), '--port', String(port)],
  { env: { ...process.env, LEDOREPO_DATA: dir, DASH_FILE_ROOT: fr }, stdio: 'ignore' });
const base = `http://localhost:${port}/data`;
const req = (method, path, body) => fetch(base + path, { method, body });
try {
  for (let i = 0; ; i++) {
    try { await fetch(base); break; } catch (e) { if (i > 150) throw e; await new Promise((r) => setTimeout(r, 200)); }
  }
  const id = '20261113120000-ab12';
  assert.equal((await req('PUT', `/inbox/${id}.json`, JSON.stringify({ text: 'hello', at: 'now' }))).status, 200);
  assert.equal((await req('PUT', '/owed/some-id.answer.json', JSON.stringify({ choice: 'good' }))).status, 200);
  assert.equal((await req('PUT', '/dives/FEAT-1-x.answers.json', JSON.stringify({ status: 'opened' }))).status, 200);
  assert.equal((await req('PUT', '/items/ductTape.json', JSON.stringify({ answers: { a: 1 }, at: 'now' }))).status, 200);
  assert.equal((await req('PUT', '/items/thumb_ductTape_r3.json', '{}')).status, 200);
  // agent-owned files, written straight to disk
  mkdirSync(join(dir, 'lanes'), { recursive: true });
  writeFileSync(join(dir, 'lanes', 'a.now'), 'running: x\n');
  writeFileSync(join(dir, 'inbox', `${id}.reply.json`), '{"status":"done"}');
  let d = await (await req('GET', '')).json();
  assert.equal(d.inbox[`${id}.json`].text, 'hello');
  assert.equal(d.inbox[`${id}.reply.json`].status, 'done');
  assert.equal(d.owed['some-id.answer.json'].choice, 'good');
  assert.equal(d.lanes['a.now'], 'running: x\n');
  assert.equal(d.items['ductTape.json'].answers.a, 1);
  assert.equal(d.dives['FEAT-1-x.answers.json'].status, 'opened');
  // everything the page does not own is refused
  for (const [m, p] of [
    ['PUT', `/inbox/${id}.reply.json`], ['PUT', '/owed/some-id.json'], ['PUT', '/lanes/a.json'], ['PUT', '/lanes/a.now'],
    ['PUT', '/inbox/..%2F..%2Fevil.json'], ['PUT', '/owed/..%2Fx.answer.json'], ['PUT', '/answered/x.answer.json'],
    ['PUT', '/dives/FEAT-1-x.taken'], ['PUT', '/items/x.taken.json'], ['PUT', '/items/..%2Fx.json'], ['DELETE', '/items/ductTape.json'], ['PUT', '/dives/..%2Fx.answers.json'], ['DELETE', '/dives/FEAT-1-x.answers.json'],
    ['DELETE', '/owed/some-id.answer.json'], ['DELETE', '/lanes/a.now'], ['POST', `/inbox/${id}.json`],
  ]) assert.equal((await req(m, p, '{}')).status, 403, `${m} ${p} must be refused`);
  assert.equal((await req('PUT', `/inbox/${id}.json`, 'not json')).status, 400);
  assert.equal(JSON.parse(readFileSync(join(dir, 'inbox', `${id}.json`), 'utf8')).text, 'hello', 'a bad PUT must not clobber the file');
  assert.ok(!existsSync(join(dir, '..', 'evil.json')));
  // deleting an inbox item takes its reply with it
  assert.equal((await req('DELETE', `/inbox/${id}.json`)).status, 200);
  d = await (await req('GET', '')).json();
  assert.deepEqual(d.inbox, {});
  // /file: served inside the folder, refused everywhere else
  const file = (p, method = 'GET') => fetch(`http://localhost:${port}/file?p=${encodeURIComponent(p)}`, { method });
  assert.equal((await file(join(fr, 'wip', 'sheet.png'))).status, 200);
  const md = await file(join(fr, 'wip', 'note.md'));
  assert.equal(md.status, 200); assert.equal(await md.text(), '# hi'); assert.equal(md.headers.get('content-security-policy'), 'sandbox');
  for (const [p, why] of [
    [join(out, 'secret.txt'), 'outside the folder'], [join(fr, 'wip', 'link.txt'), 'symlink out'], [fr + '/wip/../../' + out.split('/').pop() + '/secret.txt', 'dot-dot escape'],
    [join(fr, '.git', 'config.txt'), 'inside .git'], [join(fr, 'wip', '.env.txt'), 'dotfile'], [join(fr, 'wip', 'x.sh'), 'type not served'],
    ['wip/sheet.png', 'relative path'], [fr, 'a directory'], ['/etc/hosts', '/etc'],
  ]) assert.ok([403, 404].includes((await file(p)).status), `/file must refuse ${why}`);
  assert.equal((await file(join(fr, 'wip', 'sheet.png'), 'POST')).status, 403);
  console.log('data-api: PASS');
} finally { srv.kill(); for (const d of [dir, fr, out]) rmSync(d, { recursive: true, force: true }); }
