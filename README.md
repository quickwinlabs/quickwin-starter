# 用最简单的方法开发 Windows 程序

使用 [QuickWin](https://github.com/quickwinlabs/quickwin) 开发 Windows 程序：

- 无需配置复杂的开发环境，仅需 Node.js/npm
- 在任意系统上都能构建
- 从 XP 到 Win11 全部支持
- 使用 TypeScript 语言，开发难度低
- 产物体积小，约 1.3MB

![用脚手架生成的 myapp 窗口](https://raw.githubusercontent.com/quickwinlabs/quickwin-starter/main/docs/screenshot.png)

## 前置依赖

安装 [Node.js/npm](https://nodejs.org/zh-cn/download) 22.18 以上版本。

## 快速开始

```bash
npm create -y quickwin@latest myapp
cd myapp
npm install
npm run build        # tsc 类型检查 → rolldown → 图标 → 内嵌，产出 dist\<APP_NAME>.exe（设 LIVE_BASE 另有 live 版）
dist\<APP_NAME>.exe   # 直接运行；exe 里嵌的是 QuickJS，运行时不经过 Node
```

模板是 `react`：JSX 声明式界面 + 系统托盘示例（关窗只是隐藏，托盘图标左键恢复、右键出菜单）。

## 生成的项目

| 文件 | 作用 |
| --- | --- |
| `src/main.tsx` | 入口：建窗、挂载 React 树 |
| `src/entry.ts` | live 版入口（只拉主模块，rolldown 据此拆 hash chunk） |
| `src/App.tsx` | 界面：`useState` 计数器 + 按钮/输入框 |
| `src/tray.ts` | 系统托盘：图标、左键恢复、右键菜单 |
| `src/config.ts` | 应用名：窗口标题、exe 文件名、下载页标题都源自它 |
| `build.ts` | 构建脚本；改 `BASE` 常量换底座，设 `LIVE_BASE` 产 live 版，并生成下载页 |
| `icon.ts` | `icon.svg` → 多条目 ICO，写回 exe |
| `assets/icon.svg` | 图标的唯一来源，改它即可 |
| `.github/workflows/ci.yml` | 构建并部署 GitHub Pages 下载页（main push 时） |
| `pages/index.html` | 下载页模板（`{{APP}}` 由 build.ts 替换，链接跟 `APP_NAME` 走） |

## Build 流程

`npm run build` = `tsc && tsc -p tsconfig.build.json && node build.ts`

1. 类型检查（`src` 与 build 脚本），QuickWin 有完整的 TypeScript 类型支持
2. 用 rolldown 编译 JS bundle（`dist\app.js`）
3. 将图标嵌入 exe 底座（没有 `assets/icon.svg` 就跳过）
4. 将 JS bundle 压缩并嵌入 exe
5. 设了 `LIVE_BASE` 时另产 live 版：`dist\` 里 `entry.js` + `chunk-*.js` + `<APP_NAME>-live.exe`（后者启动时拉最新代码，需联网；完整版代码内嵌 exe，可离线使用）
6. 生成下载页 `dist\index.html`（`pages/index.html` 里的 `{{APP}}` 替换成 `APP_NAME`）

## 底座

默认 `x86-nowasm`，改 `build.ts` 里的 `BASE` 常量即可：

| `BASE` | 取舍 |
| --- | --- |
| `x86-nowasm` | 默认。最小（约 1.3MB），XP 可跑，只缺 `WebAssembly.*` |
| `x86` | 加 WebAssembly，仍是 32 位 |
| `x64-nowasm` | x64，体积次小，Vista+ |
| `x64` | x64 全功能 |

## 运行

产物位于 `dist\<APP_NAME>.exe`，是自包含的 exe，直接双击运行即可。GUI 程序没有控制台，要看输出：

```bash
dist\<APP_NAME>.exe -o CON     # 分配控制台
dist\<APP_NAME>.exe -o LOG     # 或者落一份日志，自动用当前时间命名
dist\<APP_NAME>.exe -o app.log # 或者写到指定文件
```

## 运行时能力

[QuickWin](https://github.com/quickwinlabs/quickwin) —— Windows 的 QuickJS 运行时：原生 GUI 控件、`fetch`/WebSocket、WebAssembly、FFI 调用任意 DLL，以及 **HTTP import** `import('https://esm.sh/...')`。

## 在线更新

由于支持 HTTP import，可以在 exe 里只嵌入一个入口，业务代码放服务器上单独部署 —— 每次重启都运行最新版，不用重新打包 exe：

```ts
import(`https://hostname/app.js?${Date.now()}`)
```

- QuickWin 支持 HTTP 缓存：响应带 `Cache-Control: max-age` 时落盘。完整版（构建时 banner）和 live 版 loader 都把缓存目录设为 `%TEMP%\<APP_NAME>\cache\`（运行时写缓存时会递归创建缺失父目录；TEMP/TMP 缺失时保持默认的 exe 同级 `_cache\`）。
- `Date.now()` 保证每次都取新版，否则要设置响应头 `Cache-Control: no-cache`。
- 可以配置 Code Splitting 利用缓存减少资源加载时间。
- live 版的 chunk 文件名带 `--IMM--`（如 `chunk-vendor--IMM--a1b2c3.js`），内容不变则文件名不变：服务器可对这些 chunk 设 `Cache-Control: immutable`（永久缓存），只有 `entry.js` 每次带 `?ts=` 强取新版。

生成的项目自带这套 live 版：`build.ts` 里设 `LIVE_BASE`（你的 GitHub Pages 地址）再 `npm run build`，会额外产出 `dist\entry.js`、`dist\chunk-*.js`、`dist\<APP_NAME>-live.exe`。`.github/workflows/ci.yml` 会在 main push 时把完整版 + live 版 + 下载页（`build.ts` 生成的 `dist\index.html`）部署到 GitHub Pages；`LIVE_BASE` 在 CI 里按 GitHub Pages 项目站点自动推断（`https://<owner>.github.io/<repo>`），要覆盖就设仓库变量 `LIVE_BASE`。

## License

MIT
