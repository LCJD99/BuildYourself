'use client';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Scroller } from '@/components/ui/scroller';
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Trash2 } from 'lucide-react';

import { useState, type FormEvent } from 'react';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { ErrorBanner, generationStatusLabel, generationStatusVariant } from './shared';

export function GoalDraftDrawer({
  session,
  snapshot,
}: {
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const [input, setInput] = useState('');
  const [clearing, setClearing] = useState(false);
  const draftSnap = snapshot.activeDraft;
  const draft = draftSnap?.draft ?? null;
  const validation = draftSnap?.validation ?? null;
  const recovery = snapshot.goalConfirmRecovery;
  const isBusy = snapshot.busy.draft || snapshot.busy.confirmGoal;

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    setInput('');
    await session.submitGoalDraftInput(trimmed);
  }

  function handleInputKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!isBusy && input.trim()) event.currentTarget.form?.requestSubmit();
  }

  return (
    <Sheet open onOpenChange={open => { if (!open) session.closeOverlay(); }}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
        <SheetHeader className="border-b pr-12"><SheetTitle>长期目标澄清</SheetTitle><SheetDescription>{draft ? `草稿 v${draft.revision} · 刷新可自动恢复` : '输入想法，Agent 会多轮澄清约束与属性'}</SheetDescription></SheetHeader>

        <Scroller className="min-h-0 flex-1 space-y-4 p-4">
          <ErrorBanner error={snapshot.draftError} />

          {snapshot.draftConflictNotice && (
            <div className="space-y-3 rounded-lg border bg-muted p-4 text-sm" role="status">
              <strong>{snapshot.draftConflictNotice}</strong>
            </div>
          )}

          {recovery && (
            <div className="space-y-3 rounded-lg border bg-muted p-4 text-sm">
              <strong>长期目标已启用，首周规划状态：</strong>
              <Status variant={generationStatusVariant(recovery.generation.status)}><StatusIndicator /><StatusLabel>{generationStatusLabel(recovery.generation.status)}</StatusLabel></Status>
              {recovery.generation.error && <p>{recovery.generation.error}</p>}
              {recovery.generation.status === 'failed' && (
                <Button
                  type="button"
                  className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary hover:shadow-sm disabled:opacity-50"
                  disabled={snapshot.busy.confirmGoal}
                  onClick={() => void session.retryGoalWeeklyPlan(recovery.goalId, recovery.weekStart)}
                >
                  重试生成首周规划 →
                </Button>
              )}
            </div>
          )}

          {!draft ? (
            <div className="space-y-4 text-sm text-ctp-subtext1">
              <p>用一句自然语言描述你想要推进的长期目标，Agent 会帮你梳理目标描述、关键约束与评估属性。</p>
              <div className="flex flex-wrap gap-2 [&_button]:rounded-full [&_button]:border [&_button]:px-3 [&_button]:py-1 [&_button]:text-xs">
                <Button type="button" onClick={() => setInput('我想学英语，希望 3 个月后能在项目会上独立用英文汇报，工作日每天最多 30 分钟。')}>
                  英语项目汇报
                </Button>
                <Button type="button" onClick={() => setInput('我想提升有氧和基础力量，每周锻炼三次。')}>
                  八周体能提升
                </Button>
              </div>
            </div>
          ) : (
            <>
              <Card className="space-y-4 rounded-lg border p-4 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <strong>{draft.title || '待命名目标'}</strong>
                  <Status variant={validation?.ready ? 'success' : 'warning'}><StatusIndicator /><StatusLabel>{validation?.ready ? '可确认启用' : '待澄清'}</StatusLabel></Status>
                </div>
                {draft.description && <p>{draft.description}</p>}
                <div className="space-y-1 border-t pt-3 text-ctp-subtext1">
                  <span>约束（{draft.constraints.status === 'confirmed' ? '已确认' : '待澄清'}）</span>
                  <p>{draft.constraints.items.length ? draft.constraints.items.join('；') : '尚未明确约束'}</p>
                </div>
                <div className="space-y-1 border-t pt-3 text-ctp-subtext1">
                  <span>候选目标属性</span>
                  <ul>
                    {draft.attributes.map(attr => (
                      <li key={attr.id ?? attr.name}>
                        <Badge variant="secondary">{attr.name}</Badge>：{attr.description}
                      </li>
                    ))}
                  </ul>
                </div>
                {validation && !validation.ready && validation.issues.length > 0 && (
                  <div className="space-y-2 text-sm">
                    <span>确认前仍需处理：</span>
                    <ul>
                      {validation.issues.map(issue => (
                        <li key={issue}>{issue}</li>
                      ))}
                    </ul>
                    {draft.clarifyingQuestions.length === 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => void session.submitGoalDraftInput('请根据已有对话补全目标草稿，包括可评估的目标属性。对于我明确允许你自行假设的信息，请列明暂定假设并供我确认；如果仍需要我决定，请明确提出问题。请说明启用目标后才会生成每周规划。')}
                      >
                        让 Agent 完善草稿
                      </Button>
                    )}
                  </div>
                )}
              </Card>

              <div className="space-y-3 pt-4">
                {draft.transcript.map((item, index) => (
                  <article className={`rounded-lg p-3 text-sm ${item.role === 'assistant' ? 'bg-muted' : 'border'}`} key={`${item.createdAt}-${index}`}>
                    <span>{item.role === 'assistant' ? 'Agent' : '你'}</span>
                    <p className="whitespace-pre-wrap">{item.message}</p>
                  </article>
                ))}
                {draft.clarifyingQuestions.length > 0 && (
                  <section className="space-y-2 rounded-lg bg-muted p-3 text-sm" aria-label="待回答的问题">
                    <strong>待回答的问题</strong>
                    <ol className="list-decimal space-y-1 pl-5">
                      {draft.clarifyingQuestions.map((question, index) => <li key={`${index}-${question}`}>{question}</li>)}
                    </ol>
                  </section>
                )}
                {draft.constraints.status !== 'confirmed' && draft.constraints.items.some(item => item.includes('假设')) && draft.attributes.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => void session.submitGoalDraftInput('我已核对并接受当前草稿中列出的暂定假设和候选目标属性，请确认这些约束并完成草稿。')}
                  >
                    接受上述假设和目标属性
                  </Button>
                )}
              </div>
            </>
          )}
        </Scroller>

        <form className="space-y-3 border-t p-4" onSubmit={event => void handleSend(event)}>
          <Textarea
            value={input}
            disabled={isBusy}
            onChange={event => setInput(event.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder={draft ? '回答 Agent 的追问，或说明要修改的目标条件…' : '描述你想达成的长期目标…'}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" className="mr-auto text-ctp-subtext1" disabled={isBusy || clearing || !draft} onClick={async () => {
              if (!draft || !window.confirm('确定清除这份目标草稿吗？此操作无法撤销。')) return;
              setClearing(true);
              try { await session.clearActiveGoalDraft(); } catch { /* keep the draft open so the user can retry */ } finally { setClearing(false); }
            }}><Trash2 />{clearing ? '清除中…' : '清除草稿'}</Button>
            {draft && (
              <Button variant="outline"
                type="button"
                className="inline-flex items-center justify-center rounded-md border bg-background px-4 py-2 text-sm font-medium hover:bg-accent disabled:opacity-50"
                disabled={isBusy || !validation?.ready}
                onClick={() => void session.confirmActiveGoalDraft()}
              >
                {snapshot.busy.confirmGoal ? '启用中…' : `确认并启用（v${draft.revision}）`}
              </Button>
            )}
            <Button type="submit" className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary hover:shadow-sm disabled:opacity-50" disabled={isBusy || !input.trim()}>
              {snapshot.busy.draft ? '处理中…' : '发送 →'}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
