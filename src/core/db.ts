// Small IndexedDB wrapper. Stores: `kv` (encrypted secrets, crypto key) and
// `files` (the user's own audio files for offline playback).
// In the desktop build the same API is used inside the Tauri webview; the
// Rust side additionally keeps secrets in the OS keychain (see platform.ts).

const DB_NAME = 'tecat';
const DB_VERSION = 1;
let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const kvGet = <T>(key: string) => tx<T | undefined>('kv', 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>);
export const kvSet = (key: string, value: unknown) => tx('kv', 'readwrite', (s) => s.put(value, key)).then(() => undefined);
export const kvDel = (key: string) => tx('kv', 'readwrite', (s) => s.delete(key)).then(() => undefined);

export interface StoredFile {
  id: string;
  name: string;
  title: string;
  artist: string;
  type: string;
  size: number;
  addedAt: number;
  durationSec?: number;
  blob: Blob;
}

export const filePut = (f: StoredFile) => tx('files', 'readwrite', (s) => s.put(f)).then(() => undefined);
export const fileGet = (id: string) => tx<StoredFile | undefined>('files', 'readonly', (s) => s.get(id) as IDBRequest<StoredFile | undefined>);
export const fileDel = (id: string) => tx('files', 'readwrite', (s) => s.delete(id)).then(() => undefined);
export const fileList = () => tx<StoredFile[]>('files', 'readonly', (s) => s.getAll() as IDBRequest<StoredFile[]>);

/** Delete the whole local database (used by "Delete all local data"). */
export async function wipeDatabase(): Promise<void> {
  if (dbPromise) {
    (await dbPromise).close();
    dbPromise = null;
  }
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  if (!navigator.storage?.estimate) return null;
  const e = await navigator.storage.estimate();
  return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
}
