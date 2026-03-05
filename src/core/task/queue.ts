import type { TaskJobData, TaskType } from './types'

/**
 * 阶段 1 迁移文件（队列内存实现）
 * ---------------------------------------------------------------------------
 * 迁移来源（语义参考）:
 * - D:\openclaw-work\gamecreater\src\lib\task\queues.ts
 *
 * 迁移差异:
 * - 原实现基于 BullMQ + Redis，多队列并发
 * - 当前实现为单进程内存队列（text-only），用于先打通架构与测试
 */

export type TaskQueueHandler = (job: TaskJobData) => Promise<void>

type EnqueuedTask = {
  data: TaskJobData
}

export class InMemoryTaskQueue {
  private readonly handlers = new Map<TaskType, TaskQueueHandler>()

  private readonly waitingQueue: EnqueuedTask[] = []

  private isConsuming = false

  registerHandler(taskType: TaskType, handler: TaskQueueHandler): void {
    this.handlers.set(taskType, handler)
  }

  /**
   * addTaskJob 语义对齐原系统：
   * - 这里只保证“已入队”而非“已完成”
   * - 消费循环异步触发，避免阻塞 submit API
   */
  async addTaskJob(data: TaskJobData): Promise<void> {
    this.waitingQueue.push({ data })
    this.kickConsumeLoop()
  }

  private kickConsumeLoop(): void {
    if (this.isConsuming) return
    this.isConsuming = true

    // 使用 microtask/next tick 风格启动，保持 submit 与 worker 解耦。
    queueMicrotask(async () => {
      try {
        // 串行消费，阶段 1 强调可观测与稳定性，先不要并发优化。
        while (this.waitingQueue.length > 0) {
          const next = this.waitingQueue.shift()
          if (!next) continue
          const handler = this.handlers.get(next.data.type)
          if (!handler) {
            throw new Error(`no queue handler registered for task type "${next.data.type}"`)
          }
          await handler(next.data)
        }
      } finally {
        this.isConsuming = false
        // 防止消费期间新增任务导致“漏消费”。
        if (this.waitingQueue.length > 0) {
          this.kickConsumeLoop()
        }
      }
    })
  }
}

