/**
 * gamecreater_runtime 对外导出入口
 * - 阶段 1 先导出 runtime 装配器与核心类型
 * - 阶段 2 会继续导出 game-design API contract 与 handlers
 */

export { createGameCreatorRuntime } from './core/bootstrap/create-runtime'
export { TASK_TYPE, TASK_STATUS, TASK_EVENT_TYPE, TASK_SSE_EVENT_TYPE } from './core/task/types'
export { RUN_EVENT_TYPE, RUN_STATUS } from './core/run-runtime/types'
export { GAME_SPEC_SCHEMA_VERSION, validateGameSpecV1 } from './features/game-design/game-spec-schema'
export { submitGameSpecFromIdea, submitGameSpecFromScreenshot } from './features/game-design/api-submit'
export { parseSpecFromIdeaInput, parseSpecFromScreenshotInput } from './features/game-design/contracts'
export { refineGameSpecWithLlm } from './features/game-design/llm-refiner'
export {
  loadRuntimeModelConfig,
  saveRuntimeModelConfig,
  resolveAnalysisModelConfig,
  parseModelKeyStrict,
  maskRuntimeModelConfig,
} from './config/runtime-model-config'
export {
  resolveAnalysisModelConfigFromSourceDb,
  resetSourceEnvCacheForTests,
} from './config/source-db-model-config'
export type {
  SubmitTaskInput,
  SubmitTaskResult,
  TaskRecord,
  TaskType,
  TaskJobData,
  SSEEvent,
} from './core/task/types'
export type {
  RunEvent,
  RunEventInput,
  RunRecord,
  RunStepRecord,
  RunStatus,
} from './core/run-runtime/types'
export type { GameSpecV1, GameGenre, GameSourceType } from './features/game-design/game-spec-schema'
export type { SpecFromIdeaInput, SpecFromScreenshotInput } from './features/game-design/contracts'
export type {
  RuntimeModelConfigDocument,
  RuntimeProjectModelConfig,
  RuntimeProviderConfig,
  ResolvedAnalysisModelConfig,
} from './config/runtime-model-config'
