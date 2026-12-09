import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { PiConfigError } from './pi-errors';
import { currentUserId } from './user-context';
import { openDatabase } from './store';

export type PiConfig = { baseUrl: string; model: string; apiKey: string };
export type PiConfigInput = { baseUrl: unknown; model: unknown; apiKey: unknown };

function configDb<T>(operation: (db: DatabaseSync) => T): T {
  const db = openDatabase();
  try { return operation(db); } finally { db.close(); }
}

export function validatePiConfig(input: PiConfigInput, existing?: PiConfig): PiConfig {
  let baseUrl: URL;
  try { baseUrl = new URL(String(input.baseUrl ?? '').trim()); }
  catch { throw new PiConfigError('请填写有效的 base URL。', 400); }
  if (!['http:', 'https:'].includes(baseUrl.protocol) || baseUrl.username || baseUrl.password) {
    throw new PiConfigError('base URL 必须是无账号密码的 http 或 https 地址。', 400);
  }
  const model = typeof input.model === 'string' ? input.model.trim() : '';
  if (!model || model.length > 200) throw new PiConfigError('请填写有效的模型名称。', 400);
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  if (!apiKey && !existing) throw new PiConfigError('首次配置必须填写 API Key。', 400);
  return { baseUrl: baseUrl.href.replace(/\/+$/, ''), model, apiKey: apiKey || existing!.apiKey };
}

export function getPiConfig(userId = currentUserId()): PiConfig | undefined {
  const row = configDb(db => db.prepare('SELECT base_url,model,api_key FROM user_pi_configs WHERE user_id=?').get(userId) as
    { base_url: string; model: string; api_key: string } | undefined);
  return row ? { baseUrl: row.base_url, model: row.model, apiKey: row.api_key } : undefined;
}

export function publicPiConfig(config?: PiConfig) {
  return {
    configured: !!config,
    baseUrl: config?.baseUrl ?? '',
    model: config?.model ?? '',
    apiKeyPreview: config ? `${config.apiKey.slice(0, 3)}••••${config.apiKey.slice(-3)}` : '',
  };
}

export function saveVerifiedPiConfig(config: PiConfig, userId = currentUserId()): void {
  const now = new Date().toISOString();
  configDb(db => db.prepare(`INSERT INTO user_pi_configs (user_id,base_url,model,api_key,verified_at,updated_at)
    VALUES (?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET base_url=excluded.base_url,
    model=excluded.model,api_key=excluded.api_key,verified_at=excluded.verified_at,updated_at=excluded.updated_at`)
    .run(userId, config.baseUrl, config.model, config.apiKey, now, now));
}

export function serviceUnlocked(userId = currentUserId()): boolean {
  return configDb(db => (db.prepare('SELECT service_unlocked FROM users WHERE id=?').get(userId) as { service_unlocked: number } | undefined)?.service_unlocked === 1);
}

export function requireService(userId = currentUserId()): void {
  if (!serviceUnlocked(userId)) throw new PiConfigError('请先获取完整服务。', 403);
}

export function requirePiConfig(userId = currentUserId()): PiConfig {
  requireService(userId);
  const config = getPiConfig(userId);
  if (!config) throw new PiConfigError('请先配置并验证模型后再使用服务。', 403);
  return config;
}

export function createIsolatedAgentDir(config: PiConfig): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'buildyourself-pi-'));
  const cleanup = () => rmSync(dir, { recursive: true, force: true });
  try {
    writeFileSync(join(dir, 'models.json'), JSON.stringify({
      providers: {
        custom: {
          name: 'BuildYourself Custom', baseUrl: config.baseUrl, apiKey: '$BUILDYOURSELF_PI_API_KEY',
          api: 'openai-completions', authHeader: true,
          models: [{ id: config.model, name: config.model }],
        },
      },
    }, null, 2), { mode: 0o600 });
    return { dir, cleanup };
  } catch (error) { cleanup(); throw error; }
}

