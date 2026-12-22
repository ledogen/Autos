/**
 * test/trailer-cut.mjs: assembles the trailer from the clips of test/trailer-film.mjs. Not a gate.
 *   node test/trailer-cut.mjs [--dir=wip/trailer] [--name=roamer-rough-v3] [--no-banners]
 * Reads <dir>/clips, writes <dir>/<name>.mp4 (1080p60), <name>-720p.mp4 (720p30) and one PNG per banner in <dir>/banners.
 * The grid (DEC-815, DEC-818, DEC-824): one beat = 0.6 s (100 bpm) from 0.0, and every cut and banner is on it.
 * To re-word, move or drop a banner, edit BANNERS and run this again: no clip is touched. (v1's list is in git, 37f0daa1^; v2's, 4a032736.)
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const dir = resolve(arg('dir', 'wip/trailer')), clips = join(dir, 'clips'), out = join(dir, arg('name', 'roamer-rough-v3'))
const FF = process.env.FFMPEG ?? 'ffmpeg', B = 0.6

// [clip, in point (s), length (beats), sound level (dB), { fade: sound fades (s), black: picture black, the clip's sound runs on }]
const CUT = [
  ['valley', 0, 8, 12, { fade: 0.6 }],
  ['strap', 0, 4, 8], ['card', 0, 2, 14], ['strap', 2.1, 3, 8], ['map', 0.4, 2, 14],
  ['piano', 0.6, 7], ['piano2', 3.1, 3],
  ['paid', 8.4, 3], ['result', 8.2, 2],
  ['bay', 0.6, 8, 10],
  ['camp', 0.6, 7, 8],
  ['job2', 0.4, 3, 6], ['job2', 8, 3, 6],
  ['haul', 0.3, 4], ['road2', 2.6, 2], ['haul', 15.4, 3], ['haul2', 3.7, 3], ['spill', 0.9, 6],
  ['wreck', 1.9, 2.5], ['wreck', 3.4, 3.5, 6], ['wreck', 5.5, 6, 5, { black: true }],   // one take; the skid is lifted 6 dB, since the throttle is shut there
]
const TITLE = 10   // beats
// [text, first beat, beats on screen, look]
const BANNERS = [
  ['TAKE A JOB', 8, 4], ['MAKE A DELIVERY', 19, 4], ['GET PAID', 29, 3], ['UPGRADE THE RIG', 35, 5], ['GO CAMPING', 43, 5], ['TAKE ANOTHER JOB', 49, 6],
  ['KEEP IT TOGETHER', 56, 5], ["DON'T WRECK", 73, 4],
]
/** Banner looks: css on the 1920 x 1080 frame. `lower` = the plate at bottom left; `card` = the words alone on a full paper frame. */
const LOOKS = {
  lower: '.p{position:absolute;left:96px;bottom:96px;padding:22px 34px;font-size:64px;box-shadow:0 0 0 3px #2B2620}',
  card: '.p{position:absolute;inset:0;display:grid;place-items:center;font-size:112px}',
}

let t = 0
for (const [c, i, n, , o] of CUT) { console.log(`${(t * B).toFixed(1).padStart(5)}  beat ${String(t).padStart(3)}  ${(o?.black ? '(black) ' : '') + c} ${i.toFixed(2)} +${(n * B).toFixed(1)}`); t += n }
console.log(`${(t * B).toFixed(1).padStart(5)}  beat ${String(t).padStart(3)}  title +${(TITLE * B).toFixed(1)}, ends ${((t + TITLE) * B).toFixed(1)}`)

const args = [], f = []
CUT.forEach(([c, i, beats, db = 0, { fade = 0.03, black } = {}], n) => {
  args.push('-i', join(clips, c + '.mp4'))
  const d = beats * B, a = Math.round(i * 60), N = Math.round(d * 60)
  const joinIn = n && CUT[n - 1][0] === c && Math.abs(CUT[n - 1][1] + CUT[n - 1][2] * B - i) < 0.02   // the same clip running on: no dip in its sound
  const out_ = black && CUT[n + 1]?.[4]?.black !== true ? 0.8 : fade   // the last sound over black dies away
  const joinOut = CUT[n + 1]?.[0] === c && Math.abs(i + d - CUT[n + 1][1]) < 0.02
  f.push(black ? `color=black:s=1920x1080:r=60:d=${d},format=yuv420p[v${n}]`
    : `[${n}:v]fps=60,trim=start_frame=${a}:end_frame=${a + N},setpts=PTS-STARTPTS,format=yuv420p${n ? '' : ',fade=in:d=1.2'}[v${n}]`)
  f.push(`[${n}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=${i}:${i + d},asetpts=PTS-STARTPTS,apad=whole_dur=${d},volume=${db}dB${joinIn ? '' : `,afade=in:d=${n ? fade : 1.2}`}${joinOut ? '' : `,afade=out:st=${d - out_}:d=${out_}`}[a${n}]`)
})
const n = CUT.length, all = [...Array(n + 1).keys()]
args.push('-loop', '1', '-framerate', '60', '-t', `${TITLE * B}`, '-i', join(clips, 'title.png'))
f.push(`[${n}:v]scale=1920:1080,format=yuv420p,setpts=PTS-STARTPTS[v${n}]`, `anullsrc=r=48000:cl=stereo:d=${TITLE * B}[a${n}]`)
f.push(all.map(k => `[v${k}][a${k}]`).join('') + `concat=n=${n + 1}:v=1:a=1[b0][m]`, '[m]alimiter=limit=0.9:level=0[a]')

let last = 'b0'
if (!process.argv.includes('--no-banners')) {
  mkdirSync(join(dir, 'banners'), { recursive: true })
  BANNERS.forEach(([text, at, beats, look = 'lower'], k) => {
    const png = join(dir, 'banners', `${k + 1}-${text.toLowerCase().replace(/[^a-z]+/g, '-')}.png`), html = join(tmpdir(), 'trailer-banner.html')
    writeFileSync(html, `<!doctype html><meta charset=utf-8><style>@font-face{font-family:J;src:url('file://${resolve('assets/fonts/jetbrains-mono.woff2')}');font-weight:100 800}
      body{margin:0;overflow:hidden}.p{background:#F4ECD6;color:#556B1C;font-family:J;font-weight:800;letter-spacing:.3em;text-indent:.3em;line-height:1.15;white-space:nowrap}${LOOKS[look]}</style><div class=p>${text}</div>`)
    execFileSync(process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--hide-scrollbars', '--force-device-scale-factor=1', '--allow-file-access-from-files', '--default-background-color=00000000',
      '--virtual-time-budget=3000', `--user-data-dir=${join(tmpdir(), 'trailer-banner-chrome')}`, '--window-size=1920,1080', `--screenshot=${png}`, `file://${html}`], { stdio: 'ignore' })
    args.push('-i', png)
    f.push(`[${last}][${n + 1 + k}:v]overlay=enable='between(t,${at * B - 0.001},${(at + beats) * B - 0.01})'[b${k + 1}]`); last = `b${k + 1}`   // cut in, cut out: no fade
  })
}
const x264 = (...a) => ['-c:v', 'libx264', ...a, '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-c:a', 'aac', '-b:a']
execFileSync(FF, ['-v', 'error', '-y', ...args, '-filter_complex', f.join(';'), '-map', `[${last}]`, '-map', '[a]', '-r', '60', ...x264('-preset', 'slow', '-crf', '17'), '256k', out + '.mp4'], { stdio: 'inherit' })
execFileSync(FF, ['-v', 'error', '-y', '-i', out + '.mp4', '-vf', 'scale=1280:720', '-r', '30', ...x264('-preset', 'slow', '-crf', '26'), '128k', out + '-720p.mp4'], { stdio: 'inherit' })
