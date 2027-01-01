import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  LOGIN_TENANT_BRANDING_STORAGE_KEY,
  fetchLoginTenantBranding,
  normalizeLoginTenantBrandingResponse,
  readCachedLoginTenantBranding,
  removeCachedLoginTenantBranding,
  writeCachedLoginTenantBranding,
} from '@/features/auth/api/login-tenant-branding';
import { LoginFooter } from '@/features/auth/components/LoginFooter';
import { LoginHeader } from '@/features/auth/components/LoginHeader';
import { getNepaliDateParts } from '@/utils/nepali-calender-dates/nepali-fiscal-year';
import { toNepaliDigits } from '@/utils/numbers';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

function readHeaderValue(headers: HeadersInit | undefined, name: string): string {
  if (!headers) return '';
  if (headers instanceof Headers) return headers.get(name) ?? '';
  if (Array.isArray(headers)) {
    const found = headers.find(([key]) => key.toLowerCase() === name.toLowerCase());
    return found?.[1] ?? '';
  }
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return typeof entry?.[1] === 'string' ? entry[1] : '';
}

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

function withMockWindowStorage<T>(run: () => T): T {
  const hadWindow = 'window' in globalThis;
  const previousWindow = (globalThis as Record<string, unknown>).window;
  const localStorage = createMemoryStorage();
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage },
    configurable: true,
    writable: true,
  });
  try {
    return run();
  } finally {
    if (hadWindow) {
      Object.defineProperty(globalThis, 'window', {
        value: previousWindow,
        configurable: true,
        writable: true,
      });
    } else {
      delete (globalThis as Record<string, unknown>).window;
    }
  }
}

async function withMockWindowAndFetch<T>(
  handler: typeof fetch,
  run: () => Promise<T>,
): Promise<T> {
  const hadWindow = 'window' in globalThis;
  const previousWindow = (globalThis as Record<string, unknown>).window;
  const previousFetch = globalThis.fetch;
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: createMemoryStorage() },
    configurable: true,
    writable: true,
  });
  globalThis.fetch = handler;
  try {
    return await run();
  } finally {
    globalThis.fetch = previousFetch;
    if (hadWindow) {
      Object.defineProperty(globalThis, 'window', {
        value: previousWindow,
        configurable: true,
        writable: true,
      });
    } else {
      delete (globalThis as Record<string, unknown>).window;
    }
  }
}

describe('Email-driven login tenant branding', () => {
  it('renders LoginHeader and LoginFooter blank without default Narayani name or logo initially', () => {
    const headerHtml = renderToStaticMarkup(createElement(LoginHeader));
    assert.ok(headerHtml.includes('h-[112px]'), 'LoginHeader must reserve constant fixed-height branding slot');
    assert.ok(headerHtml.includes('Sign in to continue to your account'));
    assert.equal(headerHtml.includes('नारायणी यातायात व्यवसायी संघ'), false);
    assert.equal(headerHtml.includes('सदस्यता बिलिङ प्रणाली'), false);
    assert.equal(headerHtml.includes('<img'), false);

    const footerHtml = renderToStaticMarkup(createElement(LoginFooter));
    assert.equal(footerHtml, '');
  });

  it('renders logo at top, full tenant name without truncation, then सदस्यता बिलिङ प्रणाली inside fixed-height slot', () => {
    const branding = {
      name: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
      nameEnglish: 'Lumbini Truck Transport Entrepreneurs Association',
      sanghBranch: 'Lumbini Truck Yatayat Byawasayi Sangh',
      logoUrl: '/files/lumbini.png',
      source: 'api' as const,
    };

    const headerHtml = renderToStaticMarkup(
      createElement(LoginHeader, { tenantBranding: branding, isResolvingTenant: false }),
    );
    assert.ok(headerHtml.includes('h-[112px]'), 'Resolved LoginHeader must keep constant fixed-height branding slot');
    const logoIdx = headerHtml.indexOf('src="/files/lumbini.png"');
    const nameIdx = headerHtml.indexOf('लुम्बिनी ट्रक यातायात व्यवसायी संघ');
    const subtitleIdx = headerHtml.indexOf('सदस्यता बिलिङ प्रणाली');
    assert.ok(logoIdx >= 0 && nameIdx > logoIdx && subtitleIdx > nameIdx, 'Order must be logo -> full tenant name -> सदस्यता बिलिङ प्रणाली');
    assert.equal(/<h2[^>]*class="[^"]*truncate[^"]*"/u.test(headerHtml), false, 'Full tenant name heading must not truncate');
    assert.ok(headerHtml.includes('Sign in to continue to your account'));
    assert.equal(headerHtml.includes('नारायणी यातायात व्यवसायी संघ'), false);

    const currentYear = toNepaliDigits(getNepaliDateParts(new Date()).year);
    const footerHtml = renderToStaticMarkup(
      createElement(LoginFooter, { tenantBranding: branding }),
    );
    assert.ok(footerHtml.includes(`© ${currentYear} लुम्बिनी ट्रक यातायात व्यवसायी संघ`));
  });

  it('normalizes direct and wrapped branding payloads, rejects unsafe logos/generic names, and respects found: false', () => {
    const wrapped = normalizeLoginTenantBrandingResponse({
      found: true,
      data: {
        organizationName: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
        organizationNameEnglish: 'Lumbini Truck Transport',
        sanghBranch: 'Lumbini-sangh',
        logoUrl: '/files/lumbini-logo.png',
      },
    });
    assert.equal(wrapped.found, true);
    assert.equal(wrapped.branding?.name, 'लुम्बिनी ट्रक यातायात व्यवसायी संघ');
    assert.equal(wrapped.branding?.nameEnglish, 'Lumbini Truck Transport');
    assert.equal(wrapped.branding?.sanghBranch, 'Lumbini-sangh');
    assert.equal(wrapped.branding?.logoUrl, '/files/lumbini-logo.png');

    const unsafeLogo = normalizeLoginTenantBrandingResponse({
      Entity: 'Test Sangh',
      logoUrl: 'javascript:alert(1)',
    });
    assert.equal(unsafeLogo.found, true);
    assert.equal(unsafeLogo.branding?.name, 'Test Sangh');
    assert.equal(unsafeLogo.branding?.logoUrl, undefined);

    const generic = normalizeLoginTenantBrandingResponse({
      name: 'सदस्यता शुल्क व्यवस्थापन प्रणाली',
      sanghBranch: 'all',
    });
    assert.equal(generic.found, false);
    assert.equal(generic.branding, null);

    const notFound = normalizeLoginTenantBrandingResponse({
      found: false,
      name: 'Should Be Ignored',
    });
    assert.equal(notFound.found, false);
    assert.equal(notFound.branding, null);
  });

  it('isolates remembered-email branding cache per email, normalizes casing, and skips generic fallback names', () => {
    withMockWindowStorage(() => {
      writeCachedLoginTenantBranding('Admin@LumbiniSangh.com', {
        name: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
        nameEnglish: 'Lumbini Truck Transport',
        sanghBranch: 'Lumbini-sangh',
        logoUrl: '/files/lumbini.png',
      });
      writeCachedLoginTenantBranding('other@sangh.com', {
        name: 'सदस्यता शुल्क व्यवस्थापन प्रणाली',
      });

      const cached = readCachedLoginTenantBranding('  admin@lumbinisangh.com ');
      assert.equal(cached?.name, 'लुम्बिनी ट्रक यातायात व्यवसायी संघ');
      assert.equal(cached?.logoUrl, '/files/lumbini.png');
      assert.equal(cached?.source, 'cache');

      assert.equal(readCachedLoginTenantBranding('other@sangh.com'), null);
      assert.equal(readCachedLoginTenantBranding('someone-else@narayanisangh.com'), null);

      const raw = JSON.parse(
        window.localStorage.getItem(LOGIN_TENANT_BRANDING_STORAGE_KEY) ?? '{}',
      ) as Record<string, unknown>;
      assert.equal(Object.keys(raw).length, 1);

      removeCachedLoginTenantBranding('ADMIN@LUMBINISANGH.COM');
      assert.equal(readCachedLoginTenantBranding('admin@lumbinisangh.com'), null);
    });
  });

  it('calls /backend-api/auth/tenant-branding without auth/tenant headers, caches 200, clears on not_found, and preserves cache on 404', async () => {
    const seen: Array<{ url: string; auth: string; tenant: string }> = [];
    let mode: 'found' | 'not_found' | 'missing_endpoint' = 'found';

    await withMockWindowAndFetch(async (input, init) => {
      seen.push({
        url: String(input),
        auth: readHeaderValue(init?.headers, 'authorization'),
        tenant: readHeaderValue(init?.headers, 'x-tenant-id'),
      });
      if (mode === 'missing_endpoint') {
        return new Response('Not Found', { status: 404 });
      }
      if (mode === 'not_found') {
        return new Response(JSON.stringify({ found: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          found: true,
          nameNepali: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
          logoUrl: '/files/lumbini.png',
          sanghBranch: 'Lumbini-sangh',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }, async () => {
      const found = await fetchLoginTenantBranding('Admin@LumbiniSangh.com');
      assert.equal(found.status, 'found');
      if (found.status === 'found') {
        assert.equal(found.branding.source, 'api');
        assert.equal(found.branding.name, 'लुम्बिनी ट्रक यातायात व्यवसायी संघ');
      }
      assert.ok(seen[0]?.url.endsWith('/backend-api/auth/tenant-branding?email=admin%40lumbinisangh.com'));
      assert.equal(seen[0]?.auth, '');
      assert.equal(seen[0]?.tenant, '');
      assert.equal(readCachedLoginTenantBranding('admin@lumbinisangh.com')?.name, 'लुम्बिनी ट्रक यातायात व्यवसायी संघ');

      // Endpoint 404 must return unavailable while preserving cached branding
      mode = 'missing_endpoint';
      const unavailable = await fetchLoginTenantBranding('admin@lumbinisangh.com');
      assert.equal(unavailable.status, 'unavailable');
      assert.equal(readCachedLoginTenantBranding('admin@lumbinisangh.com')?.name, 'लुम्बिनी ट्रक यातायात व्यवसायी संघ');

      // Explicit { found: false } must clear stale cached branding
      mode = 'not_found';
      const notFound = await fetchLoginTenantBranding('admin@lumbinisangh.com');
      assert.equal(notFound.status, 'not_found');
      assert.equal(readCachedLoginTenantBranding('admin@lumbinisangh.com'), null);
    });
  });

  it('wires session cache sync and removes default useOrganization branding from login header/footer', () => {
    const syncSource = readWorkspaceFile('provider', 'tenant-organization-sync.tsx');
    assert.ok(syncSource.includes('writeCachedLoginTenantBranding'));

    const headerSource = readWorkspaceFile('features', 'auth', 'components', 'LoginHeader.tsx');
    assert.equal(headerSource.includes('useOrganization'), false);
    assert.ok(headerSource.includes('TenantLogoAvatar'));

    const footerSource = readWorkspaceFile('features', 'auth', 'components', 'LoginFooter.tsx');
    assert.equal(footerSource.includes('useOrganization'), false);

    const loginPageSource = readWorkspaceFile('app', '(auth)', 'login', 'page.tsx');
    assert.ok(loginPageSource.includes('useLoginTenantBranding'));
    assert.ok(loginPageSource.includes('h-12'));
  });
});
