# 网页盒子 (WebBox)

**网页盒子 (WebBox)** 是一款基于 **Tauri v2 + Rust** 构建的高性能、极简主义本地网页应用管理与插件扩展平台。它专为个人高效管理 HTML 单文件应用、本地 Web 项目、打卡提醒及离线工具而设计。本项目采用 **Vibe Coding** 范式开发。

---

## 核心设计规范与视觉语言

本项目遵循 **Codex 静谧极简主义 (Pure Typographic Minimalism)** 与洁白莫兰迪设计系统，旨在消除任何冗余的视觉杂音（Visual Noise）：

### 1. 色彩与字重层级 (Color & Typography Tokens)
- **侧边栏结构小标题**：字号 `12px`，字重 `500`，中灰色 `#8e8e93`，配有优雅的上下 padding 留白。
- **侧边栏正常菜单与插件文本**：字号 `13px`，字重 `450`（较细常规体），颜色加重为沉稳纯黑 `#0f172a`。
- **界面主背景**：纯净灰白 `#fafbfc`；卡片底板为纯白 `#ffffff` 配微阴影 `0 4px 12px rgba(0,0,0,0.06)`。

### 2. 侧边栏与文本防护规范 (Sidebar Guidelines)
- **零图标纯文本统化**：侧边栏“分类”、“今日聚焦”与“插件扩展”三个专区的小标题与项目统一使用纯文本对齐，避免线条型图标参差不齐带来的视觉杂乱。
- **侧边栏图标限制**：常规或底部的固定图标物理尺寸强行约束缩放为微型 `14px * 14px`（线宽 `stroke-width: 1.6`），与底部“全局设置”图标尺寸 100% 对齐。
- **文本长度限制**：侧边栏标签 (`label`) 推荐长度为 **6 ~ 8 个汉字**（或 16 个半角英文字符）。超出部分由 CSS 自动单行截断（`white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 115px;`）并挂载原生悬浮 Tooltip 提示。
- **纯插件驱动与空状态**：“今日聚焦”与“插件扩展”专区完全由插件注册驱动。无插件注册时呈现类似 Codex 的极淡空状态行（`暂无聚焦` / `暂无插件`）。

---

##  后端架构与模块划分 (Rust Architecture)

后端基于 Tauri v2 框架，并进行了高内聚的模块化重构拆分（位于 `src-tauri/src/commands/` 目录下）：

```text
src-tauri/src/
├── lib.rs                   # Tauri 插件注入 (MCP Bridge) 与指令句柄导出 (generate_handler!)
├── icons.js                 # 全局 Feather 矢量 SVG 图标库挂载
├── commands/
│   ├── mod.rs               # 指令统一模块导出
│   ├── app_config.rs        # 应用配置 CRUD、分类过滤与物理入口检测
│   ├── web_server.rs        # Axum 本地静态托管服务、Webview 动态代理与 ZIP 导出
│   ├── backup.rs            # 应用数据备份、多版本轮转与数据恢复
│   ├── plugin.rs            # ZIP 插件安装、插件扫描与 IIFE 脚本安全注入
│   ├── shared_fs.rs         # 插件共享存储防路径穿越读写 API ({config_dir}/shared_data/)
│   ├── cron.rs              # Cron 表达式解析与定时器唤醒调度
│   └── system_utils.rs      # Windows 原生系统通知、桌面快捷方式与底层初始化 Bridge 脚本
```

### ⚠️ 特殊架构设计说明

* **主窗口按需静默构建**：`src-tauri/tauri.conf.json` 中配置的 `app.windows` 数组被特意保持留空（`"windows": []`）。这是因为本软件需要支持快捷方式的 `--open-app` 静默模式参数分支（逻辑在 `src-tauri/src/lib.rs` 的窗口构建流程中实现），主窗口完全是在 Rust 后端代码中动态判断并进行构建的，而非配置遗漏。

---

## 开发者支持与技术文档

为了方便其他开发者（或 AI 开发代理）快速上手参与项目，项目中提供了详尽的架构与开发文档：

- **系统技术概览**：[系统概览与技术架构 (Overview)](file:///d:/Temp/Demo/WebAppBox/docs/overview.md) - 详细拆解了 WebBox 的双通道 Bridge 注入、网络隔离、IIFE 插件沙箱以及 GPU 功耗优化等底层技术架构原理。
- **插件开发指南**：[插件与 API 开发者开发指南](file:///d:/Temp/Demo/WebAppBox/docs/webbox_plugin_developer_guide.md) - 介绍如何利用插件机制扩展插槽，以及如何调用全局 WebBox 的底层 API。
- **TypeScript 类型定义**：[webbox.d.ts](file:///d:/Temp/Demo/WebAppBox/webbox.d.ts) - 配合 IDE 实现完整的参数补全与类型静态校验。
- **前端界面设计规范**：[前端设计规范 (Codex spec)](file:///d:/Temp/Demo/WebAppBox/docs/frontend_design_spec.md) - 阐述了静谧极简主义的视觉字重规范。
- **避坑与安全防护手册**：[踩坑指南 (development pitfalls)](file:///d:/Temp/Demo/WebAppBox/docs/development_pitfalls.md) - 记录技术避险及安全机制设计细节。

---

##  本地开发与构建

### 运行环境要求
- **Node.js** >= 18
- **Rust / Cargo** (MSRV 1.75+)

### 命令说明

```bash
# 安装前端依赖
npm install

# 启动开发调试服务 (运行 Vite 前端 + Tauri 桌面应用)
npm run tauri dev

# 编译后端指令与代码语法校验
cargo check --manifest-path src-tauri/Cargo.toml

# 打包生成生产环境安装包
npm run tauri build
```
