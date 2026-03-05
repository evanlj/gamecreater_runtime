import type { TaskJobData } from '../../task/types'

/**
 * 阶段 1 新增处理器（迁移验证用）
 * ---------------------------------------------------------------------------
 * 目的:
 * - 提供一个零外部依赖的稳定 handler
 * - 用于验证 runtime 主链路是否可用（与游戏域逻辑解耦）
 */
export async function handleRuntimeSmokeTask(job: TaskJobData): Promise<Record<string, unknown>> {
  const payload = job.payload ?? {}
  const message = typeof payload.message === 'string' ? payload.message : 'runtime smoke'

  // 模拟一个最小异步耗时，验证 queue + worker 的异步语义。
  await new Promise<void>((resolve) => setTimeout(resolve, 10))

  return {
    ok: true,
    taskId: job.taskId,
    echo: message,
    source: 'handleRuntimeSmokeTask',
    processedAt: new Date().toISOString(),
  }
}

