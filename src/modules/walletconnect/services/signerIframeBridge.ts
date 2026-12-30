import type {
  AsterSignRequestParams,
  AsterSignResponse,
  IAsterSigner,
} from '../../perps/adapters/aster/types/signer';

// Configurable signer origin via environment variable with production & dev defaults
export function getSignerOrigin(): string {
  if (import.meta.env.VITE_SIGNER_URL) {
    try {
      return new URL(import.meta.env.VITE_SIGNER_URL).origin;
    } catch {
      // Fallback if invalid URL format
    }
  }

  // If in development mode and local dev server is running
  if (import.meta.env.DEV) {
    return 'https://signer.swiftexchange.io';
  }

  // Default production origin
  return 'https://signer.swiftexchange.io';
}

interface PendingRpc {
  resolve: (value: any) => void;
  reject: (reason: any) => void;
  timer: any;
}

const PENDING_REVOKE_KEY = '_sx_signer_pending_revoke';

function isPendingRevoke(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(PENDING_REVOKE_KEY) === '1';
  } catch {
    return false;
  }
}

function setPendingRevoke(pending: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (pending) {
      localStorage.setItem(PENDING_REVOKE_KEY, '1');
    } else {
      localStorage.removeItem(PENDING_REVOKE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

class SignerIframeBridge implements IAsterSigner {
  private iframe: HTMLIFrameElement | null = null;
  private pendingRequests = new Map<string, PendingRpc>();
  private isInitialized = false;
  private initPromise: Promise<boolean> | null = null;
  private initResolver: ((ready: boolean) => void) | null = null;
  private cachedAddress: string | null = null;
  private inFlightRevoke: Promise<boolean> | null = null;
  private messageListener: ((event: MessageEvent) => void) | null = null;
  private handshakeTimer: ReturnType<typeof setTimeout> | null = null;
  private handshakeRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private handshakeTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  readonly isIsolated = true;

  get cachedAgentAddress(): string | null {
    return this.cachedAddress;
  }

  constructor() {
    if (typeof window !== 'undefined') {
      this.messageListener = this.handleMessage.bind(this);
      window.addEventListener('message', this.messageListener);
    }
  }

  private clearHandshakeTimers(): void {
    if (this.handshakeTimer !== null) {
      clearTimeout(this.handshakeTimer);
      this.handshakeTimer = null;
    }
    if (this.handshakeRetryTimer !== null) {
      clearTimeout(this.handshakeRetryTimer);
      this.handshakeRetryTimer = null;
    }
    if (this.handshakeTimeoutTimer !== null) {
      clearTimeout(this.handshakeTimeoutTimer);
      this.handshakeTimeoutTimer = null;
    }
  }

  public dispose(): void {
    if (typeof window !== 'undefined' && this.messageListener) {
      window.removeEventListener('message', this.messageListener);
      this.messageListener = null;
    }

    this.clearHandshakeTimers();
    this.pendingRequests.forEach(pending => clearTimeout(pending.timer));
    this.pendingRequests.clear();
    this.initResolver = null;
    this.initPromise = null;
    this.inFlightRevoke = null;
    this.isInitialized = false;
    this.iframe = null;
    this.cachedAddress = null;
  }

  private handleMessage(event: MessageEvent): void {
    const expectedOrigin = getSignerOrigin();

    // In dev, allow localhost on any dev port; in prod strict match
    const isDevLocal =
      import.meta.env.DEV &&
      (event.origin.startsWith('http://localhost') || event.origin.startsWith('http://127.0.0.1'));
    if (event.origin !== expectedOrigin && !isDevLocal) {
      return;
    }

    if (this.iframe?.contentWindow && event.source !== this.iframe.contentWindow) {
      return;
    }

    const data = event.data;
    if (!data || data.protocol !== 'SX_ISOLATED_SIGNER_V1') {
      return;
    }

    if (data.type === 'SX_SIGNER_READY') {
      this.isInitialized = true;
      this.clearHandshakeTimers();
      if (this.initResolver) {
        this.initResolver(true);
        this.initResolver = null;
      }
      return;
    }

    if (data.requestId && this.pendingRequests.has(data.requestId)) {
      const pending = this.pendingRequests.get(data.requestId)!;
      this.pendingRequests.delete(data.requestId);
      clearTimeout(pending.timer);

      if (data.type === 'SX_SIGNER_ERROR') {
        pending.reject(new Error(`[IsolatedSigner ${data.code}]: ${data.message}`));
      } else {
        pending.resolve(data);
      }
    }
  }

  public async initialize(): Promise<boolean> {
    if (this.isInitialized && this.iframe) {
      return true;
    }

    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = new Promise<boolean>(resolve => {
      let isSettled = false;

      const finish = (result: boolean) => {
        if (isSettled) return;
        isSettled = true;
        this.clearHandshakeTimers();
        this.initResolver = null;
        if (!result) {
          this.iframe?.remove();
          this.iframe = null;
          // 15-second cooldown on failed handshake to prevent concurrent caller loops
          setTimeout(() => {
            this.initPromise = null;
          }, 15000);
        }
        resolve(result);
      };

      this.initResolver = finish;

      try {
        if (typeof document === 'undefined') {
          finish(false);
          return;
        }

        const origin = getSignerOrigin();

        // Guard against recursive self-embedding
        if (typeof window !== 'undefined') {
          if (window.parent && window.parent !== window) {
            console.warn('[SignerIframeBridge] Skipping iframe creation inside nested frame.');
            finish(false);
            return;
          }
          if (window.location.origin === origin) {
            console.error('[SignerIframeBridge] Signer origin cannot be the same as app origin.');
            finish(false);
            return;
          }
        }

        let frame = document.getElementById('sx-isolated-signer-frame') as HTMLIFrameElement | null;

        if (!frame) {
          frame = document.createElement('iframe');
          frame.id = 'sx-isolated-signer-frame';
          frame.src = `${origin}/`;
          frame.style.display = 'none';
          frame.setAttribute('aria-hidden', 'true');
          frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
          document.body.appendChild(frame);
        }

        this.iframe = frame;

        let attempts = 0;
        const maxAttempts = 12;
        const timeoutMs = 3000;

        const checkPing = async () => {
          if (isSettled) return;
          attempts += 1;

          try {
            const pong = await this.sendRpc({ type: 'SX_SIGNER_PING' }, 800);
            if (pong && pong.type === 'SX_SIGNER_PONG') {
              this.isInitialized = true;
              if (pong.agentAddress) {
                this.cachedAddress = pong.agentAddress;
              }
              finish(true);
              return;
            }
          } catch {
            // Retry until timeout window closes.
          }

          if (attempts < maxAttempts && !isSettled) {
            this.handshakeRetryTimer = setTimeout(checkPing, 250);
            return;
          }

          if (!isSettled) {
            console.warn('[SignerIframeBridge] Isolated signer iframe handshake timed out.');
            finish(false);
          }
        };

        let started = false;
        const startPings = () => {
          if (started || isSettled) return;
          started = true;
          this.handshakeTimer = setTimeout(checkPing, 150);
        };

        frame.onload = startPings;
        this.handshakeTimer = setTimeout(startPings, 250);
        this.handshakeTimeoutTimer = setTimeout(() => {
          if (!isSettled && !this.isInitialized) {
            finish(false);
          }
        }, timeoutMs);
      } catch (e) {
        console.error('[SignerIframeBridge] Initialization error:', e);
        finish(false);
      }
    });

    return this.initPromise;
  }

  private sendRpc<T = any>(payload: any, timeoutMs = 8000): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (!this.iframe || !this.iframe.contentWindow) {
        reject(new Error('Signer iframe not attached to document'));
        return;
      }

      const requestId = `req_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      const message = {
        ...payload,
        protocol: 'SX_ISOLATED_SIGNER_V1',
        requestId,
      };

      const timer = setTimeout(() => {
        if (this.pendingRequests.has(requestId)) {
          this.pendingRequests.delete(requestId);
          reject(new Error(`Signer request timeout after ${timeoutMs}ms (${payload.type})`));
        }
      }, timeoutMs);

      this.pendingRequests.set(requestId, { resolve, reject, timer });
      this.iframe.contentWindow.postMessage(message, getSignerOrigin());
    });
  }

  private async flushPendingRevoke(): Promise<void> {
    if (this.inFlightRevoke) {
      const ok = await this.inFlightRevoke;
      if (!ok) {
        throw new Error('Failed to clear previous signer key');
      }
      return;
    }
    if (!isPendingRevoke()) return;
    const ok = await this.revokeKey();
    if (!ok) {
      throw new Error('Failed to clear previous signer key');
    }
  }

  public async getAddress(): Promise<string> {
    if (isPendingRevoke()) {
      const isReady = await this.initialize();
      if (!isReady) {
        throw new Error('Signer iframe is not ready');
      }
      await this.flushPendingRevoke();
    }
    if (this.cachedAddress) return this.cachedAddress;
    const isReady = await this.initialize();
    if (!isReady) {
      throw new Error('Signer iframe is not ready');
    }
    const res = await this.sendRpc({ type: 'SX_GET_OR_CREATE_KEY' });
    this.cachedAddress = res.agentAddress;
    return res.agentAddress;
  }

  public async getOrCreateAgentKey(userAddress: string): Promise<string> {
    const isReady = await this.initialize();
    if (!isReady) {
      throw new Error('Signer iframe is not ready');
    }
    await this.flushPendingRevoke();
    const res = await this.sendRpc({
      type: 'SX_GET_OR_CREATE_KEY',
      userAddress,
    });
    this.cachedAddress = res.agentAddress;
    return res.agentAddress;
  }

  public async importLegacyKey(privKeyHex: string): Promise<string> {
    const isReady = await this.initialize();
    if (!isReady) {
      throw new Error('Signer iframe is not ready');
    }
    const res = await this.sendRpc({
      type: 'SX_IMPORT_LEGACY_KEY',
      privKeyHex,
    });
    this.cachedAddress = res.agentAddress;
    return res.agentAddress;
  }

  public async signAsterRequest(params: AsterSignRequestParams): Promise<AsterSignResponse> {
    const isReady = await this.initialize();
    if (!isReady) {
      throw new Error('Signer iframe is not ready');
    }
    const res = await this.sendRpc({
      type: 'SX_SIGN_ASTER_REQUEST',
      userAddress: params.userAddress,
      method: params.method,
      path: params.path,
      params: params.params,
      chainId: params.chainId,
      serverTime: params.serverTime,
    });

    return {
      signature: res.signature,
      nonce: res.nonce,
      timestamp: res.timestamp,
      signerAddress: res.signerAddress,
    };
  }

  public async signTypedData(
    domain: any,
    types: Record<string, Array<{ name: string; type: string }>>,
    value: Record<string, unknown>
  ): Promise<string> {
    const isReady = await this.initialize();
    if (!isReady) {
      throw new Error('Signer iframe is not ready');
    }
    const res = await this.sendRpc({
      type: 'SX_SIGN_TYPED_DATA',
      domain,
      types,
      value,
    });
    return res.signature;
  }

  public async revokeKey(): Promise<boolean> {
    this.cachedAddress = null;
    setPendingRevoke(true);
    if (this.inFlightRevoke) {
      return this.inFlightRevoke;
    }
    this.inFlightRevoke = (async () => {
      try {
        const isReady = await this.initialize();
        if (!isReady) {
          return false;
        }
        const res = await this.sendRpc({ type: 'SX_REVOKE_KEY' });
        if (res?.success) {
          setPendingRevoke(false);
          return true;
        }
        return false;
      } catch (e) {
        console.error('[SignerIframeBridge] Revoke error:', e);
        return false;
      } finally {
        this.inFlightRevoke = null;
      }
    })();
    return this.inFlightRevoke;
  }
}

export const signerIframeBridge = new SignerIframeBridge();
