import { execFile } from 'node:child_process';
import { PiConfigError } from './pi-errors';
import { createIsolatedAgentDir, type PiConfig } from './pi-config';

export async function runPi(config: PiConfig, prompt: string, systemPrompt: string, onReply?: (reply: string) => void): Promise<string> {
  const command = process.env.BUILDYOURSELF_PI_BIN || 'pi';
  const agent = createIsolatedAgentDir(config);
  const args = [
    '--print', '--mode', 'text', '--no-session', '--no-tools', '--no-extensions', '--no-mcp', '--no-skills',
    '--no-context-files', '--no-prompt-templates', '--agent-dir', agent.dir,
    '--provider', 'custom', '--model', config.model, '--api-key', config.apiKey,
    '--thinking', 'minimal', '--system-prompt', systemPrompt, '--', prompt,
  ];
  try {
    return await new Promise<string>((resolve, reject) => {
      const child = execFile(/* turbopackIgnore: true */ command, args, {
        encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024,
        env: { ...process.env, BUILDYOURSELF_PI_API_KEY: config.apiKey },
      }, (error, stdout) => {
        if (!error) return resolve(stdout);
        const childError = error as NodeJS.ErrnoException & { killed?: boolean };
        if (childError.code === 'ENOENT') reject(new PiConfigError(`找不到 PI 命令「${command}」，请设置 BUILDYOURSELF_PI_BIN。`, 503));
        else if (childError.killed || childError.code === 'ETIMEDOUT') reject(new PiConfigError('PI Agent 响应超时。', 504));
        else reject(new PiConfigError('PI Agent 调用失败，请检查模型配置和服务状态。', 502));
      });
      let partial = '';
      let previous = '';
      child.stdout?.on('data', (chunk: string) => {
        if (!onReply) return;
        partial += chunk;
        const reply = partial.match(/"reply"\s*:\s*"((?:[^"\\]|\\.)*)"/);
        if (!reply) return;
        try {
          const text = JSON.parse(`"${reply[1]}"`) as string;
          if (text !== previous) { previous = text; onReply(text); }
        } catch { /* Wait for a complete JSON string. */ }
      });
      child.stdin?.end();
    });
  } finally { agent.cleanup(); }
}
