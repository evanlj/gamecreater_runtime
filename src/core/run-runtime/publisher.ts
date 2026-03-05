import type { RunEvent, RunEventInput } from './types'
import { InMemoryRunRuntimeService } from './service'

/**
 * 阶段 1 新增文件（运行时发布器）
 * ---------------------------------------------------------------------------
 * 设计目的:
 * - 将 run 事件写入 run service（持久化/投影）
 * - 向订阅者广播（SSE 或调试器）
 *
 * 注意:
 * - 本实现是内存事件总线，不是网络消息队列。
 * - 当进程重启后历史会丢失；阶段 3 会替换为持久化方案。
 */

export type RunEventSubscriber = (event: RunEvent) => void

export class InMemoryRunPublisher {
  private readonly subscribers = new Set<RunEventSubscriber>()

  constructor(private readonly runService: InMemoryRunRuntimeService) {}

  publishRunEvent(input: RunEventInput): RunEvent {
    const event = this.runService.appendRunEventWithSeq(input)
    for (const listener of this.subscribers) {
      listener(event)
    }
    return event
  }

  subscribe(listener: RunEventSubscriber): () => void {
    this.subscribers.add(listener)
    return () => {
      this.subscribers.delete(listener)
    }
  }
}

