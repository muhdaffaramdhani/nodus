let currentAccessToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAuthAccessToken(token: string | null): void {
  currentAccessToken = token;
}

export function getAuthAccessToken(): string | null {
  return currentAccessToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function notifyUnauthorized(): void {
  unauthorizedHandler?.();
}
