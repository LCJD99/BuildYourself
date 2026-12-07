/** Pure frontend domain types aligned with BuildYourself v0.2 API schema. */

export type GoalConstraints = {
  status: 'confirmed' | 'needs_clarification';
  items: string[];
};

export type DraftAttribute = {
  id?: string;
  name: string;
  description: string;
};

export type DraftMessage = {
  role: 'user' | 'assistant';
  message: string;
  createdAt: string;
};

export type GoalDraft = {
  id: string;
  revision: number;
  sourceIntent: string;
  title: string;
  description: string;
  constraints: GoalConstraints;
  attributes: DraftAttribute[];
  clarifyingQuestions: string[];
  transcript: DraftMessage[];
  state: 'draft' | 'confirmed';
  confirmedGoalId: string | null;
  updatedAt: string;
};

export type GoalDraftValidation = {
  ready: boolean;
  issues: string[];
};

export type GoalDraftResult = {
  draft: GoalDraft;
  reply: string;
  validation: GoalDraftValidation;
};

export type GoalDraftSnapshot = {
  draft: GoalDraft;
  validation: GoalDraftValidation;
};

export type GoalAttribute = {
  id: string;
  name: string;
  description: string;
  progress: number;
};

export type Goal = {
  id: string;
  sourceDraftId: string;
  sourceIntent: string;
  title: string;
  description: string;
  constraints: GoalConstraints;
  attributes: GoalAttribute[];
  state: 'enabled';
  createdAt: string;
};

export type ActionGoalSummary = {
  id: string;
  title: string;
  attributes: Array<{ id: string; name: string }>;
};

export type WeeklyPlanAction = {
  actionId: string;
  title: string;
  description: string;
  scheduledDate: string;
  goalIds: string[];
  attributeIds: string[];
  goals: ActionGoalSummary[];
};

export type WeeklyPlan = {
  id: string;
  weekStart: string;
  revision: number;
  activeRevision: number | null;
  status: 'draft' | 'confirmed' | 'superseded';
  actions: WeeklyPlanAction[];
  reply: string;
  userMessage: string | null;
  createdAt: string;
};

export type WeeklyPlanGenerationStatus = 'not_started' | 'generating' | 'ready' | 'failed';

export type WeeklyPlanGeneration = {
  status: WeeklyPlanGenerationStatus;
  goalId: string;
  weekStart: string;
  attempts: number;
  error: string | null;
  planId: string | null;
  updatedAt: string | null;
  plan?: WeeklyPlan;
};

export type WeeklyPlanWeekGeneration = {
  status: WeeklyPlanGenerationStatus;
  weekStart: string;
  error: string | null;
  planId: string | null;
  updatedAt: string | null;
  goals: WeeklyPlanGeneration[];
};

export type GoalConfirmationResult = {
  goalId: string;
  weekStart: string;
  goal: Goal;
  weeklyPlanGeneration: WeeklyPlanGeneration;
};

export type WeeklyPlanBundle = {
  weekStart: string;
  plan: WeeklyPlan | null;
  draft: WeeklyPlan | null;
  activePlan: WeeklyPlan | null;
  activeRevision: number | null;
  versions: WeeklyPlan[];
  generation: WeeklyPlanWeekGeneration;
};

export type GoalWeeklyPlansBundle = {
  generation: WeeklyPlanGeneration;
  plan: WeeklyPlan | null;
  draft: WeeklyPlan | null;
  activePlan: WeeklyPlan | null;
  activeRevision: number | null;
  versions: WeeklyPlan[];
};

export type GoalWeeklyPlanRetryResult = {
  generation: WeeklyPlanGeneration;
  plan: WeeklyPlan;
};

export type WeeklyPlanDraftMessageResult = {
  weekStart: string;
  plan: WeeklyPlan;
  reply: string;
  generation: WeeklyPlanWeekGeneration;
};

export type ActionAssessment = {
  completion: number;
  confidence: number;
  reply: string;
};

export type AttributeContributionDelta = {
  id: string;
  goalId: string;
  attributeId: string;
  amount: number;
  cumulativeAmount: number;
};

export type AttributeContributionRecord = AttributeContributionDelta & {
  actionId: string;
  feedbackId: string;
  message: string;
  performedOn: string | null;
  submittedAt: string;
  assessment: ActionAssessment;
};

export type LinkedActionSummary = {
  actionId: string;
  title: string;
  description: string;
  source: 'planned' | 'unplanned';
  scheduledDate: string | null;
  performedOn: string | null;
  goals: ActionGoalSummary[];
  goalIds: string[];
  attributeIds: string[];
};

export type LinkedMiscSummary = {
  id: string;
  title: string;
  message: string;
  performedOn: string;
  submittedAt: string;
};

export type ActionFeedback = {
  id: string;
  kind: 'planned_action' | 'unplanned_action' | 'misc';
  source: 'planned' | 'unplanned' | 'misc';
  actionId: string | null;
  message: string;
  performedOn: string | null;
  submittedAt: string;
  assessment: ActionAssessment;
  contributions: AttributeContributionDelta[];
  action: LinkedActionSummary | null;
  misc: LinkedMiscSummary | null;
  idempotent?: boolean;
};

export type ActionDetail = {
  actionId: string;
  title: string;
  description: string;
  source: 'planned' | 'unplanned';
  scheduledDate: string | null;
  performedOn: string | null;
  submittedAt: string | null;
  goals: ActionGoalSummary[];
  goalIds: string[];
  attributeIds: string[];
  weekStarts: string[];
  completion: number | null;
  feedback: ActionFeedback[];
};

export type CalendarMonth = {
  month: string;
  timeZone: string;
  dates: string[];
};

export type CalendarAction = {
  actionId: string;
  title: string;
  description: string;
  scheduledDate: string | null;
  performedOn: string | null;
  submittedAt: string | null;
  source: 'planned' | 'unplanned';
  goals: ActionGoalSummary[];
  completion: number | null;
};

export type CalendarDay = {
  date: string;
  timeZone: string;
  actions: CalendarAction[];
};

export type WeeklyReview = {
  id: string;
  weekStart: string;
  status: 'awaiting_feedback' | 'draft_generated';
  summary: string;
  weekFeedback: string | null;
  nextWeekFeedback: string | null;
  nextWeekStart: string;
  planId: string | null;
  revision: number | null;
  canSubmitFeedback: boolean;
  createdAt: string;
  updatedAt: string;
};

export type WeeklyReviewSnapshot = {
  review: WeeklyReview;
  nextWeekPlan: WeeklyPlanBundle | null;
};

export type SubmitActionFeedbackInput = {
  message: string;
  idempotencyKey: string;
  actionId?: string | null;
  performedOn?: string | null;
};

export type WeeklyReviewFeedbackInput =
  | { weekFeedback: string; nextWeekFeedback: string }
  | { message: string };

/** Single deep gateway interface hiding v0.2 HTTP transport and DTO quirks. */
export interface V2Gateway {
  // Goal drafts & goals
  createGoalDraft(message: string, onReply?: (reply: string) => void): Promise<GoalDraftResult>;
  sendGoalDraftMessage(draftId: string, message: string, revision: number, onReply?: (reply: string) => void): Promise<GoalDraftResult>;
  getGoalDraft(draftId: string): Promise<GoalDraftSnapshot>;
  deleteGoalDraft(draftId: string): Promise<{ id: string }>;
  confirmGoalDraft(draftId: string, revision: number): Promise<GoalConfirmationResult>;
  listGoals(): Promise<Goal[]>;
  getGoal(goalId: string): Promise<Goal>;
  getGoalWeeklyPlans(goalId: string, weekStart?: string): Promise<GoalWeeklyPlansBundle>;
  retryGoalWeeklyPlan(goalId: string, weekStart?: string): Promise<GoalWeeklyPlanRetryResult>;
  listAttributeContributions(goalId: string, attributeId: string): Promise<AttributeContributionRecord[]>;

  // Weekly plans & calendar queries
  getWeeklyPlan(weekStart: string): Promise<WeeklyPlanBundle>;
  sendWeeklyPlanMessage(weekStart: string, message: string, revision: number): Promise<WeeklyPlanDraftMessageResult>;
  restoreWeeklyPlanDraft(weekStart: string, revision: number): Promise<WeeklyPlanBundle>;
  confirmWeeklyPlan(weekStart: string, revision: number): Promise<WeeklyPlanBundle>;
  getCalendarMonth(month: string, timeZone?: string): Promise<CalendarMonth>;
  getCalendarDay(date: string, timeZone?: string): Promise<CalendarDay>;

  // Action feedback & action detail
  submitActionFeedback(input: SubmitActionFeedbackInput): Promise<ActionFeedback>;
  getActionFeedback(feedbackId: string): Promise<ActionFeedback>;
  getAction(actionId: string): Promise<ActionDetail>;

  // Weekly reviews
  createWeeklyReview(weekStart: string): Promise<WeeklyReviewSnapshot>;
  getWeeklyReview(weekStart: string): Promise<WeeklyReviewSnapshot>;
  submitWeeklyReviewFeedback(weekStart: string, input: WeeklyReviewFeedbackInput): Promise<WeeklyReviewSnapshot>;
}
