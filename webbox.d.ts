/**
 * Type declarations for the WebBox platform APIs.
 * This file provides autocomplete and type safety for both plugin developers and AI agents.
 */

interface WebBoxFs {
  /**
   * 写入共享数据文件（存放在 {config_dir}/shared_data/ 目录下）。支持自动创建父目录。
   * @param filename 相对路径文件名，如 "my_data.json"
   * @param content 写入的文本内容（通常为 JSON 序列化字符串）
   */
  write(filename: string, content: string): Promise<void>;

  /**
   * 读取共享文件内容。若文件不存在则返回 null。
   * @param filename 相对路径文件名
   */
  read(filename: string): Promise<string | null>;

  /**
   * 列出指定子文件夹下的文件名列表。
   * @param subdir 子目录相对路径
   */
  list(subdir?: string): Promise<string[]>;

  /**
   * 删除指定文件。
   * @param filename 相对路径文件名
   */
  remove(filename: string): Promise<void>;

  /**
   * 检查文件是否存在。
   * @param filename 相对路径文件名
   */
  exists(filename: string): Promise<boolean>;

  /**
   * 获取共享存储的绝对物理路径。
   */
  getBasePath(): Promise<string>;
}

interface WebBoxNotify {
  /**
   * 发起系统原生通知。在 Windows 下利用原生 BalloonTip 弹出。
   * @param title 通知标题
   * @param body 通知内容
   */
  send(title: string, body: string): Promise<void>;
}

interface WebBoxApp {
  /**
   * 拉起或者激活指定名称的本地网页应用，支持传递参数。
   * @param appName 目标应用名称（与应用卡片名称一致）
   * @param params 传参对象，会被打包成 base64 路由参数追加在 `?_webbox_params=...` URL 后面
   */
  launch(appName: string, params?: Record<string, any>): Promise<void>;

  /**
   * 获取被拉起时的路由传参。若无参数则返回 null。
   */
  getParams(): Record<string, any> | null;
}

interface WebBoxWindow {
  /**
   * 设置当前窗口是否置顶（适用于全局常驻看板/挂架）。
   * @param value true 表示置顶，false 表示取消置顶
   */
  setAlwaysOnTop(value: boolean): Promise<void>;

  /**
   * 改变窗口物理尺寸。
   * @param width 宽度 (px)
   * @param height 高度 (px)
   */
  setSize(width: number, height: number): Promise<void>;

  /**
   * 改变窗口屏幕坐标位置。
   * @param x 屏幕 X 坐标
   * @param y 屏幕 Y 坐标
   */
  setPosition(x: number, y: number): Promise<void>;

  /**
   * 控制窗口是否显示标题栏与边框。
   * @param value true 表示显示装饰（标题栏等），false 表示无边框模式
   */
  setDecorations(value: boolean): Promise<void>;

  /**
   * 最小化当前窗口。
   */
  minimize(): Promise<void>;

  /**
   * 关闭/隐藏当前窗口。
   */
  close(): Promise<void>;
}

interface WebBoxMediaControls {
  /** 是否支持“播放” */
  play: boolean;
  /** 是否支持“暂停” */
  pause: boolean;
  /** 是否支持“下一曲” */
  next: boolean;
  /** 是否支持“上一曲” */
  prev: boolean;
  /** 是否支持“停止” */
  stop: boolean;
  /** 是否支持“快进” */
  ff: boolean;
  /** 是否支持“快退” */
  rewind: boolean;
}

interface WebBoxMediaInfo {
  /** 是否有活动媒体会话。false 表示当前没有播放器在播放（如未播放音乐） */
  ok: boolean;
  /** 曲名 */
  title: string;
  /** 歌手/艺术家 */
  artist: string;
  /** 专辑名 */
  album: string;
  /** 当前播放进度（秒） */
  position: number;
  /** 总时长（秒） */
  duration: number;
  /** 是否正在播放 */
  playing: boolean;
  /** 播放状态字符串（如 Playing / Paused / Closed） */
  status: string;
  /** 专辑封面，base64 编码的图片数据；无封面时为 null */
  thumbnail: string | null;
  /** 正在提供媒体的应用名（如 Spotify、网易云音乐等） */
  appName: string;
  /** 是否开启随机播放 */
  shuffle: boolean;
  /** 循环模式：0=关闭，1=单曲循环，2=列表循环 */
  repeatMode: number;
  /** 当前播放速率（1.0 为正常速度） */
  playbackRate: number;
  /** 当前媒体会话支持的控制能力 */
  controls: WebBoxMediaControls;
}

interface WebBoxMedia {
  /**
   * 读取系统当前媒体会话信息（曲名/歌手/专辑/进度/状态/封面/控制能力等）。
   * 底层统一走 Windows 系统媒体控制（GSMTC），对任意接入系统媒体控制的播放器均有效。
   * @returns WebBoxMediaInfo；无活动会话时返回 { ok: false, ... }
   */
  info(): Promise<WebBoxMediaInfo>;

  /** 播放 */
  play(): Promise<void>;
  /** 暂停 */
  pause(): Promise<void>;
  /** 停止 */
  stop(): Promise<void>;
  /** 播放/暂停切换 */
  playPause(): Promise<void>;
  /** 上一曲 */
  prev(): Promise<void>;
  /** 下一曲 */
  next(): Promise<void>;
  /** 快进 */
  ff(): Promise<void>;
  /** 快退 */
  rewind(): Promise<void>;

  /**
   * 跳转到指定播放位置。
   * @param sec 目标位置（秒）
   */
  seek(sec: number): Promise<void>;
  /**
   * 设置播放速率。
   * @param rate 速率倍数（如 1.0=正常，2.0=两倍速）
   */
  setRate(rate: number): Promise<void>;
  /**
   * 设置随机播放开关。
   * @param on true 开启随机，false 关闭
   */
  setShuffle(on: boolean): Promise<void>;
  /**
   * 设置循环模式。
   * @param mode 0=关闭，1=单曲循环，2=列表循环
   */
  setRepeat(mode: number): Promise<void>;

  /** 系统音量 +1（发送系统音量键，非媒体会话音量） */
  volumeUp(): Promise<void>;
  /** 系统音量 -1（发送系统音量键，非媒体会话音量） */
  volumeDown(): Promise<void>;

  /** 列出当前系统活跃媒体会话 [appId, appName] */
  getSessions(): Promise<Array<[string, string]>>;
  /** 切换优先锁定的目标媒体会话（传 null 恢复自动跟随） */
  setActiveSession(appId: string | null): Promise<void>;

  /**
   * 通用控制入口，直接透传 action 与可选 value。
   * @param action 控制动作名，如 'play' | 'pause' | 'next' | 'seek' | 'rate' | 'shuffle' | 'repeat' | 'volume_up' | 'volume_down' 等
   * @param value 部分动作需要的数值参数（seek 为秒，rate 为倍率，shuffle 为 0/1，repeat 为 0/1/2）
   */
  control(action: string, value?: number): Promise<void>;
}

interface RecommendationCard {
  /** 匹配的应用名称（必须与 WebBox 中添加的应用名称一致） */
  appName: string;
  /** 打卡状态：false 为未打卡（正常呈现），true 为已完成（自动浅灰淡化展示） */
  completed?: boolean;
  /** 可选图标 SVG 或内置图标名 */
  icon?: string;
}

interface CardBadge {
  /** 优先按应用 ID 匹配（可选） */
  appId?: string;
  /** 匹配的应用名称 */
  appName?: string;
  /** 气泡文本 */
  badge: string;
}

interface SidebarItem {
  /** 侧边栏项文本 (推荐长度为 6 ~ 8 个汉字，超出部分在 UI 上会被自动截断为 ...) */
  label: string;
  /** 点击回调函数 */
  onClick?: () => void;
}

interface SettingField {
  key: string;
  type: 'toggle' | 'number' | 'select' | 'text' | 'textarea' | 'button';
  label: string;
  description?: string;
  default?: unknown;
  min?: number;
  max?: number;
  rows?: number;
  options?: Array<string | { label: string; value: string }>;
  placeholder?: string;
  buttonText?: string;
  onClick?: (currentValues: Record<string, unknown>) => void;
}

interface PluginSettingsSlot {
  pluginName?: string;
  getSchema: () => SettingField[];
  onSettingsChanged?: (values: Record<string, unknown>) => void;
}

interface CardPreviewMountContext {
  app: { id: string; name: string; pinned: boolean };
  featured: boolean;
  iconSrc?: string | null;
  WebBox: WebBoxAPI;
  isPaused: () => boolean;
  refresh: () => void;
  onRefresh: (handler: () => void) => () => void;
}

interface CardPreviewEntry {
  id: string;
  name: string;
  mount?: (
    root: ShadowRoot,
    ctx: CardPreviewMountContext,
  ) => void | (() => void) | Promise<void | (() => void)>;
  render?: () => Promise<{ type?: string; html: string; css?: string } | null>;
}

interface DashboardSlots {
  recommendations: {
    getCards: () => Promise<RecommendationCard[]>;
  };
  'card-badges': {
    getBadges: () => Promise<CardBadge[]>;
  };
  'sidebar-items': {
    getItems: () => Promise<SidebarItem[]>;
  };
  'card-icons'?: {
    getIcon?: (
      appName: string,
      app?: { id: string; name: string },
    ) => Promise<string | null | undefined> | string | null | undefined;
  };
  'card-preview'?: {
    getPreviews?: (
      appName: string,
      app?: { id: string; name: string },
    ) => Promise<CardPreviewEntry[]>;
    getPreview?: (
      appName: string,
      app?: { id: string; name: string },
    ) => Promise<{ type?: string; html: string; css?: string } | null>;
  };
  settings: PluginSettingsSlot;
}

interface WebBoxDashboard {
  /**
   * 注册主界面扩展插槽。
   * @param slotName 插槽类型名
   * @param extensionObj 对应的插槽配置及回调对象
   */
  registerSlot<K extends keyof DashboardSlots>(slotName: K, extensionObj: DashboardSlots[K]): void;
}

interface WebBoxAPI {
  /**
   * 获取全局共享的图标 SVG 字符串。支持内置的 280+ 个 Feather 图标以及专有图标。
   * @param name 图标名称 (如 'workout', 'run', 'settings', 'trash', 'activity' 等)
   */
  getIcon(name: string): string;

  /**
   * 获取平台内置的所有可用图标名称列表。
   */
  getIconNames(): string[];

  /** 共享存储服务 */
  fs: WebBoxFs;
  /** 原生通知服务 */
  notify: WebBoxNotify;
  /** 应用与路由控制 */
  app: WebBoxApp;
  /** 窗口物理形态控制 */
  window: WebBoxWindow;
  /** 系统媒体控制（读取媒体信息 / 播放控制 / 音量） */
  media: WebBoxMedia;
  /** 主界面插槽注册中心 */
  dashboard: WebBoxDashboard;

  /**
   * 调用插件声明的宿主命令（Host-Command）。返回一个以命令名为键的代理对象，
   * 每个命令是一个 `(params?) => Promise<any>` 函数。命令必须由目标插件在其
   * `manifest.json` 的 `hostCommands` 段声明并已启用；参数按插件声明的 schema 校验。
   *
   * @param pluginName 目标插件名（与插件目录名一致）
   * @example
   *   // 假设 my-plugin 声明了名为 speak 的宿主命令
   *   await WebBox.plugin('my-plugin').speak({ text: '你好' });
   */
  plugin(pluginName: string): Record<string, (params?: Record<string, any>) => Promise<any>>;
}

declare global {
  interface Window {
    /** WebBox 核心全局 API */
    WebBox: WebBoxAPI;
    /** 存放其他插件的公开导出方法命名空间 */
    WebBoxPlugins: Record<string, Record<string, Function>>;
  }
  /** WebBox 核心全局 API */
  const WebBox: WebBoxAPI;
}

export {};
