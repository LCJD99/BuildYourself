'use client';

import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Stat, StatLabel, StatValue, StatDescription } from '@/components/ui/stat';
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status';

import { Timeline, TimelineItem, TimelineDot, TimelineConnector, TimelineContent } from '@/components/ui/timeline';
import { formatDateTimeCn } from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { ProgressBar } from './shared';

export function AttributeDetailView({
  goalId,
  attributeId,
  session,
  snapshot,
}: {
  goalId: string;
  attributeId: string;
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const goal = snapshot.goalDetails[goalId] ?? snapshot.goals.find(item => item.id === goalId) ?? null;
  const attribute = goal?.attributes.find(item => item.id === attributeId) ?? null;
  const records = snapshot.attributeContributions[`${goalId}:${attributeId}`] ?? [];

  if (!goal || !attribute) {
    return (
      <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
        <strong>正在加载属性信息…</strong>
      </Card>
    );
  }

  return (
    <>
      <div className="space-y-3">
        <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">GOAL ATTRIBUTE</span>
        <h1>{attribute.name}</h1>
        <p>{attribute.description}</p>
        <Status><StatusIndicator /><StatusLabel>目标属性</StatusLabel></Status>
      </div>

      <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
        <div className="flex items-start justify-between gap-4 [&_p]:text-sm [&_p]:text-ctp-subtext1">
          <div>
            <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">ATTRIBUTE PROGRESS</span>
            <h2>{attribute.name}</h2>
            <p>所属长期目标：{goal.title}</p>
          </div>
          <strong>{Math.round(attribute.progress)}</strong>
        </div>
        <ProgressBar value={attribute.progress} />
        <div className="grid gap-4 pt-5 sm:grid-cols-3 [&_div]:space-y-1 [&_span]:block [&_span]:text-xs [&_span]:text-ctp-subtext1 [&_strong]:block [&_small]:block [&_small]:text-ctp-subtext1">
          <Stat><StatLabel>当前累计进度</StatLabel><StatValue>{Math.round(attribute.progress * 10) / 10}</StatValue><StatDescription>由以下行动贡献累计</StatDescription></Stat>
          <Stat><StatLabel>贡献记录数</StatLabel><StatValue>{records.length}</StatValue><StatDescription>含计划内与有收益计划外</StatDescription></Stat>
          <Stat><StatLabel>关联行动数</StatLabel><StatValue>{new Set(records.map(item => item.actionId)).size}</StatValue><StatDescription>跨周延续沿用同一 actionId</StatDescription></Stat>
        </div>
      </Card>

      <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-4 [&_h2]:mt-1">
          <div>
            <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">ATTRIBUTE CONTRIBUTIONS</span>
            <h2>贡献追溯明细</h2>
          </div>
          <span className="text-xs text-ctp-subtext1">点击任意记录查看完整行动详情</span>
        </div>

        {records.length === 0 ? (
          <p className="text-sm text-ctp-subtext1">尚无计入该属性的贡献记录。完成相关行动并提交自然语言反馈后，贡献会显示在这里。</p>
        ) : (
          <Timeline className="space-y-4">
            {records.map(record => (
              <TimelineItem key={record.id}><TimelineDot /><TimelineConnector /><TimelineContent><Button
                type="button"
                variant="outline" className="flex h-auto w-full items-start justify-start gap-3 whitespace-normal p-4 text-left text-sm [&_small]:block [&_small]:text-ctp-subtext1"
                onClick={() => void session.navigate({ view: 'action', actionId: record.actionId })}
              >
                <span className="mt-2 size-2 shrink-0 rounded-full bg-foreground" />
                <div>
                  <strong>
                    +{record.amount}（累计 {record.cumulativeAmount}）· 完成度 {Math.round(record.assessment.completion * 100)}% · 置信度 {Math.round(record.assessment.confidence * 100)}%
                  </strong>
                  <small>
                    {record.performedOn ?? '—'} · 提交于 {formatDateTimeCn(record.submittedAt, snapshot.timeZone)}
                  </small>
                  <p>反馈：{record.message}</p>
                  <p>Agent 评价：{record.assessment.reply}</p>
                </div>
                <em>查看行动 <span>→</span></em>
              </Button></TimelineContent></TimelineItem>
            ))}
          </Timeline>
        )}
      </Card>
    </>
  );
}
