# 网页盒子 (WebBox)

一个基于 Tauri v2 和 Rust 的 Windows 本地网页应用管理器。

平时积累的单页 HTML、静态小工具或本地前端项目，放进 WebBox 后会各自获得一个本地端口，在独立桌面窗口里运行，也可以共享给同一局域网下的手机或其他设备打开。

## 主要功能

- **独立端口托管**：每个本地应用启动时由 Rust 后端（Axum）分配独立端口托管，浏览器按源隔离各自的 localStorage 和缓存，互不干扰。
- **双通道 `window.WebBox` 接口**：在桌面 WebView 窗口里直接走 Tauri IPC；通过局域网浏览器访问时，后端会在页面中注入桥接脚本并切换到 `/api/invoke` HTTP 调用，两端写法一致。接口定义见 [webbox.d.ts](webbox.d.ts)。
- **插件与声明式宿主命令**：支持导入 ZIP 插件，脚本以 IIFE 封装隔离作用域。插件如需调用外部程序，必须在 `manifest.json` 的 `hostCommands` 中声明并校验参数，不开放任意命令执行入口。
- **Windows 系统媒体控制**：通过 `windows` crate 直接对接 WinRT GSMTC，读取当前播放的曲目、进度与封面并控制播放状态，主面板媒体卡片和局域网页面均可联动。
- **共享存储、定时任务与备份**：提供限制在 `{config_dir}/shared_data/` 内的防路径穿越读写接口；后台定时轮询 Cron 规则，在窗口未打开时也能触发系统通知或拉起对应应用；支持配置自动备份与清理。
- **卡片式主面板与后台省电**：主界面采用统一尺寸的应用与小组件卡片网格，支持指针直接拖拽排序和深浅主题切换；窗口最小化或隐藏到托盘时会挂起页面动画与轮询，减少后台 GPU 占用。

## 技术栈

- **前端**：React 19、TypeScript、Tailwind CSS v4、Vite、[`bilalgursen/liquid-glass`](https://github.com/bilalgursen/liquid-glass)
- **桌面壳与后端**：Tauri v2、Rust、Axum、Tokio、Windows WinRT (`windows` crate)

## 目录结构

```text
.
├── src/                # React 前端界面、组件与样式
├── src-tauri/          # Rust 后端、Axum 静态服务、IPC 命令与 Windows GSMTC
├── plugins/            # 内置示例插件（如 clock-widgets）
├── scripts/            # 静态质量检查脚本（code_doctor.cjs）
├── docs/               # 架构说明、设计规范、插件开发文档与排障笔记
└── webbox.d.ts         # window.WebBox 类型声明
```

## 本地开发

环境要求：Windows 10/11（依赖 WebView2；媒体控制等原生能力仅针对 Windows）、Node.js 18+、Rust 工具链。

```bash
# 安装前端依赖
npm install

# 启动开发模式（Vite + Tauri 桌面窗口）
npm run tauri dev

# 运行代码质量检查
npm run doctor

# 校验 Rust 后端编译
cargo check --manifest-path src-tauri/Cargo.toml

# 构建安装包（NSIS）
npm run tauri build
```

## 项目文档

- [系统概览与架构说明](docs/overview.md)
- [底层架构与双通道桥接](docs/design/system-architecture.md)
- [前端界面设计规范](docs/design/frontend-design-spec.md)
- [插件与 API 开发手册](docs/design/plugin-developer-guide.md)
- [开发避坑记录](docs/notes/development-pitfalls.md)
