import { createRuntimeId } from '../common/id'
import {
  RUN_EVENT_TYPE,
  RUN_STATUS,
  RUN_STEP_STATUS,
  type CreateRunInput,
  type RunEvent,
  type RunEventInput,
  type RunRecord,
  type RunStepRecord,
  type RunStatus,
} from './types'

/**
 * 阶段 1 迁移文件（带注释版）
 * ---------------------------------------------------------------------------
 * 迁移来源（参考语义）:
 * - D:\openclaw-work\gamecreater\src\lib\run-runtime\service.ts
 *
 * 迁移差异:
 * - 原实现基于 Prisma + MySQL，当前先实现 In-Memory 版本
 * - 保留 createRun / appendRunEventWithSeq / listRunEventsAfterSeq 等核心接口
 * - 保留 run/step 投影逻辑，确保事件语义在后续切回 DB 时不变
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
    return Number.isFinite(parsed) ? Math.max(1, parsed) : null
  }
  return null
}

function resolveErrorMessage(payload: JsonRecord): string | null {
  const direct = readString(payload, 'message') || readString(payload, 'errorMessage')
  if (direct) return direct
  const err = toObject(payload.error)
  return readString(err, 'message') || readString(err, 'errorMessage')
}

type RunSnapshot = {
  run: RunRecord
  steps: RunStepRecord[]
}

export class InMemoryRunRuntimeService {
  private readonly runsById = new Map<string, RunRecord>()

  private readonly eventsByRunId = new Map<string, RunEvent[]>()

  private readonly stepsByRunId = new Map<string, Map<string, RunStepRecord>>()

  createRun(input: CreateRunInput): RunRecord {
    const now = new Date().toISOString()
    const run: RunRecord = {
      id: createRuntimeId('run'),
      userId: input.userId,
      projectId: input.projectId,
      workflowType: input.workflowType,
      taskType: input.taskType ?? null,
      taskId: input.taskId ?? null,
      targetType: input.targetType,
      targetId: input.targetId,
      status: RUN_STATUS.QUEUED,
      input: { ...(input.input ?? {}) },
      output: {},
      errorCode: null,
      errorMessage: null,
      cancelRequestedAt: null,
      queuedAt: now,
      startedAt: null,
      finishedAt: null,
      lastSeq: 0,
      createdAt: now,
      updatedAt: now,
    }

    this.runsById.set(run.id, run)
    this.eventsByRunId.set(run.id, [])
    this.stepsByRunId.set(run.id, new Map<string, RunStepRecord>())
    return run
  }

  attachTaskToRun(runId: string, taskId: string): RunRecord {
    const run = this.mustGetRun(runId)
    const next: RunRecord = {
      ...run,
      taskId,
      updatedAt: new Date().toISOString(),
    }
    this.runsById.set(runId, next)
    return next
  }

  getRunById(runId: string): RunRecord | null {
    return this.runsById.get(runId) ?? null
  }

  getRunSnapshot(runId: string): RunSnapshot | null {
    const run = this.runsById.get(runId)
    if (!run) return null
    const stepMap = this.stepsByRunId.get(runId)
    const steps = stepMap
      ? [...stepMap.values()].sort((a, b) => a.stepIndex - b.stepIndex || a.updatedAt.localeCompare(b.updatedAt))
      : []
    return {
      run,
      steps,
    }
  }

  listRunsByUser(userId: string): RunRecord[] {
    const runs = [...this.runsById.values()].filter((run) => run.userId === userId)
    return runs.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  requestRunCancel(params: { runId: string; userId: string }): RunRecord | null {
    const run = this.runsById.get(params.runId)
    if (!run || run.userId !== params.userId) return null
    if (run.status !== RUN_STATUS.QUEUED && run.status !== RUN_STATUS.RUNNING) return run
    const next: RunRecord = {
      ...run,
      status: RUN_STATUS.CANCELING,
      cancelRequestedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    this.runsById.set(params.runId, next)
    return next
  }

  appendRunEventWithSeq(input: RunEventInput): RunEvent {
    const run = this.mustGetRun(input.runId)
    const nextSeq = run.lastSeq + 1
    const event: RunEvent = {
      id: createRuntimeId('run_event'),
      runId: input.runId,
      projectId: input.projectId,
      userId: input.userId,
      seq: nextSeq,
      eventType: input.eventType,
      stepKey: input.stepKey ?? null,
      attempt: input.attempt ?? null,
      lane: input.lane ?? null,
      payload: input.payload ?? null,
      createdAt: new Date().toISOString(),
    }

    const history = this.eventsByRunId.get(input.runId)
    if (!history) {
      throw new Error(`run event history missing for run "${input.runId}"`)
    }
    history.push(event)

    const updatedRun: RunRecord = {
      ...run,
      lastSeq: nextSeq,
      updatedAt: event.createdAt,
    }
    this.runsById.set(input.runId, updatedRun)

    this.applyRunProjection(input, event.createdAt)
    return event
  }

  listRunEventsAfterSeq(params: {
    runId: string
    userId: string
    afterSeq?: number
    limit?: number
  }): RunEvent[] {
    const run = this.runsById.get(params.runId)
    if (!run || run.userId !== params.userId) return []

    const afterSeq = Number.isFinite(params.afterSeq ?? 0)
      ? Math.max(0, Math.floor(params.afterSeq ?? 0))
      : 0
    const limit = Number.isFinite(params.limit ?? 200)
      ? Math.min(Math.max(1, Math.floor(params.limit ?? 200)), 2000)
      : 200

    const history = this.eventsByRunId.get(params.runId) ?? []
    return history.filter((event) => event.seq > afterSeq).slice(0, limit)
  }

  private applyRunProjection(input: RunEventInput, nowIso: string): void {
    const run = this.mustGetRun(input.runId)
    const payload = toObject(input.payload)

    if (input.eventType === RUN_EVENT_TYPE.RUN_START) {
      this.updateRun(input.runId, {
        status: RUN_STATUS.RUNNING,
        startedAt: run.startedAt ?? nowIso,
      })
      return
    }

    if (input.eventType === RUN_EVENT_TYPE.RUN_COMPLETE) {
      this.updateRun(input.runId, {
        status: RUN_STATUS.COMPLETED,
        output: payload,
        finishedAt: nowIso,
        errorCode: null,
        errorMessage: null,
      })
      this.markAllActiveSteps(input.runId, RUN_STEP_STATUS.COMPLETED, nowIso)
      return
    }

    if (input.eventType === RUN_EVENT_TYPE.RUN_ERROR) {
      this.updateRun(input.runId, {
        status: RUN_STATUS.FAILED,
        errorCode: readString(payload, 'errorCode'),
        errorMessage: resolveErrorMessage(payload),
        finishedAt: nowIso,
      })
      this.markAllActiveSteps(input.runId, RUN_STEP_STATUS.FAILED, nowIso, {
        errorCode: readString(payload, 'errorCode'),
        errorMessage: resolveErrorMessage(payload),
      })
      return
    }

    if (input.eventType === RUN_EVENT_TYPE.RUN_CANCELED) {
      this.updateRun(input.runId, {
        status: RUN_STATUS.CANCELED,
        finishedAt: nowIso,
      })
      this.markAllActiveSteps(input.runId, RUN_STEP_STATUS.CANCELED, nowIso, {
        errorCode: 'CANCELED',
        errorMessage: 'Run canceled by user',
      })
      return
    }

    // step 类事件：确保 run 已进入 running 状态。
    if (run.status === RUN_STATUS.QUEUED || run.status === RUN_STATUS.RUNNING) {
      this.updateRun(input.runId, {
        status: RUN_STATUS.RUNNING,
        startedAt: run.startedAt ?? nowIso,
      })
    }

    const stepProjection = this.buildStepProjection(input)
    if (!stepProjection) return

    const stepMap = this.stepsByRunId.get(input.runId)
    if (!stepMap) {
      throw new Error(`step map missing for run "${input.runId}"`)
    }

    const current = stepMap.get(stepProjection.stepKey)
    const isStepFailed = input.eventType === RUN_EVENT_TYPE.STEP_ERROR
    const isStepCompleted = input.eventType === RUN_EVENT_TYPE.STEP_COMPLETE
    const nextStatus = isStepFailed
      ? RUN_STEP_STATUS.FAILED
      : isStepCompleted
        ? RUN_STEP_STATUS.COMPLETED
        : RUN_STEP_STATUS.RUNNING

    const next: RunStepRecord = {
      runId: input.runId,
      stepKey: stepProjection.stepKey,
      stepTitle: stepProjection.stepTitle,
      status: nextStatus,
      currentAttempt: stepProjection.attempt,
      stepIndex: stepProjection.stepIndex,
      stepTotal: stepProjection.stepTotal,
      startedAt: current?.startedAt ?? nowIso,
      finishedAt: isStepCompleted || isStepFailed ? nowIso : null,
      lastErrorCode: isStepFailed ? readString(stepProjection.payload, 'errorCode') : null,
      lastErrorMessage: isStepFailed ? resolveErrorMessage(stepProjection.payload) : null,
      updatedAt: nowIso,
    }

    stepMap.set(stepProjection.stepKey, next)
  }

  private buildStepProjection(input: RunEventInput): {
    stepKey: string
    stepTitle: string
    stepIndex: number
    stepTotal: number
    attempt: number
    payload: JsonRecord
  } | null {
    const payload = toObject(input.payload)
    const stepKey = input.stepKey ?? readString(payload, 'stepKey') ?? readString(payload, 'stepId')
    if (!stepKey) return null

    const stepTitle = readString(payload, 'stepTitle') ?? stepKey
    const stepIndex = readInt(payload, 'stepIndex') ?? 1
    const stepTotal = Math.max(stepIndex, readInt(payload, 'stepTotal') ?? stepIndex)
    const attempt = input.attempt && input.attempt > 0 ? input.attempt : (readInt(payload, 'stepAttempt') ?? 1)

    return {
      stepKey,
      stepTitle,
      stepIndex,
      stepTotal,
      attempt,
      payload,
    }
  }

  private markAllActiveSteps(
    runId: string,
    status: RunStepRecord['status'],
    finishedAt: string,
    error?: {
      errorCode: string | null
      errorMessage: string | null
    },
  ): void {
    const stepMap = this.stepsByRunId.get(runId)
    if (!stepMap) return
    for (const [stepKey, step] of stepMap.entries()) {
      if (step.status === RUN_STEP_STATUS.PENDING || step.status === RUN_STEP_STATUS.RUNNING) {
        stepMap.set(stepKey, {
          ...step,
          status,
          finishedAt,
          lastErrorCode: error?.errorCode ?? step.lastErrorCode,
          lastErrorMessage: error?.errorMessage ?? step.lastErrorMessage,
          updatedAt: finishedAt,
        })
      }
    }
  }

  private updateRun(runId: string, patch: Partial<RunRecord>): void {
    const run = this.mustGetRun(runId)
    const next: RunRecord = {
      ...run,
      ...patch,
      updatedAt: new Date().toISOString(),
    }
    this.runsById.set(runId, next)
  }

  private mustGetRun(runId: string): RunRecord {
    const run = this.runsById.get(runId)
    if (!run) {
      throw new Error(`run "${runId}" not found`)
    }
    return run
  }
}

export function asRunStatus(value: string): RunStatus {
  if (value === RUN_STATUS.QUEUED) return RUN_STATUS.QUEUED
  if (value === RUN_STATUS.RUNNING) return RUN_STATUS.RUNNING
  if (value === RUN_STATUS.COMPLETED) return RUN_STATUS.COMPLETED
  if (value === RUN_STATUS.FAILED) return RUN_STATUS.FAILED
  if (value === RUN_STATUS.CANCELING) return RUN_STATUS.CANCELING
  if (value === RUN_STATUS.CANCELED) return RUN_STATUS.CANCELED
  throw new Error(`invalid run status: ${value}`)
}

