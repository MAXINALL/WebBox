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

interface WebBoxBus {
  /**
   * 注册监听特定的跨窗口/系统事件（如 "shared-data-updated" 或 "thumbnail-updated"）。
   * @param event 事件名称
   * @param callback 事件触发时的回调函数，参数为事件负载数据
   * @returns 取消监听的函数，调用此函数可注销该监听器
   */
  on(event: string, callback: (payload: any) => void): () => void;

  /**
   * 发送跨窗口/系统事件。
   * @param event 事件名称
   * @param payload 要发送的事件负载数据
   */
  emit(event: string, payload: any): Promise<void>;
}

interface RecommendationCard {
  /** 匹配的应用名称（必须与 WebBox 中添加的应用名称一致） */
  appName: string;
  /** 打卡状态：false 为未打卡（正常呈现），true 为已完成（自动浅灰淡化展示） */
  completed?: boolean;
}

interface CardBadge {
  appName: string; // 匹配的应用名称
  badge: string;   // 气泡文本
  color?: string;  // 背景颜色 CSS 值 (可选，默认主题色)
}

interface SidebarItem {
  /** 侧边栏图标 (SVG 字符串或图标名称) */
  icon?: string;
  /** 侧边栏项文本 (推荐长度为 6 ~ 8 个汉字，超出部分在 UI 上会被自动截断为 ...) */
  label: string;
  /** 点击回调函数 */
  onClick: () => void;
}

interface SettingField {
  key: string;
  type: 'toggle' | 'number' | 'select' | 'text' | 'button';
  label: string;
  default?: any;
  min?: number;
  max?: number;
  options?: string[];
  placeholder?: string;
  buttonText?: string;
  onClick?: (currentValues: Record<string, any>) => void;
}

interface PluginSettingsSlot {
  pluginName: string;                               // 必须与插件 manifest 中的 name 一致
  getSchema: () => SettingField[];                  // 注册表单定义项
  onSettingsChanged?: (values: Record<string, any>) => void; // 保存成功后的回调函数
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
    getIcons?: () => Promise<Record<string, string>>;
  };
  'card-preview'?: {
    getPreview?: (appName: string) => Promise<{ html: string } | null>;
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

  /** 事件总线服务（支持跨窗口事件收发） */
  bus: WebBoxBus;
  /** 共享存储服务 */
  fs: WebBoxFs;
  /** 原生通知服务 */
  notify: WebBoxNotify;
  /** 应用与路由控制 */
  app: WebBoxApp;
  /** 窗口物理形态控制 */
  window: WebBoxWindow;
  /** 主界面插槽注册中心 */
  dashboard: WebBoxDashboard;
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
