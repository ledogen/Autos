// desktop/build.mjs: `node desktop/build.mjs` = dist/ + host.cc → wip/desktop/TheRoamer/ (what a Steam depot holds) and a .zip.
//
// Installs nothing on the machine: the compiler (Zig's bundled clang, which cross-compiles to Windows from any OS) and
// Microsoft's WebView2 SDK are downloaded once into wip/desktop/cache/ and checked against the hashes below.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, '..')
const OUT = join(ROOT, 'wip/desktop'), CACHE = join(OUT, 'cache'), APP = join(OUT, 'TheRoamer')

const ZIG = '0.17.1'
const ZIGS = {
  'darwin-arm64': ['aarch64-macos', 'tar.xz', '75f1bc7a1e9852f17ec9a0c1895f767c4ec56d46bc8a834920eece1d0359dd8d'],
  'win32-x64': ['x86_64-windows', 'zip', 'b03f477a1943673e02aca0f570e8030dffd536ce1f45cbc4d3326ec31159562e'],
  'linux-x64': ['x86_64-linux', 'tar.xz', '3581863e3cbcfd0fce0efc682ce7e9e93da96668a977791d356a26d2a7e9b17a'],
}
const WEBVIEW2 = '1.0.4402.50'
const WEBVIEW2_SHA = 'ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b'

const run = (cmd, args, cwd = ROOT) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, ZIG_GLOBAL_CACHE_DIR: join(CACHE, 'zig-cache'), ZIG_LOCAL_CACHE_DIR: join(CACHE, 'zig-cache') } })

/** Download once into the cache; `sha` null = a file Microsoft updates in place (signed by them, not pinnable). */
async function get (url, name, sha) {
  const f = join(CACHE, name)
  if (!existsSync(f)) {
    const r = await fetch(url)
    if (!r.ok) throw new Error(`${r.status} ${url}`)
    writeFileSync(f, Buffer.from(await r.arrayBuffer()))
  }
  if (sha && createHash('sha256').update(readFileSync(f)).digest('hex') !== sha) { rmSync(f); throw new Error(`wrong hash: ${url}`) }
  return f
}
const unpack = (file, dir, ...args) => {   // bsdtar (macOS, Windows 10+) reads zip and tar.xz alike
  if (existsSync(dir)) return
  mkdirSync(dir, { recursive: true })
  try { run('tar', ['-xf', file, '-C', dir, ...args]) } catch (e) { rmSync(dir, { recursive: true }); throw e }
}

mkdirSync(CACHE, { recursive: true })
const plat = ZIGS[`${process.platform}-${process.arch}`]
if (!plat) throw new Error(`no compiler listed for ${process.platform}-${process.arch}: add its hash from ziglang.org/download`)
const zigName = `zig-${plat[0]}-${ZIG}`
unpack(await get(`https://ziglang.org/download/${ZIG}/${zigName}.${plat[1]}`, `${zigName}.${plat[1]}`, plat[2]), join(CACHE, 'zig'), '--strip-components', '1')
unpack(await get(`https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/${WEBVIEW2}/microsoft.web.webview2.${WEBVIEW2}.nupkg`, 'webview2.nupkg', WEBVIEW2_SHA), join(CACHE, 'sdk'), 'build', 'LICENSE.txt')
const setup = await get('https://go.microsoft.com/fwlink/p/?LinkId=2124703', 'MicrosoftEdgeWebview2Setup.exe', null)
const zig = join(CACHE, 'zig', process.platform === 'win32' ? 'zig.exe' : 'zig'), sdk = join(CACHE, 'sdk/build/native')

run(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'warn'])

rmSync(APP, { recursive: true, force: true })
mkdirSync(join(APP, 'licenses'), { recursive: true })
run(zig, ['rc', '--', join(HERE, 'host.rc'), join(CACHE, 'host.res')], HERE)
run(zig, ['c++', '-target', 'x86_64-windows-gnu', '-std=c++17', '-Os', '-s', '-fno-exceptions', '-fno-rtti', '-municode', '-Wl,--subsystem,windows', '-Wall', '-Wno-unknown-pragmas',
  '-I', HERE, '-I', join(sdk, 'include'), join(HERE, 'host.cc'), join(CACHE, 'host.res'), join(sdk, 'x64/WebView2Loader.dll.lib'),
  '-lole32', '-lshell32', '-luser32', '-lgdi32', '-luuid', '-o', join(APP, 'TheRoamer.exe')])
rmSync(join(APP, 'TheRoamer.pdb'), { force: true })
cpSync(join(sdk, 'x64/WebView2Loader.dll'), join(APP, 'WebView2Loader.dll'))
cpSync(join(CACHE, 'sdk/LICENSE.txt'), join(APP, 'licenses/WebView2.txt'))
cpSync(setup, join(APP, 'MicrosoftEdgeWebview2Setup.exe'))
// dist/test and dist/vendor are the Pages site's diagnostic pages, not the game
const skip = ['test', 'vendor'].map((d) => join(ROOT, 'dist', d))
cpSync(join(ROOT, 'dist'), join(APP, 'game'), { recursive: true, filter: (p) => !skip.some((d) => p === d || p.startsWith(d + sep)) })

const zip = join(OUT, 'TheRoamer-win64.zip')
rmSync(zip, { force: true })
// bsdtar writes a zip from the .zip name; GNU tar (Linux) cannot, and the folder is what Steam takes anyway
if (process.platform !== 'linux') run('tar', ['-a', '-cf', zip, 'TheRoamer'], OUT)

const size = (p) => statSync(p).isDirectory() ? readdirSync(p).reduce((n, f) => n + size(join(p, f)), 0) : statSync(p).size
const mb = (p) => (size(p) / 1e6).toFixed(2) + ' MB'
console.log(`TheRoamer.exe ${mb(join(APP, 'TheRoamer.exe'))} · folder ${mb(APP)} (game ${mb(join(APP, 'game'))}) · zip ${existsSync(zip) ? mb(zip) : 'none'}`)
