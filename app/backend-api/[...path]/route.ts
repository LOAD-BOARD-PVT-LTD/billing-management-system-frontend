import http from 'node:http';
import https from 'node:https';
import type { IncomingMessage } from 'node:http';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ path: string[] }>;
};

const allowSelfSignedCertificates = (
  process.env.NODE_ENV === 'development'
  && process.env.API_PROXY_ALLOW_SELF_SIGNED === 'true'
);

const sharedProxyAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 50,
  maxFreeSockets: 10,
  timeout: 30_000,
  rejectUnauthorized: !allowSelfSignedCertificates,
});

const sharedHttpProxyAgent = new http.Agent({
  keepAlive: true,
  maxSockets: 50,
  maxFreeSockets: 10,
  timeout: 30_000,
});

const RETRYABLE_PROXY_ERROR_CODES = new Set([
  'ECONNRESET',
  'EPIPE',
  'ECONNABORTED',
  'ETIMEDOUT',
  'UND_ERR_SOCKET',
]);

function isIdempotentMethod(method: string): boolean {
  const normalized = method.toUpperCase();
  return normalized === 'GET' || normalized === 'HEAD';
}

function isLocalHttpAllowed(url: URL): boolean {
  const isLocalHost = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  return url.protocol === 'http:' && (process.env.NODE_ENV === 'development' || isLocalHost);
}

function backendUrl(path: string[], search: string): URL {
  const target = process.env.API_PROXY_TARGET;
  if (!target) throw new Error('API_PROXY_TARGET is not configured.');

  const url = new URL(target);
  if (url.protocol !== 'https:' && !isLocalHttpAllowed(url)) {
    throw new Error('API_PROXY_TARGET must use HTTPS (or local HTTP in development).');
  }

  const safePath = path.map((segment) => encodeURIComponent(segment)).join('/');
  if (path[0] === 'integrations') {
    url.pathname = `/api/${safePath}`;
  } else {
    url.pathname = `${url.pathname.replace(/\/+$/u, '')}/${safePath}`;
  }
  url.search = search;
  return url;
}

function isStreamingPath(pathSegments: string[]): boolean {
  const joinedPath = pathSegments.join('/').toLowerCase();
  return (
    joinedPath.startsWith('streams/')
    || joinedPath.startsWith('tqms/stream_sync')
    || joinedPath.startsWith('tqms/sync')
    || joinedPath.startsWith('integrations/lodbod/v1/payments/vehicle-receipts')
  );
}

function isStreamingResponse(response: IncomingMessage, pathSegments: string[]): boolean {
  const contentType = String(response.headers['content-type'] ?? '').toLowerCase();
  if (
    contentType.includes('text/event-stream')
    || contentType.includes('application/x-ndjson')
    || contentType.includes('application/ndjson')
  ) {
    return true;
  }
  return isStreamingPath(pathSegments);
}

function responseHeaders(response: IncomingMessage, pathSegments: string[]): Headers {
  const headers = new Headers();
  const streaming = isStreamingResponse(response, pathSegments);
  const status = response.statusCode ?? 200;
  for (const name of ['content-type', 'content-disposition', 'cache-control', 'etag', 'last-modified', 'vary'] as const) {
    const value = response.headers[name];
    if (value) {
      headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    }
  }
  if (!streaming && status !== 204 && status !== 304) {
    for (const name of ['content-encoding', 'content-length'] as const) {
      const value = response.headers[name];
      if (value) {
        headers.set(name, Array.isArray(value) ? value.join(', ') : value);
      }
    }
  }
  if (streaming) {
    headers.set('x-accel-buffering', 'no');
    headers.set('cache-control', 'no-store, no-cache, must-revalidate');
    headers.set('pragma', 'no-cache');
  } else if (pathSegments[0] !== 'public') {
    headers.set('cache-control', 'no-store, no-cache, must-revalidate');
    headers.set('pragma', 'no-cache');
  }
  return headers;
}

const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'accept-encoding',
  'authorization',
  'content-type',
  'if-none-match',
  'if-modified-since',
  'x-file-name',
  'x-sangh-branch',
  'x-tenant-id',
  'x-branch-id',
] as const;

async function proxyRequest(request: NextRequest, context: RouteContext): Promise<Response> {
  let url: URL;
  let pathSegments: string[];
  try {
    const resolved = await context.params;
    pathSegments = resolved.path;
    url = backendUrl(pathSegments, request.nextUrl.search);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid API proxy configuration.';
    return NextResponse.json({ message }, { status: 500 });
  }

  const body = request.method === 'GET' || request.method === 'HEAD'
    ? undefined
    : Buffer.from(await request.arrayBuffer());
  const headers: https.RequestOptions['headers'] = {};
  const streamingPath = isStreamingPath(pathSegments);
  for (const name of FORWARDED_REQUEST_HEADERS) {
    if (name === 'accept-encoding' && streamingPath) continue;
    const value = request.headers.get(name);
    if (value) headers[name] = value;
  }
  if (streamingPath) {
    headers['accept-encoding'] = 'identity';
  }
  if (body !== undefined) {
    headers['content-length'] = String(body.byteLength);
  }

  const requester = url.protocol === 'https:' ? https.request : http.request;

  const executeAttempt = (attempt: number): Promise<Response> => new Promise<Response>((resolve) => {
    let settled = false;
    const agent = attempt === 0
      ? (url.protocol === 'https:' ? sharedProxyAgent : sharedHttpProxyAgent)
      : false;
    const upstream = requester(url, {
      method: request.method,
      headers,
      agent,
    }, (response) => {
      const status = response.statusCode ?? 502;
      const headersOut = responseHeaders(response, pathSegments);

      if (request.method === 'HEAD' || status === 204 || status === 304) {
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
            upstream.destroy();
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
          upstream.destroy();
          response.destroy();
        },
      });

      settled = true;
      resolve(new Response(stream, { status, headers: headersOut }));
    });

    upstream.on('error', (error: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      if (
        attempt === 0
        && isIdempotentMethod(request.method)
        && !request.signal.aborted
        && error.code
        && RETRYABLE_PROXY_ERROR_CODES.has(error.code)
      ) {
        resolve(executeAttempt(1));
        return;
      }
      const code = error.code ?? 'BACKEND_CONNECTION_FAILED';
      const message = code === 'ECONNREFUSED'
        ? 'The backend refused the connection. Confirm the API service is running and listening on the configured port.'
        : code === 'ETIMEDOUT'
          ? 'The backend connection timed out. Check network routing and firewall rules.'
          : code.includes('CERT') || code.includes('TLS')
            ? 'The backend TLS certificate could not be verified.'
            : 'Could not connect to the backend API. Check its URL and network availability.';
      resolve(NextResponse.json(
        {
          message,
          code,
        },
        { status: 502 },
      ));
    });

    if (body) upstream.write(body);
    upstream.end();
  });

  return executeAttempt(0);
}

export const GET = proxyRequest;
export const HEAD = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;
