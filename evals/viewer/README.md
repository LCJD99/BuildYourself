# Eval Trace Viewer

独立、零依赖的本地调试服务，读取 `evals/runs/*.jsonl`，不接入主应用，也不调用模型。

```sh
npm --prefix evals/viewer start
```

打开 http://127.0.0.1:8787 。可用 `PORT=9000 npm --prefix evals/viewer start` 更换端口。

- 自动列出运行文件，显示硬通过率、失败数、基础设施错误和 p50/p95 延迟。
- 按通过、失败、解析错误和基础设施错误筛选，搜索用例、输入、回复或错误。
- 阅读完整对话、目标草稿、硬检查与原始 JSON。
- 只监听本机地址；快照可能包含输入数据，不要暴露到公网。
