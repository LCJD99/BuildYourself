import { describe, expect, it } from 'vitest';
import { streamGoalDraft } from '../lib/goal-draft-stream';
import { GoalDraftError } from '../lib/goal-drafts-v2';

describe('goal draft streaming', () => {
  it('delivers partial replies before the final saved result', async () => {
    let finish!: () => void;
    const gate = new Promise<void>(resolve => { finish = resolve; });
    const response = streamGoalDraft(async onReply => {
      onReply('你好');
      await gate;
      onReply('你好，继续');
      return { reply: '你好，继续' };
    });
    const reader = response.body!.getReader();
    const decode = (value: Uint8Array | undefined) => JSON.parse(new TextDecoder().decode(value));
    expect(decode((await reader.read()).value)).toEqual({ type: 'reply', reply: '你好' });
    finish();
    expect(decode((await reader.read()).value)).toEqual({ type: 'reply', reply: '你好，继续' });
    expect(decode((await reader.read()).value)).toEqual({ type: 'result', result: { reply: '你好，继续' } });
    expect((await reader.read()).done).toBe(true);
  });

  it('reports errors after the stream has started', async () => {
    const response = streamGoalDraft(async () => { throw new GoalDraftError('草稿已更新', 409); });
    expect(JSON.parse(await response.text())).toMatchObject({ type: 'error', status: 409, error: '草稿已更新' });
  });
});
