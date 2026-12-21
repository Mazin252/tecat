// Install-as-app support (Progressive Web App): lets Chrome/Edge on Windows and
// Chrome on Android install Tecat with its own icon and window — no browser UI.
// Native installers (EXE/MSI, APK) come from the Tauri build pipeline.
import { useSyncExternalStore } from 'react';
import { isNativeApp } from './platform';
import { toast } from './store';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const isInstalledApp = () => isNativeApp() || window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: window-controls-overlay)').matches;

export function registerAppShell() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    emit();
    toast('Tecat installed', 'Open it from your Start menu, desktop or home screen.', 'success');
  });
  if ('serviceWorker' in navigator && !isNativeApp() && location.protocol !== 'file:') {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  }
}

export function useCanInstall(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => !!deferred && !isInstalledApp(),
  );
}

export async function installApp() {
  if (!deferred) {
    toast('Install from your browser menu', 'Chrome/Edge: ⋮ menu → “Install Tecat” (Android: “Add to Home screen”).');
    return;
  }
  await deferred.prompt();
  await deferred.userChoice.catch(() => undefined);
  deferred = null;
  emit();
}
