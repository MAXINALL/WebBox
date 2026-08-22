/**
 * 轻量发布订阅事件总线 (EventBus)
 * 用于模块间解耦通信，替代 window.* 全局函数挂载
 */
class EventBus {
  constructor() {
    this.events = {};
  }

  on(event, callback) {
    if (!this.events[event]) {
      this.events[event] = [];
    }
    this.events[event].push(callback);
    return () => this.off(event, callback);
  }

  off(event, callback) {
    if (!this.events[event]) return;
    this.events[event] = this.events[event].filter(cb => cb !== callback);
  }

  emit(event, data) {
    if (!this.events[event]) return;
    this.events[event].forEach(cb => {
      try {
        cb(data);
      } catch (e) {
        console.error(`[EventBus] 事件处理错误 (${event}):`, e);
      }
    });
  }
}

export const bus = new EventBus();
