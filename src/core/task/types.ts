/**
 * 阶段 1 迁移文件（带注释版）
 * ---------------------------------------------------------------------------
 * 迁移来源（参考）:
 * - D:\openclaw-work\gamecreater\src\lib\task\types.ts
 *
 * 迁移目标:
 * - 保留“任务状态 + 任务事件 + SSE 事件 + 任务输入输出协议”的核心结构
 * - 去掉影视域 task type，仅保留 runtime 验证与游戏域占位 task type
 * - 为阶段 2（GameSpec）预留稳定枚举，不再改动对外 contract
 */

/**
 * 任务状态：submitter/worker/event-bus 三方共享的单一事实来源。
 */
export const TASK_STATUS = {
  QUEUED: 'queued',
  PROCESSING: 'processing',
  COMPLETED: 'completed',
  FAILED: 'failed',
} as const

export type TaskStatus = (typeof TASK_STATUS)[keyof typeof TASK_STATUS]

/**
 * 任务生命周期事件：
 * - CREATED: 入队前已创建（可用于 UI “已受理”）
 * - PROCESSING: worker 开始处理或处理中
 * - COMPLETED: worker 正常完成
 * - FAILED: worker 失败并终止
 */
export const TASK_EVENT_TYPE = {
  CREATED: 'task.created',
  PROCESSING: 'task.processing',
  COMPLETED: 'task.completed',
  FAILED: 'task.failed',
} as const

export type TaskEventType = (typeof TASK_EVENT_TYPE)[keyof typeof TASK_EVENT_TYPE]

/**
 * SSE 事件只区分两类：
 * - lifecycle：结构化生命周期状态
 * - stream：流式 token/chunk（阶段 1 先保留协议，阶段 2 再增强）
 */
export const TASK_SSE_EVENT_TYPE = {
  LIFECYCLE: 'task.lifecycle',
  STREAM: 'task.stream',
} as const

export type TaskSSEEventType = (typeof TASK_SSE_EVENT_TYPE)[keyof typeof TASK_SSE_EVENT_TYPE]

/**
 * 生命周期类型白名单（便于桥接到 run-runtime）。
 */
export const TASK_LIFECYCLE_EVENT_TYPES = [
  TASK_EVENT_TYPE.CREATED,
  TASK_EVENT_TYPE.PROCESSING,
  TASK_EVENT_TYPE.COMPLETED,
  TASK_EVENT_TYPE.FAILED,
] as const

export type TaskLifecycleEventType = (typeof TASK_LIFECYCLE_EVENT_TYPES)[number]

/**
 * 阶段 1 可执行 task type：
 * - RUNTIME_SMOKE：用于验证“submit -> queue -> worker -> run”主链路
 * - GAME_SPEC_*：阶段 2 目标类型，这里先占位，保证后续增量迁移不破坏类型系统
 */
export const TASK_TYPE = {
  RUNTIME_SMOKE: 'runtime_smoke',
  GAME_SPEC_FROM_IDEA: 'game_spec_from_idea',
  GAME_SPEC_FROM_SCREENSHOT: 'game_spec_from_screenshot',
} as const

export type TaskType = (typeof TASK_TYPE)[keyof typeof TASK_TYPE]

/**
 * 阶段 1 只实现 text 队列，避免多队列并发复杂度。
 */
export type QueueType = 'text'

/**
 * 队列消费任务载荷（worker 接收此结构）。
 */
export type TaskJobData = {
  taskId: string
  type: TaskType
  projectId: string
  targetType: string
  targetId: string
  userId: string
  payload?: Record<string, unknown> | null
  trace?: {
    requestId?: string | null
  } | null
}

/**
 * 存储层任务实体（阶段 1 使用内存存储）。
 */
export type TaskRecord = {
  id: string
  userId: string
  projectId: string
  type: TaskType
  targetType: string
  targetId: string
  payload: Record<string, unknown>
  dedupeKey: string | null
  status: TaskStatus
  progress: number
  errorCode: string | null
  errorMessage: string | null
  createdAt: string
  updatedAt: string
}

/**
 * SSE 向前端/调试器推送的统一事件结构。
 */
export type SSEEvent = {
  id: string
  type: TaskSSEEventType
  taskId: string
  projectId: string
  userId: string
  ts: string
  taskType?: string | null
  targetType?: string | null
  targetId?: string | null
  payload?: (Record<string, unknown> & {
    lifecycleType?: TaskLifecycleEventType
  }) | null
}

/**
 * submitTask 输入参数：API 层只需组装该结构。
 */
export type SubmitTaskInput = {
  userId: string
  projectId: string
  type: TaskType
  targetType: string
  targetId: string
  payload?: Record<string, unknown> | null
  dedupeKey?: string | null
  requestId?: string | null
}

/**
 * submitTask 输出参数：为 API 直接响应而设计。
 */
export type SubmitTaskResult = {
  success: true
  async: true
  taskId: string
  runId: string | null
  status: TaskStatus
  deduped: boolean
}

