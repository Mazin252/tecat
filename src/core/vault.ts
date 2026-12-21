// Secret storage. Nothing secret is ever written in plaintext:
//  • Desktop (Tauri): the OS keychain via the Rust `keyring` crate.
//  • Browser: AES-256-GCM ciphertext in IndexedDB; the key is a
//    *non-extractable* WebCrypto key, so page scripts can use it but cannot
//    read its bytes, and it never leaves this browser profile.
import { kvDel, kvGet, kvSet } from './db';
import { isDesktop, nativeSecrets } from './platform';

export type SecretName = 'ytApiKey' | 'discordToken' | 'googleToken' | 'webhookUrl';

const KEY_ID = 'vault-key';
const enc = new TextEncoder();
const dec = new TextDecoder();

export interface Sealed {
  iv: Uint8Array;
  data: ArrayBuffer;
}

export async function newVaultKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function seal(key: CryptoKey, plaintext: string): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plaintext));
  return { iv, data };
}

export async function unseal(key: CryptoKey, sealed: Sealed): Promise<string> {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv as BufferSource }, key, sealed.data);
  return dec.decode(plain);
}

let keyPromise: Promise<CryptoKey> | null = null;
function vaultKey(): Promise<CryptoKey> {
  if (!keyPromise) {
    keyPromise = (async () => {
      const existing = await kvGet<CryptoKey>(KEY_ID);
      if (existing) return existing;
      const k = await newVaultKey();
      await kvSet(KEY_ID, k); // structured clone keeps it non-extractable
      return k;
    })();
  }
  return keyPromise;
}

const cache = new Map<SecretName, string>();

export async function setSecret(name: SecretName, value: string): Promise<void> {
  cache.set(name, value);
  if (isDesktop()) return nativeSecrets.set(name, value);
  await kvSet(`secret:${name}`, await seal(await vaultKey(), value));
}

export async function getSecret(name: SecretName): Promise<string | null> {
  if (cache.has(name)) return cache.get(name)!;
  try {
    let v: string | null = null;
    if (isDesktop()) v = await nativeSecrets.get(name);
    else {
      const sealed = await kvGet<Sealed>(`secret:${name}`);
      if (sealed) v = await unseal(await vaultKey(), sealed);
    }
    if (v !== null) cache.set(name, v);
    return v;
  } catch {
    return null;
  }
}

export async function deleteSecret(name: SecretName): Promise<void> {
  cache.delete(name);
  if (isDesktop()) return nativeSecrets.delete(name).catch(() => undefined);
  await kvDel(`secret:${name}`);
}

export async function wipeVault(): Promise<void> {
  const names: SecretName[] = ['ytApiKey', 'discordToken', 'googleToken', 'webhookUrl'];
  await Promise.all(names.map((n) => deleteSecret(n).catch(() => undefined)));
  cache.clear();
  keyPromise = null;
  await kvDel(KEY_ID).catch(() => undefined);
}
