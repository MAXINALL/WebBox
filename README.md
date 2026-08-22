# 网页盒子 (WebBox)

**网页盒子 (WebBox)** 是一款基于 **Tauri v2 + Rust** 构建的高性能、极简主义本地网页应用管理与插件扩展桌面平台。它专为个人高效管理 HTML 单文件应用、本地 Web 项目、打卡提醒及离线工具而设计，提供了一套全功能的双通道 API 注入与插件生命周期系统。

---

## 核心特性与架构亮点

*   **本地微服务托管与网络隔离**：每个添加的本地 Web App 均由 Rust 后端分配独立端口并通过 Axum 托管，享受浏览器原生 Origin 隔离，防止数据互相污染。
*   **双通道 API Bridge**：软件内 WebView 走进程内 IPC（`__TAURI_INTERNALS__.invoke`），局域网浏览器访问自动降级为 `fetch('/api/invoke')`，前后端同构。
*   **安全受控的插件系统**：支持 ZIP 插件安装，通过 IIFE 沙箱隔离词法作用域。严禁动态执行任意 Shell 脚本，外部系统任务必须在 `manifest.json` 中声明式注册（`hostCommands`），参数强 Schema 校验。
*   **Windows 原生媒体控制 (GSMTC)**：基于 Rust `windows` crate 直接读写系统媒体会话（歌名、歌手、专辑、进度、封面 Base64），支持手机局域网远程遥控。
*   **GPU 功耗护栏 (GPU Guardrail)**：窗口最小化或隐藏到托盘时自动挂起 WebView2 内部所有 CSS 动画与渲染，彻底根治核显空转。
*   **沙箱共享存储与 Cron 调度**：提供路径防穿越的全局共享存储（`{config_dir}/shared_data/`），支持离线定时任务调度与系统原生通知唤醒。
*   **Codex 莫兰迪极简设计**：遵循 Pure Typographic Minimalism 设计语言，去除一切冗余视觉杂音，全站基于 Design Tokens 驱动。

---

## 项目技术文档全景导览

项目的详细技术设计、规范与历史档案已系统性归档在 `docs/` 目录下：

| 文档名称 | 存放路径 | 核心内容 |
| :--- | :--- | :--- |
| **系统概览与文档地图** | [docs/overview.md](file:///d:/Temp/Demo/WebAppBox/docs/overview.md) | 系统工作原理、核心技术架构全景与文档快速跳转导览 |
| **前端界面设计规范** | [docs/design/frontend-design-spec.md](file:///d:/Temp/Demo/WebAppBox/docs/design/frontend-design-spec.md) | Codex 莫兰迪视觉规范、标题栏控制、网格系统与 CSS Token 规范 |
| **插件与 API 开发手册** | [docs/design/plugin-developer-guide.md](file:///d:/Temp/Demo/WebAppBox/docs/design/plugin-developer-guide.md) | 插件清单规范、TypeScript 声明、API 参考手册与宿主命令声明 |
| **强化层：行为规则** | [docs/notes/enforcement-notes.md](file:///d:/Temp/Demo/WebAppBox/docs/notes/enforcement-notes.md) | **每次会话唯一必读**的代码规范、安全红线与开发铁律 |
| **事实层：开发避坑档案** | [docs/notes/development-pitfalls.md](file:///d:/Temp/Demo/WebAppBox/docs/notes/development-pitfalls.md) | 真实踩坑案例、WinRT/GSMTC 投影陷阱与 GPU 优化事故档案 |
| **代码质量重构规划** | [docs/plans/refactoring-and-quality-plan.md](file:///d:/Temp/Demo/WebAppBox/docs/plans/refactoring-and-quality-plan.md) | 前端巨石解耦、去内联样式、样式模块化与治理路线图 |
| **全栈代码质量审计报告** | [docs/reports/code-quality-audit-report.md](file:///d:/Temp/Demo/WebAppBox/docs/reports/code-quality-audit-report.md) | 自动化 Doctor 扫描结果、耦合度分析与安全暴露面评估 |

---

## 本地开发与构建

### 运行环境要求
- **Node.js** >= 18
- **Rust / Cargo** (MSRV 1.75+)

### 常用命令

```bash
# 1. 安装前端依赖
npm install

# 2. 启动桌面端开发调试服务 (Vite 前端 + Tauri 桌面应用)
npm run tauri dev

# 3. 运行全栈代码质量自动化体检 (Doctor 脚本)
node scripts/code_doctor.cjs

# 4. 后端 Rust 语法与指令校验
cargo check --manifest-path src-tauri/Cargo.toml

# 5. 打包生成生产环境桌面安装包
npm run tauri build
```
