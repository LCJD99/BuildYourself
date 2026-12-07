# Agent evaluation MVP

从仓库根目录运行，Node 需满足 package.json 中的版本要求。使用现有 TypeScript 依赖的 ESM loader 转译生产文件，不复制 prompt 或 parser；通过生产 `proposeGoalDraft` 调用本机已认证的 pi。需显式指定模型，避免把默认模型误记为其他模型。

```sh
npm run eval -- run --agent goal-draft --suite smoke --model magpie/step/step-5 --concurrency 2
npm run eval -- run --agent goal-draft --suite all --model magpie/step/step-5 --repeat 2 --case vague-english
npm run eval -- grade --input evals/runs/example.jsonl --out evals/runs/regraded.jsonl
npm run eval -- compare --base evals/runs/example.jsonl --candidate evals/runs/regraded.jsonl
```

运行默认输出到忽略的 `evals/runs/`，`--out` 不覆盖已有文件；快照包含输入和期望，grade 不调用模型，默认只打印结果，可指定 `--out` 保存。统计中硬通过率分母排除 infra 错误但包含 parser 错误，infra 单独统计；耗时包括所有调用，p50/p95 使用 nearest-rank。compare 按 case ID 和 repeatIndex 对齐，并标注缺失或 infra；数据集、代码与模型 hash/标识供判断可比性。当前记录生产 parser 后输出，不能评估原始 JSON 格式，也不保存不可取得的原始响应；自然语言质量需按 rubric 人工复核。运行结果可能包含输入数据，不应提交或分享敏感数据。

新增 Agent 时建立版本化 cases 和 rubric，写一个接生产入口的 adapter 和对应 grader，保留快照中的输入、期望与版本；复用队列、JSONL 和 summary/compare 的思路，按新输出结构调整类型及断言。不要复制生产 prompt 或在同一进程并发修改不同模型的环境变量。
