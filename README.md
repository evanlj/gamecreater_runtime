# gamecreater_runtime

面向 **游戏自动开发** 的新运行时目录（独立于当前影视域主工程）。

## 目标
- 输入：玩家想法文本 / 游戏截图
- 输出：结构化 `GameSpec`（优先服务 Unity 2D + 微信小游戏）
- 能力：任务编排、异步执行、运行态可观测、结果可追溯

## 当前状态
- 已创建迁移蓝图文档：`docs/GAME_AUTODEV_MIGRATION_PLAN.md`
- 计划采用“渐进迁移”策略，从原项目抽取可复用 runtime 能力
- 已完成阶段 1：runtime 主链路（submit -> queue -> worker -> run）
- 已完成阶段 2（基础版）：支持
  - `GAME_SPEC_FROM_IDEA`
  - `GAME_SPEC_FROM_SCREENSHOT`
- 已切换为大模型细化（LLM Refiner + Schema 门禁）

## 大模型配置（必须）

当前默认模式：`GAME_SPEC_LLM_CONFIG_SOURCE=source-db`（不设置时即为该模式）。

### 启动自动化（推荐）

你可以不用每次手工 `set`，直接跑脚本即可：

- 直接运行 `start-web.bat` 即可
- 默认模式自动使用 `source-db`
- 默认 `SOURCE_PROJECT_ENV_PATH` 为 `..\ .env`

```bat
start-web.bat
```

可选命令：

```bat
start-web.bat --skip-build
start-web.bat --doctor
```

`start-web.bat` 会自动：
1) 自动设置默认模式与路径（无需复制配置文件）
2) 做模式校验（`source-db` / `file` / `env`）
3) `--doctor` 仅做自检，不启动服务

### 模式 1（默认，推荐）：source-db（读取源项目数据库）

```bat
set GAME_SPEC_LLM_CONFIG_SOURCE=source-db
set SOURCE_PROJECT_ENV_PATH=D:\openclaw-work\gamecreater\.env
```

要求：
- 源项目 `.env` 能读取到 `DATABASE_URL`
- `DATABASE_URL` 指向的库里存在：
  - `projects`
  - `novel_promotion_projects`
  - `user_preferences`
- `user_preferences.customProviders` 中有与 `analysisModel(provider::modelId)` 对应的 provider，且 `apiKey` 为可解密密文
- 解密依赖：`API_ENCRYPTION_KEY` 或 `NEXTAUTH_SECRET`

### 模式 2：env（纯环境变量）

```bat
set GAME_SPEC_LLM_CONFIG_SOURCE=env
set GAME_SPEC_LLM_API_KEY=你的密钥
set GAME_SPEC_LLM_MODEL=你的模型名
set GAME_SPEC_LLM_BASE_URL=https://api.openai.com/v1
```

### 模式 3：file（本地 runtime-model-config.json）

```bat
set GAME_SPEC_LLM_CONFIG_SOURCE=file
```

并准备 `runtime-model-config.json`（见下文）。

> 说明：三种模式均为**显式模式**，不会在模式间做静默降级。

### 可选：迁移源项目“模型键”配置思路到本地文件

runtime 已支持源项目同类的模型键语义：`provider::modelId`。  
当 `GAME_SPEC_LLM_CONFIG_SOURCE=file` 时，会读取 `runtime-model-config.json`：

优先级：
1) `projects[projectId].analysisModel`
2) `defaults.analysisModel`
3) 不存在则显式失败

快速初始化：

```bat
copy runtime-model-config.example.json runtime-model-config.json
```

然后修改：
- `providers.<provider>.apiKey`
- `defaults.analysisModel`
- 可选 `projects.<projectId>.analysisModel`

## 快速使用（阶段 2）

```ts
import { createGameCreatorRuntime, submitGameSpecFromIdea } from './src'

const runtime = createGameCreatorRuntime()

const task = await submitGameSpecFromIdea(runtime, {
  userId: 'u-001',
  projectId: 'p-001',
  targetId: 'demo-idea',
  ideaText: '做一个2D塔防微信小游戏，强调短局策略和可重复挑战',
  titleHint: 'Mini TD',
})

console.log(task.taskId, task.runId)
```

> 注意：`screenshot` 路径当前要求提供 `visionSummary`（上游视觉摘要），不做图片内容自动识别。

## 独立构建与测试（本目录内）

```bash
cd D:\openclaw-work\gamecreater\gamecreater_runtime
npm install
npm run build
npm test
```

- `npm run build`：使用 `tsc` 编译 `src/` 到 `dist/`
- `npm test`：运行 runtime 自身测试（不扫描父项目测试）

## Windows 快捷启动脚本

```bat
start-runtime.bat full   :: install + typecheck + build + test
start-build.bat          :: build only
start-dev.bat            :: test watch mode
start-web.bat            :: auto config + build + start web acceptance page
start-web.bat --skip-build :: auto config + start only
```

## 网页验收（第一步能力）

```bat
cd /d D:\openclaw-work\gamecreater\gamecreater_runtime
start-web.bat
```

浏览器打开：

- `http://127.0.0.1:3900/acceptance`
- `http://127.0.0.1:3900/health`

可验收项：
- idea -> GameSpec
- screenshot(含 visionSummary) -> GameSpec
- run 状态轮询与结果 JSON 展示
- 提交前 LLM 配置预检查（`POST /api/llm-config/precheck`）

## 本目录约束
- 小步迁移，每阶段可回滚
- 先通用能力后业务能力
- 禁止静默回退，失败必须显式报错
