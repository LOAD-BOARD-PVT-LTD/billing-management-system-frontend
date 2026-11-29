import { NextRequest } from 'next/server';
import { handlePublicFileOptions, proxyPublicFileRequest } from '@/lib/api/public-file-proxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ filename: string }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  const { filename } = await context.params;
  return proxyPublicFileRequest(request, filename, 'uploads');
}

export async function HEAD(request: NextRequest, context: RouteContext) {
  const { filename } = await context.params;
  return proxyPublicFileRequest(request, filename, 'uploads');
}

export function OPTIONS() {
  return handlePublicFileOptions();
}
