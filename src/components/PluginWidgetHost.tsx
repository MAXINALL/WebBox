import { useEffect, useRef } from 'react';
import type { AppMeta } from '@/types';

export interface PluginWidgetMountContext {
  app: { id: string; name: string; pinned: boolean };
  featured: boolean;
  iconSrc?: string | null;
  WebBox: unknown;
  isPaused: () => boolean;
}

export interface PluginWidgetRenderResult {
  type?: string;
  html?: string;
  css?: string;
}

export interface PluginWidgetDescriptor {
  id: string;
  name: string;
  mount?: (
    root: ShadowRoot,
    ctx: PluginWidgetMountContext,
  ) => void | (() => void) | Promise<void | (() => void)>;
  render?: () => Promise<PluginWidgetRenderResult | null>;
}

const SHADOW_BASE_CSS = [
  ':host { display: block; width: 100%; height: 100%; font-family: var(--font-sans); color: var(--ink-primary); }',
  '*, *::before, *::after { box-sizing: border-box; }',
].join('\n');

const BLOCKED_HTML_TAGS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'link',
  'meta',
  'base',
  'form',
]);

function sanitizeHtmlFragment(html: string): DocumentFragment {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;

  const clean = (parent: ParentNode) => {
    for (const child of Array.from(parent.children)) {
      if (BLOCKED_HTML_TAGS.has(child.tagName.toLowerCase())) {
        child.remove();
        continue;
      }
      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (
          name.startsWith('on') ||
          ((name === 'href' || name === 'src' || name === 'xlink:href') &&
            (val.startsWith('javascript:') || val.startsWith('vbscript:')))
        ) {
          child.removeAttribute(attr.name);
        }
      }
      clean(child);
    }
  };

  clean(tpl.content);
  return tpl.content;
}

export function PluginWidgetHost({
  widget,
  app,
  iconSrc,
  featured,
  refreshKey,
}: {
  widget: PluginWidgetDescriptor;
  app: AppMeta;
  iconSrc?: string | null;
  featured: boolean;
  refreshKey: number;
}) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
    let cancelled = false;
    let cleanupFn: (() => void) | undefined;

    const resetShadow = () => {
      while (shadow.firstChild) {
        shadow.removeChild(shadow.firstChild);
      }
      const baseStyle = document.createElement('style');
      baseStyle.textContent = SHADOW_BASE_CSS;
      shadow.appendChild(baseStyle);
    };

    resetShadow();

    const ctx: PluginWidgetMountContext = {
      app: { id: app.id, name: app.name, pinned: Boolean(app.pinned) },
      featured,
      iconSrc,
      WebBox: (globalThis as unknown as { WebBox?: unknown }).WebBox,
      isPaused: () =>
        document.hidden ||
        (typeof document.body !== 'undefined' &&
          document.body.classList.contains('webbox-anims-paused')),
    };

    const runMount = async () => {
      if (typeof widget.mount === 'function') {
        const res = await widget.mount(shadow, ctx);
        if (cancelled) {
          if (typeof res === 'function') res();
          return;
        }
        if (typeof res === 'function') {
          cleanupFn = res;
        }
        return;
      }

      if (typeof widget.render === 'function') {
        const rendered = await widget.render();
        if (cancelled || !rendered) return;
        if (typeof rendered.css === 'string' && rendered.css.trim()) {
          const styleEl = document.createElement('style');
          styleEl.textContent = rendered.css;
          shadow.appendChild(styleEl);
        }
        if (typeof rendered.html === 'string') {
          shadow.appendChild(sanitizeHtmlFragment(rendered.html));
        }
      }
    };

    void runMount().catch((err) => {
      console.warn(`[PluginWidgetHost] 渲染小组件 ${widget.id} 失败:`, err);
    });

    return () => {
      cancelled = true;
      if (cleanupFn) {
        try {
          cleanupFn();
        } catch {
          // ignore plugin cleanup error
        }
      }
      resetShadow();
    };
  }, [widget, app.id, app.name, app.pinned, featured, iconSrc, refreshKey]);

  return <div ref={hostRef} className="plugin-widget-host" />;
}
