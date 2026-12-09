import { AuthError } from '@/lib/auth';
import { getPiConfig, publicPiConfig, serviceUnlocked } from '@/lib/pi-config';
import { currentUserId } from '@/lib/user-context';
import { openDatabase } from '@/lib/store';
import { authenticated } from '@/lib/api-auth';
export const dynamic = 'force-dynamic';
export const GET = authenticated(async function GET(_request: Request) {
  try {
    const userId = currentUserId();
    const db = openDatabase();
    let user: { id: string; username: string } | undefined;
    try { user = db.prepare('SELECT id,username FROM users WHERE id=?').get(userId) as typeof user; } finally { db.close(); }
    if (!user) throw new AuthError('请先登录。');
    return Response.json({ user, hasService: serviceUnlocked(userId), hasPiConfig: !!getPiConfig(userId), piConfig: publicPiConfig(getPiConfig(userId)) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : '无法读取用户状态' }, { status: error instanceof AuthError ? error.status : 400 });
  }
});
