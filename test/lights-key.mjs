// test/lights-key.mjs — DEC-771: the HUD key strip names the headlights key (L), and the L key still
// cycles the lamps. Pure node: reads index.html / src text only.
import { readFileSync } from 'node:fs'
import assert from 'node:assert'
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const row = html.match(/<div class="hud-row" id="lights-row"[\s\S]*?<\/div>\s*<\/div>/)?.[0]
assert(row, 'lights-row missing from #hud-icons')
assert(/<span class="keycap">L<\/span>/.test(row), 'lights row must carry the L keycap')
assert(html.indexOf('id="lights-row"') > html.indexOf('id="hud-icons"'), 'lights-row must sit in the icon column')
assert(/key === 'l'/.test(readFileSync(new URL('../src/vehicle-model.js', import.meta.url), 'utf8')), 'vehicle-model.js no longer binds L')
const pad = readFileSync(new URL('../src/gamepad.js', import.meta.url), 'utf8')
assert(/action: 'headlights',\s+key: 'l'/.test(pad), 'pad headlights binding (left stick click) must still send L')
console.log('PASS lights-key')
