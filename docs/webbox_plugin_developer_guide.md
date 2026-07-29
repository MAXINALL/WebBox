# WebBox 插件与 API 开发者开发指南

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

对于外部网页，可以根据实际相对路径进行引用（例如 `/// <reference path="../webbox.d.ts" />`）。这在人类开发或 AI 代码生成中，能够彻底消除拼写错误，大幅提升一次编码成功的概率。

---

## 清单文件配置 (`manifest.json`)

清单文件是一个标准的 JSON 文件，用来定义插件的基本属性。属性说明如下：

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

## 插件工作原理与桥接机制

WebBox 在主窗口或独立网页窗口载入时，会自动在 WebView 的 HTML 文件解析前注入底层的 Bridge 初始化脚本。
1.  **注入底层环境**：定义全局的 `window.WebBox` 命名空间，暴露底层文件、通知、应用控制接口。
2.  **安全隔离运行**：系统自动扫描已启用的插件，将其核心 JS 入口代码通过立即执行函数（IIFE）封装在独立的词法作用域内运行，隔离不同插件的代码逻辑：
    ```javascript
    (function(WebBox, exports) {
      // 插件代码在这里运行...
    })(window.WebBox, window.WebBoxPlugins['<plugin-name>'] = {});
    ```
    *   **`WebBox`**: 传入的全局底层桥接句柄，用于调用系统接口或注册插槽。
    *   **`exports`**: 代表该插件的导出命名空间。在插件代码里挂载在 `exports` 上的所有方法和属性，都可以直接被其他网页通过 `window.WebBoxPlugins['<plugin-name>'].<method>` 访问。

### 两种注入通道（软件内 vs 局域网）

平台在两种访问场景下都会注入 `WebBox` 桥并加载插件，**API 用法完全一致**，但底层机制与加载时机略有差别，开发者只需了解一个注意点：

| | 软件内（Tauri WebView） | 局域网（浏览器访问分享链接） |
| --- | --- | --- |
| 注入方式 | HTML 解析**前**由 WebView 初始化脚本注入 | 服务器把桥脚本**内联**进 `</head>` 后随页面下发 |
| 底层调用 | 进程内 `__TAURI_INTERNALS__.invoke` | `fetch('/api/invoke')` HTTP 请求 |
| 插件就绪时机 | **同步**，页面脚本运行时插件已就绪 | **异步**，需等 `fetch` 拉取并执行插件后才就绪 |

> **唯一注意点**：局域网下插件是异步加载的，页面**刚加载那一刻** `window.WebBoxPlugins['<name>']` 可能尚未就绪。因此**不要在页面加载瞬间就同步读取插件导出**——应像本指南示例那样在用户交互（如按钮点击）时再访问，或做一次存在性判断/轮询。软件内访问不受此限制。加载完成后浏览器控制台会打印 `[WebBox LAN] 插件加载完成`。

---

## `WebBox` 全局 API 参考手册

在任何网页和插件中，均可调用全局的 `WebBox` 底层对象（注入机制保障，无需引入外部 js）：

### 1. `WebBox.fs` (共享存储服务)
所有网页在同源策略下共享 localStorage，同时通过底层 Rust 模块 (`commands/shared_fs.rs`) 读写统一的应用配置根目录 `{config_dir}/shared_data/`。
> **安全防护说明**：底层的 `shared_fs` 严格实行路径沙箱隔离。传入的 `filename` 必须为相对文件名（如 `"user_data.json"` 或 `"configs/settings.json"`）。系统会自动拒绝包含 `..` 上级目录或绝对路径的危险操作，确保插件存储 100% 安全可靠。

*   **`write(filename: String, content: String): Promise<void>`**
    写入共享数据文件（如 `backup_config.json`）。支持自动创建父目录。
*   **`read(filename: String): Promise<String|null>`**
    读取共享文件内容。若文件不存在则返回 `null`。
*   **`list(subdir: String): Promise<Vec<String>>`**
    列出指定子文件夹下的文件名列表。
*   **`remove(filename: String): Promise<void>`**
    删除指定文件。
*   **`exists(filename: String): Promise<Boolean>`**
    检查文件是否存在。
*   **`getBasePath(): Promise<String>`**
    获取共享存储的绝对物理路径。

### 2. `WebBox.notify` (系统原生通知)
*   **`send(title: String, body: String): Promise<void>`**
    发起系统通知（在 Windows 下利用原生 BalloonTip 弹出，后台常驻轮询同样支持）。

### 3. `WebBox.app` (应用与路由控制)
*   **`launch(appName: String, params: Object): Promise<void>`**
    拉起或者激活指定名称的本地网页应用，支持传递参数。参数会被打包成 base64 路由参数追加在 `?_webbox_params=...` URL 后面，彻底消除跨进程状态同步的 Bug。
*   **`getParams(): Object`**
    被拉起的网页调用此方法即可直接解密并解析出其他窗口传递进来的 JSON 参数。若无参数则返回 `null`。

### 4. `WebBox.window` (窗口物理形态控制)
*   **`setAlwaysOnTop(value: Boolean): Promise<void>`** - 窗口置顶（适用于全局常驻看板/挂挂）。
*   **`setSize(width: Number, height: Number): Promise<void>`** - 改变窗口尺寸。
*   **`setPosition(x: Number, y: Number): Promise<void>`** - 改变窗口位置。
*   **`setDecorations(value: Boolean): Promise<void>`** - 控制窗口标题栏与边框。
*   **`minimize(): Promise<void>`** - 最小化窗口。
*   **`close(): Promise<void>`** - 关闭/隐藏窗口。

### 5. 图标系统服务 (Icons Service)
在 `recommendations`（今日推荐）和 `sidebar-items`（侧边栏项）插槽中，均支持展示图标。系统提供了内置的 Feather 图标库和自定义 SVG 扩展能力：
*   **`WebBox.getIcon(name: String): String`**
    根据图标名称获取完整的 SVG HTML 字符串。系统内置集成了 280+ 个主流的 Feather 图标（如 `activity`, `home`, `user`, `search`, `calendar`, `bell` 等）以及专有图标（`workout`, `run`, `settings`, `trash`）。
*   **`WebBox.getIconNames(): Array<String>`**
    获取平台当前内置的所有可用图标名称的数组。
*   **支持直接传递自定义 SVG**
    插槽中的 `icon` 字段不仅可以传递 `WebBox.getIcon('...')` 得到的内置图标，**更可以直接传入任何合法的 SVG HTML 字符串**（例如 `<svg viewBox="0 0 24 24">...</svg>`）。平台内部的 CSS 已经对自定义 SVG 的大小和弹性折叠做好了自适应支持。

### 6. `WebBox.media` (系统媒体控制)

统一封装**系统级媒体控制（Windows GSMTC）**，可读当前播放的曲名/歌手/专辑/进度/封面，也能发播放/暂停/上下曲/跳转/音量等控制指令。底层直接调系统媒体会话（非某个播放器私有接口），因此 **SPlayer、网易云、QQ 音乐、Spotify、浏览器内网页播放等任何接入系统媒体控制的播放器都能读**，且**不依赖窗口焦点**——切到别的窗口、甚至手机走局域网也一样可控可读取。

> **跨平台说明**：媒体能力目前仅 Windows 可用，非 Windows 环境调用会返回"仅支持 Windows"的错误。手机/局域网访问时由 PC 后端代为执行，行为与 PC 一致。

*   **`info(): Promise<MediaInfo>`**
    读取当前媒体会话的完整状态。无活动会话时返回 `{ ok: false, title: '', ... }`（**不是报错**），页面据 `ok` 判定"未播放"即可。返回字段：

    | 字段 | 类型 | 说明 |
    | --- | --- | --- |
    | `ok` | Boolean | 是否有活动媒体会话 |
    | `title` | String | 曲名 |
    | `artist` | String | 歌手/艺术家 |
    | `album` | String | 专辑名 |
    | `position` | Number | 当前进度（秒） |
    | `duration` | Number | 总时长（秒） |
    | `playing` | Boolean | 是否正在播放 |
    | `status` | String | 播放状态（如 `Playing` / `Paused` / `Closed`） |
    | `thumbnail` | String \| null | 专辑封面，base64 图片数据；无封面时为 `null` |
    | `appName` | String | 提供媒体的应用名 |
    | `shuffle` | Boolean | 是否随机播放 |
    | `repeatMode` | Number | 循环模式：0 关 / 1 列表循环 / 2 单曲循环 |
    | `playbackRate` | Number | 播放速率（1.0=正常） |
    | `controls` | Object | 当前会话支持的能力：`{ play, pause, next, prev, stop, ff, rewind }` 均为 Boolean |

*   **传输控制**：`play()` `pause()` `stop()` `playPause()` `prev()` `next()` `ff()` `rewind()`
*   **带参控制**：
    *   `seek(sec: Number)` —— 跳转到指定秒数
    *   `setRate(rate: Number)` —— 设置倍速（如 `2.0`）
    *   `setShuffle(on: Boolean)` —— 随机开关
    *   `setRepeat(mode: Number)` —— 循环模式（0/1/2）
*   **音量**：`volumeUp()` `volumeDown()` —— 发系统音量键（GSMTC 不暴露会话音量，故走系统音量）
*   **通用入口**：`control(action: String, value?: Number)` —— 直接透传动作名与可选数值，等价于上面各方法的集合入口

**最简"正在播放"小组件示例**：
```javascript
async function renderNowPlaying() {
  const info = await WebBox.media.info();
  if (!info.ok) { el.textContent = "未在播放"; return; }
  el.innerHTML = `
    <strong>${info.title}</strong> — ${info.artist}
    <small>${info.appName}</small>
  `;
  if (info.thumbnail) {
    coverImg.src = `data:image/*;base64,${info.thumbnail}`;
  }
}
// 轮询刷新（建议间隔 ≥2s，避免频繁调用）
setInterval(renderNowPlaying, 3000);
```

---

## Dashboard Slots (主界面插槽机制)

插件可以通过插槽直接改变“网页盒子”主界面的卡片状态与展示内容。

### 1. `recommendations` (今日聚焦插槽)
插件可根据规则（如打卡状态、定时任务）向系统注册每日待完成项目。注册的项目将自动呈现在左侧边栏的“今日聚焦”专区中，作为极其干脆的单行快捷启动导航项。

```javascript
WebBox.dashboard.registerSlot('recommendations', {
  getCards: async () => {
    return [
      {
        appName: "智能锻炼",         // 必须与现有应用名称一致
        completed: false            // 打卡状态：false 为未打卡（正常呈现），true 为已完成（自动浅灰淡化）
      }
    ];
  }
});
```

### 2. `card-badges` (卡片动态角标槽)
在现有的应用卡片左上角渲染自定义气泡角标，用来标示状态（如备份状态、未读数等）。
```javascript
WebBox.dashboard.registerSlot('card-badges', {
  getBadges: async () => {
    return [
      {
        appName: "演示应用",        // 匹配的应用名称
        badge: "已备份",            // 气泡文本
        color: "#10B981"           // 背景颜色CSS值 (可选，默认主色)
      }
    ];
  }
});
```

### 3. `card-icons` (卡片专用图标插槽)
此插槽专门用于为主界面应用卡片正中央定制其专属的矢量 SVG 图标，具有最高的界面针对性。**设计说明**：平台对图标的标准渲染尺寸已优化为 `28px * 28px`，如果插件需要输出自定义的 SVG HTML 串，建议其内部主图形的 viewBox 比例按 `28px` 级线条精细度进行设计，以获取最饱满的视觉一致性。
```javascript
WebBox.dashboard.registerSlot('card-icons', {
  getIcon: async (appName) => {
    // appName: 平台传入的当前被渲染卡片的应用名称
    if (appName === "C语言智能刷题") {
      return WebBox.getIcon('code'); // 可返回系统内置 Feather 图标名，亦可直接返回 '<svg>...</svg>' 矢量 HTML
    }
    return null; // 返回 null 则平台将按 recommendations 图标和系统智能哈希匹配进行渐进降级
  }
});
```

### 4. `card-preview` (卡片动态数据预览小组件槽)
在应用卡片的头部（莫兰迪渐变背景上层）渲染自定义的数据看板或交互小组件，以取代默认图标展示。

#### 单小组件极简模式 (getPreview)
如果插件只需提供一款默认小组件，可直接注册 `getPreview` 函数。系统会自动将其在卡片“显示为”二级菜单中识别封装为“默认小组件”：
```javascript
WebBox.dashboard.registerSlot('card-preview', {
  getPreview: async (appName) => {
    // 返回 { type: 'html', html: '...' }
  }
});
```

#### 多小组件扩展模式 (getPreviews)
如果插件针对同一款应用提供了多个不同维度的图表/看板（例如“本周热力墙”与“正确率柱图”），可注册 `getPreviews` 接口返回多组件列表。系统会自动在该卡片“更多”弹窗的“显示为”右侧级联菜单中生成对应的点选按钮，并在用户切换后自动实现就地无缝渲染与前台持久化存储：
```javascript
WebBox.dashboard.registerSlot('card-preview', {
  getPreviews: async (appName) => {
    if (appName === "C语言智能刷题") {
      return [
        {
          id: "heatmap",
          name: "学习热力矩阵",
          render: async (appName) => {
            return {
              type: "html",
              // 设计要求：外层必须使用 backdrop-filter: blur(8px); 且带半透明底色（如 rgba(255,255,255,0.45)），
              // 以便隐约透露底部的莫兰迪哈希渐变背景。前景色和图表色禁止使用高饱和度原色。
              html: `
                <div style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: space-between; padding: 12px; background: rgba(255,255,255,0.45); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); border-radius: 12px; margin: 8px; box-sizing: border-box;">
                  <!-- 内容 -->
                </div>
              `
            };
          }
        }
      ];
    }
    return [];
  }
});

* **布局设计要求**：小组件被嵌入 `.card-widget-container`（绝对定位，大小为卡片头部的 `100% * 100%`），而“显示为”切换子菜单已被重构为强制往卡片内侧（左侧）滑出，以此根治右边框溢出裁剪 Bug。为获得最协调的比例，插件输出的 HTML 容器建议设计为自适应宽度，且左右边距统一保留 `8px` 贴合底板。
```


### 5. `sidebar-items` (侧边栏扩展功能槽)
在左侧边栏“插件扩展”专区插入插件自定义的独立功能界面或全局服务视图。

> **侧边栏文本长度规范 (Sidebar Label Limit)**
> * **推荐长度**：为确保侧边栏视觉统一与防溢出，侧边栏注册项标签 (`label`) 建议控制在 **6 ~ 8 个汉字**以内（或 16 个半角英文字符）。
> * **溢出截断**：超过 8 个汉字的文本将在界面上被自动截断并显示省略号 (`...`)，悬停时会自动弹出原生提示浮窗。
> * **禁止规范**：禁止插件在侧边栏注册与主主页一模一样的启动按钮。侧边栏该区域仅保留给插件的全局工具、独立仪表盘或自定义视图入口。

```javascript
WebBox.dashboard.registerSlot('sidebar-items', {
  getItems: async () => {
    return [
      {
        icon: WebBox.getIcon('activity'), // 侧边栏图标 (使用系统 SVG 图标)
        label: "学习数据统计",            // 侧边栏项文本（建议 6~8 个汉字）
        onClick: () => {                 // 点击回调（打开插件专属界面/视图）
          alert("打开插件专属图表视图");
        }
      }
    ];
  }
});
```

### 6. `settings` (插件管理配置槽)

插件可通过此插槽向平台管理端提供一组可视化选项。当用户在“插件管理”列表内点击该插件的“设置”按钮时，系统会自动弹窗渲染出对应的配置表单。配置成功后会自动以 JSON 形式保存于全局共享存储的 `_plugin_settings/<pluginName>.json` 中。

```javascript
WebBox.dashboard.registerSlot('settings', {
  pluginName: "my-plugin-id",              // 必须与插件 manifest 中的 name 一致
  getSchema: () => {
    return [
      {
        key: "enableFeature",
        type: "toggle",                    // 复选框开关类型
        label: "启用核心特性",
        default: true
      },
      {
        key: "voiceVolume",
        type: "number",                    // 数值输入框类型
        label: "音量大小",
        min: 0,
        max: 100,
        default: 80
      },
      {
        key: "voiceStyle",
        type: "select",                    // 下拉单选类型
        label: "发音音色",
        options: ["diana", "alex", "charles"],
        default: "diana"
      },
      {
        key: "customPhrase",
        type: "text",                      // 单行文本输入
        label: "自定义欢迎语",
        placeholder: "请输入..."
      },
      {
        key: "preview_btn",
        type: "button",                    // 动作按钮类型 (不写入配置文件)
        label: "试听测试",
        buttonText: "试听声音合成效果",
        onClick: (currentValues) => {      // 点击回调，实时获取当前界面上未保存的表单值
          console.log("当前配置状态:", currentValues);
          // 在此执行试听发声等自定义行为...
        }
      }
    ];
  },
  onSettingsChanged: (values) => {         // 保存成功后的回调函数
    console.log("配置已保存到本地磁盘：", values);
  }
});
```

---

## 完整代码范例

### 1. 示例插件入口程序 (`index.js`)

```javascript
// C:\Users\<Username>\AppData\Roaming\local-web-manager\plugins\sample-plugin\index.js

console.log("[WebBox] 演示插件启动！");

// ==========================================
// 1. 导出 API 给网页端调用 (挂载到 exports 上)
// ==========================================

// 提供简单的状态获取
exports.getPluginStatus = function() {
  return {
    status: "active",
    time: new Date().toLocaleTimeString(),
    message: "这是来自【功能演示插件】的即时 API 响应！"
  };
};

// 模拟自动备份的复杂底层调用
exports.triggerBackupDemo = async function() {
  try {
    // 弹出系统原生通知
    await WebBox.notify.send("自动备份助手", "检测到备份任务，开始读取文件并安全传输...");
    
    // 生成备份元数据写入共享文件存储
    const backupInfo = {
      timestamp: new Date().toISOString(),
      backup_file: "backup_" + Date.now() + ".zip",
      status: "SUCCESS"
    };
    
    // 写入共享磁盘中，方便其它网页或者主页面读取状态
    await WebBox.fs.write("sample_backup_status.json", JSON.stringify(backupInfo, null, 2));
    
    return { success: true, info: backupInfo };
  } catch (e) {
    return { success: false, error: e.toString() };
  }
};

// ==========================================
// 2. 向 WebBox Dashboard 注册各类插槽逻辑
// ==========================================

// 今日推荐槽
WebBox.dashboard.registerSlot('recommendations', {
  getCards: async () => {
    return [
      {
        appName: "演示应用",
        icon: WebBox.getIcon('run'),
        label: "今日焦点：点击进入插件功能测试页"
      }
    ];
  }
});

// 应用卡片角标槽
WebBox.dashboard.registerSlot('card-badges', {
  getBadges: async () => {
    return [
      {
        appName: "演示应用",
        badge: "插件特权",
        color: "#10B981"
      }
    ];
  }
});

// 左侧边栏快捷扩展项槽
WebBox.dashboard.registerSlot('sidebar-items', {
  getItems: async () => {
    return [
      {
        icon: WebBox.getIcon('settings'),
        label: "测试插件逻辑",
        onClick: () => {
          alert("您点击了由【功能演示插件】注册的侧边栏快捷功能按钮！");
        }
      }
    ];
  }
});
```

### 2. 网页端调用示例 (`index.html`)

在 WebBox 中运行的普通网页应用可以直接用以下方式访问上述导出的方法：

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>网页调用插件示例</title>
  <style>
    body { font-family: system-ui; padding: 20px; background: #fafafa; color: #333; }
    .card { background: #fff; border: 1px solid #e0e0e0; border-radius: 8px; padding: 20px; max-width: 500px; box-shadow: 0 2px 8px rgba(0,0,0,0.05); }
    button { background: #0066cc; color: #fff; border: none; padding: 10px 16px; border-radius: 4px; cursor: pointer; font-weight: 500; }
    button:hover { background: #0052a3; }
    pre { background: #f4f4f4; padding: 12px; border-radius: 4px; font-size: 13px; overflow-x: auto; }
  </style>
</head>
<body>

  <div class="card">
    <h2>WebBox 插件接口调用演示</h2>
    <p>该网页可以直接调用在本地运行的插件接口。</p>
    
    <div style="margin-bottom: 12px; display: flex; gap: 8px;">
      <button id="btn-status">获取插件状态</button>
      <button id="btn-backup">执行模拟备份</button>
    </div>

    <h4>操作日志:</h4>
    <pre id="log-output">等待操作...</pre>
  </div>

  <script>
    const logEl = document.getElementById('log-output');
    function log(msg) {
      logEl.textContent = typeof msg === 'object' ? JSON.stringify(msg, null, 2) : msg;
    }

    // 绑定获取状态按钮
    document.getElementById('btn-status').addEventListener('click', () => {
      // 1. 安全检查插件是否存在并且已经加载
      if (window.WebBoxPlugins && window.WebBoxPlugins['sample-plugin']) {
        const plugin = window.WebBoxPlugins['sample-plugin'];
        const res = plugin.getPluginStatus();
        log(res);
      } else {
        log("错误：未找到 'sample-plugin' 插件。请确认该插件已在【全局设置-插件管理】中启用！");
      }
    });

    // 绑定执行备份按钮
    document.getElementById('btn-backup').addEventListener('click', async () => {
      if (window.WebBoxPlugins && window.WebBoxPlugins['sample-plugin']) {
        const plugin = window.WebBoxPlugins['sample-plugin'];
        log("正在通过插件调用底层执行备份中，请注意系统通知横幅...");
        const res = await plugin.triggerBackupDemo();
        log(res);
      } else {
        log("错误：未找到 'sample-plugin' 插件！");
      }
    });
  </script>
</body>
</html>
```

---

## 附录 A：如何新增一个「导入的网页应用」（第 N 个卡片）

> 场景：你想再加一个本地网页（比如"音乐遥控""串口助手"），让它在软件卡片里出现、也能局域网访问。

**第 1 步 — 放网页文件**
把网页放到安装目录（注意是**安装后目录**，不是项目开发目录）：
```
C:\Users\<用户名>\AppData\Roaming\local-web-manager\imported_apps\<你的id>\index.html
```
`<你的id>` 用英文小写 + 短横线（如 `music-remote`）。同目录可放 `style.css`、`app.js` 等。

**第 2 步 — 注册到 `apps.json`**
同一安装目录下打开 `apps.json`，在 `apps` 数组追加一项：
```json
{
  "id": "music-remote",
  "name": "音乐遥控",
  "path": "imported_apps/music-remote",
  "entry": "index.html",
  "created_at": "2026-07-26T20:00:00",
  "tags": [],
  "thumbnail": null,
  "port": 7788,
  "backup_enabled": false,
  "backup_dir": null,
  "backup_freq": "close"
}
```
`thumbnail` 可填 `null`（不显示封面）；`port` 取一个未被占用的端口。保存后重启软件即可看到卡片。

**第 3 步 — 网页里怎么调底层能力**
网页通过 `window.WebBox` 桥调用（见上文）。在软件内 WebView 卡片里走 Tauri IPC，在手机/局域网浏览器里走 `/api/invoke`。两种路都可用同一套 `WebBox` API，无需分写。

---

## 附录 B：⚠️ 新增 Rust 命令后的「ACL 权限」必做动作（最容易踩的坑）

> 这条是给未来自己和 AI 代理的硬性提醒：**只要你新增了 `#[tauri::command]` 并注册进 `lib.rs` 的 `generate_handler!`，就必须在 `permissions/default.toml` 里把命令名加进 `commands.allow` 列表，否则软件内卡片调用会报 `Command X not allowed by ACL`。**

**为什么**：Tauri v2 的权限集合 `allow-all-commands` 是在 `src-tauri/permissions/default.toml` 里**静态声明**的（不是自动从 `generate_handler!` 推断的）。`tauri-build` 只是把这个 TOML 原样编译进 `.exe`。所以——
- 即使 `cargo check` 通过、`generate_handler!` 里也写了，只要 `default.toml` 没加，**软件内卡片路径依旧拒绝调用**。
- 局域网/手机路径不受此限（它走 `server.rs` 的白名单，见附录 C），所以容易误以为"命令能用"，其实只是在手机上验过。

**正确做法（三件套）**：
1. `src-tauri/src/...` 里写 `#[tauri::command] fn my_cmd(...) { ... }`
2. `src-tauri/src/lib.rs` 的 `generate_handler![ ... ]` 追加 `commands::my_cmd`
3. `src-tauri/permissions/default.toml` 的 `commands.allow = [ ... ]` 追加 `"my_cmd"`

**重建命令**（改了 Rust 或权限 TOML 后必须重编，光 `cargo check` 不够）：
```bash
# Git Bash（项目根目录）
touch src-tauri/build.rs
npm run tauri build
```
> `touch` 是 Unix/Git-Bash 命令，作用是把 `build.rs` 的修改时间刷新到现在，强制 `cargo` 重跑 Tauri 的 build 脚本（它会重新生成 ACL 清单并烧进二进制）。
> **Windows 上没有 `touch` 命令**（它既不是环境变量也不是 PowerShell 自带 cmdlet），请用 PowerShell 等价写法：
> ```powershell
> (Get-Item src-tauri/build.rs).LastWriteTime = Get-Date
> npm run tauri build
> ```
> 想绝对稳妥就清缓存重编：`cd src-tauri && cargo clean && npm run tauri build`。

**本项目已开放的内置命令**（都在 `default.toml` 的 allow 列表里）：
`list_apps` `add_app` `remove_app` `update_app` `start_app` `stop_app` `get_running_apps` `open_in_browser` `pick_folder` `detect_entry` `get_thumbnail` `open_app_window` `export_app` `backup_app` `get_app_storage_sizes` `clear_app_cache` `clear_app_backup` `get_global_config` `update_global_config` `restore_backup` `create_desktop_shortcut` `list_app_backups` `write_shared_data` `read_shared_data` `list_shared_data` `remove_shared_data` `shared_data_exists` `get_shared_data_base_path` `send_notification` `launch_app_by_name` `set_always_on_top` `set_window_size` `set_window_position` `set_window_decorations` `minimize_window` `close_window` `install_plugin_from_zip` `list_plugins` `open_plugins_folder` `get_plugin_script` `control_media` `get_media_info` `invoke_plugin_command`

---

## 附录 C：局域网 `/api/invoke` 白名单

软件在局域网暴露的 HTTP 接口 `POST /api/invoke` 有**独立**的命令白名单（与上面 Tauri ACL 无关，只管手机/浏览器那条路）。要新增一个局域网可调用的命令，去 `src-tauri/src/server.rs` 的 `handle_http_invoke` 里的 `match payload.cmd` 分支追加：
```rust
"my_cmd" => {
    #[derive(Deserialize)]
    struct Args { /* 参数 */ }
    match serde_json::from_value::<Args>(payload.args) {
        Ok(args) => crate::commands::my_cmd(args./*...*/)
            .map(|v| serde_json::Value::from(v)),
        Err(e) => Err(format!("参数解析失败: {}", e)),
    }
}
```

---

## 附录 D：底层能力现状与扩展哲学

- **声明式宿主命令注册 (hostCommands)**：系统已彻底下架直接运行任意 shell 命令与进程的万能底层原语（原 `run_command` 和 `run_powershell` 均已移除）。凡是需要调用系统能力的插件，必须在 `manifest.json` 中配置 `hostCommands` 段进行声明式注册。网页端只能通过 `window.WebBox.plugin('<plugin_name>').<command-name>(params)`（或底层的 `invoke_plugin_command`）触发这些受控命令，零 Rust 重编，确保安全边界。
  配置示例（`manifest.json`）：
  ```json
  {
    "hostCommands": [
      {
        "name": "echo",
        "runtime": "powershell",
        "script": "echo.ps1",
        "params": {
          "text": {
            "type": "string",
            "required": true
          }
        }
      }
    ]
  }
  ```
  前端调用示例：
  ```javascript
  const res = await window.WebBox.plugin('my-plugin').echo({ text: 'hello' });
  console.log(res); // 打印返回数据
  ```
  底层在执行时会执行参数类型/长度白名单校验、防路径穿越校验，并经由 `WEBBOX_PARAMS` 环境变量将参数以结构化 JSON 传递给脚本，彻底消除脚本文本拼接注入风险。
- **专用封装（媒体）**：`WebBox.media` 统一封装**媒体读取与控制**，底层直接调 Rust `windows` crate 的**系统媒体控制（GSMTC）**，**零 PowerShell**。`info()` 读当前媒体会话（曲名/歌手/专辑/进度/状态/封面 base64/控制能力），`control(action, value)`（及 `play/pause/prev/next/seek/setRate/setShuffle/setRepeat/volumeUp/volumeDown` 等便捷方法）发控制指令。传输类（`prev`/`next`/`play_pause`）直接调媒体会话的 `TrySkip*Async`，**不依赖窗口焦点**；音量类走 `keybd_event` 发系统音量键（GSMTC 不暴露会话音量）。**PC 与手机走同一套 `WebBox.media` API**：手机经局域网 `POST /api/invoke` → 后端 `get_media_info`/`control_media` 代为执行，行为完全一致。
- **媒体为何走系统 GSMTC 而非各播放器私有接口**：GSMTC 是系统级聚合，任何接入系统媒体控制的播放器都能被同一套接口读取与控制，通用性最强（具体选型取舍与踩坑见《避坑文档》）。
- **⚠️ 异步命令防卡死铁律**：后端调用宿主命令（PowerShell 脚本或外部程序）或 `get_media_info` / `control_media` 时，必须以异步管道或 `tokio::task::spawn_blocking` 的非阻塞方式执行，**绝不能在 `async fn` 里直接调用阻塞式的 `Command::output()`**，以免卡死 Tauri 的异步运行时工作线程。前端页面同样应对频繁的控制调用加“在途锁”（in-flight guard）防止并发请求堆积。
- **真正需要改 Rust 的场景**：需要"长连接 / 持续流式"能力时（如串口实时监控、WebSocket 双向通信），PowerShell 且声明式宿主命令一次性执行为主的模式不合适，此时才值得新增专用命令或独立后端服务。媒体读取 + 控制已用专用 Rust 命令（`get_media_info` / `control_media`）覆盖 PC 与手机，**不在此列**。只有当你要实时透传某个"只暴露 PC 本机 localhost、且不愿走系统接口"的私有服务给手机时，才需要在后端（axum，`server.rs`）加代理。
