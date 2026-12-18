# WebBox 插件与 API 开发者开发指南

> 状态：已实现 · 最后核对：2026-12-18

本指南介绍如何为“网页盒子 (WebBox)”编写插件，以及如何在本地网页和插件中调用 `window.WebBox` 注入接口与受控宿主命令。

---

## 插件包文件目录结构

每一个 WebBox 插件都是一个独立文件夹，存放于 `{app_data_dir}/plugins/`（Windows 上通常为 `C:\Users\<Username>\AppData\Roaming\local-web-manager\plugins\`）目录下：

```text
plugins/
└── <plugin-id>/                # 插件主文件夹（与 manifest.json 中的 name 一致）
    ├── manifest.json           # 插件清单描述文件 (必须)
    └── index.js                # 插件入口 JavaScript 逻辑代码 (必须)
```

---

## TypeScript 类型声明与自动补全

项目根目录提供了完整的类型声明文件 [webbox.d.ts](../../webbox.d.ts)。在插件或网页 JS 顶部引用后即可获得类型提示：

```javascript
/// <reference path="../../webbox.d.ts" />

WebBox.fs.write("config.json", JSON.stringify({ enabled: true }));
```

---

## 清单文件配置 (`manifest.json`)

```json
{
  "name": "sample-plugin",
  "displayName": "功能演示插件",
  "version": "1.0.0",
  "description": "演示插槽扩展与平台核心 API 的插件。",
  "main": "index.js"
}
```

*   **`name`**: 唯一标识 ID。使用 `.zip` 拖入安装时，后端也会以此校验并作为目标文件夹名称。
*   **`displayName`**: 插件在“设置 -> 插件”列表中显示的友好名称。
*   **`version`**: 插件版本号。
*   **`description`**: 插件功能简介。
*   **`main`**: 插件入口 JS 文件的相对路径（默认为 `index.js`）。

---

## 主界面扩展插槽 (`WebBox.dashboard`)

插件入口会被沙箱工厂 `createPluginSandbox(window.WebBox, name)` 包裹，并在调用 `registerSlot` 时自动为传入的 `extensionObj` 写入 `extensionObj.pluginName = name`（请勿用 `(function(WebBox){...})(window.WebBox)` 重新遮蔽沙箱上下文）：

*   **`card-preview`**：为应用卡片提供小组件自绘视图。推荐使用 `getPreviews(appName, app)` 返回 `{ id, name, mount(root, ctx) }`：
    *   `root` 为宿主创建的独立 `ShadowRoot`，插件可在内部自由注入 `<style>`（直接复用 `:root` 上的 `--ink-primary`、`--ink-secondary`、`--text-muted`、`--bg-subtle`、`--accent` 等主题变量）与交互 DOM；
    *   交互控件需添加 `data-no-drag` 属性，避免点击控件时误触卡片拖拽或打开应用窗口；
    *   `ctx` 提供 `{ app, iconSrc, featured, WebBox, isPaused(), refresh(), onRefresh(handler) }`：`ctx.onRefresh(handler)` 用于响应窗口重新聚焦或共享数据更新事件以就地刷新视图（返回取消订阅函数），`mount` 可返回清理函数 `() => void`（支持异步返回清理函数），在卡片卸载或隐藏时销毁定时器并取消订阅；
    *   同时兼容返回 `{ type: 'html', html, css }` 的旧式 `render` / `getPreview`。
*   **`card-icons` / `card-badges` / `recommendations` / `sidebar-items` / `settings`**：分别用于提供定制 SVG 图标（`getIcon(appName, app)`）、状态徽章（支持 `appId` 优先或 `appName` 匹配）、侧边栏快捷入口以及插件配置表单 Schema。

---

## `WebBox` 全局 API 参考手册

### 1. `WebBox.fs` (沙箱共享存储)
通过 Rust 模块 `commands/shared_fs.rs` 读写 `{config_dir}/shared_data/`：
*   **`write(filename: string, content: string): Promise<void>`** - 原子写入共享文件（单文件上限 10MB）。
*   **`read(filename: string): Promise<string | null>`** - 读取共享文件。
*   **`list(subdir?: string): Promise<string[]>`** - 列出共享目录或指定子目录下的文件。
*   **`remove(filename: string): Promise<void>`** - 删除文件。
*   **`exists(filename: string): Promise<boolean>`** - 检查文件是否存在。
*   **`getBasePath(): Promise<string>`** - 获取共享存储目录路径（仅桌面客户端可用）。
> 安全约定：`_` 开头的文件名（如 `_disabled_plugins.json`、`_schedules.json`）为系统保留配置，仅主窗口（`"main"`）可读写、删除、列举与探测；子应用窗口与局域网浏览器均被拒绝或自动过滤。

### 2. `WebBox.notify` (系统原生通知)
*   **`send(title: string, body: string): Promise<void>`** - 发起系统原生通知。

### 3. `WebBox.app` (应用与路由控制)
*   **`launch(appName: string, params?: Record<string, unknown>): Promise<void>`** - 拉起指定名称的应用。
*   **`getParams(): Record<string, unknown> | null`** - 解析 URL `_webbox_params` 传入的路由参数。

### 4. `WebBox.media` (Windows GSMTC 系统媒体控制)
直接读取当前播放曲目（标题、歌手、专辑、位置、总时长、播放状态、`thumbnail`、`appName`、`shuffle`、`repeatMode`：`0=关闭 / 1=单曲 / 2=列表`、`playbackRate`、`controls`）并发送播放/暂停/切歌/进度跳转/音量指令。

### 5. `WebBox.plugin(name)` (受控宿主命令)
需要调用本地可执行文件或脚本的插件，必须在 `manifest.json` 的 `hostCommands` 中声明命令定义（支持字段 `name`、`runtime`、`script`、`program`、`argsTemplate`、`params`、`timeoutSecs`），由后端 `plugin_host.rs` 结构化校验参数后通过 stdin/环境变量异步执行。
