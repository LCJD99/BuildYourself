import { AuthError, createSession, registerUser, setSessionCookie } from '@/lib/auth';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const user = registerUser(body?.username, body?.password);
    await setSessionCookie(createSession(user.id).token, 60 * 60 * 24 * 30);
    return Response.json({ user }, { status: 201 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : '注册失败' }, { status: error instanceof AuthError ? error.status : 400 });
  }
}
