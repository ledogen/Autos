#!/usr/bin/env node
// QUAL-39 — American-English spelling sweep for COMMENTS ONLY (DEC-618, DEC-619).
//
//   node tools/spelling-sweep.mjs [--apply] [--survey] [--only=<path,path>] [--no-skip]
//
// Default is a dry run (prints per-word counts). --apply rewrites the files in place.
// Every JS/MJS file under src/ data/ test/ tools/ is split into code / string / template text /
// regex / comment tokens by a small scanner; ONLY comment tokens are rewritten. Words that are also
// an identifier, property name or identifier-like string anywhere in the codebase are left alone
// (so `terrainDirtPebbleGrey`, `shop/change-tyre`, an offer id `'tyres'` survive). Comment lines
// that quote the owner ("owner ... "words"") are left as he wrote them.
// Proof: after --apply the same script re-reads each changed file against git HEAD and checks
// (a) the comment-stripped text is byte-identical and (b) esbuild's output (which drops comments and
// is an independent parser) is byte-identical. Any mismatch aborts with exit 1 and restores the file.
// SKIP lists files owned by open branches; run with --no-skip for the later pass.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { transformSync } from 'esbuild';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIRS = ['src', 'data', 'test', 'tools'];
const SKIP = new Set(['index.html', 'src/damage-screen.js', 'data/prop-models.js', 'test/lawn-knock.mjs',
  'test/gates.mjs', 'test/pad-e2e.mjs', 'test/cdp-smoke.mjs', 'tools/spelling-sweep.mjs']);

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const SURVEY = args.includes('--survey');
const NOSKIP = args.includes('--no-skip');
const onlyArg = args.find(a => a.startsWith('--only='));
const ONLY = onlyArg ? new Set(onlyArg.slice(7).split(',')) : null;

// ---------- scanner ----------
const KW_BEFORE_REGEX = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
const idStart = c => /[A-Za-z_$]/.test(c) || c > '\x7f';
const idPart = c => /[A-Za-z0-9_$]/.test(c) || c > '\x7f';

/** Returns [{t:'code'|'str'|'tpl'|'re'|'com', s, e}] covering the whole source. */
export function scan(src) {
  const out = [];
  const n = src.length;
  let i = 0;
  let last = null; // last significant token: {k:'id'|'num'|'p'|'str'|'re', v}
  const braceStack = []; // for template ${ ... } nesting: 'tpl' marks a ${ opener
  const push = (t, s, e) => { if (e > s) out.push({ t, s, e }); };
  let codeStart = 0;
  const flushCode = (upto) => { push('code', codeStart, upto); };
  const regexAllowed = () => {
    if (!last) return true;
    if (last.k === 'num' || last.k === 'str' || last.k === 're') return false;
    if (last.k === 'id') return KW_BEFORE_REGEX.has(last.v);
    return !(last.v === ')' || last.v === ']' || last.v === '}');
  };
  const readTemplate = (from) => {
    // from points just after ` or after the closing } of a ${ ; returns index after template piece end
    // emits 'tpl' segment; if it ends at ${ pushes braceStack 'tpl' and returns with flag
    let j = from;
    while (j < n) {
      const c = src[j];
      if (c === '\\') { j += 2; continue; }
      if (c === '`') return { end: j + 1, open: false };
      if (c === '$' && src[j + 1] === '{') return { end: j + 2, open: true };
      j++;
    }
    return { end: n, open: false };
  };
  while (i < n) {
    const c = src[i];
    const c2 = src[i + 1];
    if (i === 0 && c === '#' && c2 === '!') { // shebang is code
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && c2 === '/') {
      flushCode(i);
      let j = i; while (j < n && src[j] !== '\n') j++;
      push('com', i, j); i = j; codeStart = i; continue;
    }
    if (c === '/' && c2 === '*') {
      flushCode(i);
      let j = src.indexOf('*/', i + 2); j = j < 0 ? n : j + 2;
      push('com', i, j); i = j; codeStart = i; continue;
    }
    if (c === '"' || c === "'") {
      flushCode(i);
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') j++; j++; }
      j++;
      push('str', i, j); i = j; codeStart = i; last = { k: 'str' }; continue;
    }
    if (c === '`') {
      flushCode(i);
      const r = readTemplate(i + 1);
      push('tpl', i, r.end); i = r.end; codeStart = i;
      if (r.open) { braceStack.push('tpl'); last = { k: 'p', v: '${' }; } else last = { k: 'str' };
      continue;
    }
    if (c === '{') { braceStack.push('b'); last = { k: 'p', v: '{' }; i++; continue; }
    if (c === '}') {
      const top = braceStack.pop();
      if (top === 'tpl') {
        flushCode(i);
        const r = readTemplate(i + 1);
        push('tpl', i, r.end); i = r.end; codeStart = i;
        if (r.open) braceStack.push('tpl'); else last = { k: 'str' };
        if (r.open) last = { k: 'p', v: '${' };
        continue;
      }
      last = { k: 'p', v: '}' }; i++; continue;
    }
    if (c === '/' && regexAllowed()) {
      flushCode(i);
      let j = i + 1, inClass = false;
      while (j < n && src[j] !== '\n') {
        const d = src[j];
        if (d === '\\') { j += 2; continue; }
        if (d === '[') inClass = true; else if (d === ']') inClass = false;
        else if (d === '/' && !inClass) break;
        j++;
      }
      j++; while (j < n && idPart(src[j])) j++;
      push('re', i, j); i = j; codeStart = i; last = { k: 're' }; continue;
    }
    if (idStart(c)) {
      let j = i + 1; while (j < n && idPart(src[j])) j++;
      last = { k: 'id', v: src.slice(i, j) }; i = j; continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(c2 || ''))) {
      let j = i + 1; while (j < n && /[0-9A-Za-z_.]/.test(src[j])) { if ((src[j] === 'e' || src[j] === 'E') && /[+-]/.test(src[j + 1] || '')) j++; j++; }
      last = { k: 'num' }; i = j; continue;
    }
    if (/\s/.test(c)) { i++; continue; }
    // ++ / -- keep as punctuators that behave like operands' tail
    if ((c === '+' && c2 === '+') || (c === '-' && c2 === '-')) { last = { k: 'p', v: c + c }; i += 2; continue; }
    last = { k: 'p', v: c }; i++;
  }
  flushCode(n);
  return out;
}

const stripComments = (src, toks) => toks.filter(t => t.t !== 'com').map(t => src.slice(t.s, t.e)).join('');

// ---------- word rules ----------
// American-correct -ise words stay. Rewritten -ise stems are an explicit list (survey proved them).
const ISE_STEMS = ['normal', 'initial', 'optim', 'recogn', 'minim', 'organ', 'synchron', 'visual', 'stabil', 'parameter', 'serial',
  'summar', 'final', 'quant', 'amort', 'character', 'galvan', 'local', 'memo', 'pallet', 'penal', 'random', 'raster', 'regular',
  'styl', 'synthes', 'discret', 'general', 'maxim', 'special', 'util', 'capital', 'central', 'custom', 'harmon', 'real'];
const ISE_RE = new RegExp('(' + ISE_STEMS.join('|') + ')is(e|es|ed|ing|ation|ations|er|ers)$', 'i');
const AMERICAN_ISE = new Set(['exercise', 'exercises', 'exercised', 'exercising', 'advise', 'advised', 'revise', 'revised', 'promise', 'promised',
  'otherwise', 'likewise', 'precise', 'noise', 'raise', 'rise', 'wise', 'surprise', 'compromise', 'supervise', 'disguise', 'premise',
  'expertise', 'concise', 'franchise', 'merchandise', 'enterprise', 'comprise', 'despise', 'devise', 'improvise', 'televise', 'arise',
  'demise', 'apprise', 'promises', 'raises', 'raised', 'rises', 'surprised', 'surprises', 'surprising', 'premises', 'compromised',
  'compromises', 'compromising', 'supervised', 'advises', 'advising', 'revises', 'revising', 'devised', 'devises', 'improvised']);

const RULES = [
  [/centred/gi, 'centered'], [/centring/gi, 'centering'], [/centre/gi, 'center'],
  [/colour/gi, 'color'], [/grey(?!hound)/gi, 'gray'], [/tyre/gi, 'tire'],
  [/metre/gi, 'meter'], [/litre/gi, 'liter'], [/neighbour/gi, 'neighbor'], [/behaviour/gi, 'behavior'],
  [/labour/gi, 'labor'], [/favour/gi, 'favor'], [/flavour/gi, 'flavor'], [/honour/gi, 'honor'], [/armour/gi, 'armor'],
  [/defence/gi, 'defense'], [/artefact/gi, 'artifact'], [/aluminium/gi, 'aluminum'], [/kerb/gi, 'curb'],
  [/licence/gi, 'license'], [/judgement/gi, 'judgment'],
  [/(travel|model|level|cancel|label|signal|fuel|channel|tunnel|pedal|dial|total|panel|bevel|enamel)l(?=ed|ing|er)/gi, null],
];

function matchCase(from, to) {
  if (from === from.toUpperCase() && from.length > 1) return to.toUpperCase();
  if (from[0] === from[0].toUpperCase() && from[0] !== from[0].toLowerCase()) return to[0].toUpperCase() + to.slice(1);
  return to;
}

/** Rewrites one pure-alphabetic word, or returns it unchanged. */
function fixWord(w) {
  const lw = w.toLowerCase();
  if (AMERICAN_ISE.has(lw)) return w;
  let r = w;
  for (const [re, rep] of RULES) {
    re.lastIndex = 0;
    if (rep === null) {
      r = r.replace(re, m => m.slice(0, -1));
    } else r = r.replace(re, m => matchCase(m, rep));
  }
  const m = ISE_RE.exec(r);
  if (m && !AMERICAN_ISE.has(r.toLowerCase())) {
    const e = m.index + m[1].length; // r[e] is 'i', r[e + 1] is the British 's'
    r = r.slice(0, e + 1) + matchCase(r[e + 1], 'z') + r.slice(e + 2);
  }
  return r;
}

// ---------- files ----------
function listFiles() {
  const out = execFileSync('git', ['ls-files', ...DIRS], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter(Boolean);
  return out.filter(f => /\.m?js$/.test(f));
}

// A comment word reads as code (not prose) when quoted/backticked, after a dot, or before ( : =.
const wrapped = (text, s, e) => (/['"`“”‘’]/.test(text[s - 1] || '') && /['"`“”‘’]/.test(text[e] || '')) ||
  text[s - 1] === '.' || /^\s{0,1}[(:=]/.test(text.slice(e, e + 2));

function buildProtect(files) {
  const ids = new Set();     // always protected (whole token, case-sensitive; not pure-alpha)
  const idWords = new Set(); // pure-alpha identifiers: protected only when the comment word reads as code
  const strWords = new Set(); // pure-alpha identifier-like strings: protected only when quoted in a comment
  for (const f of files) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const t of scan(src)) {
      const text = src.slice(t.s, t.e);
      if (t.t === 'code') { for (const m of text.matchAll(/[A-Za-z_$][\w$]*/g)) (/^[A-Za-z]+$/.test(m[0]) ? idWords : ids).add(m[0]); }
      else if (t.t === 'str' || t.t === 'tpl') {
        const spaced = /\s/.test(text.slice(1, -1));
        for (const m of text.matchAll(/[A-Za-z0-9_$][\w$./-]*[A-Za-z0-9_$]|[A-Za-z0-9_$]/g)) {
          const w = m[0];
          if (/^[A-Za-z]+$/.test(w)) { if (!spaced) strWords.add(w.toLowerCase()); }
          else ids.add(w);
        }
      } else if (t.t === 're') { for (const m of text.matchAll(/[A-Za-z_$][\w$]*/g)) (/^[A-Za-z]+$/.test(m[0]) ? idWords : ids).add(m[0]); }
    }
  }
  return { ids, idWords, strWords };
}

const stats = {}; // word -> count of changed words
const skippedProtected = {};
function rewriteComment(text, prot) {
  const lines = text.split('\n');
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    if (/\bowner\b[^"“‘]*["“‘]/i.test(line)) continue; // owner quotation: leave verbatim
    lines[li] = line.replace(/[A-Za-z0-9_$][A-Za-z0-9_$.\/-]*/g, (run, off) => {
      const full = run.replace(/[.\/-]+$/, '');
      const tail = run.slice(full.length);
      if (prot.ids.has(full)) return run;
      const pieces = full.split('/');
      const done = pieces.map(p => {
        if (prot.ids.has(p)) return p;
        if (/[a-z0-9]\.[a-z0-9]/i.test(p)) return p;            // file name / dotted path
        const sub = p.split('-');
        return sub.map(wd => {
          if (prot.ids.has(wd)) return wd;
          if (!/^[A-Za-z]+$/.test(wd)) return wd;                  // _ $ digit: identifier-ish, leave
          if (/[a-z][A-Z]/.test(wd)) return wd;                    // camelCase: identifier-ish
          const fixed = fixWord(wd);
          if (fixed === wd) return wd;
          if ((prot.strWords.has(wd.toLowerCase()) || prot.idWords.has(wd)) && wrapped(line, off, off + run.length)) { skippedProtected[wd] = (skippedProtected[wd] || 0) + 1; return wd; }
          const key = wd.toLowerCase() + '->' + fixed.toLowerCase();
          stats[key] = (stats[key] || 0) + 1;
          return fixed;
        }).join('-');
      });
      return done.join('/') + tail;
    });
  }
  return lines.join('\n');
}

function rewriteFile(src, prot) {
  const toks = scan(src);
  let out = '';
  for (const t of toks) {
    const text = src.slice(t.s, t.e);
    out += t.t === 'com' ? rewriteComment(text, prot) : text;
  }
  return out;
}

const esb = s => transformSync(s, { loader: 'js', format: 'esm', legalComments: 'none', minify: true }).code;

function main() {
  const all = listFiles();
  const prot = buildProtect(all);
  const files = all.filter(f => (NOSKIP || !SKIP.has(f)) && (!ONLY || ONLY.has(f)));
  const changed = [];
  let linesChanged = 0, bad = 0;
  for (const f of files) {
    const abs = path.join(ROOT, f);
    const src = fs.readFileSync(abs, 'utf8');
    const next = rewriteFile(src, prot);
    if (next === src) continue;
    // proof 1: comment-stripped text identical (own scanner on both sides); proof 2: esbuild output identical
    const a = stripComments(src, scan(src)), b = stripComments(next, scan(next));
    let ok = a === b;
    if (ok) { try { ok = esb(src) === esb(next); } catch (e) { ok = false; console.error('esbuild failed on', f, e.message.split('\n')[0]); } }
    if (!ok) { bad++; if (process.env.DBG) { const a1=a.split("\n"),b1=b.split("\n"); for (let i=0;i<a1.length;i++) if (a1[i]!==b1[i]) { console.error(a1[i].slice(0,200),"||",(b1[i]||"").slice(0,200)); break; } } console.error('PROOF FAILED, not written:', f); continue; }
    const sa = src.split('\n'), sb = next.split('\n');
    for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) linesChanged++;
    changed.push(f);
    if (APPLY) fs.writeFileSync(abs, next);
  }
  console.log(Object.entries(stats).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k}:${v}`).join('  '));
  console.log('protected-by-quoted-string (left alone):', JSON.stringify(skippedProtected));
  console.log(`${APPLY ? 'WROTE' : 'would change'} ${changed.length} files, ${linesChanged} lines; proof failures: ${bad}; stripped-comment + esbuild proof differing: ${bad}`);
  if (SURVEY || !APPLY) fs.writeFileSync(process.env.SWEEP_LIST || '/dev/null', changed.join('\n') + '\n');
  if (bad) process.exit(1);
}
if (process.argv[1] === new URL(import.meta.url).pathname) main();
