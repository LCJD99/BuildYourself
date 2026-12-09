'use client';

import { useEffect, useState, type ComponentType } from 'react';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Plus, CircleCheck, CalendarDays, Target, CalendarRange, ArrowLeft, Menu, Sparkles, GripVertical, Sprout, Settings, LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Scroller } from '@/components/ui/scroller';
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status';
import { monthOfDate } from '../domain/calendar';
import { canNavigateBack } from '../domain/navigation';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { ActionDetailView } from './ActionDetailView';
import { AttributeDetailView } from './AttributeDetailView';
import { CalendarView } from './CalendarView';
import { FeedbackModal } from './FeedbackModal';
import { GoalDetailView } from './GoalDetailView';
import { GoalDraftDrawer } from './GoalDraftDrawer';
import { GoalsView } from './GoalsView';
import { MiscModal } from './MiscModal';
import { ErrorBanner, routeTitle } from './shared';
import { TodayView } from './TodayView';
import { WeeklyPlanView } from './WeeklyPlanView';
import { WeeklyReviewView } from './WeeklyReviewView';
import { WorkspaceAssistantDrawer } from './WorkspaceAssistantDrawer';
import { PiConfigPanel } from '../../pi-config-panel';
import type { PublicPiConfig } from '../../pi-config-panel';

export function WorkspaceShell({
  session,
  snapshot,
  memoryMode = false,
  user,
}: {
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
  memoryMode?: boolean;
  user: { username: string };
}) {
  const { route, overlay } = snapshot.navigation;
  const [navOpen, setNavOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [piConfig, setPiConfig] = useState<PublicPiConfig | null>(null);
  const [configLoading, setConfigLoading] = useState(false);
  const [configError, setConfigError] = useState('');
  async function openConfig() {
    setNavOpen(false);
    setConfigOpen(true);
    setPiConfig(null);
    setConfigLoading(true);
    setConfigError('');
    try {
      const response = await fetch('/api/pi-config', { cache: 'no-store' });
      if (!response.ok) throw new Error('无法读取模型配置');
      setPiConfig(await response.json() as PublicPiConfig);
    } catch { setConfigError('无法读取模型配置，请重试。'); }
    finally { setConfigLoading(false); }
  }
  const todayActions = snapshot.calendarDays[snapshot.today]?.actions ?? [];
  const pendingTodayCount = todayActions.filter(item => item.completion === null || item.completion < 1).length;
  const nav = [
    { label: '今日待办', icon: CircleCheck, active: route.view === 'today', count: pendingTodayCount, run: () => session.navigate({ view: 'today' }) },
    { label: '每周规划', icon: CalendarDays, active: route.view === 'weekly-plan', run: () => session.navigate({ view: 'weekly-plan', weekStart: snapshot.currentWeekStart }) },
    { label: '长期目标', icon: Target, active: ['goals', 'goal', 'attribute'].includes(route.view), count: snapshot.goals.length, run: () => session.navigate({ view: 'goals' }) },
    { label: '进度日历', icon: CalendarRange, active: route.view === 'calendar', run: () => session.navigate({ view: 'calendar', month: monthOfDate(snapshot.today), date: snapshot.today }) },
  ];
  const [navOrder, setNavOrder] = useState<string[]>(['今日待办', '每周规划', '长期目标', '进度日历']);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  useEffect(() => { try { const saved = JSON.parse(localStorage.getItem('buildyourself-nav-order') ?? 'null'); if (Array.isArray(saved) && saved.length === 4 && ['今日待办', '每周规划', '长期目标', '进度日历'].every(label => saved.includes(label))) setNavOrder(saved); } catch { /* use the default order */ } }, []);
  const orderedNav = [...nav].sort((a, b) => navOrder.indexOf(a.label) - navOrder.indexOf(b.label));
  function handleNavDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    setNavOrder(current => {
      const oldIndex = current.indexOf(String(active.id));
      const newIndex = current.indexOf(String(over.id));
      if (oldIndex < 0 || newIndex < 0) return current;
      const next = arrayMove(current, oldIndex, newIndex);
      localStorage.setItem('buildyourself-nav-order', JSON.stringify(next));
      return next;
    });
  }
  const sidebar = <div className="flex h-full min-h-0 flex-col gap-5 bg-ctp-mantle p-4">
    <Button type="button" variant="ghost" className="h-auto w-full justify-start gap-3 px-2 py-2 text-left hover:bg-background" aria-label="打开工作空间助手" title="打开工作空间助手" onClick={() => { setNavOpen(false); setAssistantOpen(true); }}><span className="grid size-9 place-items-center rounded-lg border border-ctp-mauve/25 bg-ctp-mauve/10 text-ctp-mauve"><Sprout className="size-5" aria-hidden="true" /></span><span className="min-w-0"><strong className="block">BuildYourself</strong><span className="block text-xs font-normal text-ctp-subtext1">长期目标与行动管理</span></span><Sparkles className="ml-auto size-4 text-ctp-mauve" /></Button>
    <Button className="transition-transform duration-200 motion-safe:hover:scale-[1.05]" onClick={() => { setNavOpen(false); session.startNewGoalDraft(); }}><Plus /> 新建长期目标</Button>
    <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis]} onDragEnd={handleNavDragEnd}>
      <SortableContext items={orderedNav.map(item => item.label)} strategy={verticalListSortingStrategy}>
        <nav aria-label="主导航" className="space-y-1">
          {orderedNav.map(item => (
            <SortableNavItem
              key={item.label}
              item={item}
              onSelect={() => {
                setNavOpen(false);
                void item.run();
              }}
            />
          ))}
        </nav>
      </SortableContext>
    </DndContext>
    <Button variant="ghost" className="justify-start" onClick={() => void openConfig()}><Settings />模型配置</Button>
    <Separator />
    <div className="flex items-center justify-between px-2 text-xs text-ctp-subtext1"><span>我的长期目标</span><span>{snapshot.goals.length}</span></div>
    <Scroller className="min-h-0 flex-1">{snapshot.goals.map(goal => <Button key={goal.id} variant="ghost" className={`h-auto w-full justify-start py-2 text-left ${(route.view === 'goal' || route.view === 'attribute') && route.goalId === goal.id ? 'border-l-2 border-l-ctp-mauve bg-ctp-crust text-foreground ring-1 ring-inset ring-ctp-surface0' : ''}`} onClick={() => { setNavOpen(false); void session.navigate({ view: 'goal', goalId: goal.id }); }}><Target /><span className="min-w-0"><strong className="block truncate">{goal.title}</strong><small className="text-ctp-subtext1">{goal.attributes.length} 个属性</small></span></Button>)}</Scroller>
    <Status variant="success"><StatusIndicator /><StatusLabel>{memoryMode ? '前端模拟模式 · 数据仅存内存' : '已连接 /api/v2'}</StatusLabel></Status>
    <div className="flex items-center justify-between border-t pt-3 text-sm"><span className="truncate">{user.username}</span><Button variant="ghost" size="sm" onClick={() => void fetch('/api/auth/logout', { method: 'POST' }).then(() => window.location.assign('/'))}><LogOut />退出</Button></div>
  </div>;

  return (
    <main className="min-h-screen bg-background lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-screen border-r border-ctp-surface0 bg-ctp-mantle lg:block">{sidebar}</aside>
      <Sheet open={navOpen} onOpenChange={setNavOpen}><SheetContent side="left" className="w-72 border-ctp-surface0 bg-ctp-mantle p-0"><SheetTitle className="sr-only">主导航</SheetTitle><SheetDescription className="sr-only">选择工作空间视图</SheetDescription>{sidebar}</SheetContent></Sheet>
      <section className="min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-2 border-b bg-background/95 px-4 backdrop-blur sm:px-8">
          <div className="flex min-w-0 items-center gap-2 text-sm text-ctp-subtext1"><Button variant="ghost" size="icon" className="lg:hidden" aria-label="打开导航" onClick={() => setNavOpen(true)}><Menu /></Button>{canNavigateBack(snapshot.navigation) && <Button variant="ghost" size="sm" onClick={() => void session.goBack()}><ArrowLeft />返回</Button>}<span className="truncate">工作空间 / <b className="text-foreground">{routeTitle(route)}</b></span></div>
          <Button variant="outline" size="sm" onClick={() => session.openGoalDraftDrawer()}><Sparkles />{snapshot.activeDraft ? `继续目标草稿 (v${snapshot.activeDraft.draft.revision})` : '目标澄清'}</Button>
        </header>
        <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-8 sm:py-10">
          {snapshot.booting && <p className="text-sm text-ctp-subtext1">正在同步最新业务状态…</p>}
          <ErrorBanner error={snapshot.globalError} />

          {route.view === 'today' && <TodayView session={session} snapshot={snapshot} />}
          {route.view === 'weekly-plan' && (
            <WeeklyPlanView weekStart={route.weekStart} session={session} snapshot={snapshot} />
          )}
          {route.view === 'goals' && <GoalsView session={session} snapshot={snapshot} />}
          {route.view === 'goal' && (
            <GoalDetailView goalId={route.goalId} session={session} snapshot={snapshot} />
          )}
          {route.view === 'attribute' && (
            <AttributeDetailView
              goalId={route.goalId}
              attributeId={route.attributeId}
              session={session}
              snapshot={snapshot}
            />
          )}
          {route.view === 'action' && (
            <ActionDetailView actionId={route.actionId} session={session} snapshot={snapshot} />
          )}
          {route.view === 'calendar' && (
            <CalendarView month={route.month} date={route.date} session={session} snapshot={snapshot} />
          )}
          {route.view === 'review' && (
            <WeeklyReviewView weekStart={route.weekStart} session={session} snapshot={snapshot} />
          )}
        </div>
      </section>

      {overlay.kind === 'goal-draft' && <GoalDraftDrawer session={session} snapshot={snapshot} />}
      {assistantOpen && <WorkspaceAssistantDrawer session={session} snapshot={snapshot} onClose={() => setAssistantOpen(false)} />}
      {configOpen && <div className="fixed inset-0 z-40 grid place-items-center bg-black/30 p-4" role="dialog" aria-modal="true" aria-label="模型配置"><div className="relative w-full max-w-lg rounded-2xl border bg-background p-6"><button className="absolute right-3 top-2 text-xl" aria-label="关闭配置" onClick={() => setConfigOpen(false)}>×</button>{piConfig ? <PiConfigPanel initial={piConfig} onSaved={() => { window.location.assign('/'); }} /> : <div className="space-y-4 text-sm text-ctp-subtext1">{configLoading ? <p>正在读取模型配置…</p> : configError ? <><p role="alert" className="text-ctp-red">{configError}</p><button className="rounded-lg bg-ctp-mauve px-4 py-2 text-white" onClick={() => void openConfig()}>重试</button></> : null}</div>}</div></div>}
      {overlay.kind === 'feedback' && (
        <FeedbackModal
          actionId={overlay.actionId}
          actionTitle={overlay.actionTitle}
          defaultDate={overlay.defaultDate}
          session={session}
          snapshot={snapshot}
        />
      )}
      {overlay.kind === 'misc-detail' && (
        <MiscModal feedbackId={overlay.feedbackId} session={session} snapshot={snapshot} />
      )}
    </main>
  );
}

interface NavItemConfig {
  label: string;
  icon: ComponentType<{ className?: string }>;
  active: boolean;
  count?: number;
}

function SortableNavItem({
  item,
  onSelect,
}: {
  item: NavItemConfig;
  onSelect: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.label });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={isDragging ? 'relative z-10 cursor-grabbing rounded-lg bg-background shadow-md ring-1 ring-ctp-mauve/40' : 'cursor-grab'}
    >
      <Button
        variant="ghost"
        aria-current={item.active ? 'page' : undefined}
        className={`w-full justify-start transition-colors duration-200 ${item.active ? 'border-l-2 border-l-ctp-mauve bg-ctp-crust text-foreground ring-1 ring-inset ring-ctp-surface0 hover:bg-ctp-crust hover:text-foreground' : 'hover:bg-background hover:text-ctp-mauve'}`}
        onClick={onSelect}
      >
        <GripVertical aria-hidden="true" className="size-3 opacity-50" />
        <item.icon />
        {item.label}
        {item.count !== undefined && <Badge variant="outline" className="ml-auto">{item.count}</Badge>}
      </Button>
    </div>
  );
}
