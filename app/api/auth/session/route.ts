import { NextRequest, NextResponse } from 'next/server';

import { parseUserFromAccessToken } from '@/features/auth/api/auth-client';
import { AUTH_SESSION_COOKIE_NAMES } from '@/features/auth/api/token-storage';

export const dynamic = 'force-dynamic';

const DEFAULT_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

interface SessionCookieRequestBody {
  token?: unknown;
  sanghBranch?: unknown;
  tenantId?: unknown;
  branchId?: unknown;
}

function isSecureRequest(request: NextRequest): boolean {
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (forwardedProto) {
    return forwardedProto === 'https';
  }
  return request.nextUrl.protocol === 'https:';
}

function sanitizeCookieValue(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[\r\n]+/gu, ' ').trim();
  return cleaned || null;
}

function computeTokenMaxAgeSeconds(token: string): number {
  try {
    const payload = token.split('.')[1];
    if (!payload) return DEFAULT_COOKIE_MAX_AGE_SECONDS;
    const base64 = payload.replace(/-/gu, '+').replace(/_/gu, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const decoded = JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as { exp?: unknown };
    if (typeof decoded.exp === 'number' && Number.isFinite(decoded.exp)) {
      const remaining = Math.floor(decoded.exp - Date.now() / 1000);
      if (remaining > 0) return remaining;
    }
  } catch {
    // Fall back to default cookie maxAge.
  }
  return DEFAULT_COOKIE_MAX_AGE_SECONDS;
}

function buildCookieOptions(secure: boolean, maxAge: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure,
    maxAge,
  };
}

function applyOptionalCookie(
  response: NextResponse,
  name: string,
  value: string | null,
  secure: boolean,
  maxAge: number,
): void {
  if (value) {
    response.cookies.set(name, value, buildCookieOptions(secure, maxAge));
  } else {
    response.cookies.set(name, '', buildCookieOptions(secure, 0));
  }
}

export async function GET(request: NextRequest) {
  const token = request.cookies.get(AUTH_SESSION_COOKIE_NAMES.accessToken)?.value ?? null;
  const user = parseUserFromAccessToken(token);
  return NextResponse.json(
    {
      authenticated: Boolean(user),
    },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    },
  );
}

export async function POST(request: NextRequest) {
  let body: SessionCookieRequestBody | null = null;
  try {
    body = (await request.json()) as SessionCookieRequestBody;
  } catch {
    return NextResponse.json({ message: 'Invalid JSON payload.' }, { status: 400 });
  }

  const secure = isSecureRequest(request);
  const incomingToken = sanitizeCookieValue(body?.token);
  const existingToken = request.cookies.get(AUTH_SESSION_COOKIE_NAMES.accessToken)?.value ?? null;

  if (incomingToken) {
    const parsedUser = parseUserFromAccessToken(incomingToken);
    if (!parsedUser) {
      return NextResponse.json({ message: 'Invalid or expired access token.' }, { status: 400 });
    }

    const maxAge = computeTokenMaxAgeSeconds(incomingToken);
    const response = NextResponse.json(
      { ok: true },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      },
    );

    response.cookies.set(
      AUTH_SESSION_COOKIE_NAMES.accessToken,
      incomingToken,
      buildCookieOptions(secure, maxAge),
    );

    const sanghBranch = 'sanghBranch' in (body ?? {})
      ? sanitizeCookieValue(body?.sanghBranch)
      : (parsedUser.sanghBranch ?? null);
    const tenantId = 'tenantId' in (body ?? {})
      ? sanitizeCookieValue(body?.tenantId)
      : (parsedUser.tenantId ?? null);
    const branchId = 'branchId' in (body ?? {})
      ? sanitizeCookieValue(body?.branchId)
      : (parsedUser.branchId ?? null);

    applyOptionalCookie(response, AUTH_SESSION_COOKIE_NAMES.sanghBranch, sanghBranch, secure, maxAge);
    applyOptionalCookie(response, AUTH_SESSION_COOKIE_NAMES.tenantId, tenantId, secure, maxAge);
    applyOptionalCookie(response, AUTH_SESSION_COOKIE_NAMES.branchId, branchId, secure, maxAge);

    return response;
  }

  if (!existingToken || !parseUserFromAccessToken(existingToken)) {
    return NextResponse.json(
      { ok: false, message: 'No active session cookie to update.' },
      {
        status: 401,
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      },
    );
  }

  const maxAge = computeTokenMaxAgeSeconds(existingToken);
  const response = NextResponse.json(
    { ok: true },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    },
  );

  if (body && 'sanghBranch' in body) {
    applyOptionalCookie(
      response,
      AUTH_SESSION_COOKIE_NAMES.sanghBranch,
      sanitizeCookieValue(body.sanghBranch),
      secure,
      maxAge,
    );
  }
  if (body && 'tenantId' in body) {
    applyOptionalCookie(
      response,
      AUTH_SESSION_COOKIE_NAMES.tenantId,
      sanitizeCookieValue(body.tenantId),
      secure,
      maxAge,
    );
  }
  if (body && 'branchId' in body) {
    applyOptionalCookie(
      response,
      AUTH_SESSION_COOKIE_NAMES.branchId,
      sanitizeCookieValue(body.branchId),
      secure,
      maxAge,
    );
  }

  return response;
}

export async function DELETE(request: NextRequest) {
  const secure = isSecureRequest(request);
  const response = NextResponse.json(
    { ok: true },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    },
  );

  for (const name of Object.values(AUTH_SESSION_COOKIE_NAMES)) {
    response.cookies.set(name, '', buildCookieOptions(secure, 0));
  }

  return response;
}
