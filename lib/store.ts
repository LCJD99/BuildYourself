import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { defaultEvidenceRequirements, Evidence, EvidenceLevel, EvidenceNodeId, EvidenceSnapshot, isEvidenceLevel, isMinimumEvidenceLevel, MinimumEvidenceLevel, NodeId, nodes, TaskExecution } from './model';

export function openDatabase() {
  const path = resolve(/* turbopackIgnore: true */ process.env.BUILDYOURSELF_DB || './data/graph.sqlite');
  mkdirSync(dirname(path), { recursive: true });
  const d = new DatabaseSync(path);
  d.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS evidence (id TEXT PRIMARY KEY, text TEXT NOT NULL, source TEXT NOT NULL, reference TEXT NOT NULL, observed_at TEXT NOT NULL, created_at TEXT NOT NULL, report_submitted INTEGER, latency_ms REAL, benchmark_complete INTEGER, level TEXT NOT NULL DEFAULT 'E1');
    CREATE TABLE IF NOT EXISTS evidence_links (evidence_id TEXT NOT NULL REFERENCES evidence(id), node_id TEXT NOT NULL, PRIMARY KEY(evidence_id,node_id));
    CREATE TABLE IF NOT EXISTS evidence_revisions (id TEXT PRIMARY KEY, evidence_id TEXT NOT NULL REFERENCES evidence(id), changed_at TEXT NOT NULL, before_json TEXT NOT NULL, after_json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
      service_unlocked INTEGER NOT NULL DEFAULT 0, service_unlocked_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL, expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_pi_configs (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      base_url TEXT NOT NULL, model TEXT NOT NULL, api_key TEXT NOT NULL,
      verified_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );`);
  const columns = d.prepare('PRAGMA table_info(evidence)').all() as { name: string }[];
  if (!columns.some(column => column.name === 'level')) d.exec("ALTER TABLE evidence ADD COLUMN level TEXT NOT NULL DEFAULT 'E1'");
  if (!columns.some(column => column.name === 'goal_plan_id')) d.exec('ALTER TABLE evidence ADD COLUMN goal_plan_id TEXT');
  if (!columns.some(column => column.name === 'goal_action_id')) d.exec('ALTER TABLE evidence ADD COLUMN goal_action_id TEXT');
  const ownedTables = ['v2_goal_drafts', 'v2_goals', 'v2_goal_attributes', 'v2_weekly_plans', 'v2_weekly_plan_versions',
    'v2_weekly_plan_generation', 'v2_weekly_reviews', 'v2_action_feedback', 'v2_attribute_contributions', 'v2_unplanned_action_kinds', 'payment_orders'];
  for (const table of ownedTables) {
    if (!d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) continue;
    const fields = d.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!fields.some(field => field.name === 'user_id')) d.exec(`ALTER TABLE ${table} ADD COLUMN user_id TEXT NOT NULL DEFAULT ''`);
  }
  const compositeKeys: Record<string, { replacements: Array<[string, string]>; appendConstraint?: string }> = {
    v2_goal_drafts: { replacements: [['UNIQUE(source_draft_id)', 'UNIQUE(user_id, source_draft_id)']] },
    v2_goals: {
      replacements: [['source_draft_id TEXT NOT NULL UNIQUE', 'source_draft_id TEXT NOT NULL']],
      appendConstraint: 'UNIQUE(user_id, source_draft_id)',
    },
    v2_goal_attributes: { replacements: [['UNIQUE(goal_id, name)', 'UNIQUE(user_id, goal_id, name)']] },
    v2_weekly_plans: {
      replacements: [['week_start TEXT NOT NULL UNIQUE', 'week_start TEXT NOT NULL']],
      appendConstraint: 'UNIQUE(user_id, week_start)',
    },
    v2_weekly_plan_generation: { replacements: [['PRIMARY KEY(goal_id, week_start)', 'PRIMARY KEY(user_id, goal_id, week_start)']] },
    v2_weekly_reviews: {
      replacements: [['week_start TEXT PRIMARY KEY', 'week_start TEXT NOT NULL']],
      appendConstraint: 'PRIMARY KEY(user_id, week_start)',
    },
    v2_action_feedback: {
      replacements: [['idempotency_key TEXT NOT NULL UNIQUE', 'idempotency_key TEXT NOT NULL']],
      appendConstraint: 'UNIQUE(user_id, idempotency_key)',
    },
  };
  for (const [table, { replacements, appendConstraint }] of Object.entries(compositeKeys)) {
    const existing = d.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(table) as { sql: string } | undefined;
    if (!existing || replacements.every(([before]) => !existing.sql.includes(before))) continue;
    let definition = existing.sql;
    for (const [before, after] of replacements) definition = definition.replace(before, after);
    definition = definition.replace(/user_id TEXT NOT NULL(?! DEFAULT)/, "user_id TEXT NOT NULL DEFAULT ''");
    if (!/^\s*user_id\s+TEXT/m.test(definition) && !definition.includes(', user_id TEXT')) definition = definition.replace(/\)\s*$/, ", user_id TEXT NOT NULL DEFAULT ''\n)");
    if (appendConstraint && !definition.includes(appendConstraint)) definition = definition.replace(/\)\s*$/, `, ${appendConstraint}\n)`);
    const next = `${table}_user_migration`;
    d.exec('PRAGMA foreign_keys=OFF');
    d.exec('BEGIN IMMEDIATE');
    try {
      d.exec(definition.replace(`CREATE TABLE ${table}`, `CREATE TABLE ${next}`).replace(`CREATE TABLE IF NOT EXISTS ${table}`, `CREATE TABLE ${next}`));
      const fields = (d.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(field => `"${field.name}"`).join(',');
      d.exec(`INSERT INTO ${next} (${fields}) SELECT ${fields} FROM ${table}; DROP TABLE ${table}; ALTER TABLE ${next} RENAME TO ${table}; COMMIT;`);
    } catch (error) {
      d.exec('ROLLBACK');
      throw error;
    } finally { d.exec('PRAGMA foreign_keys=ON'); }
  }
  return d;
}
const validId = (id: unknown): id is NodeId => nodes.some(n => n.id === id);
const evidenceNodeId = (id: unknown): id is EvidenceNodeId => id === 'task' || id === 'milestone';
export function getContext(): NodeId { const d=openDatabase(); try { const row=d.prepare("SELECT value FROM settings WHERE key='context'").get() as {value:string}|undefined; return validId(row?.value) ? row.value : 'task'; } finally {d.close();} }
export function setContext(id: unknown) { if (!validId(id)) throw new Error('无效的对象'); const d=openDatabase(); try {d.prepare("INSERT INTO settings VALUES ('context', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(id);} finally {d.close();} }
export function getTaskExecution(): TaskExecution { const d=openDatabase(); try { const row=d.prepare("SELECT value FROM settings WHERE key='taskCompletedAt'").get() as {value:string}|undefined; return {completedAt:row && Number.isFinite(Date.parse(row.value)) ? row.value : null}; } finally {d.close();} }
export function setTaskExecution(completed: boolean): TaskExecution {
  if (typeof completed !== 'boolean') throw new Error('无效的执行状态');
  const d=openDatabase();
  try {
    if (!completed) d.prepare("DELETE FROM settings WHERE key='taskCompletedAt'").run();
    else {
      const existing=d.prepare("SELECT value FROM settings WHERE key='taskCompletedAt'").get() as {value:string}|undefined;
      if (!existing) d.prepare("INSERT INTO settings VALUES ('taskCompletedAt', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(new Date().toISOString());
    }
  } finally {d.close();}
  return getTaskExecution();
}
export function getEvidenceRequirements(): Record<EvidenceNodeId, MinimumEvidenceLevel> {
  const d=openDatabase();
  try {
    const row=d.prepare("SELECT key, value FROM settings WHERE key IN ('minimumEvidence:task','minimumEvidence:milestone')").all() as {key:string;value:string}[];
    const saved=new Map(row.map(item=>[item.key,item.value]));
    return {
      task: isMinimumEvidenceLevel(saved.get('minimumEvidence:task')) ? saved.get('minimumEvidence:task') as MinimumEvidenceLevel : defaultEvidenceRequirements.task,
      milestone: isMinimumEvidenceLevel(saved.get('minimumEvidence:milestone')) ? saved.get('minimumEvidence:milestone') as MinimumEvidenceLevel : defaultEvidenceRequirements.milestone,
    };
  } finally {d.close();}
}
export function setEvidenceRequirement(id: unknown, level: unknown): void {
  if (!evidenceNodeId(id) || !isMinimumEvidenceLevel(level)) throw new Error('无效的证据要求');
  const d=openDatabase();
  try { d.prepare("INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(`minimumEvidence:${id}`, level); } finally {d.close();}
}
export function readEvidence(database: DatabaseSync): Evidence[] {
  const rows=database.prepare('SELECT * FROM evidence ORDER BY created_at DESC').all() as Record<string, unknown>[];
  const links=database.prepare('SELECT node_id FROM evidence_links WHERE evidence_id=?');
  const revisions=database.prepare('SELECT changed_at, before_json, after_json FROM evidence_revisions WHERE evidence_id=? ORDER BY changed_at DESC');
  return rows.map(r=>{
    const linked=new Set((links.all(String(r.id)) as {node_id:NodeId}[]).map(x=>x.node_id));
    const history=(revisions.all(String(r.id)) as {changed_at:string;before_json:string;after_json:string}[]).map(revision=>({
      changedAt: revision.changed_at,
      before: JSON.parse(revision.before_json) as EvidenceSnapshot,
      after: JSON.parse(revision.after_json) as EvidenceSnapshot,
    }));
    return {
      id:String(r.id),
      text:String(r.text),
      source:String(r.source),
      reference:String(r.reference),
      observedAt:String(r.observed_at),
      createdAt:String(r.created_at),
      links:nodes.filter(node=>linked.has(node.id)).map(node=>node.id),
      goalPlanId:r.goal_plan_id === null || r.goal_plan_id === undefined ? null : String(r.goal_plan_id),
      goalActionId:r.goal_action_id === null || r.goal_action_id === undefined ? null : String(r.goal_action_id),
      level:isEvidenceLevel(r.level)?r.level:'E1',
      reportSubmitted:r.report_submitted===null?null:Boolean(r.report_submitted),
      latencyMs:r.latency_ms===null?null:Number(r.latency_ms),
      benchmarkComplete:r.benchmark_complete===null?null:Boolean(r.benchmark_complete),
      revisionCount:history.length,
      lastCorrectedAt:history[0]?.changedAt ?? null,
      revisions:history,
    };
  });
}
export function listEvidence(): Evidence[] { const d=openDatabase(); try { return readEvidence(d); } finally {d.close();} }
export type EvidenceInput = Omit<EvidenceSnapshot, 'id' | 'createdAt'>;
export function validateEvidenceInput(input: unknown): EvidenceInput {
  if (!input || typeof input !== 'object') throw new Error('无效的证据');
  const v=input as Record<string,unknown>;
  if (typeof v.text!=='string' || !v.text.trim() || typeof v.source!=='string' || !v.source.trim() || typeof v.reference!=='string' || !v.reference.trim() || typeof v.observedAt!=='string' || !Number.isFinite(Date.parse(v.observedAt))) throw new Error('请填写证据原文、来源、引用和有效时间');
  if (!Array.isArray(v.links) || !v.links.length || !v.links.every(validId) || new Set(v.links).size !== v.links.length) throw new Error('请选择有效的关联对象');
  const goalPlanId = v.goalPlanId === undefined || v.goalPlanId === null || v.goalPlanId === '' ? null : typeof v.goalPlanId === 'string' ? v.goalPlanId.trim() : (()=>{throw new Error('目标关联无效')})();
  const goalActionId = v.goalActionId === undefined || v.goalActionId === null || v.goalActionId === '' ? null : typeof v.goalActionId === 'string' ? v.goalActionId.trim() : (()=>{throw new Error('行动关联无效')})();
  if (goalPlanId !== null && (!goalPlanId || goalPlanId.length > 100)) throw new Error('目标关联无效');
  if (goalActionId !== null && (!goalActionId || goalActionId.length > 100)) throw new Error('行动关联无效');
  if (goalActionId && !goalPlanId) throw new Error('关联行动时必须同时选择目标');
  const level:EvidenceLevel = v.level === undefined ? 'E1' : isEvidenceLevel(v.level) ? v.level : (()=>{throw new Error('请选择有效的证据等级')})();
  if (![true,false,null].includes(v.reportSubmitted as boolean|null) || ![true,false,null].includes(v.benchmarkComplete as boolean|null) || !(v.latencyMs === null || (typeof v.latencyMs === 'number' && Number.isFinite(v.latencyMs) && v.latencyMs >= 0))) throw new Error('无效的核对结果');
  return {
    text: v.text,
    source: v.source,
    reference: v.reference,
    observedAt: new Date(v.observedAt).toISOString(),
    links: [...v.links] as NodeId[],
    goalPlanId,
    goalActionId,
    level,
    reportSubmitted: v.reportSubmitted as boolean | null,
    latencyMs: v.latencyMs as number | null,
    benchmarkComplete: v.benchmarkComplete as boolean | null,
  };
}
export function saveEvidence(input: unknown): Evidence {
  const value = validateEvidenceInput(input);
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const database = openDatabase();
  try {
    database.exec('BEGIN IMMEDIATE');
    validateEvidenceAssociation(database, value.goalPlanId ?? null, value.goalActionId ?? null);
    database.prepare(`INSERT INTO evidence
      (id,text,source,reference,observed_at,created_at,report_submitted,latency_ms,benchmark_complete,level,goal_plan_id,goal_action_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, value.text, value.source, value.reference, value.observedAt, createdAt,
        value.reportSubmitted === null ? null : Number(value.reportSubmitted), value.latencyMs,
        value.benchmarkComplete === null ? null : Number(value.benchmarkComplete), value.level,
        value.goalPlanId ?? null, value.goalActionId ?? null);
    const insertLink = database.prepare('INSERT INTO evidence_links VALUES (?,?)');
    for (const link of value.links) insertLink.run(id, link);
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  } finally {
    database.close();
  }
  return listEvidence().find(item => item.id === id)!;
}

export function validateEvidenceAssociation(database: DatabaseSync, goalPlanId: string | null, goalActionId: string | null) {
  if (!goalPlanId) {
    if (goalActionId) throw new Error('关联行动时必须同时选择目标');
    return;
  }
  const plansTable = database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='goal_plans'").get();
  if (!plansTable) throw new Error('所选目标不存在或尚未启用');
  const plan = database.prepare('SELECT status FROM goal_plans WHERE id=?').get(goalPlanId) as { status: string } | undefined;
  if (!plan || plan.status === 'draft') throw new Error('所选目标不存在或尚未启用');
  if (!goalActionId) return;
  const actionsTable = database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='goal_plan_actions'").get();
  if (!actionsTable) throw new Error('所选行动不属于该目标');
  const action = database.prepare('SELECT goal_plan_id FROM goal_plan_actions WHERE id=?').get(goalActionId) as { goal_plan_id: string } | undefined;
  if (!action || action.goal_plan_id !== goalPlanId) throw new Error('所选行动不属于该目标');
}
