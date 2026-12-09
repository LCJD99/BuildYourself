import { NextResponse, type NextRequest } from 'next/server';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';

export const config = { matcher: ['/api/v2/:path*', '/api/payments/checkout', '/api/payments/status', '/api/pi-config'] };

function hasValidSession(cookieHeader: string | null): boolean {
  const token = cookieHeader?.split(';').map(part => part.trim())
    .find(part => part.startsWith('buildyourself_session='))?.slice('buildyourself_session='.length);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return false;
  const database = new DatabaseSync(resolve(/* turbopackIgnore: true */ process.env.BUILDYOURSELF_DB || './data/graph.sqlite'));
  try {
    const row = database.prepare(`SELECT 1 FROM user_sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=? AND s.expires_at>? LIMIT 1`).get(createHash('sha256').update(token).digest('hex'), new Date().toISOString());
    return !!row;
  } catch { return false; }
  finally { database.close(); }
}

export function proxy(request: NextRequest) {
  const protectedRoute = request.nextUrl.pathname.startsWith('/api/v2/')
    || ['/api/payments/checkout', '/api/payments/status', '/api/pi-config'].includes(request.nextUrl.pathname);
  if (protectedRoute && !hasValidSession(request.headers.get('cookie'))) {
    return NextResponse.json({ error: '请先登录后再继续。' }, { status: 401 });
  }
  return NextResponse.next();
}
