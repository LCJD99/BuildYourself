import { GoalDraftError } from './goal-drafts-v2';

export function streamGoalDraft(run: (onReply: (reply: string) => void) => Promise<unknown>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: unknown) => controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
      try {
        const result = await run(reply => send({ type: 'reply', reply }));
        send({ type: 'result', result });
      } catch (error) {
        send({ type: 'error', status: error instanceof GoalDraftError ? error.status : 400,
          error: error instanceof Error ? error.message : '无法处理目标草稿',
          issues: error instanceof GoalDraftError ? error.issues : undefined });
      } finally { controller.close(); }
    },
  });
  return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform' } });
}
