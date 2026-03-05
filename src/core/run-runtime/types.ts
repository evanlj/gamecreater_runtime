/**
 * 阶段 1 迁移文件（带注释版）
 * ---------------------------------------------------------------------------
 * 迁移来源（参考）:
 * - D:\openclaw-work\gamecreater\src\lib\run-runtime\types.ts
 *
 * 迁移目标:
 * - 保持 run-runtime 事件语义不变（run/step/chunk）
 * - 阶段 1 使用内存存储，先打通全链路可观测
 */

export const RUN_STATUS = {
  QUEUED: 'queued',
  RUNNING: 'running',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELING: 'canceling',
  CANCELED: 'canceled',
} as const

export type RunStatus = (typeof RUN_STATUS)[keyof typeof RUN_STATUS]

export const RUN_STEP_STATUS = {
  PENDING: 'pending',
  RUNNING: 'running',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELED: 'canceled',
} as const

export type RunStepStatus = (typeof RUN_STEP_STATUS)[keyof typeof RUN_STEP_STATUS]

/**
 * Run 事件类型与原系统对齐，便于后续替换底层存储而不改上层。
 */
export const RUN_EVENT_TYPE = {
  RUN_START: 'run.start',
  STEP_START: 'step.start',
  STEP_CHUNK: 'step.chunk',
  STEP_COMPLETE: 'step.complete',
  STEP_ERROR: 'step.error',
  RUN_COMPLETE: 'run.complete',
  RUN_ERROR: 'run.error',
  RUN_CANCELED: 'run.canceled',
} as const

export type RunEventType = (typeof RUN_EVENT_TYPE)[keyof typeof RUN_EVENT_TYPE]

export type RunEventInput = {
  runId: string
  projectId: string
  userId: string
  eventType: RunEventType
  stepKey?: string | null
  attempt?: number | null
  lane?: 'text' | 'reasoning' | null
  payload?: Record<string, unknown> | null
}

export type RunEvent = {
  id: string
  runId: string
  projectId: string
  userId: string
  seq: number
  eventType: RunEventType
  stepKey?: string | null
  attempt?: number | null
  lane?: 'text' | 'reasoning' | null
  payload?: Record<string, unknown> | null
  createdAt: string
}

export type CreateRunInput = {
  userId: string
  projectId: string
  workflowType: string
  taskType?: string | null
  taskId?: string | null
  targetType: string
  targetId: string
  input?: Record<string, unknown> | null
}

export type RunRecord = {
  id: string
  userId: string
  projectId: string
  workflowType: string
  taskType: string | null
  taskId: string | null
  targetType: string
  targetId: string
  status: RunStatus
  input: Record<string, unknown>
  output: Record<string, unknown>
  errorCode: string | null
  errorMessage: string | null
  cancelRequestedAt: string | null
  queuedAt: string
  startedAt: string | null
  finishedAt: string | null
  lastSeq: number
  createdAt: string
  updatedAt: string
}

export type RunStepRecord = {
  runId: string
  stepKey: string
  stepTitle: string
  status: RunStepStatus
  currentAttempt: number
  stepIndex: number
  stepTotal: number
  startedAt: string | null
  finishedAt: string | null
  lastErrorCode: string | null
  lastErrorMessage: string | null
  updatedAt: string
}

