# Phase 3 大模型细化改造日志（LLM Refiner）

> 更新时间：2026-03-04 19:10:00 +08:00

## 改造目标

将“玩家输入 -> GameSpec”从规则细化切换为大模型细化，同时保持结构化门禁：

- LLM 负责生成候选 `GameSpec`
- `validateGameSpecV1` 负责强校验（失败即中断）

## 变更清单

| 文件 | 变更 |
|---|---|
| `src/features/game-design/llm-refiner.ts` | 新增：LLM 请求、输出解析、schema 校验 |
| `src/features/game-design/worker-handlers/game-spec-from-idea.ts` | 改为调用 LLM Refiner |
| `src/features/game-design/worker-handlers/game-spec-from-screenshot.ts` | 改为调用 LLM Refiner |
| `src/index.ts` | 导出 `refineGameSpecWithLlm` |
| `tests/phase1-runtime.test.ts` | 增加 LLM mock 与配置缺失失败测试 |
| `README.md` | 增加 LLM 必需环境变量说明 |
| `web/server.js` | `/health` 增加 `llmConfigReady` 指示 |

## 关键设计

1. **零静默回退**
- 不配置 `GAME_SPEC_LLM_API_KEY` / `GAME_SPEC_LLM_MODEL` 直接失败；
- LLM 响应不是合法 JSON 或不符合 schema，直接失败。

2. **强结构化输出**
- 模型输出先解析 JSON，再执行 `validateGameSpecV1`；
- 若 `sourceType` 与输入不一致，直接失败。

3. **测试策略**
- 测试环境通过 `vi.stubGlobal('fetch', ...)` mock LLM；
- 避免依赖真实外网与真实模型，保证可重复测试。

