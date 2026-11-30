# v2 计划外反馈说明

计划外反馈已统一合入 `POST /api/v2/action-feedback`（原 `/api/v2/unplanned-feedback` 独立路由已移除），详见 `docs/agents/v2-action-feedback.md`。

- 省略 `actionId` 提交 `{ message, performedOn?, idempotencyKey }` 时，服务端调用 PI Agent 评估内容及对已启用目标属性的收益；未传入 `performedOn` 时默认使用 `Asia/Shanghai` 当前日期。
- 有属性贡献时以 `kind: "unplanned_action"`、`source: "unplanned"` 保存为计划外行动，保留原始反馈、评估、目标/属性关联和贡献，并按 `performedOn` 出现在月历及每日安排中（`scheduledDate` 为 `null`）。
- 无属性贡献时以 `kind: "misc"`、`source: "misc"` 保存为杂项，不改变属性进度，可通过 `GET /api/v2/action-feedback/{id}` 回读。
