import { InMemoryRunPublisher } from '../run-runtime/publisher'
import { InMemoryRunRuntimeService } from '../run-runtime/service'
import { InMemoryTaskEventBus } from '../task/event-bus'
import { InMemoryTaskQueue } from '../task/queue'
import { TaskSubmitter } from '../task/submitter'
import { InMemoryTaskStore } from '../task/store'
import { TextWorker } from '../workers/text.worker'

/**
 * 阶段 1 新增文件（系统装配器）
 * ---------------------------------------------------------------------------
 * 作用:
 * - 把 store / queue / event-bus / run-runtime / worker 装配成可运行实例
 * - 对外返回统一 runtime 对象，方便 API 层或测试直接调用
 */
export function createGameCreatorRuntime() {
  const taskStore = new InMemoryTaskStore()
  const runService = new InMemoryRunRuntimeService()
  const runPublisher = new InMemoryRunPublisher(runService)
  const taskEventBus = new InMemoryTaskEventBus(runPublisher)
  const taskQueue = new InMemoryTaskQueue()
  const submitter = new TaskSubmitter({
    taskStore,
    taskQueue,
    taskEventBus,
    runService,
  })

  // TextWorker 构造时会自动把 handlers 绑定到 queue。
  const textWorker = new TextWorker({
    taskStore,
    taskQueue,
    taskEventBus,
  })

  return {
    taskStore,
    runService,
    runPublisher,
    taskEventBus,
    taskQueue,
    submitter,
    textWorker,
  }
}

export type GameCreatorRuntime = ReturnType<typeof createGameCreatorRuntime>

