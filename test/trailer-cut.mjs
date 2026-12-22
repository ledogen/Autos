/**
 * test/trailer-cut.mjs: assembles the trailer from the clips of test/trailer-film.mjs. Not a gate.
 *   node test/trailer-cut.mjs [--clips=wip/trailer/clips] [--out=wip/trailer/roamer-rough-v1.mp4]
 * The grid (DEC-815): 0-12 s free; one beat = 0.6 s (100 bpm) from 12.0, so every later cut is 12 + 0.6 n; the title takes the beat at 40.2.
 */
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const clips = arg('clips', 'wip/trailer/clips'), out = arg('out', 'wip/trailer/roamer-rough-v1.mp4')
// [clip, in point (s), length (s), sound level (dB), sound fades (s)]
const CUT = [
  ['valley', 0, 4.2, 12, 0.6], ['pond', 1, 4.2, 12, 0.6], ['cab', 4, 3.6, 3, 0.3],
  ['lift', 0, 3.6, 10], ['dyno', 0.3, 2.4, 14], ['bay', 1.15, 1.8, 10],
  ['road2', 9, 1.8], ['road', 10, 1.8], ['road', 12.4, 1.8], ['dip', 2.9, 1.8], ['road2', 3.6, 1.2], ['road', 22.2, 1.8], ['road', 6, 1.2],
  ['ditch', 1.7, 1.8], ['ditch', 3.55, 1.8],
  ['fly', 0.5, 1.2], ['fly2', 1.7, 1.2], ['fly2', 2.9, 1.8], ['fly', 4.65, 1.2],
]
const TITLE = 4.8
let t = 0; for (const [c, i, d] of CUT) { console.log(`${t.toFixed(1).padStart(5)}  ${c.padEnd(8)} ${i.toFixed(2)} +${d}`); t += d }
console.log(`${t.toFixed(1).padStart(5)}  title    ${TITLE}`)

const args = [], f = []
CUT.forEach(([c, i, d, db = 0, fade = 0.03], n) => {
  args.push('-i', join(clips, c + '.mp4'))
  const a = Math.round(i * 60), N = Math.round(d * 60)
  f.push(`[${n}:v]fps=60,trim=start_frame=${a}:end_frame=${a + N},setpts=PTS-STARTPTS,format=yuv420p${n ? '' : ',fade=in:d=1.2'}[v${n}]`)
  f.push(`[${n}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=${i}:${i + d},asetpts=PTS-STARTPTS,apad=whole_dur=${d},volume=${db}dB,afade=in:d=${n ? fade : 1.2},afade=out:st=${d - fade}:d=${fade}[a${n}]`)
})
const n = CUT.length, [lc, li, ld] = CUT[n - 1]
args.push('-loop', '1', '-framerate', '60', '-t', `${TITLE}`, '-i', join(clips, 'title.png'), '-i', join(clips, lc + '.mp4'))
f.push(`[${n}:v]scale=1920:1080,format=yuv420p,setpts=PTS-STARTPTS[v${n}]`)   // under the title: the last clip's sound dies away
f.push(`[${n + 1}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=${li + ld}:${li + ld + 1},asetpts=PTS-STARTPTS,volume=-6dB,afade=out:d=1,apad=whole_dur=${TITLE}[a${n}]`)
const all = [...Array(n + 1).keys()]
f.push(all.map(k => `[v${k}][a${k}]`).join('') + `concat=n=${n + 1}:v=1:a=1[v][m]`, '[m]alimiter=limit=0.9:level=0[a]')
execFileSync(process.env.FFMPEG ?? 'ffmpeg', ['-v', 'error', '-y', ...args, '-filter_complex', f.join(';'), '-map', '[v]', '-map', '[a]', '-r', '60', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-c:a', 'aac', '-b:a', '256k', out], { stdio: 'inherit' })
