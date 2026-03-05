import { createRuntimeId } from '../common/id'
import { TASK_STATUS, type SubmitTaskInput, type TaskRecord, type TaskStatus } from './types'

/**
 * 阶段 1 迁移文件（带注释版）
 * ---------------------------------------------------------------------------
 * 迁移来源（能力对齐）:
 * - D:\openclaw-work\gamecreater\src\lib\task\service.ts（任务创建/状态变更语义）
 *
 * 迁移策略:
 * - 阶段 1 不引入 DB，先用内存存储实现同语义 API
 * - 所有状态变更均显式可见，不做静默兜底
 */

export type CreateTaskResult = {
  task: TaskRecord
  deduped: boolean
}

type UpdateTaskStatusInput = {
  taskId: string
  status: TaskStatus
  progress?: number
  errorCode?: string | null
  errorMessage?: string | null
}

/**
 * InMemoryTaskStore：
 * - tasksById: 主索引
 * - dedupeIndex: project+type+dedupeKey -> taskId
 */
export class InMemoryTaskStore {
  private readonly tasksById = new Map<string, TaskRecord>()

  private readonly dedupeIndex = new Map<string, string>()

  createTask(input: SubmitTaskInput): CreateTaskResult {
    const dedupeToken = this.buildDedupeToken(input.projectId, input.type, input.dedupeKey ?? null)
    if (dedupeToken) {
      const existingTaskId = this.dedupeIndex.get(dedupeToken)
      if (existingTaskId) {
        const existingTask = this.tasksById.get(existingTaskId)
        if (!existingTask) {
          throw new Error(`dedupe index corrupted: task "${existingTaskId}" not found`)
        }
        return { task: existingTask, deduped: true }
      }
    }

    const now = new Date().toISOString()
    const task: TaskRecord = {
      id: createRuntimeId('task'),
      userId: input.userId,
      projectId: input.projectId,
      type: input.type,
      targetType: input.targetType,
      targetId: input.targetId,
      payload: { ...(input.payload ?? {}) },
      dedupeKey: input.dedupeKey ?? null,
      status: TASK_STATUS.QUEUED,
      progress: 0,
      errorCode: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
    }

    this.tasksById.set(task.id, task)
    if (dedupeToken) {
      this.dedupeIndex.set(dedupeToken, task.id)
    }
    return { task, deduped: false }
  }

  getTaskById(taskId: string): TaskRecord | null {
    return this.tasksById.get(taskId) ?? null
  }

  listTasksByProject(projectId: string): TaskRecord[] {
    const tasks = [...this.tasksById.values()].filter((task) => task.projectId === projectId)
    return tasks.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  }

  updateTaskPayload(taskId: string, payload: Record<string, unknown>): TaskRecord {
    const current = this.mustGetTask(taskId)
    const updated: TaskRecord = {
      ...current,
      payload: { ...payload },
      updatedAt: new Date().toISOString(),
    }
    this.tasksById.set(taskId, updated)
    return updated
  }

  markTaskEnqueued(taskId: string): TaskRecord {
    return this.updateTaskStatus({
      taskId,
      status: TASK_STATUS.QUEUED,
      progress: 5,
    })
  }

  markTaskProcessing(taskId: string, progress = 20): TaskRecord {
    return this.updateTaskStatus({
      taskId,
      status: TASK_STATUS.PROCESSING,
      progress,
    })
  }

  markTaskCompleted(taskId: string): TaskRecord {
    return this.updateTaskStatus({
      taskId,
      status: TASK_STATUS.COMPLETED,
      progress: 100,
      errorCode: null,
      errorMessage: null,
    })
  }

  markTaskFailed(taskId: string, errorCode: string, errorMessage: string): TaskRecord {
    return this.updateTaskStatus({
      taskId,
      status: TASK_STATUS.FAILED,
      progress: 100,
      errorCode,
      errorMessage,
    })
  }

  private updateTaskStatus(input: UpdateTaskStatusInput): TaskRecord {
    const current = this.mustGetTask(input.taskId)
    const updated: TaskRecord = {
      ...current,
      status: input.status,
      progress: typeof input.progress === 'number' ? input.progress : current.progress,
      errorCode: input.errorCode !== undefined ? input.errorCode : current.errorCode,
      errorMessage: input.errorMessage !== undefined ? input.errorMessage : current.errorMessage,
      updatedAt: new Date().toISOString(),
    }
    this.tasksById.set(input.taskId, updated)
    return updated
  }

  private mustGetTask(taskId: string): TaskRecord {
    const task = this.tasksById.get(taskId)
    if (!task) {
      throw new Error(`task "${taskId}" not found`)
    }
    return task
  }

  private buildDedupeToken(projectId: string, taskType: string, dedupeKey: string | null): string | null {
    if (!dedupeKey) return null
    const trimmed = dedupeKey.trim()
    if (!trimmed) return null
    return `${projectId}::${taskType}::${trimmed}`
  }
}

