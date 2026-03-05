import { InMemoryTaskEventBus } from '../task/event-bus'
import { InMemoryTaskQueue } from '../task/queue'
import { InMemoryTaskStore } from '../task/store'
import { TASK_EVENT_TYPE, TASK_TYPE, type TaskJobData, type TaskType } from '../task/types'
import { handleRuntimeSmokeTask } from './handlers/runtime-smoke'
import { handleGameSpecFromIdeaTask } from '../../features/game-design/worker-handlers/game-spec-from-idea'
import { handleGameSpecFromScreenshotTask } from '../../features/game-design/worker-handlers/game-spec-from-screenshot'

/**
 * 阶段 1 迁移文件（带注释版）
 * ---------------------------------------------------------------------------
 * 迁移来源（结构参考）:
 * - D:\openclaw-work\gamecreater\src\lib\workers\text.worker.ts
 *
 * 迁移差异:
 * - 原文件包含大量影视域 handler，这里只保留最小可运行的 dispatch 架构
 * - 保留 switch 分发思想，但改为 handler map，便于阶段 2 插入游戏域 handler
 */

export type TextWorkerHandler = (job: TaskJobData) => Promise<Record<string, unknown>>

export type TextWorkerDeps = {
  taskStore: InMemoryTaskStore
  taskQueue: InMemoryTaskQueue
  taskEventBus: InMemoryTaskEventBus
}

export class TextWorker {
  private readonly handlers = new Map<TaskType, TextWorkerHandler>()

  constructor(private readonly deps: TextWorkerDeps) {
    this.registerBuiltInHandlers()
    this.bindQueueHandlers()
  }

  /**
   * 阶段 2:
   * - 接入游戏域 handlers：idea/screenshot -> GameSpec
   */
  private registerBuiltInHandlers(): void {
    this.handlers.set(TASK_TYPE.RUNTIME_SMOKE, handleRuntimeSmokeTask)
    this.handlers.set(TASK_TYPE.GAME_SPEC_FROM_IDEA, handleGameSpecFromIdeaTask)
    this.handlers.set(TASK_TYPE.GAME_SPEC_FROM_SCREENSHOT, handleGameSpecFromScreenshotTask)
  }

  private bindQueueHandlers(): void {
    for (const taskType of this.handlers.keys()) {
      this.deps.taskQueue.registerHandler(taskType, async (job) => {
        await this.processJob(job)
      })
    }
  }

  private async processJob(job: TaskJobData): Promise<void> {
    const task = this.deps.taskStore.getTaskById(job.taskId)
    if (!task) {
      throw new Error(`worker received unknown task "${job.taskId}"`)
    }

    const handler = this.handlers.get(job.type)
    if (!handler) {
      const errorMessage = `unsupported text task type: ${job.type}`
      this.deps.taskStore.markTaskFailed(job.taskId, 'UNSUPPORTED_TASK_TYPE', errorMessage)
      this.deps.taskEventBus.publishTaskEvent({
        taskId: job.taskId,
        projectId: job.projectId,
        userId: job.userId,
        type: TASK_EVENT_TYPE.FAILED,
        taskType: job.type,
        targetType: job.targetType,
        targetId: job.targetId,
        payload: {
          ...task.payload,
          errorCode: 'UNSUPPORTED_TASK_TYPE',
          errorMessage,
          stepKey: `worker:${job.type}`,
          stepTitle: 'Task dispatch',
          stepIndex: 2,
          stepTotal: 3,
          stage: 'worker_failed',
        },
      })
      return
    }

    // 进入 processing
    this.deps.taskStore.markTaskProcessing(job.taskId, 30)
    this.deps.taskEventBus.publishTaskEvent({
      taskId: job.taskId,
      projectId: job.projectId,
      userId: job.userId,
      type: TASK_EVENT_TYPE.PROCESSING,
      taskType: job.type,
      targetType: job.targetType,
      targetId: job.targetId,
      payload: {
        ...task.payload,
        stepKey: `worker:${job.type}`,
        stepTitle: 'Worker processing',
        stepIndex: 2,
        stepTotal: 3,
        stage: 'worker_processing',
      },
    })

    try {
      const result = await handler(job)
      this.deps.taskStore.markTaskCompleted(job.taskId)
      this.deps.taskEventBus.publishTaskEvent({
        taskId: job.taskId,
        projectId: job.projectId,
        userId: job.userId,
        type: TASK_EVENT_TYPE.COMPLETED,
        taskType: job.type,
        targetType: job.targetType,
        targetId: job.targetId,
        payload: {
          ...task.payload,
          output: result,
          stepKey: `worker:${job.type}`,
          stepTitle: 'Worker completed',
          stepIndex: 3,
          stepTotal: 3,
          stage: 'worker_done',
          done: true,
        },
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.deps.taskStore.markTaskFailed(job.taskId, 'WORKER_EXECUTION_FAILED', message)
      this.deps.taskEventBus.publishTaskEvent({
        taskId: job.taskId,
        projectId: job.projectId,
        userId: job.userId,
        type: TASK_EVENT_TYPE.FAILED,
        taskType: job.type,
        targetType: job.targetType,
        targetId: job.targetId,
        payload: {
          ...task.payload,
          errorCode: 'WORKER_EXECUTION_FAILED',
          errorMessage: message,
          stepKey: `worker:${job.type}`,
          stepTitle: 'Worker failed',
          stepIndex: 3,
          stepTotal: 3,
          stage: 'worker_failed',
          error: {
            message,
          },
        },
      })
    }
  }
}
