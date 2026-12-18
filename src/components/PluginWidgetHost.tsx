import { useEffect, useRef } from 'react';
import type { AppMeta } from '@/types';

export interface PluginWidgetMountContext {
  app: { id: string; name: string; pinned: boolean };
  featured: boolean;
  iconSrc?: string | null;
  WebBox: unknown;
  isPaused: () => boolean;
  refresh: () => void;
  onRefresh: (handler: () => void) => () => void;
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

const ALLOWED_HTML_TAGS = new Set([
  'div', 'span', 'p', 'strong', 'em', 'b', 'i', 'small', 'br', 'hr',
  'ul', 'ol', 'li', 'button', 'img', 'h1', 'h2', 'h3', 'h4',
  'svg', 'g', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon',
]);

const ALLOWED_HTML_ATTRS = new Set([
  'class', 'id', 'role', 'tabindex', 'type', 'disabled', 'src', 'alt', 'draggable',
  'width', 'height', 'title', 'aria-label', 'aria-hidden', 'viewbox', 'fill',
  'fill-opacity', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
  'd', 'cx', 'cy', 'r', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'rx', 'ry', 'points',
  'opacity', 'transform',
]);

function isSafeMediaUrl(raw: string): boolean {
  const val = raw.trim().toLowerCase();
  if (!val) return true;
  if (val.startsWith('http://') || val.startsWith('https://') || val.startsWith('/')) {
    return true;
  }
  return /^data:image\/(?:png|jpeg|jpg|gif|webp|bmp);base64,/i.test(val);
}

function sanitizeLegacyNode(node: Element, doc: Document): Element | null {
  const tag = node.tagName.toLowerCase();
  if (!ALLOWED_HTML_TAGS.has(tag)) return null;

  const isSvg = node.namespaceURI === 'http://www.w3.org/2000/svg' || tag === 'svg';
  const cleanEl = isSvg
    ? doc.createElementNS('http://www.w3.org/2000/svg', tag)
    : doc.createElement(tag);

  for (const attr of Array.from(node.attributes)) {
    const lower = attr.name.toLowerCase();
    const isDataAttr = lower.startsWith('data-') && /^data-[a-z0-9-]+$/.test(lower);
    if (!isDataAttr && !ALLOWED_HTML_ATTRS.has(lower)) continue;
    if (lower === 'src' && !isSafeMediaUrl(attr.value)) continue;
    cleanEl.setAttribute(attr.name, attr.value);
  }

  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      cleanEl.appendChild(doc.createTextNode(child.textContent || ''));
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const sanitizedChild = sanitizeLegacyNode(child as Element, doc);
      if (sanitizedChild) cleanEl.appendChild(sanitizedChild);
    }
  }
  return cleanEl;
}

function sanitizeHtmlFragment(html: string): DocumentFragment {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const frag = document.createDocumentFragment();
  for (const child of Array.from(doc.body.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      frag.appendChild(document.createTextNode(child.textContent || ''));
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const sanitized = sanitizeLegacyNode(child as Element, document);
      if (sanitized) frag.appendChild(sanitized);
    }
  }
  return frag;
}

function sanitizeCssText(css: string): string {
  return css
    .replace(/<\/style/gi, '')
    .replace(/@import\b/gi, '')
    .replace(/expression\s*\(/gi, '')
    .replace(/javascript:/gi, '');
}

export function PluginWidgetHost({
  widget,
  app,
  iconSrc,
  featured,
  refreshKey,
  onRequestRefresh,
}: {
  widget: PluginWidgetDescriptor;
  app: AppMeta;
  iconSrc?: string | null;
  featured: boolean;
  refreshKey: number;
  onRequestRefresh?: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const refreshHandlersRef = useRef<Set<() => void>>(new Set());
  const onRequestRefreshRef = useRef(onRequestRefresh);
  onRequestRefreshRef.current = onRequestRefresh;
  const widgetRef = useRef(widget);
  widgetRef.current = widget;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
    const handlers = refreshHandlersRef.current;
    handlers.clear();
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

    const paintLegacy = async (renderFn: () => Promise<PluginWidgetRenderResult | null>) => {
      const rendered = await renderFn();
      if (cancelled || !rendered) return;
      resetShadow();
      if (typeof rendered.css === 'string' && rendered.css.trim()) {
        const styleEl = document.createElement('style');
        styleEl.textContent = sanitizeCssText(rendered.css);
        shadow.appendChild(styleEl);
      }
      if (typeof rendered.html === 'string') {
        shadow.appendChild(sanitizeHtmlFragment(rendered.html));
      }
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
      refresh: () => {
        onRequestRefreshRef.current?.();
      },
      onRefresh: (handler: () => void) => {
        if (typeof handler !== 'function') return () => {};
        handlers.add(handler);
        return () => {
          handlers.delete(handler);
        };
      },
    };

    const runMount = async () => {
      const activeWidget = widgetRef.current;
      if (typeof activeWidget.mount === 'function') {
        const res = await activeWidget.mount(shadow, ctx);
        if (cancelled) {
          if (typeof res === 'function') res();
          return;
        }
        if (typeof res === 'function') {
          cleanupFn = res;
        }
        return;
      }

      if (typeof activeWidget.render === 'function') {
        await paintLegacy(activeWidget.render);
      }
    };

    const onInPlaceRefresh = () => {
      if (cancelled) return;
      if (handlers.size > 0) {
        handlers.forEach((fn) => {
          try {
            fn();
          } catch (err) {
            console.warn(`[PluginWidgetHost] 刷新小组件 ${widget.id} 失败:`, err);
          }
        });
      } else if (typeof widgetRef.current.render === 'function' && !widgetRef.current.mount) {
        void paintLegacy(widgetRef.current.render).catch((err) => {
          console.warn(`[PluginWidgetHost] 刷新旧式小组件 ${widget.id} 失败:`, err);
        });
      }
    };

    window.addEventListener('webbox:widget-refresh', onInPlaceRefresh);
    void runMount().catch((err) => {
      console.warn(`[PluginWidgetHost] 渲染小组件 ${widget.id} 失败:`, err);
    });

    return () => {
      cancelled = true;
      window.removeEventListener('webbox:widget-refresh', onInPlaceRefresh);
      handlers.clear();
      if (cleanupFn) {
        try {
          cleanupFn();
        } catch {
          // ignore plugin cleanup error
        }
      }
      resetShadow();
    };
  }, [widget.id, app.id, app.name, app.pinned, featured, iconSrc, refreshKey]);

  return <div ref={hostRef} className="plugin-widget-host" />;
}
