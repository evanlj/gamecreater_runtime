# gamecreater_runtime 迁移蓝图（Unity + 微信小游戏 2D）

> 创建时间：2026-03-04 15:00:00 +08:00  
> 目标目录：`D:\openclaw-work\gamecreater\gamecreater_runtime`  
> 迁移策略：**先复用原项目可用能力，再逐步替换为游戏域实现（Strangler Fig）**

---

## 1) 问题定义

当前 `gamecreater` 主项目已具备成熟的异步任务编排能力（API → Queue → Worker → Run/SSE），但业务域以“影视/漫画生产”为主。  
目标是把“玩家想法/截图 → 游戏详细设计（GameSpec）→ 后续可落 Unity 2D & 微信小游戏”的能力，迁移到独立目录 `gamecreater_runtime`，并形成面向“游戏自动开发”的新系统骨架。

### 1.1 现状可复用资产（高价值）

- 任务提交/去重/路由：
  - `src/lib/task/submitter.ts`
  - `src/lib/task/types.ts`
  - `src/lib/llm-observe/route-task.ts`
- Worker 调度：
  - `src/lib/workers/text.worker.ts`
- 运行态可观测：
  - `src/lib/run-runtime/service.ts`
  - `src/lib/run-runtime/task-bridge.ts`
  - `src/app/api/runs/*`
  - `src/app/api/sse/route.ts`
- “想法/图片 → 详细结果”已有范式（影视域）：
  - 文本转脚本：`story-to-script*`
  - 图片转角色：`reference-to-character*`

### 1.2 新系统目标边界（现在做 / 延后做）

**现在做（MVP）**
- 玩家想法文本 → `GameSpec v1`
- 游戏截图/参考图 → `GameSpec v1`
- 结构化输出（JSON Schema）+ 可追踪 Run
- 为 Unity 2D + 微信小游戏约束预留字段

**延后做（迭代）**
- 一键生成可运行 Unity 工程
- 微信小游戏完整发布流水线（构建/审核/上架）
- 自动资源生产（美术/音效/关卡）全链路

---

## 2) 方案对比（至少 2 个）

### 方案 A：大爆炸重写（全新实现）
- **做法**：从零写 `gamecreater_runtime`，仅参考原项目，不迁移代码。
- **优点**
  - 领域纯净，无历史包袱
  - 架构可按游戏场景一次性最优设计
- **缺点**
  - 周期长、风险高
  - 早期缺可用能力，验证慢
  - 容易重复造轮子
- **适用条件**
  - 团队规模较大且能接受较长冻结期

### 方案 B：渐进迁移（推荐）
- **做法**：先把通用引擎（任务编排、运行态、观测）迁到 `gamecreater_runtime`，再替换为游戏域 Handler/Prompt/Schema。
- **优点**
  - 小步可验证，可持续交付
  - 复用成熟链路，减少不确定性
  - 每阶段可回滚
- **缺点**
  - 前几阶段会有“通用层 + 新域层”并存管理成本
- **适用条件**
  - 需要尽快产出可跑通 MVP，并控制失败半径

---

## 3) 推荐方案与原因

推荐 **方案 B（渐进迁移）**，原因：
1. 你已经确认“先做第一步：想法/截图 → 详细设计”，该能力可直接复用现有编排链路；
2. 当前仓库已有稳定任务系统，迁移后最先得到“可观测、可追踪、可调试”的新基线；
3. 能在不阻断现有项目的情况下，把 `gamecreater_runtime` 快速推成“游戏自动开发”主线。

---

## 4) 分阶段落地步骤（一步步迁移）

## 阶段 0：基线搭建（当前阶段）
- 在 `gamecreater_runtime` 建立独立文档与目录骨架；
- 明确迁移清单（哪些文件先搬、哪些暂不搬）；
- 锁定 MVP API 与 `GameSpec v1` 结构。

## 阶段 1：迁移通用 Runtime（不带影视域）
- 迁移最小可用模块：
  - task submitter / type / dedupe
  - worker dispatch 主干
  - run-runtime + runs api + sse
- 验收：可提交一个 mock task，看到 run 状态流转与事件输出。

## 阶段 2：落游戏域“第一步能力”（核心）
- 新增任务类型：
  - `GAME_SPEC_FROM_IDEA`
  - `GAME_SPEC_FROM_SCREENSHOT`
- 新增 API：
  - `POST /api/game-design/spec-from-idea`
  - `POST /api/game-design/spec-from-screenshot`
- 新增 handler：
  - `game-spec-from-idea.ts`
  - `game-spec-from-screenshot.ts`
- 验收：可产出结构化 `GameSpec v1`，并通过 runId 查询结果。

## 阶段 3：持久化与版本化
- 新增 `GameDesignSpec` 存储模型（草案）：
  - `id, projectId, sourceType, inputRef, schemaVersion, specJson, status, createdAt`
- 支持版本演进：`GameSpec v1 -> v1.1`
- 验收：同一需求可迭代出多个版本并可追溯。

## 阶段 4：Unity 2D 约束增强（设计到可实现）
- 在 `GameSpec` 中补齐 Unity 实施字段：
  - 场景组织、Prefab 建议、输入映射、资源命名规范、性能预算
- 验收：Unity 工程师可按 `GameSpec` 直接进入实现，不再二次重写需求。

## 阶段 5：微信小游戏 2D 对齐
- 增加微信小游戏约束：
  - 包体预算、帧率目标、弱网/低端机策略、触控交互
- 验收：`GameSpec` 明确“Unity实现 + 微信发布”双约束，不冲突。

---

## 5) 迁移映射（原项目 -> runtime 新目录）

| 迁移优先级 | 原路径（source） | 新路径（target） | 说明 |
|---|---|---|---|
| P0 | `src/lib/task/*` | `gamecreater_runtime/src/core/task/*` | 通用任务系统 |
| P0 | `src/lib/run-runtime/*` | `gamecreater_runtime/src/core/run-runtime/*` | 运行态与状态追踪 |
| P0 | `src/lib/workers/text.worker.ts` | `gamecreater_runtime/src/core/workers/text.worker.ts` | Worker 分发主干 |
| P1 | `src/app/api/runs/*` | `gamecreater_runtime/src/app/api/runs/*` | Run 查询接口 |
| P1 | `src/app/api/sse/route.ts` | `gamecreater_runtime/src/app/api/sse/route.ts` | 实时事件 |
| P1 | `reference-to-character*` 模式 | `gamecreater_runtime/src/features/game-design/spec-from-screenshot/*` | 图片到设计 |
| P1 | `story-to-script*` 模式 | `gamecreater_runtime/src/features/game-design/spec-from-idea/*` | 文本到设计 |
| P2 | 影视域 prompts | 游戏域 prompts | 全量替换为游戏术语 |

---

## 6) 风险与回滚策略

### 风险
1. 直接搬迁可能带入影视域耦合（字段/命名/业务假设）。
2. `task type` 与 handler 绑定关系漏改，导致任务提交成功但 worker 不执行。
3. `GameSpec` 无 schema 门禁，后续 Unity 实现不可控。

### 回滚策略
- 每阶段使用独立目录提交；失败时仅回滚该阶段目录与配置。
- 保留“原项目只读参考”，不覆盖旧逻辑。
- 每阶段仅开放一个新 task type，避免多变量问题。

---

## 7) 验收标准（可执行）

1. `gamecreater_runtime` 可独立启动并提交任务；
2. 两条链路跑通：
   - idea → `GameSpec`
   - screenshot → `GameSpec`
3. `GameSpec` 必须通过 schema 校验（失败显式报错，禁止静默降级）；
4. 可通过 `runId` 查询全过程事件；
5. 输出包含 Unity 2D + 微信小游戏约束字段。

---

## 8) 下一步（建议你确认后执行）

建议立即进入 **阶段 1（Runtime 最小迁移）**，只做以下最小动作：
1. 初始化 `gamecreater_runtime/src/core/{task,workers,run-runtime}`；
2. 复制并重命名 P0 文件（先不改业务）；
3. 修正 import 与路径；
4. 增加 1 个 smoke test（submit -> run event）。

> 说明：阶段 1 完成后，再开始阶段 2 的游戏域 API 与 `GameSpec`，风险最小。

