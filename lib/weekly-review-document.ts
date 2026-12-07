import type { WeeklyPlanBundle, WeeklyReviewSnapshot } from '../app/v2/gateway/types';
import { formatWeekRangeCn } from '../app/v2/domain/calendar';

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

export function buildWeeklyReviewHtml(
  weekStart: string,
  reviewSnapshot: WeeklyReviewSnapshot | undefined,
  weeklyPlans: Record<string, WeeklyPlanBundle>,
) {
  const review = reviewSnapshot?.review;
  if (!review) return '';
  const nextPlan = reviewSnapshot?.nextWeekPlan ?? weeklyPlans[review.nextWeekStart] ?? null;
  const actions = nextPlan?.draft?.actions ?? nextPlan?.activePlan?.actions ?? [];
  const section = (title: string, content: string) => `<section><h2>${escapeHtml(title)}</h2>${content}</section>`;
  const text = (value: string | null) => value ? `<p>${escapeHtml(value).replace(/\n/g, '<br>')}</p>` : '<p class="muted">未填写</p>';
  const actionRows = actions.length
    ? `<table><thead><tr><th>日期</th><th>行动</th><th>关联目标</th></tr></thead><tbody>${actions.map(action => `<tr><td>${escapeHtml(action.scheduledDate)}</td><td><strong>${escapeHtml(action.title)}</strong><br><span class="muted">${escapeHtml(action.description)}</span></td><td>${escapeHtml(action.goals.map(goal => goal.title).join('、') || '—')}</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">尚未生成下周行动。</p>';
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>周复盘 · ${escapeHtml(formatWeekRangeCn(weekStart))}</title>
<style>
  :root{color-scheme:light}*{box-sizing:border-box}body{margin:0;background:#f4f4f7;color:#252432;font:15px/1.75 system-ui,-apple-system,"Segoe UI",sans-serif}
  main{max-width:860px;margin:32px auto;padding:48px 56px;background:white;border-radius:16px;box-shadow:0 8px 40px #2524320d}
  .eyebrow{color:#7c6bb0;font-size:12px;letter-spacing:.16em;font-weight:700}h1{font-size:30px;line-height:1.3;margin:12px 0 8px}h2{font-size:17px;margin:0 0 12px}
  .meta,.muted{color:#74717f}.meta{margin-bottom:32px}section{padding:24px 0;border-top:1px solid #e9e7ee}.summary{padding:20px 24px;background:#f6f3fc;border-left:3px solid #8b76c9;border-radius:0 10px 10px 0}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}.card{padding:16px 20px;background:#faf9fc;border-radius:10px}.card p{margin:0;white-space:pre-wrap}
  table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;vertical-align:top;padding:12px 10px;border-bottom:1px solid #eeecf2}th{color:#74717f;font-weight:600}td:first-child{white-space:nowrap;color:#74717f}
  footer{margin-top:24px;color:#8b8794;font-size:12px}.actions{display:flex;gap:8px;margin-bottom:16px}button{font:inherit;cursor:pointer;border:1px solid #ddd9e7;background:white;border-radius:8px;padding:7px 12px}
  @media(max-width:640px){main{margin:0;padding:28px 20px;border-radius:0}.grid{grid-template-columns:1fr}table{font-size:12px}th,td{padding:8px 4px}}
  @media print{body{background:white}main{margin:0;padding:0;max-width:none;box-shadow:none}.actions{display:none}section{break-inside:avoid}}
</style></head><body><main>
  <div class="actions"><button onclick="window.print()">打印 / 保存 PDF</button></div>
  <div class="eyebrow">BUILDYOURSELF · WEEKLY REVIEW</div>
  <h1>周复盘报告</h1>
  <div class="meta">${escapeHtml(formatWeekRangeCn(weekStart))} · ${review.status === 'draft_generated' ? '复盘完成' : '等待反馈'}</div>
  ${section('本周总结', `<div class="summary">${text(review.summary)}</div>`)}
  ${section('本周反馈', text(review.weekFeedback))}
  ${section('下周建议', text(review.nextWeekFeedback))}
  ${section(`下周行动安排${review.revision ? ` · 草稿 v${review.revision}` : ''}`, actionRows)}
  <footer>由 BuildYourself 根据已保存的复盘与规划数据生成 · ${escapeHtml(new Date().toLocaleString('zh-CN'))}</footer>
</main></body></html>`;
}
