import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { destroyAESKey, generateAndStoreAESKey, retrieveAESKey } from '../keyVaultIndexedDB';

describe('keyVaultIndexedDB', () => {
  const storeMap = new Map<string, unknown>();
  const originalIndexedDB = globalThis.indexedDB;
  const originalGenerateKey = crypto.subtle?.generateKey?.bind(crypto.subtle);

  beforeEach(() => {
    storeMap.clear();

    const makeReq = <T>(executor: () => T) => {
      const req: {
        result?: T;
        error?: Error;
        onsuccess: ((ev: Event) => void) | null;
        onerror: ((ev: Event) => void) | null;
        onupgradeneeded: ((ev: Event) => void) | null;
      } = {
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
      };
      queueMicrotask(() => {
        try {
          req.result = executor();
          req.onsuccess?.(new Event('success'));
        } catch (err) {
          req.error = err as Error;
          req.onerror?.(new Event('error'));
        }
      });
      return req;
    };

    const mockDb = {
      objectStoreNames: { contains: () => true },
      createObjectStore: vi.fn(),
      close: vi.fn(),
      transaction: () => ({
        objectStore: () => ({
          put: (val: unknown, key: string) =>
            makeReq(() => {
              storeMap.set(key, val);
              return key;
            }),
          get: (key: string) => makeReq(() => storeMap.get(key) ?? null),
          delete: (key: string) =>
            makeReq(() => {
              storeMap.delete(key);
              return undefined;
            }),
        }),
      }),
    };

    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: {
        open: () => makeReq(() => mockDb),
      },
    });

    if (crypto.subtle) {
      vi.spyOn(crypto.subtle, 'generateKey').mockResolvedValue({
        type: 'secret',
        extractable: false,
      } as CryptoKey);
    }
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: originalIndexedDB,
    });
    if (originalGenerateKey && crypto.subtle) {
      vi.restoreAllMocks();
    }
  });

  it('generates and retrieves a non-extractable AES key by keyId', async () => {
    const key = await generateAndStoreAESKey('_k_test');
    expect(key.extractable).toBe(false);

    const retrieved = await retrieveAESKey('_k_test');
    expect(retrieved).toBe(key);
  });

  it('falls back to legacy _k0 key when namespaced key is missing', async () => {
    const legacyKey = await generateAndStoreAESKey('_k0');
    const retrieved = await retrieveAESKey('_k_hl');
    expect(retrieved).toBe(legacyKey);
  });

  it('destroys a stored key cleanly', async () => {
    await generateAndStoreAESKey('_k_del');
    await destroyAESKey('_k_del');
    const retrieved = await retrieveAESKey('_k_del');
    expect(retrieved).toBeNull();
  });

  it('returns null / resolves safely when indexedDB throws', async () => {
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: {
        open: () => {
          throw new Error('IDB blocked');
        },
      },
    });

    await expect(retrieveAESKey('_k_hl')).resolves.toBeNull();
    await expect(destroyAESKey('_k_hl')).resolves.toBeUndefined();
  });
});
