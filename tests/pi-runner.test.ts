import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const execFile = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ execFile }));
import { runPi } from '../lib/pi-runner';

afterEach(() => { delete process.env.BUILDYOURSELF_PI_BIN; execFile.mockReset(); });

describe('isolated PI runner', () => {
  it('passes user provider, model and key, writes models.json and cleans up', async () => {
    let agentDir = '';
    execFile.mockImplementation((_command, args, options, callback) => {
      agentDir = args[args.indexOf('--agent-dir') + 1];
      expect(existsSync(join(agentDir, 'models.json'))).toBe(true);
      expect(JSON.parse(readFileSync(join(agentDir, 'models.json'), 'utf8'))).toEqual({ providers: { custom: {
        name: 'BuildYourself Custom', baseUrl: 'https://model.example/v1', apiKey: '$BUILDYOURSELF_PI_API_KEY',
        api: 'openai-completions', authHeader: true, models: [{ id: 'user-model', name: 'user-model' }],
      } } });
      expect(args.slice(args.indexOf('--provider'), args.indexOf('--thinking'))).toEqual(['--provider', 'custom', '--model', 'user-model', '--api-key', 'user-key']);
      expect(options.env.BUILDYOURSELF_PI_API_KEY).toBe('user-key');
      callback(null, 'OK', '');
      return { stdin: { end: vi.fn() } };
    });
    expect(await runPi({ baseUrl: 'https://model.example/v1', model: 'user-model', apiKey: 'user-key' }, 'prompt', 'system')).toBe('OK');
    expect(agentDir).not.toBe('');
    expect(existsSync(agentDir)).toBe(false);
  });

  it('cleans up after failure and maps missing commands and timeouts', async () => {
    const directories: string[] = [];
    for (const error of [Object.assign(new Error('missing'), { code: 'ENOENT' }), Object.assign(new Error('timeout'), { killed: true })]) {
      execFile.mockImplementation((_command, args, _options, callback) => {
        directories.push(args[args.indexOf('--agent-dir') + 1]);
        callback(error, '', '');
        return { stdin: { end: vi.fn() } };
      });
      await expect(runPi({ baseUrl: 'https://model.example/v1', model: 'm', apiKey: 'k' }, 'p', 's')).rejects.toMatchObject({ status: 'code' in error && error.code === 'ENOENT' ? 503 : 504 });
    }
    expect(directories).toHaveLength(2);
    expect(directories.every(dir => !existsSync(dir))).toBe(true);
  });
});
