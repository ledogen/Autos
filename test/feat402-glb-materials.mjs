// test/feat402-glb-materials.mjs — FEAT-402 paper-study probe (pure node, not a gate).
// Which shipped model materials would pick up a sky reflection (image-based specular) at all? GLTFLoader makes every
// .glb material a MeshStandardMaterial, so each takes scene.environment; how visible the reflection is depends on its
// roughness (and the ~4 % dielectric reflectance at metalness 0, rising to 100 % at grazing angles: Fresnel).
// Reads the JSON chunk of every assets/models/*.glb and buckets the materials by roughness.
//   node test/feat402-glb-materials.mjs
import { readdirSync, readFileSync } from 'node:fs'
const dir = new URL('../assets/models/', import.meta.url)
const buckets = { 'glass/blend (any roughness)': [], 'rough < 0.4 (mirror-ish)': [], '0.4 to 0.6 (soft sheen)': [], '0.6 to 0.8 (faint)': [], '0.8 and up (none visible)': [] }
let files = 0, mats = 0, metal = 0
for (const f of readdirSync(dir).filter(f => f.endsWith('.glb'))) {
  const b = readFileSync(new URL(f, dir)), len = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + len))
  files++
  for (const m of j.materials ?? []) {
    mats++
    const p = m.pbrMetallicRoughness ?? {}, r = p.roughnessFactor ?? 1, mt = p.metallicFactor ?? 1
    if (mt > 0.2) metal++
    const tag = `${f.replace('.glb', '')}:${m.name}`
    if (m.alphaMode === 'BLEND') buckets['glass/blend (any roughness)'].push(tag)
    else if (r < 0.4) buckets['rough < 0.4 (mirror-ish)'].push(tag)
    else if (r < 0.6) buckets['0.4 to 0.6 (soft sheen)'].push(tag)
    else if (r < 0.8) buckets['0.6 to 0.8 (faint)'].push(tag)
    else buckets['0.8 and up (none visible)'].push(tag)
  }
}
console.log(`${files} models, ${mats} materials, ${metal} with metalness > 0.2 (glTF's default metalness is 1 when unset)`)
for (const [k, v] of Object.entries(buckets)) console.log(`${k.padEnd(30)} ${String(v.length).padStart(4)}  ${v.slice(0, 8).join(', ')}${v.length > 8 ? ' …' : ''}`)
