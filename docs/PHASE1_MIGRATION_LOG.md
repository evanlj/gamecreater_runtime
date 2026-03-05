# Phase 1 迁移日志（逐文件）

> 更新时间：2026-03-04 15:20:00 +08:00  
> 目标：完成 runtime 最小主链路迁移（submit → queue → worker → task event → run event）

## 1. 迁移文件清单

| 新文件 | 参考来源（原项目） | 迁移说明 |
|---|---|---|
| `src/core/task/types.ts` | `src/lib/task/types.ts` | 保留任务状态/事件协议，替换为游戏域目标的最小 task type 集合 |
| `src/core/run-runtime/types.ts` | `src/lib/run-runtime/types.ts` | 保留 run 状态与事件 contract，便于后续接 API 与 SSE |
| `src/core/common/id.ts` | 新增 | 统一 ID 生成，替代 DB 自增 |
| `src/core/task/store.ts` | `src/lib/task/service.ts`（语义参考） | 内存版 Task Store，支持 dedupe / 状态机更新 |
| `src/core/run-runtime/service.ts` | `src/lib/run-runtime/service.ts` | 内存版 Run Store + 事件投影 |
| `src/core/run-runtime/task-bridge.ts` | `src/lib/run-runtime/task-bridge.ts` | Task SSE 到 Run 事件桥接 |
| `src/core/run-runtime/publisher.ts` | `src/lib/run-runtime/publisher.ts`（能力参考） | 发布 run 事件并通知订阅者 |
| `src/core/task/event-bus.ts` | `src/lib/task/publisher.ts` | 内存版 Task Event Bus + mirror 到 run |
| `src/core/task/queue.ts` | `src/lib/task/queues.ts` | text-only 内存队列，串行消费 |
| `src/core/task/submitter.ts` | `src/lib/task/submitter.ts` | 保留 submit 主流程，去掉计费/DB 依赖 |
| `src/core/workers/handlers/runtime-smoke.ts` | 新增 | 验证链路 handler |
| `src/core/workers/text.worker.ts` | `src/lib/workers/text.worker.ts` | handler 分发 + 任务生命周期发布 |
| `src/core/bootstrap/create-runtime.ts` | 新增 | runtime 装配器（依赖注入入口） |
| `src/index.ts` | 新增 | 对外统一导出入口 |

## 2. 注释策略（你要求的“详细注释说明”）

每个迁移文件已加两层注释：

1) **文件头注释**（必有）
- 标明“迁移来源文件路径”
- 标明“迁移差异/删减点”
- 标明“阶段目标和边界”

2) **关键逻辑注释**（必有）
- 状态机流转点（task/run）
- 事件桥接点（task -> run）
- 错误路径（显式失败，不静默）
- 阶段性取舍（为何先内存实现）

## 3. 当前可用能力

- 可创建任务并触发异步消费
- 可发布 task lifecycle 事件
- 可桥接生成 run 事件并追踪 seq
- 可查询 run/task 内存态（通过 runtime 对象）

## 4. 尚未迁移（阶段 2+）

- GameSpec 业务 handler（idea/screenshot）
- HTTP 路由与 SSE API 层（Next.js route）
- 持久化（MySQL/Redis/BullMQ）
- Unity/微信小游戏约束字段校验器

