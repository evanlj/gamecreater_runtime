import { TASK_EVENT_TYPE, TASK_SSE_EVENT_TYPE, type SSEEvent } from '../task/types'
import { RUN_EVENT_TYPE, type RunEventInput } from './types'

/**
 * 阶段 1 迁移文件（带注释版）
 * ---------------------------------------------------------------------------
 * 迁移来源（基本同构）:
 * - D:\openclaw-work\gamecreater\src\lib\run-runtime\task-bridge.ts
 *
 * 作用:
 * - 把 task 维度的 SSE 事件映射为 run 维度的事件
 * - 从而保持“任务执行事实”与“运行态观察事实”一致
 */

type JsonRecord = Record<string, unknown>

function toObject(value: unknown): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return value as JsonRecord
}

function readString(payload: JsonRecord, key: string): string | null {
  const value = payload[key]
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed || null
}

function readInt(payload: JsonRecord, key: string): number | null {
  const value = payload[key]
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(1, Math.floor(value))
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number.parseInt(value, 10)
    if (Number.isFinite(parsed)) return Math.max(1, parsed)
  }
  return null
}

/**
 * runId 优先级：
 * 1) payload.runId
 * 2) payload.meta.runId
 */
function resolveRunId(payload: JsonRecord): string | null {
  const direct = readString(payload, 'runId')
  if (direct) return direct
  const meta = toObject(payload.meta)
  return readString(meta, 'runId')
}

/**
 * 进度事件会被归一到 processing，减少状态机分支。
 */
function normalizeLifecycleType(value: string | null): string | null {
  if (!value) return null
  if (value === TASK_EVENT_TYPE.PROCESSING) return TASK_EVENT_TYPE.PROCESSING
  if (value === TASK_EVENT_TYPE.CREATED) return TASK_EVENT_TYPE.CREATED
  if (value === TASK_EVENT_TYPE.COMPLETED) return TASK_EVENT_TYPE.COMPLETED
  if (value === TASK_EVENT_TYPE.FAILED) return TASK_EVENT_TYPE.FAILED
  return null
}

function stageLooksCompleted(stage: string | null): boolean {
  if (!stage) return false
  return stage === 'completed' || stage === 'worker_done' || stage === 'llm_completed'
}

function stageLooksFailed(stage: string | null): boolean {
  if (!stage) return false
  return stage === 'error' || stage === 'worker_failed' || stage === 'llm_error'
}

export function mapTaskSSEEventToRunEvents(event: SSEEvent): RunEventInput[] {
  const payload = toObject(event.payload)
  const runId = resolveRunId(payload)
  if (!runId) return []

  const base = {
    runId,
    projectId: event.projectId,
    userId: event.userId,
  }

  const stepKey = readString(payload, 'stepKey') ?? readString(payload, 'stepId')
  const attempt = readInt(payload, 'stepAttempt') ?? readInt(payload, 'attempt')

  // 1) stream 事件 -> step.chunk
  if (event.type === TASK_SSE_EVENT_TYPE.STREAM) {
    const stream = toObject(payload.stream)
    const delta = readString(stream, 'delta')
    if (!delta) return []
    const lane = readString(stream, 'lane')
    const kind = readString(stream, 'kind')
    const normalizedLane = lane === 'reasoning' || kind === 'reasoning' ? 'reasoning' : 'text'
    const resolvedStepKey = stepKey ?? (event.taskType ? `step:${event.taskType}` : null)
    if (!resolvedStepKey) return []
    return [{
      ...base,
      eventType: RUN_EVENT_TYPE.STEP_CHUNK,
      stepKey: resolvedStepKey,
      attempt,
      lane: normalizedLane,
      payload,
    }]
  }

  // 2) lifecycle 事件 -> run/step 状态流转
  const lifecycleType = normalizeLifecycleType(readString(payload, 'lifecycleType'))
  if (!lifecycleType) return []

  if (lifecycleType === TASK_EVENT_TYPE.CREATED) {
    return [{
      ...base,
      eventType: RUN_EVENT_TYPE.RUN_START,
      payload,
    }]
  }

  if (lifecycleType === TASK_EVENT_TYPE.PROCESSING) {
    if (!stepKey) return []
    const events: RunEventInput[] = [{
      ...base,
      eventType: RUN_EVENT_TYPE.STEP_START,
      stepKey,
      attempt,
      payload,
    }]

    const stage = readString(payload, 'stage')
    const done = payload.done === true
    const hasErrorObject = Object.keys(toObject(payload.error)).length > 0
    if (done || stageLooksCompleted(stage)) {
      events.push({
        ...base,
        eventType: RUN_EVENT_TYPE.STEP_COMPLETE,
        stepKey,
        attempt,
        payload,
      })
      return events
    }
    if (stageLooksFailed(stage) || hasErrorObject) {
      events.push({
        ...base,
        eventType: RUN_EVENT_TYPE.STEP_ERROR,
        stepKey,
        attempt,
        payload,
      })
    }
    return events
  }

  if (lifecycleType === TASK_EVENT_TYPE.COMPLETED) {
    const events: RunEventInput[] = []
    if (stepKey) {
      events.push({
        ...base,
        eventType: RUN_EVENT_TYPE.STEP_COMPLETE,
        stepKey,
        attempt,
        payload,
      })
    }
    events.push({
      ...base,
      eventType: RUN_EVENT_TYPE.RUN_COMPLETE,
      payload,
    })
    return events
  }

  if (lifecycleType === TASK_EVENT_TYPE.FAILED) {
    const events: RunEventInput[] = []
    if (stepKey) {
      events.push({
        ...base,
        eventType: RUN_EVENT_TYPE.STEP_ERROR,
        stepKey,
        attempt,
        payload,
      })
    }
    events.push({
      ...base,
      eventType: RUN_EVENT_TYPE.RUN_ERROR,
      payload,
    })
    return events
  }

  return []
}

