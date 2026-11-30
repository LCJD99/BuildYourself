# BuildYourself

BuildYourself is a single-user long-term **Goal** and **Action** management domain where users clarify **Goals** with an Agent, review **WeeklyPlans**, submit natural-language **ActionFeedback**, and reflect in **WeeklyReviews**.

## Language

**GoalDraft**:
An editable, versioned (`revision`) **Goal** proposal created from user intent, holding clarifying questions, constraints, and candidate **GoalAttributes** prior to confirmation.
_Avoid_: GoalPlan, DraftContract

**Goal**:
An enabled long-term objective with confirmed constraints and one or more **GoalAttributes**, produced when a **GoalDraft** is confirmed.
_Avoid_: GoalPlan, ActiveGoal

**GoalAttribute**:
A named evaluation dimension belonging to a **Goal** whose numeric progress advances only through recorded **AttributeContributions**.
_Avoid_: Attribute, Capability, Milestone

**AttributeContribution**:
A traceable progress increment on a single **GoalAttribute**, produced by an **ActionFeedback** assessment and linked to an **Action**.
_Avoid_: ProgressDelta, EvidenceScore

**WeeklyPlan**:
A Monday-anchored (`weekStart`) set of date-granular **Actions** across enabled **Goals**, distinguishing an editable versioned draft from the confirmed active schedule.
_Avoid_: DailyPlan, CapacitySchedule

**WeeklyPlanGeneration**:
The tracked generation status (`not_started`, `generating`, `ready`, `failed`) for producing a **WeeklyPlan** after **Goal** confirmation or **WeeklyReview** feedback.
_Avoid_: PlanJob, ScheduleRun

**Action**:
A concrete planned or unplanned activity identified by a stable `actionId` that can span multiple weeks and link many-to-many to **Goals** and **GoalAttributes**.
_Avoid_: Task, Todo, GoalPlanAction

**ActionFeedback**:
A natural-language execution report submitted with an idempotency key, evaluated by the Agent into completion/confidence scores and classified as a planned **Action**, an unplanned **Action**, or a **MiscRecord**.
_Avoid_: Evidence, CheckIn, FeedbackDialog

**MiscRecord**:
An unplanned **ActionFeedback** entry judged to have no benefit to any **GoalAttribute**, preserved for review without increasing any **GoalAttribute** progress.
_Avoid_: ExtraAction, UnlinkedTask

**WeeklyReview**:
A two-step Monday-anchored reflection containing an Agent summary of the week followed by user feedback that drives generation of the next **WeeklyPlan** draft.
_Avoid_: ReviewReport, MilestoneConfirmation
