import http from 'node:http';
import https from 'node:https';
import type { IncomingMessage } from 'node:http';
import { NextRequest, NextResponse } from 'next/server';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Accept, Range',
} as const;

const allowSelfSignedCertificates = (
  process.env.NODE_ENV === 'development'
  && process.env.API_PROXY_ALLOW_SELF_SIGNED === 'true'
);

const sharedHttpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 50,
  maxFreeSockets: 10,
  timeout: 60_000,
  rejectUnauthorized: !allowSelfSignedCertificates,
});

export function validatePublicFilename(rawFilename: string): string | null {
  let decoded = rawFilename;
  try {
    decoded = decodeURIComponent(rawFilename);
  } catch {
    return null;
  }

  const trimmed = decoded.trim();
  if (!trimmed) return null;
  if (trimmed.includes('\0')) return null;
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) {
    return null;
  }
  return trimmed;
}

export function buildBackendPublicFileUrl(
  prefix: 'files' | 'uploads',
  filename: string,
): URL {
  const safeFilename = validatePublicFilename(filename);
  if (!safeFilename) {
    throw new Error('Invalid file name.');
  }

  const target = process.env.API_PROXY_TARGET?.trim();
  if (!target) {
    throw new Error('API_PROXY_TARGET is not configured.');
  }

  const parsedTarget = new URL(target);
  if (parsedTarget.protocol !== 'https:' && parsedTarget.protocol !== 'http:') {
    throw new Error('API_PROXY_TARGET must use HTTP or HTTPS.');
  }

  return new URL(`/${prefix}/${encodeURIComponent(safeFilename)}`, parsedTarget.origin);
}

const SCRIPTABLE_MIME_TYPES = new Set([
  'text/html',
  'application/xhtml+xml',
  'image/svg+xml',
  'application/javascript',
  'text/javascript',
  'application/xml',
  'text/xml',
]);

export function buildPublicResponseHeaders(upstreamHeaders: IncomingMessage['headers']): Headers {
  const headers = new Headers(CORS_HEADERS);
  const contentType = upstreamHeaders['content-type'];
  const contentDisposition = upstreamHeaders['content-disposition'];
  const cacheControl = upstreamHeaders['cache-control'];
  const contentLength = upstreamHeaders['content-length'];
  const etag = upstreamHeaders.etag;
  const lastModified = upstreamHeaders['last-modified'];

  headers.set('x-content-type-options', 'nosniff');

  const baseMime = typeof contentType === 'string'
    ? contentType.split(';')[0]?.trim().toLowerCase() ?? ''
    : '';
  const isScriptable = SCRIPTABLE_MIME_TYPES.has(baseMime);

  if (typeof contentType === 'string' && contentType) {
    headers.set('content-type', contentType);
  }
  headers.set(
    'content-disposition',
    isScriptable
      ? 'attachment'
      : (typeof contentDisposition === 'string' && contentDisposition ? contentDisposition : 'inline'),
  );
  headers.set(
    'content-security-policy',
    isScriptable
      ? "sandbox; default-src 'none'"
      : "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; object-src 'self'; frame-ancestors 'self'",
  );
  if (typeof cacheControl === 'string' && cacheControl) {
    headers.set('cache-control', cacheControl);
  }
  if (typeof contentLength === 'string' && contentLength) {
    headers.set('content-length', contentLength);
  }
  if (typeof etag === 'string' && etag) {
    headers.set('etag', etag);
  }
  if (typeof lastModified === 'string' && lastModified) {
    headers.set('last-modified', lastModified);
  }

  return headers;
}

export function handlePublicFileOptions(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function proxyPublicFileRequest(
  request: NextRequest,
  rawFilename: string,
  prefix: 'files' | 'uploads',
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return handlePublicFileOptions();
  }

  const safeFilename = validatePublicFilename(rawFilename);
  if (!safeFilename) {
    return NextResponse.json({ message: 'Invalid file name.' }, { status: 400, headers: CORS_HEADERS });
  }

  let url: URL;
  try {
    url = buildBackendPublicFileUrl(prefix, safeFilename);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid file proxy configuration.';
    return NextResponse.json({ message }, { status: 500, headers: CORS_HEADERS });
  }

  const acceptHeader = request.headers.get('accept');
  const upstreamHeaders: Record<string, string> = acceptHeader ? { accept: acceptHeader } : {};
  const method = request.method === 'HEAD' ? 'HEAD' : 'GET';

  return new Promise<Response>((resolve) => {
    const requester = url.protocol === 'https:' ? https.request : http.request;
    const req = requester(
      url,
      {
        method,
        headers: upstreamHeaders,
        ...(url.protocol === 'https:' ? { agent: sharedHttpsAgent } : {}),
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer | string) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        response.on('end', () => {
          const body = method === 'HEAD' ? null : Buffer.concat(chunks);
          resolve(new Response(body, {
            status: response.statusCode ?? 502,
            headers: buildPublicResponseHeaders(response.headers),
          }));
        });
      },
    );

    req.on('error', (error: NodeJS.ErrnoException) => {
      resolve(NextResponse.json(
        {
          message: 'Could not retrieve file from backend storage.',
          code: error.code ?? 'BACKEND_CONNECTION_FAILED',
        },
        { status: 502, headers: CORS_HEADERS },
      ));
    });

    req.end();
  });
}
