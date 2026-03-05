# Phase 2 迁移日志（GameSpec：想法/截图 -> 详细设计）

> 更新时间：2026-03-04 16:05:00 +08:00

## 1) 新增/改动文件

| 文件 | 类型 | 说明 |
|---|---|---|
| `src/features/game-design/contracts.ts` | 新增 | `spec-from-idea` / `spec-from-screenshot` 输入 contract 与严格校验 |
| `src/features/game-design/game-spec-schema.ts` | 新增 | `GameSpec v1` 类型 + 运行时 schema 校验 |
| `src/features/game-design/spec-generator.ts` | 新增 | 规则驱动的 GameSpec 生成器（可复现/可测试） |
| `src/features/game-design/worker-handlers/game-spec-from-idea.ts` | 新增 | idea -> GameSpec handler |
| `src/features/game-design/worker-handlers/game-spec-from-screenshot.ts` | 新增 | screenshot(含 visionSummary) -> GameSpec handler |
| `src/features/game-design/api-submit.ts` | 新增 | “API 层”提交适配器（将 contract 转 submitTask） |
| `src/core/workers/text.worker.ts` | 修改 | 注册 `GAME_SPEC_FROM_IDEA` / `GAME_SPEC_FROM_SCREENSHOT` handler |
| `src/index.ts` | 修改 | 对外导出 Stage2 能力 |
| `README.md` | 修改 | 补充阶段2快速使用示例 |

## 2) 关键架构说明

1. **保持主链路不变**  
`submitTask -> queue -> worker -> taskEvent -> runEvent` 仍是唯一执行路径，避免旁路实现。

2. **Schema-first**  
worker 输出先 `validateGameSpecV1`，不通过就抛错，禁止“半结构化”结果进入后续链路。

3. **截图输入显式约束**  
当前不做图片解析，必须由上游提供 `visionSummary`，避免伪造“自动识别成功”。

## 3) 当前已知边界

- 生成逻辑是规则驱动（关键词推断），不是 LLM 推理；
- 未接数据库持久化，仍是内存态；
- 未接 HTTP route（目前通过函数式 API 调用）。

