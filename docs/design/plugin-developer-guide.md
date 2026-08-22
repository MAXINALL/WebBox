# WebBox 插件与 API 开发者开发指南

> 状态：已实现 · 最后核对：2026-08-22

本指南旨在向开发者（包括人类开发者与 AI 开发代理）介绍如何为“网页盒子 (WebBox)”编写功能扩展插件，以及如何在普通网页中调用插件提供的自定义接口和底层系统能力。

---

## 插件包文件目录结构

每一个 WebBox 插件都是一个独立文件夹，存放于 `{app_data_dir}/plugins/`（在 Windows 上通常为 `C:\Users\<Username>\AppData\Roaming\local-web-manager\plugins\`）目录下。

插件包的最小目录结构如下：
```text
plugins/
└── <plugin-id>/                # 插件主文件夹（英文小写，短横线命名，如 sample-plugin）
    ├── manifest.json           # 插件清单描述文件 (必须)
    └── index.js                # 插件入口 JavaScript 逻辑代码 (必须)
```

---

## TypeScript 类型声明与自动补全

为提高开发效率并防止 API 调用错误，平台在项目根目录中提供了完整的类型声明文件 [webbox.d.ts](file:///D:/Temp/Demo/WebAppBox/webbox.d.ts)。

### 如何在开发中使用类型提示
在编写插件 `index.js` 或网页的 `js` 逻辑时，您（或负责编写插件的 AI 代理）可以在文件最顶部增加以下三斜杠指令：

```javascript
/// <reference path="../../webbox.d.ts" />

// 之后即可享受完备的 API 自动补全与静态参数校验：
WebBox.fs.write("config.json", JSON.stringify({ enabled: true }));
```

---

## 清单文件配置 (`manifest.json`)

清单文件是一个标准的 JSON 文件，用来定义插件的基本属性：

```json
{
  "name": "sample-plugin",
  "displayName": "功能演示插件",
  "version": "1.0.0",
  "description": "演示扩展栏插槽、卡片角标、自定义侧边栏项目以及平台核心API的演示插件。",
  "main": "index.js"
}
```

*   **`name`**: 唯一标识 ID。必须与文件夹名称一致，网页端在调用该插件接口时，需要通过此名称定位：`window.WebBoxPlugins['<name>']`。
*   **`displayName`**: 插件在主面板“插件管理”列表中显示的友好名称。
*   **`version`**: 插件的版本号。
*   **`description`**: 插件的功能简介。
*   **`main`**: 插件入口 JS 文件的相对路径（默认为 `index.js`）。

---

## `WebBox` 全局 API 参考手册

在任何网页和插件中，均可调用全局的 `WebBox` 底层对象（注入机制保障，无需引入外部 js）：

### 1. `WebBox.fs` (共享存储服务)
所有网页在同源策略下共享 localStorage，同时通过底层 Rust 模块 (`commands/shared_fs.rs`) 读写统一的应用配置根目录 `{config_dir}/shared_data/`。
*   **`write(filename: String, content: String): Promise<void>`** - 写入共享数据文件。
*   **`read(filename: String): Promise<String|null>`** - 读取共享文件内容。
*   **`list(subdir: String): Promise<Vec<String>>`** - 列出指定子文件夹下的文件名列表。
*   **`remove(filename: String): Promise<void>`** - 删除指定文件。
*   **`exists(filename: String): Promise<Boolean>`** - 检查文件是否存在。
*   **`getBasePath(): Promise<String>`** - 获取共享存储的绝对物理路径。

### 2. `WebBox.notify` (系统原生通知)
*   **`send(title: String, body: String): Promise<void>`** - 发起系统原生通知。

### 3. `WebBox.app` (应用与路由控制)
*   **`launch(appName: String, params: Object): Promise<void>`** - 拉起或激活指定名称的应用。
*   **`getParams(): Object`** - 获取传递进来的路由参数。

### 4. `WebBox.media` (系统媒体控制)
统一封装 Windows GSMTC 系统级媒体控制，直接读取正在播放的歌曲信息（标题、歌手、专辑、进度、封面 base64）并发送传输控制指令。

### 5. `WebBox.plugin(name)` (宿主命令代理)
凡是需要调用系统能力的插件，必须在 `manifest.json` 中配置 `hostCommands` 段进行声明式注册。网页端只能通过 `window.WebBox.plugin('<name>').<cmd>(params)` 触发受控命令。
