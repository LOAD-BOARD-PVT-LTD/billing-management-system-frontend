export interface ApiRequestContextPayload {
  path: string;
  url: string;
  init: RequestInit;
}

export interface ApiResponseContextPayload {
  path: string;
  method: string;
  response: Response;
  durationMs: number;
}

export interface ApiErrorContextPayload {
  path: string;
  method: string;
  error: unknown;
  durationMs: number;
}

export type ApiRequestInterceptor = (
  ctx: ApiRequestContextPayload,
) => ApiRequestContextPayload | Promise<ApiRequestContextPayload>;

export type ApiResponseInterceptor = (ctx: ApiResponseContextPayload) => void;
export type ApiErrorInterceptor = (ctx: ApiErrorContextPayload) => void;

const requestInterceptors = new Set<ApiRequestInterceptor>();
const responseInterceptors = new Set<ApiResponseInterceptor>();
const errorInterceptors = new Set<ApiErrorInterceptor>();

export function registerRequestInterceptor(interceptor: ApiRequestInterceptor): () => void {
  requestInterceptors.add(interceptor);
  return () => {
    requestInterceptors.delete(interceptor);
  };
}

export function registerResponseInterceptor(interceptor: ApiResponseInterceptor): () => void {
  responseInterceptors.add(interceptor);
  return () => {
    responseInterceptors.delete(interceptor);
  };
}

export function registerErrorInterceptor(interceptor: ApiErrorInterceptor): () => void {
  errorInterceptors.add(interceptor);
  return () => {
    errorInterceptors.delete(interceptor);
  };
}

export async function runRequestInterceptors(
  initial: ApiRequestContextPayload,
): Promise<ApiRequestContextPayload> {
  let current = initial;
  for (const interceptor of requestInterceptors) {
    current = await interceptor(current);
  }
  return current;
}

export function runResponseInterceptors(payload: ApiResponseContextPayload): void {
  for (const interceptor of responseInterceptors) {
    try {
      interceptor(payload);
    } catch {
      // Response interceptors must not break request resolution.
    }
  }
}

export function runErrorInterceptors(payload: ApiErrorContextPayload): void {
  for (const interceptor of errorInterceptors) {
    try {
      interceptor(payload);
    } catch {
      // Error interceptors must not mask original API errors.
    }
  }
}

export function clearApiInterceptors(): void {
  requestInterceptors.clear();
  responseInterceptors.clear();
  errorInterceptors.clear();
}
