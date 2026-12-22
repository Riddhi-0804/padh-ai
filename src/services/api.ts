/**
 * Shared API client: validates the stored bearer token, attaches it ONLY to
 * protected requests, never sends "Bearer undefined"/"Bearer null", and reports
 * 401 session failures once without retry loops.
 */
export const TOKEN_STORAGE_KEY = 'padhai_auth_token';

const PUBLIC_ENDPOINT_PATTERNS = [
  /^\/api\/health(?:$|\?)/,
  /^\/api\/auth\/login(?:$|\?)/,
  /^\/api\/auth\/register(?:$|\?)/,
];

let unauthorizedHandler: (() => void) | null = null;
let handlingUnauthorized = false;

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
  handlingUnauthorized = false;
}

export function resetUnauthorizedGuard() {
  handlingUnauthorized = false;
}

export function notifyUnauthorized() {
  if (handlingUnauthorized) return;
  handlingUnauthorized = true;
  try {
    unauthorizedHandler?.();
  } finally {
    // Allow future 401s after the session resets on the next tick
    setTimeout(() => {
      handlingUnauthorized = false;
    }, 500);
  }
}

/**
 * Validates that a token looks like a well-formed 3-part JWT string and is not
 * a literal placeholder ("undefined", "null", empty, or whitespace).
 */
export function isValidTokenFormat(raw: string | null | undefined): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed === 'undefined' || trimmed === 'null') return false;
  if (/\s/.test(trimmed)) return false;
  const parts = trimmed.split('.');
  return parts.length === 3 && parts.every((p) => p.length > 0);
}

/**
 * Returns the validated stored JWT token, or null (clearing malformed entries).
 */
export function getStoredToken(): string | null {
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    if (!isValidTokenFormat(raw)) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      return null;
    }
    return raw.trim();
  } catch {
    return null;
  }
}

/**
 * Single shared helper returning a properly formatted Authorization header value
 * (`Bearer <token>`) or null if no valid token is available.
 */
export function getAuthorizationHeader(): string | null {
  const token = getStoredToken();
  return token ? `Bearer ${token}` : null;
}

export function isPublicEndpoint(url: string): boolean {
  return PUBLIC_ENDPOINT_PATTERNS.some((re) => re.test(url));
}

export interface ApiRequestOptions {
  /** Skip the global 401 handler (e.g. login, register, startup /api/auth/me check). */
  skipAuthError?: boolean;
  /** Explicitly mark a request as public so no Authorization header is attached. */
  isPublic?: boolean;
}

export class ApiAuthError extends Error {
  status: number;
  constructor(message: string, status: number = 401) {
    super(message);
    this.name = 'ApiAuthError';
    this.status = status;
  }
}

export async function apiFetch(
  input: string,
  init: RequestInit = {},
  options: ApiRequestOptions = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  const publicReq = Boolean(options.isPublic) || isPublicEndpoint(input);

  if (publicReq) {
    // Never attach auth headers to public endpoints
    headers.delete('Authorization');
  } else {
    const existingAuth = headers.get('Authorization');
    const existingValid =
      typeof existingAuth === 'string' &&
      /^Bearer\s+\S+$/i.test(existingAuth.trim()) &&
      isValidTokenFormat(existingAuth.trim().replace(/^Bearer\s+/i, ''));

    if (!existingValid) {
      headers.delete('Authorization');
      const authHeader = getAuthorizationHeader();
      if (authHeader) {
        headers.set('Authorization', authHeader);
      }
    }
  }

  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(input, { ...init, headers });

  if (res.status === 401 && !publicReq && !options.skipAuthError) {
    notifyUnauthorized();
  }

  return res;
}

/**
 * Formats HTTP error responses clearly without leaking internal details or
 * misreporting network errors as authentication failures.
 */
export async function readApiErrorMessage(res: Response, fallback: string): Promise<string> {
  if (res.status === 401) {
    return 'Your session has expired or you are not signed in. Please sign in to continue.';
  }
  try {
    const data = await res.json();
    if (data && typeof data.detail === 'string' && data.detail.trim()) {
      return data.detail.trim();
    }
  } catch {
    // ignore JSON parse failure
  }
  if (res.status >= 500) {
    return 'The server encountered an issue. Please try again in a moment.';
  }
  return fallback;
}
