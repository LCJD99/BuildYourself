'use client';

import { useRef, useState, type FormEvent } from 'react';
import { ArrowUp, CalendarDays, CircleCheck, ClipboardList, Plus, Sparkles, Target } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Scroller } from '@/components/ui/scroller';
import { Textarea } from '@/components/ui/textarea';
import { formatDateCn } from '../domain/calendar';
import { actionsForAssistantWeek, parseWorkspaceCommand } from '../domain/workspace-assistant';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { formatCompletionPercent } from './shared';

type Message = { id: number; role: 'assistant' | 'user'; text: string };

export function WorkspaceAssistantDrawer({ session, snapshot, onClose }: {
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
  onClose: () => void;
}) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<Message[]>([{
    id: 0,
    role: 'assistant',
    text: '我是你的工作空间助手。可以查看今日待办和本周安排、打开反馈、生成周复盘、调整任务日期，也可以开始创建长期目标。',
  }]);
  const nextId = useRef(1);
  const weekActions = actionsForAssistantWeek(snapshot.weeklyPlans, snapshot.currentWeekStart);
  const todayActions = snapshot.calendarDays[snapshot.today]?.actions ?? [];

  function add(role: Message['role'], text: string) {
    setMessages(current => [...current, { id: nextId.current++, role, text }]);
  }

  async function run(raw: string) {
    const text = raw.trim();
    if (!text || busy) return;
    setInput('');
    add('user', text);
    setBusy(true);
    try {
      const action = parseWorkspaceCommand(text, { today: snapshot.today, currentWeekStart: snapshot.currentWeekStart, goals: snapshot.goals, actions: weekActions });
      switch (action.kind) {
        case 'summary': {
          const pending = todayActions.filter(item => item.completion === null || item.completion < 1);
          const lines = pending.length
            ? pending.map(item => `· ${item.title}（${formatCompletionPercent(item.completion)}）`).join('\n')
            : '· 今天的任务已全部完成反馈';
          const weekLines = weekActions.length
            ? weekActions.slice(0, 8).map(item => `· ${item.scheduledDate} ${item.title}`).join('\n')
            : '· 本周还没有任务安排';
          add('assistant', `今天还有 ${pending.length} 项待完成：\n${lines}\n\n本周安排：\n${weekLines}`);
          break;
        }
        case 'navigate':
          add('assistant', `已为你打开${action.label}。`);
          onClose();
          await session.navigate(action.view === 'review'
            ? { view: 'review', weekStart: snapshot.currentWeekStart }
            : action.view === 'weekly-plan'
              ? { view: 'weekly-plan', weekStart: snapshot.currentWeekStart }
              : action.view === 'calendar'
                ? { view: 'calendar', month: snapshot.today.slice(0, 7), date: snapshot.today }
                : { view: action.view });
          break;
        case 'feedback': {
          const actionId = weekActions.find(item => text.includes(item.title))?.actionId;
          add('assistant', '已打开反馈表单，可以描述完成情况或补报计划外事情。');
          onClose();
          session.openFeedbackModal({ actionId, defaultDate: snapshot.today });
          break;
        }
        case 'new-goal':
          add('assistant', '已进入长期目标澄清，描述你想推进的目标即可。');
          onClose();
          session.startNewGoalDraft();
          break;
        case 'move-action': {
          add('assistant', `正在把「${action.title}」调整到 ${formatDateCn(action.date)}，其他安排保持不变。`);
          await session.sendWeeklyPlanMessage(snapshot.currentWeekStart, `请将行动 ID ${action.actionId} 的日期调整为 ${action.date}，其他行动保持不变。`);
          add('assistant', '任务日期已更新，可在每周规划中查看并确认。');
          break;
        }
        case 'adjust-plan':
          add('assistant', '正在把这条要求交给规划 Agent 处理。');
          await session.sendWeeklyPlanMessage(snapshot.currentWeekStart, text);
          add('assistant', '调整请求已提交，可前往每周规划查看最新草稿；如有冲突或生成失败，页面会显示具体原因。');
          break;
        default:
          add('assistant', '我暂时不理解这条指令。可以试试：“今天还有什么没做”“打开每周规划”“反馈健身训练”“把高数模拟挪到周三”“生成本周复盘”或“新建一个学英语的目标”。');
      }
    } catch (error) {
      add('assistant', error instanceof Error ? `操作没有完成：${error.message}` : '操作没有完成，请稍后重试。');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(input);
  }

  return (
    <Sheet open onOpenChange={open => { if (!open) onClose(); }}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
        <SheetHeader className="border-b px-5 py-4">
          <SheetTitle className="flex items-center gap-2"><Sparkles className="size-4 text-ctp-mauve" />工作空间助手</SheetTitle>
          <SheetDescription>查看进度、执行操作，或继续创建长期目标。</SheetDescription>
        </SheetHeader>
        <div className="grid grid-cols-4 border-b text-center text-xs">
          <QuickButton icon={<CircleCheck />} label="今日待办" onClick={() => void run('查看今日待办')} />
          <QuickButton icon={<CalendarDays />} label="每周规划" onClick={() => void run('打开每周规划')} />
          <QuickButton icon={<Target />} label="长期目标" onClick={() => void run('查看长期目标')} />
          <QuickButton icon={<Plus />} label="新建目标" onClick={() => void run('新建长期目标')} />
        </div>
        <Scroller className="min-h-0 flex-1 space-y-4 p-4" aria-live="polite">
          {messages.map(message => (
            <article key={message.id} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[90%] whitespace-pre-wrap rounded-xl px-3 py-2 text-sm leading-6 ${message.role === 'user' ? 'bg-primary text-primary-foreground' : 'border bg-muted/40'}`}>{message.text}</div>
            </article>
          ))}
          {busy && <p className="text-xs text-ctp-subtext1">正在处理…</p>}
        </Scroller>
        <form className="space-y-2 border-t p-4" onSubmit={submit}>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {['今天还有什么没做', '生成本周复盘', '记录计划外事情'].map(example => <Button key={example} type="button" variant="outline" size="sm" className="h-7 rounded-full px-2.5" onClick={() => void run(example)} disabled={busy}>{example}</Button>)}
          </div>
          <div className="flex items-end gap-2">
            <Textarea value={input} rows={2} className="max-h-32 min-h-10 flex-1" disabled={busy} onChange={event => setInput(event.target.value)} onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                event.preventDefault();
                if (input.trim() && !busy) void run(input);
              }
            }} placeholder="例如：把高数模拟挪到周三" />
            <Button type="submit" size="icon" aria-label="发送" disabled={busy || !input.trim()}><ArrowUp /></Button>
          </div>
          <p className="flex items-center gap-1 text-[11px] text-ctp-subtext1"><ClipboardList className="size-3" />Enter 发送 · Shift+Enter 换行 · 目标澄清由 Agent 处理</p>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function QuickButton({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="flex flex-col items-center gap-1.5 px-2 py-3 text-ctp-subtext1 hover:bg-muted/50 hover:text-foreground">{icon}{label}</button>;
}
