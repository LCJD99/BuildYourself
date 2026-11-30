# v2 周复盘接口

周复盘只针对已确认的每周规划，按两步完成：

1. `POST /api/v2/weekly-reviews`：接收星期一日期 `weekStart`。系统读取本周已确认规划、行动完成度与反馈、计划外行动与杂项，调用 PI Agent 生成并保存本周总结 `summary`，使复盘处于可提交意见状态（`status: 'awaiting_feedback'`、`canSubmitFeedback: true`），此时尚未生成下周规划草稿。若 `weekStart` 无效返回 400，若该周没有已确认规划返回 409。
2. `POST /api/v2/weekly-reviews/{weekStart}/feedback`：接收用户对本周和下周的自然语言意见（`weekFeedback` + `nextWeekFeedback`，或统一 `message`），保存意见后结合已保存的总结和本周未完成行动（完成度为 `null` 或小于 1 的行动沿用原 `actionId`）调用 PI Agent 生成下周每周规划草稿，写入 `v2_weekly_plans` 版本表，更新复盘状态为 `draft_generated` 并记录 `nextWeekStart`、`planId`、`revision`。提交意见与下周规划生效保持为两个独立业务步骤。

`GET /api/v2/weekly-reviews/{weekStart}` 可在新请求中读取已保存的总结、用户意见、复盘状态及下周规划引用（并在草稿已生成时附带 `nextWeekPlan` 快照）。下周草稿的修改与确认统一通过 `/api/v2/weekly-plans/{nextWeekStart}/draft/messages` 和 `/api/v2/weekly-plans/{nextWeekStart}/draft/confirm` 完成，并发修改时返回 409，确认下周规划前旧周已确认规划仍可回看。

旧数据库中的 `v2_weekly_reviews` 若仍带早期 `NOT NULL` 约束，服务端会在打开时通过 `PRAGMA table_info` 检查并安全重建表结构，保留既有记录并允许先保存总结再补充意见。

跨周贡献使用行动反馈 API 的累计贡献记录，延续行动继续反馈时只计入超出已记录累计值的部分。计算口径仍为规格中的暂定方案，不在此固化新的贡献公式。
