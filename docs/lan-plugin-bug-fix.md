# 局域网分享无法调用插件 —— 根因与修复

## 结论先行

之前那次“功能已做好”的判断是**错的**。服务器那一半（HTTP 接口）确实加了，但**客户端那一半从未接入**，所以局域网浏览器里 `window.WebBox` 和插件根本不存在，自然“调用不了插件”。本次修复补齐了缺失的客户端桥，并让它对局域网访问自动生效。

---

## 根因（为什么之前不行）

“插件”依赖一个名为 `window.WebBox` 的全局桥对象来访问平台能力（`fs` 共享存储、`notify` 通知、`app` 路由、`dashboard` 插槽等），而插件脚本本身由平台在运行时**自动注入并执行**。

这个桥和插件注入，**只发生在 Tauri 的 WebView 里**，代码在：

- `src-tauri/src/commands/system_utils.rs` → `get_initialization_script()`
  - 第 108 行：`const invoke = window.__TAURI_INTERNALS__.invoke;` —— **这个 `__TAURI_INTERNALS__` 只存在于 Tauri WebView 内部，普通浏览器里是 `undefined`**。
  - 第 177 行：`window.WebBox = WebBox;`
  - 第 210–247 行：遍历 `plugins/` 目录，把每个启用插件的 `main` JS **直接拼进初始化脚本**里执行（所以插件只在 WebView 加载）。
- `src-tauri/src/lib.rs:179` 与 `src-tauri/src/commands/web_server.rs:205` 通过 `.initialization_script(&init_script)` 把上述脚本**只注入到 Tauri 窗口**。

而局域网分享是这样工作的：

- `src-tauri/src/server.rs` 的 `spawn_server()` 用 axum 在 `0.0.0.0:{port}` 上把**导入应用的静态文件**直接吐给浏览器（`ServeDir`）。这是一条**完全独立的 HTTP 通道**，和 Tauri 的初始化脚本没有任何关系。
- 浏览器通过 `http://192.168.x.x:port` 打开页面时，拿到的是纯 HTML/JS，**没有 Tauri 运行时**，于是：
  1. `window.__TAURI_INTERNALS__` 不存在 → `window.WebBox` 永远 undefined；
  2. 插件自动注入那段逻辑（system_utils.rs 里）根本没跑 → 插件不加载；
  3. 即使手动 `api.listPlugins()`，前端 `src/ipc.js` 也写死走 Tauri `invoke()`（`src/ipc.js:1` `import { invoke } from '@tauri-apps/api/core'`），在浏览器里直接抛 `invoke is not a function`。

### 之前那次到底加了什么（半截工作）

`server.rs` 的 `handle_http_invoke()` **确实**提供了局域网可用的 HTTP 接口：

- `list_plugins`、`get_plugin_script`（插件相关）
- `write_shared_data` / `read_shared_data` / `list_shared_data` / `remove_shared_data` / `shared_data_exists`（共享存储，对应 `WebBox.fs`）
- `send_notification`、`control_media`

也就是说，**服务端已经具备“让浏览器调用插件能力”的通道**。问题仅仅在于：**没有任何前端代码去用它**。

证据：在整个前端（`src/`）与构建产物（`dist/`）中搜索 `fetch('/api/invoke')` / `XMLHttpRequest`，结果为零；构建产物里 `window.WebBox` 出现 30 次、但 `__TAURI_INTERNALS__` 全部来自 Tauri 注入，没有任何 `fetch('/api/invoke')` 调用。即：HTTP 桥在服务器上孤零零地立着，客户端从不访问它。

---

## 本次修复（补上缺失的客户端那一半）

新增两份东西，让“局域网浏览器”也拥有一套和 WebView 等价、但后端换成 `fetch('/api/invoke')` 的 `window.WebBox`，并自动加载插件：

1. **`src-tauri/src/lan_bridge.js`**（新增）
   - 仅在**非 Tauri 环境**生效：`if (window.__TAURI_INTERNALS__) return;` —— 在 WebView 里会自动跳过，绝不冲突。
   - 用 `fetch('/api/invoke', {cmd, args})` 实现 `WebBox.fs` / `notify` / `app.getParams` / `getIcon` 等，方法名 ↔ 服务端 `cmd` 一一对应。
   - 复刻 `createPluginSandbox` 与 `dashboard.registerSlot`。
   - 末尾自动 `list_plugins` → 读取 `_disabled_plugins.json` → 逐个 `get_plugin_script` → 注入 `<script>` 执行，**与 Tauri 的插件注入逻辑对齐**。

2. **`src-tauri/src/server.rs`**（修改）
   - 新增 `GET /_webbox_lan_bridge.js` 路由，直接返回上面的桥脚本（含 icons.js 图标数据）。
   - 新增 `inject_bridge` 中间件：对所有 `text/html` 响应，在 `</head>` 前注入 `<script src="/_webbox_lan_bridge.js"></script>`。非 HTML（如 JS/CSS）与已非 Tauri 场景均自动跳过。
   - 依赖新增 `http-body-util`（缓冲响应体做注入；已是 axum 的传递依赖，无需联网下载）。

### 兼容性说明

- **WebView 内（本机打开应用）**：页面仍从 axum 取到页面，桥脚本会被加载，但 `window.__TAURI_INTERNALS__` 已存在 → 桥立即跳过，**完全沿用原有 Tauri 注入逻辑**，行为不变。
- **局域网浏览器**：拿到注入了桥脚本的 HTML → `window.WebBox` 由 `fetch('/api/invoke')` 支撑 → 插件被拉取并执行 → “调用插件”可用。
- `WebBox.window.*`（置顶/改尺寸等）和 `app.launch`（拉起其他 Tauri 应用）在纯浏览器里没有对应能力，已做 `console.warn` 优雅降级，不会报错中断。

---

## 验证情况

- `cargo check` 通过，零告警。
- **未能在本机做真实局域网联调**（需另一台设备/手机访问 `http://内网IP:端口`），这一步请你本地验证：启动某带插件的导入应用 → 用手机或同网另一台电脑打开分享链接 → 浏览器控制台应出现 `[WebBox LAN] 插件加载完成`，且页面内 `window.WebBox` / `window.WebBoxPlugins` 可用。

## 改动文件清单

- 新增：`src-tauri/src/lan_bridge.js`
- 修改：`src-tauri/src/server.rs`（路由 + 注入中间件）
- 修改：`src-tauri/Cargo.toml`（新增 `http-body-util` 依赖）
