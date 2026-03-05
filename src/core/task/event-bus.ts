import { createRuntimeId } from '../common/id'
import { mapTaskSSEEventToRunEvents } from '../run-runtime/task-bridge'
import { InMemoryRunPublisher } from '../run-runtime/publisher'
import {
  TASK_EVENT_TYPE,
  TASK_SSE_EVENT_TYPE,
  type SSEEvent,
  type TaskEventType,
  type TaskLifecycleEventType,
} from './types'

/**
 * 阶段 1 迁移文件（带注释版）
 * ---------------------------------------------------------------------------
 * 迁移来源（语义参考）:
 * - D:\openclaw-work\gamecreater\src\lib\task\publisher.ts
 *
 * 迁移差异:
 * - 原实现用 Redis pub/sub + DB taskEvent
 * - 当前实现用内存数组 + 订阅器，优先保证语义一致和可测试
 */

type TaskEventSubscriber = (event: SSEEvent) => void

function isLifecycleEventType(value: string): value is TaskLifecycleEventType {
  return value === TASK_EVENT_TYPE.CREATED
    || value === TASK_EVENT_TYPE.PROCESSING
    || value === TASK_EVENT_TYPE.COMPLETED
    || value === TASK_EVENT_TYPE.FAILED
}

function normalizeLifecycleType(type: TaskEventType): TaskLifecycleEventType {
  if (isLifecycleEventType(type)) return type
  return TASK_EVENT_TYPE.PROCESSING
}

function normalizeLifecyclePayload(
  type: TaskEventType,
  payload?: Record<string, unknown> | null,
): Record<string, unknown> {
  return {
    ...(payload ?? {}),
    lifecycleType: normalizeLifecycleType(type),
  }
}

function toNumericEventIdOrZero(id: string): number {
  const asNumber = Number.parseInt(id, 10)
  return Number.isFinite(asNumber) ? asNumber : 0
}

export class InMemoryTaskEventBus {
  private readonly eventsByProject = new Map<string, SSEEvent[]>()

  private readonly subscribersByProject = new Map<string, Set<TaskEventSubscriber>>()

  private incrementalEventId = 1

  constructor(private readonly runPublisher: InMemoryRunPublisher) {}

  subscribe(projectId: string, listener: TaskEventSubscriber): () => void {
    const listeners = this.subscribersByProject.get(projectId) ?? new Set<TaskEventSubscriber>()
    listeners.add(listener)
    this.subscribersByProject.set(projectId, listeners)

    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) {
        this.subscribersByProject.delete(projectId)
      }
    }
  }

  listEventsAfter(projectId: string, afterId: number, limit = 200): SSEEvent[] {
    const safeAfterId = Number.isFinite(afterId) ? Math.max(0, Math.floor(afterId)) : 0
    const safeLimit = Number.isFinite(limit) ? Math.min(Math.max(1, Math.floor(limit)), 2000) : 200
    const rows = this.eventsByProject.get(projectId) ?? []
    return rows
      .filter((event) => toNumericEventIdOrZero(event.id) > safeAfterId)
      .slice(0, safeLimit)
  }

  listTaskLifecycleEvents(taskId: string, limit = 500): SSEEvent[] {
    const safeLimit = Number.isFinite(limit) ? Math.min(Math.max(1, Math.floor(limit)), 5000) : 500
    const allEvents = [...this.eventsByProject.values()].flat()
    const filtered = allEvents.filter((event) => event.taskId === taskId && event.type === TASK_SSE_EVENT_TYPE.LIFECYCLE)
    return filtered.slice(Math.max(0, filtered.length - safeLimit))
  }

  publishTaskEvent(params: {
    taskId: string
    projectId: string
    userId: string
    type: TaskEventType
    taskType?: string | null
    targetType?: string | null
    targetId?: string | null
    payload?: Record<string, unknown> | null
  }): SSEEvent {
    return this.publishTaskLifecycleEvent({
      taskId: params.taskId,
      projectId: params.projectId,
      userId: params.userId,
      lifecycleType: params.type,
      taskType: params.taskType ?? null,
      targetType: params.targetType ?? null,
      targetId: params.targetId ?? null,
      payload: params.payload ?? null,
    })
  }

  publishTaskLifecycleEvent(params: {
    taskId: string
    projectId: string
    userId: string
    lifecycleType: TaskEventType
    taskType?: string | null
    targetType?: string | null
    targetId?: string | null
    payload?: Record<string, unknown> | null
  }): SSEEvent {
    const event: SSEEvent = {
      id: String(this.incrementalEventId++),
      type: TASK_SSE_EVENT_TYPE.LIFECYCLE,
      taskId: params.taskId,
      projectId: params.projectId,
      userId: params.userId,
      ts: new Date().toISOString(),
      taskType: params.taskType ?? null,
      targetType: params.targetType ?? null,
      targetId: params.targetId ?? null,
      payload: normalizeLifecyclePayload(params.lifecycleType, params.payload),
    }
    this.storeAndBroadcast(event)
    this.mirrorTaskEventToRun(event)
    return event
  }

  publishTaskStreamEvent(params: {
    taskId: string
    projectId: string
    userId: string
    taskType?: string | null
    targetType?: string | null
    targetId?: string | null
    payload?: Record<string, unknown> | null
  }): SSEEvent {
    const event: SSEEvent = {
      id: createRuntimeId('stream'),
      type: TASK_SSE_EVENT_TYPE.STREAM,
      taskId: params.taskId,
      projectId: params.projectId,
      userId: params.userId,
      ts: new Date().toISOString(),
      taskType: params.taskType ?? null,
      targetType: params.targetType ?? null,
      targetId: params.targetId ?? null,
      payload: { ...(params.payload ?? {}) },
    }
    this.storeAndBroadcast(event)
    this.mirrorTaskEventToRun(event)
    return event
  }

  private storeAndBroadcast(event: SSEEvent): void {
    const history = this.eventsByProject.get(event.projectId) ?? []
    history.push(event)
    this.eventsByProject.set(event.projectId, history)

    const listeners = this.subscribersByProject.get(event.projectId)
    if (!listeners) return
    for (const listener of listeners) {
      listener(event)
    }
  }

  private mirrorTaskEventToRun(event: SSEEvent): void {
    const runEvents = mapTaskSSEEventToRunEvents(event)
    for (const runEvent of runEvents) {
      this.runPublisher.publishRunEvent(runEvent)
    }
  }
}
