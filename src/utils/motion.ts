import { flushSync } from 'react-dom';

export type NavDirection = 'forward' | 'backward' | 'down' | 'up' | 'fade';

const SPRING_FLIP_EASING =
  'linear(0, 0.009, 0.035 2.1%, 0.141 4.4%, 0.723 12.9%, 0.938 16.7%, 1.017, 1.041 24.2%, 1.028 29.8%, 1.004 39.2%, 0.998 51.3%, 1)';
const SPRING_FALLBACK_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

let supportsLinearEasing: boolean | null = null;

export function getFlipEasing(): string {
  if (supportsLinearEasing === null) {
    supportsLinearEasing =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('animation-timing-function', 'linear(0, 1)');
  }
  return supportsLinearEasing ? SPRING_FLIP_EASING : SPRING_FALLBACK_EASING;
}

export function isMotionReduced(): boolean {
  if (typeof document !== 'undefined' && document.body?.classList.contains('webbox-anims-paused')) {
    return true;
  }
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function runViewTransition(update: () => void, type?: string): void {
  const startVT = document.startViewTransition as
    | ((arg: (() => void) | { update: () => void; types?: string[] }) => unknown)
    | undefined;
  if (isMotionReduced() || typeof startVT !== 'function') {
    update();
    return;
  }

  const run = () => flushSync(update);
  try {
    startVT.call(document, {
      update: run,
      types: type ? [type] : [],
    });
  } catch {
    try {
      startVT.call(document, run);
    } catch {
      update();
    }
  }
}
