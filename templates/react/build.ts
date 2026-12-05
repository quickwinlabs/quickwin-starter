/// <reference types="node" />
// 构建链：tsc 类型检查 → rolldown 打包 → 图标盖进底座 exe → brotli 内嵌
// 完整版：dist/app.exe（单文件，动态 import 全内联）
// live 版：设 LIVE_BASE（环境变量，或改下面常量）额外产 dist-live/
//         （entry.js + chunk-*.js + app-live.exe，后者只内嵌远程 loader，启动时拉最新代码）
// 图标：assets/icon.svg 现场渲染，无生成产物；必须在嵌 JS 之前（resedit 重写 PE 不保留尾部数据）
// 内嵌格式：[exe][brotli(js)][u32 长度]["QWBR"]，运行时据此定位
// 用法：node build.ts [--base=x64]，默认 x86-nowasm
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { brotliCompressSync } from 'node:zlib'
import { rolldown } from 'rolldown'
import { setIcon } from './icon.ts'         // Node 类型剥离直接跑 .ts，故带扩展名

// 底座 → 包内的预备 exe（不带 -nowasm 即带 WebAssembly）
const BASES = {
    'x64': 'qwin.exe',                      // x64 全功能
    'x64-nowasm': 'qwin-nowasm.exe',        // x64、体积次小（Vista+）
    'x86': 'qwin-x86.exe',                  // 32 位 + WebAssembly
    'x86-nowasm': 'qwin-nowasm-x86.exe',    // 32 位、体积最小、XP 可跑，只缺 WebAssembly.*（默认）
} as const
const DEFAULT_BASE = 'x86-nowasm'
const ENTRY = 'src/main.tsx'
const ENTRY_LIVE = 'src/entry.ts'           // live 版入口：只 import(main.tsx)，rolldown 据此拆 chunk
const OUT_LIVE = 'dist-live'
const ICON_SVG = 'assets/icon.svg'          // 换图标就改这个文件
// 填 GitHub Pages 地址（https://<user>.github.io/<repo>）才额外产 live 版；本地用环境变量注入，
// 模板自带的 ci.yml 会在 CI 里自动推断该地址（仓库变量 LIVE_BASE 可覆盖）
const LIVE_BASE = process.env.LIVE_BASE || ''

// 内置模块由 exe 运行时提供，不打包；NODE_ENV 让 react 用生产版，DEBUG 是 react-qw 的裸全局
const EXTERNALS = ['gui', 'std', 'os', 'sock', 'ffi', 'wolfssl', 'brotli']
const TRANSFORM = {
    jsx: 'react-jsx',
    define: { 'process.env.NODE_ENV': '"production"', DEBUG: 'false' },
} as const

// ── 参数：--base=xxx / --base xxx ──
const argv = process.argv.slice(2)
let base = DEFAULT_BASE
for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--base') base = argv[++i]
    else if (a.startsWith('--base=')) base = a.slice('--base='.length)
    else {
        console.error(`unknown argument: ${a}`)
        process.exit(1)
    }
}
const exeName = BASES[base as keyof typeof BASES]
if (!exeName) {
    console.error(`unknown base "${base}"; valid: ${Object.keys(BASES).join(' | ')}`)
    process.exit(1)
}
const exeSrc = `node_modules/quickwin/${exeName}`
if (!existsSync(exeSrc)) {
    console.error(`${exeSrc} not found — run npm install first`)
    process.exit(1)
}

/** [exe][brotli(js)][u32 长度]["QWBR"]；不改动传入的 exe，可复用 */
function embed(exe: Buffer, js: Buffer): Buffer {
    const packed = brotliCompressSync(js)       // 不传参数即最高质量（q11）
    const out = Buffer.alloc(exe.length + packed.length + 8)
    exe.copy(out, 0)
    packed.copy(out, exe.length)
    out.writeUInt32LE(packed.length, exe.length + packed.length)
    out.write('QWBR', exe.length + packed.length + 4, 'ascii')
    return out
}

// ── stage 1: 图标盖进底座 ──
let exe: Buffer = readFileSync(exeSrc)
if (existsSync(ICON_SVG)) {
    const plainLen = exe.length
    exe = setIcon(exe, ICON_SVG)
    console.log(`[1/4] icon ${ICON_SVG} (+${exe.length - plainLen}B)`)
} else {
    console.log(`[1/4] icon skipped (${ICON_SVG} 不存在)`)
}

// ── stage 2: 完整版（单文件，动态 import 全内联）──
console.log(`[2/4] rolldown full (base=${base} -> ${exeName})`)
rmSync('dist', { recursive: true, force: true })
mkdirSync('dist', { recursive: true })
{
    const bundle = await rolldown({ input: ENTRY, external: EXTERNALS, platform: 'browser', transform: TRANSFORM })
    await bundle.write({ file: 'dist/app.js', format: 'es', codeSplitting: false })
}
const js = readFileSync('dist/app.js')
const full = embed(exe, js)
writeFileSync('dist/app.exe', full)
console.log(`[3/4] dist/app.exe: ${exeName} ${exe.length}B + js ${js.length}B -> brotli -> ${full.length}B`)

// ── stage 3: live 版（入口 + hash chunk；exe 只内嵌远程 loader）──
rmSync(OUT_LIVE, { recursive: true, force: true })
if (!LIVE_BASE) {
    console.log('[4/4] live 跳过：设 LIVE_BASE（如 https://<user>.github.io/<repo>）才产 dist-live/')
} else {
    console.log('[4/4] live ...')
    mkdirSync(OUT_LIVE, { recursive: true })
    const live = await rolldown({ input: ENTRY_LIVE, external: EXTERNALS, platform: 'browser', transform: TRANSFORM })
    await live.write({
        dir: OUT_LIVE,
        format: 'es',
        entryFileNames: 'entry.js',                 // 入口固定名（loader 每次带新 ts 拉它）
        chunkFileNames: 'chunk-[name]-[hash].js',   // 内容 hash 命名，命中磁盘缓存复用
        codeSplitting: {
            groups: [
                // 库不变则 hash 不变：react 单独成 chunk，业务小 chunk 更新不影响它
                { name: 'react-vendor', test: /node_modules[\\/]react[\\/]/, priority: 20 },
                { name: 'vendor', test: /node_modules/, priority: 10 },
            ],
        },
    })
    const loader =
        `const BASE = ${JSON.stringify(LIVE_BASE)}\n` +
        `try { await import(BASE + '/entry.js?ts=' + Date.now()) }\n` +
        `catch (e) { console.log('live entry load failed:', e) }\n`     // quickwin 无 console.error
    const liveExe = embed(exe, Buffer.from(loader, 'utf8'))
    writeFileSync(`${OUT_LIVE}/app-live.exe`, liveExe)
    console.log(`      ${OUT_LIVE}/app-live.exe: base ${exe.length}B + loader -> ${liveExe.length}B`)
}
