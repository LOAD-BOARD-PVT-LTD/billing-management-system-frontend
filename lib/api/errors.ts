export class ApiError extends Error {
  status: number;
  detail?: string;
  code?: string;
  payload?: unknown;

  constructor(
    message: string,
    status: number,
    detail?: string,
    code?: string,
    payload?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
    this.code = code;
    this.payload = payload;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError || (
    typeof error === 'object'
    && error !== null
    && (error as { name?: string }).name === 'ApiError'
    && typeof (error as { status?: unknown }).status === 'number'
  );
}

export function isNotFoundError(error: unknown): boolean {
  if (isApiError(error)) {
    return error.status === 404;
  }
  if (error instanceof Error) {
    return /Request failed \(404\)|No resources found/iu.test(error.message);
  }
  return false;
}

export function isUnauthorizedError(error: unknown): boolean {
  if (isApiError(error)) {
    return error.status === 401;
  }
  if (error instanceof Error) {
    return /Request failed \(401\)/iu.test(error.message);
  }
  return false;
}

export function isForbiddenError(error: unknown): boolean {
  if (isApiError(error)) {
    return error.status === 403;
  }
  if (error instanceof Error) {
    return /Request failed \(403\)/iu.test(error.message);
  }
  return false;
}

export function getErrorMessage(error: unknown): string {
  if (isApiError(error)) {
    return error.detail ?? error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return 'Something went wrong.';
}
