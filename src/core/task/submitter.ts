import { InMemoryRunRuntimeService } from '../run-runtime/service'
import { InMemoryTaskEventBus } from './event-bus'
import { InMemoryTaskQueue } from './queue'
import { InMemoryTaskStore } from './store'
import { TASK_EVENT_TYPE, TASK_TYPE, type SubmitTaskInput, type SubmitTaskResult } from './types'

/**
 * 阶段 1 迁移文件（带注释版）
 * ---------------------------------------------------------------------------
 * 迁移来源（流程语义）:
 * - D:\openclaw-work\gamecreater\src\lib\task\submitter.ts
 *
 * 迁移目标:
 * - 保留 submit 主流程：create task -> create run -> publish created -> enqueue
 * - 去掉计费/DB 细节，保证链路最小可运行
 */

function toObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

function resolveWorkflowType(taskType: string): string {
  if (taskType === TASK_TYPE.GAME_SPEC_FROM_IDEA || taskType === TASK_TYPE.GAME_SPEC_FROM_SCREENSHOT) {
    return 'game_design'
  }
  if (taskType === TASK_TYPE.RUNTIME_SMOKE) {
    return 'runtime_smoke'
  }
  throw new Error(`unsupported workflow mapping for task type "${taskType}"`)
}

export type TaskSubmitterDeps = {
  taskStore: InMemoryTaskStore
  taskQueue: InMemoryTaskQueue
  taskEventBus: InMemoryTaskEventBus
  runService: InMemoryRunRuntimeService
}

export class TaskSubmitter {
  constructor(private readonly deps: TaskSubmitterDeps) {}

  async submitTask(input: SubmitTaskInput): Promise<SubmitTaskResult> {
    // 1) 创建任务（含 dedupe）
    const { task, deduped } = this.deps.taskStore.createTask(input)
    const normalizedPayloadBase = {
      ...(input.payload ?? {}),
      meta: {
        ...(toObject(input.payload).meta ? toObject(toObject(input.payload).meta) : {}),
      },
    }

    // 2) 新任务创建 run（dedupe 命中时复用旧 task，不创建新 run）
    let runId: string | null = null
    if (!deduped) {
      const run = this.deps.runService.createRun({
        userId: input.userId,
        projectId: input.projectId,
        workflowType: resolveWorkflowType(input.type),
        taskType: input.type,
        taskId: task.id,
        targetType: input.targetType,
        targetId: input.targetId,
        input: normalizedPayloadBase,
      })
      runId = run.id
      const payloadWithRunId = {
        ...normalizedPayloadBase,
        runId,
        meta: {
          ...toObject(normalizedPayloadBase.meta),
          runId,
        },
      }
      this.deps.taskStore.updateTaskPayload(task.id, payloadWithRunId)
      this.deps.runService.attachTaskToRun(run.id, task.id)
    } else {
      runId = typeof task.payload.runId === 'string' ? task.payload.runId : null
    }

    // 3) 发布 task.created，供 SSE 与 run-bridge 消费
    if (!deduped) {
      this.deps.taskEventBus.publishTaskEvent({
        taskId: task.id,
        projectId: task.projectId,
        userId: task.userId,
        type: TASK_EVENT_TYPE.CREATED,
        taskType: task.type,
        targetType: task.targetType,
        targetId: task.targetId,
        payload: {
          ...task.payload,
          runId,
          stepKey: `submit:${task.type}`,
          stepTitle: 'Task submitted',
          stepIndex: 1,
          stepTotal: 3,
          trace: {
            requestId: input.requestId ?? null,
          },
        },
      })
    }

    // 4) 入队。若失败：显式抛错并同步 task.failed（禁止静默降级）
    if (!deduped) {
      try {
        await this.deps.taskQueue.addTaskJob({
          taskId: task.id,
          type: task.type,
          projectId: task.projectId,
          targetType: task.targetType,
          targetId: task.targetId,
          payload: task.payload,
          userId: task.userId,
          trace: {
            requestId: input.requestId ?? null,
          },
        })
        this.deps.taskStore.markTaskEnqueued(task.id)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        this.deps.taskStore.markTaskFailed(task.id, 'ENQUEUE_FAILED', message)
        this.deps.taskEventBus.publishTaskEvent({
          taskId: task.id,
          projectId: task.projectId,
          userId: task.userId,
          type: TASK_EVENT_TYPE.FAILED,
          taskType: task.type,
          targetType: task.targetType,
          targetId: task.targetId,
          payload: {
            runId,
            errorCode: 'ENQUEUE_FAILED',
            errorMessage: message,
          },
        })
        throw new Error(`submitTask enqueue failed: ${message}`)
      }
    }

    const freshTask = this.deps.taskStore.getTaskById(task.id)
    if (!freshTask) {
      throw new Error(`task "${task.id}" disappeared after submit`)
    }

    return {
      success: true,
      async: true,
      taskId: freshTask.id,
      runId,
      status: freshTask.status,
      deduped,
    }
  }
}

