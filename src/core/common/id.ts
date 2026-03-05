import { randomUUID } from 'node:crypto'

/**
 * 阶段 1 新增通用工具：
 * - 目标：在不依赖数据库自增 ID 的前提下，生成可追踪、碰撞概率极低的业务 ID。
 * - 设计：`<prefix>_<epochMs>_<uuid>`，便于日志按时间粗排，同时保留全局唯一性。
 */
export function createRuntimeId(prefix: string): string {
  const normalizedPrefix = prefix.trim()
  if (!normalizedPrefix) {
    throw new Error('createRuntimeId requires non-empty prefix')
  }
  return `${normalizedPrefix}_${Date.now()}_${randomUUID()}`
}

