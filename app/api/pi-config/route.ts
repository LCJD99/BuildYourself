import { AuthError, requireApiUser } from '@/lib/auth';
import { PiConfigError } from '@/lib/pi-errors';
import { getPiConfig, publicPiConfig, requireService, saveVerifiedPiConfig, validatePiConfig } from '@/lib/pi-config';
import { runPi } from '@/lib/pi-runner';
import { runWithUser } from '@/lib/user-context';
export const dynamic = 'force-dynamic';
const validationSystemPrompt = '你是模型连通性探针。用户输入中包含一个轻量问题。请直接、简短地回答 OK。';
export async function GET(request: Request) {
  try {
    const user = await requireApiUser(request);
    return runWithUser(user, () => {
      requireService(user.id);
      return Response.json(publicPiConfig(getPiConfig()), { headers: { 'Cache-Control': 'no-store' } });
    });
  } catch (error) { return configError(error); }
}
export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request);
    return runWithUser(user, async () => {
      requireService(user.id);
      const body = await request.json();
      const config = validatePiConfig(body, getPiConfig());
      try { await runPi(config, '请只回答 OK。', validationSystemPrompt); }
      catch (error) {
        const message = error instanceof PiConfigError ? error.message : '模型连接验证失败';
        throw new PiConfigError(`模型验证失败：${message} 请检查 base URL、模型名称和 API Key。`, 400);
      }
      saveVerifiedPiConfig(config);
      return Response.json({ ok: true, piConfig: publicPiConfig(config) });
    });
  } catch (error) { return configError(error); }
}
function configError(error: unknown) {
  return Response.json({ error: error instanceof Error ? error.message : '模型配置失败' }, { status: error instanceof AuthError ? error.status : error instanceof PiConfigError ? error.status : 400 });
}
