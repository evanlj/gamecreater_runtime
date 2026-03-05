# Phase 3.1 模型参数配置迁移日志（源项目思路 -> runtime）

> 更新时间：2026-03-04 20:05:00 +08:00

## 目标

将源项目的“模型键 + 项目优先级”思路迁移到 runtime：

- 使用 `provider::modelId` 作为模型键
- 项目级配置优先于默认配置
- provider 侧维护 `apiKey/baseUrl/enabled`

## 实现

### 1) 新增配置模块
- `src/config/runtime-model-config.ts`
  - `parseModelKeyStrict`
  - `loadRuntimeModelConfig`
  - `saveRuntimeModelConfig`
  - `resolveAnalysisModelConfig`
  - `maskRuntimeModelConfig`

### 2) LLM 细化器接入配置解析
- `src/features/game-design/llm-refiner.ts`
  - 优先使用环境变量（`GAME_SPEC_LLM_API_KEY/GAME_SPEC_LLM_MODEL`）
  - 环境变量不完整时读取 `runtime-model-config.json`

### 3) 网页端可读写配置
- `web/server.js`
  - `GET /api/model-config`（脱敏）
  - `PUT /api/model-config`（全量覆盖）
- `public/acceptance.html`
  - 新增“模型配置”面板（provider/baseUrl/apiKey/default model/project override）

### 4) 示例与文档
- `runtime-model-config.example.json`
- `README.md` 增加配置优先级与初始化说明

## 验收点

1. 配置文件中设置 `projects[projectId].analysisModel` 后可按项目解析模型；
2. `GET /api/model-config` 返回脱敏 apiKey；
3. 未配置 env 且文件配置缺失时，任务显式失败（不静默降级）。

