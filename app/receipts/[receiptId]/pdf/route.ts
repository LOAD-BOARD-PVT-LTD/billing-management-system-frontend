import { readFile } from 'node:fs/promises';
import https from 'node:https';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { endpoints } from '@/lib/api/endpoints';
import { parseStreamedPayload } from '@/lib/api/stream-resource';
import { parseBillResource } from '@/features/receipts/api/bill-resource.api';
import { buildReceiptPdfFilename, createReceiptPdfBytes } from '@/features/receipts/services/receipt-pdf-generator';
import { buildGroupedSettingsDocumentFromResolved } from '@/features/settings/api/grouped-settings.api';
import {
  extractBrandingEntities,
  extractResolvedLogoUrl,
  resolveBillBranding,
} from '@/shared/document-generation/utils/resolve-bill-branding';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ receiptId: string }>;
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Accept',
} as const;

let cachedServiceToken: { token: string; expiresAt: number } | null = null;

function buildBackendUrl(endpointPath: string): URL {
  const target = process.env.INTERNAL_API_TARGET?.trim() || process.env.API_PROXY_TARGET?.trim();
  if (!target) {
    throw new Error('API_PROXY_TARGET is not configured.');
  }
  const url = new URL(target);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('API_PROXY_TARGET must use HTTP or HTTPS.');
  }
  const cleanEndpoint = endpointPath.replace(/^\/+/u, '');
  url.pathname = `${url.pathname.replace(/\/+$/u, '')}/${cleanEndpoint}`;
  url.search = '';
  return url;
}

const allowSelfSignedCertificates = (
  process.env.NODE_ENV === 'development'
  && process.env.API_PROXY_ALLOW_SELF_SIGNED === 'true'
);

async function backendRequest(
  url: URL,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<{ status: number; text: string }> {
  const method = init.method ?? 'GET';
  const headers = init.headers ?? {};

  if (!allowSelfSignedCertificates) {
    const response = await fetch(url.toString(), {
      method,
      headers,
      body: init.body,
      cache: 'no-store',
    });
    return { status: response.status, text: await response.text() };
  }

  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method,
      headers,
      rejectUnauthorized: false,
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer | string) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      res.on('end', () => {
        resolve({
          status: res.statusCode ?? 502,
          text: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });
    req.on('error', reject);
    if (init.body) req.write(init.body);
    req.end();
  });
}

async function getServiceAuthHeader(forceRefresh = false): Promise<string | null> {
  const staticToken = process.env.RECEIPT_PDF_API_TOKEN?.trim();
  if (staticToken) {
    return staticToken.startsWith('Bearer ') ? staticToken : `Bearer ${staticToken}`;
  }

  const email = process.env.RECEIPT_PDF_API_EMAIL?.trim();
  const password = process.env.RECEIPT_PDF_API_PASSWORD;
  if (!email || !password) {
    return null;
  }

  const now = Date.now();
  if (!forceRefresh && cachedServiceToken && cachedServiceToken.expiresAt > now + 30_000) {
    return `Bearer ${cachedServiceToken.token}`;
  }

  const loginUrl = buildBackendUrl(endpoints.auth.login);
  const response = await backendRequest(loginUrl, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });

  if (response.status < 200 || response.status >= 300) {
    cachedServiceToken = null;
    return null;
  }

  try {
    const parsed = JSON.parse(response.text) as { token?: string; access_token?: string };
    const token = (parsed.token ?? parsed.access_token ?? '').trim();
    if (!token) return null;
    cachedServiceToken = {
      token,
      expiresAt: now + 15 * 60 * 1000,
    };
    return `Bearer ${token}`;
  } catch {
    return null;
  }
}

async function fetchBackendJson(
  endpointPath: string,
  callerAuthHeader: string | null,
  forwardedHeaders: Record<string, string> = {},
): Promise<{ status: number; data: unknown }> {
  const url = buildBackendUrl(endpointPath);
  const authHeader = callerAuthHeader ?? await getServiceAuthHeader(false);
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...forwardedHeaders,
  };
  if (authHeader) headers.Authorization = authHeader;

  let response = await backendRequest(url, { method: 'GET', headers });

  if (response.status === 401 && !callerAuthHeader && process.env.RECEIPT_PDF_API_EMAIL && process.env.RECEIPT_PDF_API_PASSWORD) {
    const refreshed = await getServiceAuthHeader(true);
    if (refreshed) {
      response = await backendRequest(url, {
        method: 'GET',
        headers: { ...forwardedHeaders, Accept: 'application/json', Authorization: refreshed },
      });
    }
  }

  let data: unknown = null;
  if (response.text && response.status >= 200 && response.status < 300) {
    try {
      data = parseStreamedPayload(response.text);
    } catch {
      data = null;
    }
  }
  return { status: response.status, data };
}

async function loadServerAsset(requestUrl: string, assetPath: string, name: string): Promise<Uint8Array> {
  try {
    const response = await fetch(new URL(assetPath, requestUrl));
    if (response.ok) {
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length > 0) return bytes;
    }
  } catch {
    // Fall back to local filesystem in Node.js environments.
  }

  const relativePath = assetPath.replace(/^\/+/u, '');
  const fullPath = path.join(process.cwd(), 'public', relativePath);
  const buffer = await readFile(fullPath);
  if (!buffer.length) {
    throw new Error(`${name} is empty.`);
  }
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

function parsePositiveInt(value: string | null, fallback: number, min: number, max: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: NextRequest, context: RouteContext): Promise<Response> {
  const { receiptId } = await context.params;
  const cleanId = receiptId?.trim();
  if (!cleanId) {
    return NextResponse.json(
      { message: 'Receipt ID is required.' },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  const searchParams = request.nextUrl.searchParams;
  const copies = parsePositiveInt(searchParams.get('copies'), 1, 1, 5);
  const copyStart = parsePositiveInt(searchParams.get('copyStart'), 1, 1, 999);
  const download = searchParams.get('download') === '1' || searchParams.get('download') === 'true';
  const showCopyLabelParam = searchParams.get('showCopyLabel');
  const showCopyLabel = showCopyLabelParam === null
    ? !download
    : showCopyLabelParam !== '0' && showCopyLabelParam !== 'false';
  const rawPageSize = searchParams.get('pageSize')?.trim().toUpperCase();
  const requestedPageSize = rawPageSize === 'A4' || rawPageSize === 'A5' ? rawPageSize : undefined;

  const callerAuthHeader = request.headers.get('authorization');
  const forwardedHeaders: Record<string, string> = {};
  for (const name of ['x-sangh-branch', 'x-tenant-id', 'x-branch-id'] as const) {
    const value = request.headers.get(name)?.trim();
    if (value) forwardedHeaders[name] = value;
  }

  try {
    const billResponse = await fetchBackendJson(
      endpoints.resources.bill.read(cleanId),
      callerAuthHeader,
      forwardedHeaders,
    );

    if (billResponse.status === 404) {
      return NextResponse.json(
        { message: `Receipt ${cleanId} was not found.` },
        { status: 404, headers: CORS_HEADERS },
      );
    }

    if (billResponse.status === 401 || billResponse.status === 403) {
      return NextResponse.json(
        {
          message: 'Unauthorized to access this receipt PDF.',
        },
        { status: billResponse.status, headers: CORS_HEADERS },
      );
    }

    if (billResponse.status < 200 || billResponse.status >= 300) {
      return NextResponse.json(
        { message: `Could not load receipt ${cleanId} from backend (${billResponse.status}).` },
        { status: 502, headers: CORS_HEADERS },
      );
    }

    if (!billResponse.data) {
      return NextResponse.json(
        { message: `Receipt ${cleanId} was not found.` },
        { status: 404, headers: CORS_HEADERS },
      );
    }

    let receipt: ReturnType<typeof parseBillResource>;
    try {
      receipt = parseBillResource(billResponse.data);
    } catch (parseError) {
      const parseMessage = parseError instanceof Error ? parseError.message : `Receipt ${cleanId} payload is invalid.`;
      return NextResponse.json(
        { message: parseMessage },
        { status: 422, headers: CORS_HEADERS },
      );
    }

    let branding = {};
    try {
      const entityId = receipt.bill.content.items.find((item) => item.billingEntityId)?.billingEntityId;
      const mergedEntities: ReturnType<typeof extractBrandingEntities> = [];
      const seenEntityIds = new Set<string>();
      const pushEntities = (items: ReturnType<typeof extractBrandingEntities>) => {
        for (const item of items) {
          if (seenEntityIds.has(item.id)) continue;
          seenEntityIds.add(item.id);
          mergedEntities.push(item);
        }
      };

      if (entityId) {
        const singleEntityResponse = await fetchBackendJson(
          endpoints.resources.billingEntity.read(entityId),
          callerAuthHeader,
          forwardedHeaders,
        );
        if (singleEntityResponse.status >= 200 && singleEntityResponse.status < 300) {
          pushEntities(extractBrandingEntities(singleEntityResponse.data));
        }
      }

      const needsFullListFallback = (
        mergedEntities.length === 0
        || !mergedEntities.some((item) => item.logoUrl || item.isDefault)
      );
      if (needsFullListFallback) {
        const listResponse = await fetchBackendJson(
          endpoints.resources.billingEntity.list(),
          callerAuthHeader,
          forwardedHeaders,
        );
        if (listResponse.status >= 200 && listResponse.status < 300) {
          pushEntities(extractBrandingEntities(listResponse.data));
        }
      }

      let receiptTemplate;
      let settingsLogoUrl: string | undefined;
      try {
        const resolvedSettingsResponse = await fetchBackendJson(
          endpoints.settings.resolved,
          callerAuthHeader,
          forwardedHeaders,
        );
        if (resolvedSettingsResponse.status >= 200 && resolvedSettingsResponse.status < 300 && resolvedSettingsResponse.data && typeof resolvedSettingsResponse.data === 'object') {
          const rawResolved = resolvedSettingsResponse.data as Record<string, unknown>;
          const nestedResolved = (
            rawResolved.data && typeof rawResolved.data === 'object' && !Array.isArray(rawResolved.data)
              ? rawResolved.data as Record<string, unknown>
              : rawResolved.Data && typeof rawResolved.Data === 'object' && !Array.isArray(rawResolved.Data)
                ? rawResolved.Data as Record<string, unknown>
                : rawResolved
          );
          receiptTemplate = (
            buildGroupedSettingsDocumentFromResolved(nestedResolved)?.settings.receiptTemplate
            ?? buildGroupedSettingsDocumentFromResolved(rawResolved)?.settings.receiptTemplate
          );
          settingsLogoUrl = (
            extractResolvedLogoUrl(nestedResolved)
            ?? extractResolvedLogoUrl(rawResolved)
          );
        }
      } catch {
        // Fall back to default receipt template if settings/resolved is unavailable.
      }

      branding = resolveBillBranding(
        receipt.bill,
        mergedEntities,
        settingsLogoUrl ? { logoUrl: settingsLogoUrl } : undefined,
        receiptTemplate,
        settingsLogoUrl,
      );
    } catch {
      // Fall back to default organization branding if BillingEntityResource is unavailable.
    }

    const effectiveBranding = requestedPageSize
      ? { ...(branding ?? {}), pageSize: requestedPageSize }
      : branding;
    const pdfBytes = await createReceiptPdfBytes(receipt.bill, copies, {
      voided: receipt.status === 'CANCELLED',
      branding: effectiveBranding,
      showCopyLabel,
      copyNumberStart: copyStart,
      loadAsset: (assetPath, name) => loadServerAsset(request.url, assetPath, name),
    });

    const safeFilename = buildReceiptPdfFilename(receipt.receiptNumber);
    const disposition = download ? 'attachment' : 'inline';
    const responseBody = new Uint8Array(pdfBytes.length);
    responseBody.set(pdfBytes);

    return new Response(responseBody, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${disposition}; filename="${safeFilename}"`,
        'Cache-Control': 'no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not generate receipt PDF.';
    return NextResponse.json(
      { message },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
