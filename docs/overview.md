# WebBox 系统概览与技术架构 (Overview)

网页盒子 (WebBox) 是一款基于 Tauri v2 + Rust 构建的本地网页应用（Web App）管理与插件扩展桌面平台。它不仅能让 HTML 单页面或本地 Web 目录以独立桌面窗口的方式高效运行，还提供了一套全功能的 API 注入与插件生命周期系统。

本文档为您梳理 WebBox 的系统运作原理、核心架构设计以及安全防护设计。

---

## 1. 核心工作原理与技术架构

WebBox 的设计围绕着 “本地 Web 托管 + API 桥接 + 插件拦截” 的主线展开：

### A. 双通道 WebView 注入与 API Bridge 机制
外部网页和插件能直接调用 window.WebBox 命名空间下丰富 API 的关键在于双通道注入机制：
*   **软件内运行 (Tauri WebView)**：在 WebView 初始化加载 HTML 网页前，通过 Rust 端配置的 `initialization_script` 注入 Bridge 底层脚本。该通道下的底层交互直接通过进程内通信（`__TAURI_INTERNALS__.invoke`）完成，调用速度最快且完全在桌面容器沙箱内。
*   **局域网浏览器运行**：WebBox 提供局域网分享访问功能。为了让局域网内其他设备通过浏览器访问时也能调用相同的 WebBox API，后端 Axum 服务在代理分发静态网页时，会动态在 HTML 的 `</head>` 前注入内联的 Bridge 代码，底层调用将自动降级为向后端发起安全的 `fetch('/api/invoke')` HTTP API 请求。这实现了前后端调用 API 的双通道完全同构。

### B. 多微服务托管与网络隔离
本地每个添加的网页盒子（例如各种静态小工具、SPA 单页面应用）在被启动时，后端 Rust 模块 (`server.rs`) 会分配并监听一个本地端口，由 Axum 动态托管其静态文件目录。这为不同 Webbox 提供了天然的源（Origin）隔离与安全性，避免它们在同一个域下互相污染 localStorage 或缓存。

### C. 插件机制与 IIFE 安全沙箱
WebBox 支持 ZIP 格式插件的动态解压与加载。在各个 WebView 窗口载入时，后端会将已启用的插件脚本代码读取，并在客户端将其使用 立即执行函数 (IIFE) 封装，以实现插件与插件之间、插件与系统网页之间的词法作用域完全隔离：
```javascript
(function(WebBox, exports) {
  // 插件在此安全域中运行，向 exports 挂载外部方法
})(window.WebBox, window.WebBoxPlugins['<plugin-id>'] = {});
```

### D. 路径防越权安全存储 (Sandbox Storage)
为了解决插件的持久化数据存取问题，WebBox 提供了统一的 API。后端 Rust 模块 (`shared_fs.rs`) 负责接管底层的读写文件指令，实行了严格的路径沙箱规则。任何尝试包含 `..` 上级目录或绝对路径的文件读写请求都会被自动驳回，限制数据文件仅能写在指定的全局应用配置目录（`{config_dir}/shared_data/`）中。

### E. 异步 Cron 定时任务调度器
为了使离线应用具备后台执行任务的能力，Tauri 后端起了一个守护任务（异步 Runtime Thread），以 10 秒为周期轮询检测 `{config_dir}/shared_data/_schedules.json` 规则。通过解析标准的 Cron 表达式，系统无需前端 WebView 保持打开状态也能在后台触发 Windows 系统通知或自动弹窗唤醒特定应用。

### F. 窗口生命周期与 GPU 功耗优化 (GPU Guardrail)
很多本地网页包含无限循环的 CSS/JS 动画。当 WebBox 窗口被最小化到系统托盘后，WebView 引擎默认并不会自动暂停渲染。为了解决核显/显卡功耗被空烧的问题，WebBox 在 Rust 的 Window 事件拦截器中加入了联动：当窗口隐藏时，自动向 WebView 注入并运行 `eval` 脚本挂载 `webbox-anims-paused` 样式类，强制暂停页面内的所有 CSS 动画，窗口重新唤醒时自动恢复。

---

## 2. 开发者文档导览 (Developer Document Map)

如果您想进一步了解项目的开发规范或为 WebBox 编写代码与插件，请参阅以下专门的技术文档：

*   **插件与底层 API 开发手册**：[插件与 API 开发指南](file:///d:/Temp/Demo/WebAppBox/docs/webbox_plugin_developer_guide.md)
    *   详细介绍了插件清单 `manifest.json` 的格式、各个 API 命名空间（`fs`, `notification`, `window` 等）的使用说明。
    *   配合根目录下的 [webbox.d.ts](file:///d:/Temp/Demo/WebAppBox/webbox.d.ts) 可在 VS Code 或其他 IDE 中实现完整的 TypeScript 接口参数类型补全与静态提示。
*   **前端界面设计规范**：[前端设计规范 (Codex spec)](file:///d:/Temp/Demo/WebAppBox/docs/frontend_design_spec.md)
    *   阐述了 Codex 静谧极简主义（Pure Typographic Minimalism）的视觉规范与洁白莫兰迪设计系统，包括字号、字重、排版间距及无图标文字统化要求。
*   **避坑与安全防护手册**：[避坑指南 (development pitfalls)](file:///d:/Temp/Demo/WebAppBox/docs/development_pitfalls.md)
    *   记录了在多端口跨域、Tauri v2 API 升级、Mica 云母效果融合以及多线程异步启动静态服务时的已知问题和解决方案。
