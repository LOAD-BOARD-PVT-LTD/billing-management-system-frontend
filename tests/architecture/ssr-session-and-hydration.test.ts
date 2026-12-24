import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextRequest } from 'next/server';
import { QueryClientProvider } from '@tanstack/react-query';

import { DELETE, GET, POST } from '@/app/api/auth/session/route';
import { AuthProvider, useAuth } from '@/contexts/auth-context';
import { BootstrapProvider, useBootstrapContext } from '@/contexts/bootstrap-context';
import { Sidebar, SidebarProvider } from '@/components/ui/sidebar';
import { AUTH_SESSION_COOKIE_NAMES } from '@/features/auth/api/token-storage';
import { normalizeBootstrapPayload } from '@/features/bootstrap/api/bootstrap.api';
import { createQueryClient } from '@/lib/query/query-client';
import { Role, type User } from '@/types/auth';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

function createTestJwt(claims: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${header}.${payload}.signature`;
}

function collectDashboardPages(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectDashboardPages(full));
    } else if (entry.name === 'page.tsx') {
      results.push(full);
    }
  }
  return results;
}

describe('Next.js 16 Dashboard SSR session cookies & provider hydration', () => {
  it('sets, updates, inspects, and clears HttpOnly SameSite=Lax auth session cookies cleanly', async () => {
    const validToken = createTestJwt({
      sub: 'admin@example.com',
      email: 'admin@example.com',
      name: 'Admin User',
      role: 'Admin',
      tenantId: 'loadboard-sthaniya',
      sanghBranch: 'Loadboard sthaniya',
      branchId: '1',
      exp: Math.floor(Date.now() / 1000) + 3600,
    });

    const invalidResponse = await POST(
      new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'not-a-jwt' }),
      }),
    );
    assert.equal(invalidResponse.status, 400);

    const postResponse = await POST(
      new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: validToken,
          sanghBranch: 'Loadboard sthaniya',
          tenantId: 'loadboard-sthaniya',
          branchId: '1',
        }),
      }),
    );
    assert.equal(postResponse.status, 200);
    const accessCookie = postResponse.cookies.get(AUTH_SESSION_COOKIE_NAMES.accessToken);
    assert.equal(accessCookie?.value, validToken);
    assert.equal(accessCookie?.httpOnly, true);
    assert.equal(accessCookie?.sameSite, 'lax');
    assert.equal(accessCookie?.secure, false);
    assert.equal(postResponse.cookies.get(AUTH_SESSION_COOKIE_NAMES.sanghBranch)?.value, 'Loadboard sthaniya');
    assert.equal(postResponse.cookies.get(AUTH_SESSION_COOKIE_NAMES.tenantId)?.value, 'loadboard-sthaniya');
    assert.equal(postResponse.cookies.get(AUTH_SESSION_COOKIE_NAMES.branchId)?.value, '1');

    const httpsResponse = await POST(
      new NextRequest('https://billing.example.com/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: validToken }),
      }),
    );
    assert.equal(httpsResponse.cookies.get(AUTH_SESSION_COOKIE_NAMES.accessToken)?.secure, true);

    const getAuthRes = await GET(
      new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'GET',
        headers: { cookie: `${AUTH_SESSION_COOKIE_NAMES.accessToken}=${validToken}` },
      }),
    );
    assert.deepEqual(await getAuthRes.json(), { authenticated: true });

    const updateBranchRes = await POST(
      new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${AUTH_SESSION_COOKIE_NAMES.accessToken}=${validToken}`,
        },
        body: JSON.stringify({ branchId: '4' }),
      }),
    );
    assert.equal(updateBranchRes.status, 200);
    assert.equal(updateBranchRes.cookies.get(AUTH_SESSION_COOKIE_NAMES.branchId)?.value, '4');

    const deleteResponse = await DELETE(
      new NextRequest('http://localhost:3000/api/auth/session', { method: 'DELETE' }),
    );
    assert.equal(deleteResponse.status, 200);
    assert.equal(deleteResponse.cookies.get(AUTH_SESSION_COOKIE_NAMES.accessToken)?.maxAge, 0);
    assert.equal(deleteResponse.cookies.get(AUTH_SESSION_COOKIE_NAMES.branchId)?.maxAge, 0);
  });

  it('hydrates AuthProvider and BootstrapProvider immediately during SSR with zero loading spinner state', () => {
    const serverUser: User = {
      id: 'admin@example.com',
      email: 'admin@example.com',
      name: 'Admin User',
      role: Role.Admin,
      tenantId: 'loadboard-sthaniya',
      sanghBranch: 'Loadboard sthaniya',
      branchId: '1',
    };
    const serverBootstrap = normalizeBootstrapPayload({
      user: { id: '3', email: 'admin@example.com', role: 'Admin', branchId: '1' },
      permissions: { id: 'p1', role: 'Admin', status: 'ACTIVE', allow: { BillResource: ['READ'] } },
      branches: [{ id: '1', name: 'Main Branch', code: 'MAIN', address: 'Hetauda', status: 'ACTIVE' }],
      fiscalYears: { current: '2083/84', selectable: ['2083/84'], archived: [] },
      settingsResolved: { schemaVersion: 1 },
    }, serverUser);

    function Probe() {
      const auth = useAuth();
      const boot = useBootstrapContext();
      return React.createElement(
        'div',
        null,
        `auth=${auth.isAuthenticated}:${auth.isLoading}:${auth.authReady}|boot=${Boolean(boot.bootstrap)}:${boot.isLoading}:${boot.bootstrap?.fiscalYears?.currentFiscalYear ?? ''}`,
      );
    }

    const queryClient = createQueryClient();
    const html = renderToStaticMarkup(
      React.createElement(
        QueryClientProvider,
        { client: queryClient },
        React.createElement(
          AuthProvider as React.ComponentType<Omit<React.ComponentProps<typeof AuthProvider>, 'children'>>,
          { initialUser: serverUser },
          React.createElement(
            BootstrapProvider as React.ComponentType<Omit<React.ComponentProps<typeof BootstrapProvider>, 'children'>>,
            { initialBootstrap: serverBootstrap },
            React.createElement(Probe),
          ),
        ),
      ),
    );
    queryClient.clear();

    assert.ok(html.includes('auth=true:false:true|boot=true:false:2083/84'), `Unexpected SSR output: ${html}`);
  });

  it('converts dashboard layout and ALL dashboard page.tsx routes to dynamic Server Components', () => {
    const layoutSource = readWorkspaceFile('app', '(dashboard)', 'dashboard', 'layout.tsx');
    assert.equal(layoutSource.trimStart().startsWith("'use client'"), false);
    assert.ok(layoutSource.includes('getServerSessionContext'));
    assert.ok(layoutSource.includes('getServerBootstrap'));
    assert.ok(layoutSource.includes('DashboardProviders'));

    const dashboardDir = path.join(process.cwd(), 'app', '(dashboard)', 'dashboard');
    const pages = collectDashboardPages(dashboardDir);
    assert.ok(pages.length >= 23, `Expected at least 23 dashboard pages, found ${pages.length}`);

    for (const pagePath of pages) {
      const source = fs.readFileSync(pagePath, 'utf8');
      const relPath = path.relative(process.cwd(), pagePath);
      assert.equal(
        /^\s*['"]use client['"]/u.test(source),
        false,
        `${relPath} must be a Server Component (no 'use client')`,
      );
      assert.ok(
        source.includes("export const dynamic = 'force-dynamic';"),
        `${relPath} must opt into dynamic SSR`,
      );
      assert.ok(
        source.includes('searchParams'),
        `${relPath} must accept async searchParams`,
      );
    }
  });

  it('keeps desktop Sidebar SSR markup consistent across viewports and removes Suspense around SidebarNav', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        SidebarProvider,
        null,
        React.createElement(Sidebar, { collapsible: 'icon' }, 'Nav'),
      ),
    );
    assert.ok(html.includes('data-sidebar="sidebar"'));
    assert.ok(html.includes('transition:width 200ms linear'));
    assert.equal(html.includes('ease-linear'), false);

    const sidebarSource = readWorkspaceFile('components', 'ui', 'sidebar.tsx');
    assert.equal(/if\s*\(\s*isMobile\s*\)\s*\{\s*return\b/u.test(sidebarSource), false);
    assert.ok(sidebarSource.includes('transition: "width 200ms linear"'));

    const shellSource = readWorkspaceFile('app', '(dashboard)', 'dashboard', 'DashboardShell.tsx');
    assert.equal(/<Suspense fallback=\{null\}>\s*<SidebarNav\s*\/>\s*<\/Suspense>/u.test(shellSource), false);

    const sidebarNavSource = readWorkspaceFile('components', 'common', 'layout', 'SidebarNav.tsx');
    assert.ok(sidebarNavSource.includes('SidebarSearchParamsReader'));
    assert.ok(sidebarNavSource.includes('useBaseSidebarNavData'));
  });
});
