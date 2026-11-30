# v0.2 行动反馈与详情接口

`POST /api/v2/action-feedback` 是统一的行动反馈提交入口，接收 `{ message, actionId?, performedOn?, idempotencyKey }`：

- **传入非空 `actionId`**：评估当前至少出现在一份已确认每周规划中的计划内行动（`kind: "planned_action"`, `source: "planned"`）。`performedOn` 可选（`YYYY-MM-DD`）。
- **省略 `actionId`（`undefined` / `null`）**：评估计划外事情。若省略 `performedOn`，默认按 `Asia/Shanghai` 时区取当天日期（`YYYY-MM-DD`）；若传入则校验 `YYYY-MM-DD`。有有效属性收益时记录为计划外行动（`kind: "unplanned_action"`, `source: "unplanned"`），按 `performedOn` 归入月历、每日安排与对应周复盘；无属性收益时记录为杂项（`kind: "misc"`, `source: "misc"`），保留原始反馈与评估结果，不改变任何目标属性进度，也不会出现在月历与每日安排中。

接口返回反馈 `id`、分类（`kind` / `source`）、关联行动或杂项摘要（`action` / `misc`）、评估（`assessment: { completion, confidence, reply }`）、`performedOn`、`submittedAt`、本次实际计入的 `contributions` 以及 `idempotent` 标识。重复提交相同 `idempotencyKey` 与请求内容返回 `200` 并复用已保存结果；相同 `idempotencyKey` 配不同请求内容返回 `409`。事务在写入前再次检查幂等键、行动版本和属性关联，防止并发重试重复增加属性进度。

`GET /api/v2/action-feedback/{id}` 可回读包含计划内行动、计划外行动与杂项在内的原始反馈、分类、关联行动或杂项摘要、Agent 评估和本次贡献。`GET /api/v2/actions/{id}` 返回行动详情（含 `actionId`、`source`、`scheduledDate`、`performedOn`、`submittedAt`、`goals`、`goalIds`、`attributeIds`、`completionFraction`/`completion` 与相关 `feedback` 列表；杂项不作为行动返回）。`GET /api/v2/goals/{id}/attributes/{attributeId}/contributions` 可追溯各笔属性增量。

Agent 返回 `completion`、`confidence`、简短 `reply` 和属性累计贡献基数。当前实现暂按 0–1 的比率处理完成度、置信度和属性贡献基数，并以三者乘积作为该行动对该属性的累计目标值；服务端只入账超过该行动该属性既有累计值的增量。该可解释规则用于兑现部分完成和跨周不重复入账的业务边界，不表示 v0.2 已最终确定量表、权重或贡献公式。

行动评估使用已配置的 PI CLI：`BUILDYOURSELF_PI_BIN` 和可选 `BUILDYOURSELF_AGENT_MODEL`。测试中的可控 Agent 只验证 HTTP 持久化边界，不代表真实模型效果。真实 PI 接口烟测通过设置 `RUN_PI_AGENT_SMOKE=1` 显式运行，常规测试默认跳过。
