import { bearer, type TokenStore } from './auth';
import { ApiError, type ApiErrorBody, type RequestOptions, type ServiceName } from './types';

const retryAfter = new WeakMap<ApiError, number>();

const DEFAULT_ERROR: ApiErrorBody = { code: 'CLIENT_ERROR', message: 'Unexpected API response', traceId: 'unavailable', fieldErrors: [] };

function isPublicReadPath(service: ServiceName, path: string): boolean {
  const clean = path.split('?')[0];
  if (service === 'catalog') {
    return /^\/?api\/v1\/(places(\/[^/]+(\/offerings)?)?|categories|destinations|geographic-units|tags|amenities|offerings|media\/[^/]+|contribute-files\/[^/]+)$/.test(clean);
  }
  if (service === 'community') {
    return /^\/?api\/v1\/(places\/[^/]+\/reviews|collections\/[^/]+(\/items)?|review-media\/[^/]+)$/.test(clean);
  }
  if (service === 'intelligence') {
    return /^\/?api\/v1\/recommendations\/stats$/.test(clean);
  }
  return false;
}

export interface ApiClientOptions {
  baseUrl?: string;
  tokenStore?: TokenStore;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  correlationId?: () => string;
  refreshSession?: () => Promise<unknown>;
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly tokenStore?: TokenStore;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs?: number;
  private readonly correlationId: () => string;
  private readonly refreshSession?: () => Promise<unknown>;
  private refreshFlight?: Promise<unknown>;
  private refreshFlightAuth?: string;

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? '/api').replace(/\/$/, '');
    this.tokenStore = options.tokenStore;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs;
    this.correlationId = options.correlationId ?? (() => crypto.randomUUID());
    this.refreshSession = options.refreshSession;
  }

  async request<TResponse, TBody = unknown>(service: ServiceName, path: string, options: RequestOptions<TBody> = {}): Promise<TResponse> {
    const result = await this.requestWithMeta<TResponse, TBody>(service, path, options);
    return result.data;
  }

  async requestWithMeta<TResponse, TBody = unknown>(
    service: ServiceName,
    path: string,
    options: RequestOptions<TBody> = {},
  ): Promise<{ data: TResponse; headers: Headers; status: number }> {
    const method = options.method ?? (options.body === undefined && !options.multipart ? 'GET' : 'POST');
    const hasAuthorization = Object.keys(options.headers ?? {}).some(key => key.toLowerCase() === 'authorization');
    const anonymous = options.authenticated === false || !bearer(this.tokenStore?.get() ?? null);
    const retryable = method === 'GET' && options.body === undefined && !options.multipart
      && anonymous && !hasAuthorization && isPublicReadPath(service, path);
    // An anonymous public request keeps its identity if login occurs during backoff.
    const attemptOptions = retryable ? { ...options, authenticated: false } : options;
    const deadline = Date.now() + 65_000;
    for (let attempt = 0; ; attempt++) {
      const remaining = deadline - Date.now();
      try {
        return await this.requestOnce<TResponse, TBody>(service, path, attemptOptions,
          Math.min(this.timeoutMs ?? (retryable ? 45_000 : 20_000), remaining));
      } catch (error) {
        // Explicit caller deadlines retain their single-attempt contract.
        if (!retryable || this.timeoutMs !== undefined || attempt >= 2 || options.signal?.aborted
          || !(error instanceof ApiError)
          || !([502, 503, 504].includes(error.status)
            || error.body.code === 'NETWORK_ERROR' || error.body.code === 'CLIENT_TIMEOUT')) throw error;
        const delay = Math.max((attempt === 0 ? 1_000 : 3_000) + Math.floor(Math.random() * 250), retryAfter.get(error) ?? 0);
        if (Date.now() + delay >= deadline) throw error;
        await new Promise<void>((resolve, reject) => {
          const abort = () => { clearTimeout(timer); options.signal?.removeEventListener('abort', abort); reject(new ApiError(408, { ...DEFAULT_ERROR, code: 'CLIENT_TIMEOUT', message: 'Request cancelled' })); };
          const timer = setTimeout(() => { options.signal?.removeEventListener('abort', abort); resolve(); }, delay);
          options.signal?.addEventListener('abort', abort, { once: true });
          if (options.signal?.aborted) abort();
        });
      }
    }
  }

  private async requestOnce<TResponse, TBody>(
    service: ServiceName, path: string, options: RequestOptions<TBody>, timeoutMs: number,
  ): Promise<{ data: TResponse; headers: Headers; status: number }> {
    if (options.multipart && options.body !== undefined) throw new Error('Use either JSON body or multipart, not both');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const abort = () => controller.abort();
    if (options.signal?.aborted) controller.abort();
    else options.signal?.addEventListener('abort', abort, { once: true });
    const auth = options.authenticated === false ? undefined : bearer(this.tokenStore?.get() ?? null);
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Correlation-Id': this.correlationId(),
      ...options.headers
    };
    if (auth) headers.Authorization = auth;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.ifMatch !== undefined) headers['If-Match'] = typeof options.ifMatch === 'number' ? `"${options.ifMatch}"` : options.ifMatch;
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;

    try {
      if (controller.signal.aborted) throw new DOMException('Request cancelled', 'AbortError');
      const method = options.method ?? (options.body === undefined && !options.multipart ? 'GET' : 'POST');
      const send = () => this.fetchImpl(`${this.baseUrl}/${service}${path.startsWith('/') ? path : `/${path}`}`, {
        method,
        headers,
        body: options.multipart ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
        signal: controller.signal,
        credentials: 'same-origin',
        cache: 'no-store'
      });
      let response = await send();
      let refreshError: unknown;
      if (response.status === 401 && auth && options.authenticated !== false && this.refreshSession) {
        if (!this.refreshFlight && bearer(this.tokenStore?.get() ?? null) === auth) {
          const flight = this.refreshSession().finally(() => {
            if (this.refreshFlight === flight) { this.refreshFlight = undefined; this.refreshFlightAuth = undefined; }
          });
          this.refreshFlight = flight;
          this.refreshFlightAuth = auth;
        }
        const flight = this.refreshFlight;
        if (flight && this.refreshFlightAuth === auth) {
          try {
            const pair = await flight;
            const current = this.tokenStore?.get();
            const refreshed = bearer(current ?? null);
            // A login during the refresh owns a different session. Never replay
            // an old user's write using that new user's credentials.
            const rotatedAccess = pair && typeof pair === 'object' && 'access_token' in pair ? pair.access_token : current?.access_token;
            if (refreshed && current?.access_token === rotatedAccess) { headers.Authorization = refreshed; response = await send(); }
          } catch (err) {
            refreshError = err;
          }
        }
      }
      // If an expired/stale token failed refresh on a public GET endpoint, retry once anonymously
      // so public landing/explore pages never break due to leftover localStorage tokens.
      if (response.status === 401 && auth && method === 'GET' && !this.tokenStore?.get() && isPublicReadPath(service, path)) {
        delete headers.Authorization;
        response = await send();
        refreshError = undefined;
      }
      if (refreshError !== undefined) throw refreshError;
      if (response.status === 204) return { data: undefined as TResponse, headers: response.headers, status: response.status };
      const text = await response.text();
      let json: unknown;
      try { json = text ? JSON.parse(text) : undefined; }
      catch {
        if (![502, 503, 504].includes(response.status)) throw new ApiError(response.status, { ...DEFAULT_ERROR, code: 'INVALID_PROVIDER_RESPONSE' });
        json = { ...DEFAULT_ERROR, code: 'INVALID_PROVIDER_RESPONSE' };
      }
      if (!response.ok) {
        const value = response.headers.get('Retry-After');
        let delay: number | undefined;
        let retryAfterSeconds: number | undefined;
        if (value) {
          const seconds = Number(value);
          const parsedDelay = Number.isFinite(seconds) ? seconds * 1_000 : Date.parse(value) - Date.now();
          if (Number.isFinite(parsedDelay)) {
            delay = Math.max(0, parsedDelay);
            retryAfterSeconds = Math.max(1, Math.ceil(delay / 1_000));
          }
        }
        const error = new ApiError(response.status, normalizeError(json, response.headers.get('X-Correlation-Id')), retryAfterSeconds);
        if (delay !== undefined) retryAfter.set(error, delay);
        throw error;
      }
      return { data: json as TResponse, headers: response.headers, status: response.status };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if ((error as Error).name === 'AbortError') throw new ApiError(408, { ...DEFAULT_ERROR, code: 'CLIENT_TIMEOUT', message: 'Request timed out' });
      throw new ApiError(0, { ...DEFAULT_ERROR, code: 'NETWORK_ERROR', message: 'Unable to reach the service' });
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener('abort', abort);
    }
  }
}

function normalizeError(value: unknown, traceHeader: string | null): ApiErrorBody {
  const body = (value && typeof value === 'object' ? value : {}) as Partial<ApiErrorBody>;
  return {
    code: typeof body.code === 'string' ? body.code : DEFAULT_ERROR.code,
    message: typeof body.message === 'string' ? body.message : DEFAULT_ERROR.message,
    traceId: typeof body.traceId === 'string' ? body.traceId : traceHeader ?? DEFAULT_ERROR.traceId,
    fieldErrors: Array.isArray(body.fieldErrors) ? body.fieldErrors : []
  };
}
