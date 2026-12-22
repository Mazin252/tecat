// Tiny history-API router. Pages are top-level paths; detail views use query params
// (e.g. /music?artist=UC…) so every page exists as a static file.
import { useSyncExternalStore } from 'react';

export type Route = '/' | '/music' | '/explore' | '/community' | '/rooms' | '/library' | '/activity' | '/downloads' | '/settings' | '/download' | '/privacy';
export const ROUTES: Route[] = ['/', '/music', '/explore', '/community', '/rooms', '/library', '/activity', '/downloads', '/settings', '/download', '/privacy'];

const listeners = new Set<() => void>();
let snapshot = location.pathname + location.search;

function emit() {
  snapshot = location.pathname + location.search;
  listeners.forEach((l) => l());
}
window.addEventListener('popstate', emit);

export function navigate(to: string, replace = false) {
  const url = new URL(to, location.origin);
  if (url.pathname + url.search === location.pathname + location.search) return;
  const go = () => {
    replace ? history.replaceState(null, '', url) : history.pushState(null, '', url);
    emit();
    document.getElementById('main-scroll')?.scrollTo({ top: 0 });
  };
  // View Transitions API gives a smooth crossfade where supported.
  const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (d.startViewTransition && !document.documentElement.classList.contains('reduce-motion')) d.startViewTransition(go);
  else go();
}

const sub = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function useLocation(): { path: Route; params: URLSearchParams } {
  const s = useSyncExternalStore(sub, () => snapshot);
  const [p, q = ''] = s.split('?');
  const clean = (p.replace(/\/+$/, '') || '/') as Route;
  return { path: ROUTES.includes(clean) ? clean : '/', params: new URLSearchParams(q) };
}
