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
  maxSockets: 256,
  maxFreeSockets: 64,
  timeout: 60_000,
  rejectUnauthorized: !allowSelfSignedCertificates,
});

const sharedHttpProxyAgent = new http.Agent({
  keepAlive: true,
  maxSockets: 256,
  maxFreeSockets: 64,
  timeout: 60_000,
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

  const target = process.env.INTERNAL_API_TARGET?.trim() || process.env.API_PROXY_TARGET?.trim();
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

function isCloudflareWorkersRuntime(): boolean {
  return (
    (typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers')
    || Boolean((globalThis as Record<PropertyKey, unknown>)[Symbol.for('__cloudflare-context__')])
  );
}

function buildPublicResponseHeadersFromFetch(upstreamHeaders: Headers): Headers {
  const mapped: IncomingMessage['headers'] = {};
  for (const key of [
    'content-type',
    'content-disposition',
    'cache-control',
    'content-length',
    'etag',
    'last-modified',
  ] as const) {
    const value = upstreamHeaders.get(key);
    if (value) mapped[key] = value;
  }
  return buildPublicResponseHeaders(mapped);
}

async function proxyPublicFileViaFetch(
  request: NextRequest,
  url: URL,
  method: 'GET' | 'HEAD',
  upstreamHeaders: Record<string, string>,
): Promise<Response> {
  try {
    const upstream = await fetch(url.toString(), {
      method,
      headers: upstreamHeaders,
      signal: request.signal,
      redirect: 'manual',
    });
    const headersOut = buildPublicResponseHeadersFromFetch(upstream.headers);
    if (method === 'HEAD' || upstream.status === 204 || upstream.status === 304) {
      return new Response(null, { status: upstream.status, headers: headersOut });
    }
    return new Response(upstream.body, { status: upstream.status, headers: headersOut });
  } catch (error) {
    const errObj = error as { code?: string };
    return NextResponse.json(
      {
        message: 'Could not retrieve file from backend storage.',
        code: errObj?.code ?? 'BACKEND_CONNECTION_FAILED',
      },
      { status: 502, headers: CORS_HEADERS },
    );
  }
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

  if (isCloudflareWorkersRuntime()) {
    return proxyPublicFileViaFetch(request, url, method, upstreamHeaders);
  }

  return new Promise<Response>((resolve) => {
    let settled = false;
    const requester = url.protocol === 'https:' ? https.request : http.request;
    const req = requester(
      url,
      {
        method,
        headers: upstreamHeaders,
        agent: url.protocol === 'https:' ? sharedHttpsAgent : sharedHttpProxyAgent,
      },
      (response) => {
        const status = response.statusCode ?? 502;
        const headersOut = buildPublicResponseHeaders(response.headers);

        if (method === 'HEAD' || status === 204 || status === 304) {
          response.resume();
          settled = true;
          resolve(new Response(null, { status, headers: headersOut }));
          return;
        }

        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            let closed = false;
            const finish = () => {
              if (closed) return;
              closed = true;
              try {
                controller.close();
              } catch {
                // Stream already closed.
              }
            };
            const fail = (err: unknown) => {
              if (closed) return;
              closed = true;
              try {
                controller.error(err);
              } catch {
                // Stream already errored.
              }
            };
            const onAbort = () => {
              req.destroy();
              response.destroy();
              finish();
            };

            if (request.signal.aborted) {
              onAbort();
              return;
            }
            request.signal.addEventListener('abort', onAbort, { once: true });

            response.on('data', (chunk: Buffer | string) => {
              if (closed) return;
              const bytes = Buffer.isBuffer(chunk) ? new Uint8Array(chunk) : new TextEncoder().encode(chunk);
              controller.enqueue(bytes);
            });
            response.on('end', () => {
              request.signal.removeEventListener('abort', onAbort);
              finish();
            });
            response.on('close', () => {
              request.signal.removeEventListener('abort', onAbort);
              finish();
            });
            response.on('error', (err) => {
              request.signal.removeEventListener('abort', onAbort);
              fail(err);
            });
          },
          cancel() {
            req.destroy();
            response.destroy();
          },
        });

        settled = true;
        resolve(new Response(stream, { status, headers: headersOut }));
      },
    );

    req.on('error', (error: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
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
