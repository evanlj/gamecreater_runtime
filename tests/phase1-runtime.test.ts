import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGameCreatorRuntime } from '../src/core/bootstrap/create-runtime'
import { RUN_EVENT_TYPE, RUN_STATUS } from '../src/core/run-runtime/types'
import { TASK_STATUS, TASK_TYPE } from '../src/core/task/types'
import { resetSourceEnvCacheForTests } from '../src/config/source-db-model-config'
import { submitGameSpecFromIdea, submitGameSpecFromScreenshot } from '../src/features/game-design/api-submit'
import type { GameSourceType } from '../src/features/game-design/game-spec-schema'

/**
 * 测试辅助：等待条件成立（用于异步队列消费完成）
 */
async function waitForCondition(
  predicate: () => boolean,
  timeoutMs = 3_000,
  intervalMs = 20,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise<void>((resolve) => setTimeout(resolve, intervalMs))
  }
  throw new Error(`waitForCondition timeout after ${timeoutMs}ms`)
}

function buildMockGameSpec(params: {
  sourceType: GameSourceType
  sourceSummary: string
  genrePrimary: 'tower-defense' | 'platformer' | 'mmorpg'
  title: string
}) {
  return {
    schemaVersion: 'game-spec/v1',
    generatedAt: new Date().toISOString(),
    sourceType: params.sourceType,
    sourceSummary: params.sourceSummary,
    game: {
      title: params.title,
      highConcept: 'LLM refined game concept',
      genrePrimary: params.genrePrimary,
      targetAudience: 'wechat mini game users',
      sessionLengthMinutes: params.genrePrimary === 'mmorpg' ? 25 : 10,
    },
    gameplay: {
      coreLoop: ['enter gameplay', 'play objective', 'reward and progress'],
      controlScheme: ['left joystick', 'right action buttons'],
      failState: 'key objective failed',
      winState: 'key objective completed',
    },
    content: {
      artStyle: 'stylized',
      camera: params.genrePrimary === 'platformer' ? '2d-side' : '2d-topdown',
      levelStructure: 'chapter based',
      uiStyle: 'mobile-first',
    },
    technical: {
      engine: {
        name: 'unity',
        mode: '2d',
        minVersion: '2022.3 LTS',
        renderPipeline: 'urp',
      },
      wechatMiniGame: {
        packageBudgetMB: 18,
        startupTargetSeconds: 4,
        fpsTarget: 60,
        memoryBudgetMB: 180,
        networkMode: 'weak-network-tolerant',
      },
    },
    delivery: {
      milestones: [
        { name: 'M1', exitCriteria: ['core loop playable'] },
        { name: 'M2', exitCriteria: ['unity 2d stable'] },
      ],
      acceptanceCriteria: ['schema valid', 'playable prototype'],
    },
    risks: [
      {
        risk: 'design drift',
        mitigation: 'add weekly review',
      },
    ],
  }
}

function inferGenreByPromptText(text: string): 'tower-defense' | 'platformer' | 'mmorpg' {
  const lowered = text.toLowerCase()
  if (lowered.includes('mmo') || lowered.includes('mmorpg') || text.includes('多人在线')) return 'mmorpg'
  if (lowered.includes('platformer') || text.includes('平台跳跃') || text.includes('跳跃')) return 'platformer'
  return 'tower-defense'
}

function extractLastMessageContent(body: unknown): string {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return ''
  const payload = body as Record<string, unknown>
  const messages = payload.messages
  if (!Array.isArray(messages) || messages.length === 0) return ''
  const last = messages[messages.length - 1]
  if (!last || typeof last !== 'object' || Array.isArray(last)) return ''
  const content = (last as Record<string, unknown>).content
  return typeof content === 'string' ? content : ''
}

function installMockLlmFetch() {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const rawBody = typeof init?.body === 'string' ? init.body : '{}'
    const body = JSON.parse(rawBody) as unknown
    const promptText = extractLastMessageContent(body)
    const genre = inferGenreByPromptText(promptText)
    const sourceType: GameSourceType = promptText.includes('sourceType: screenshot') ? 'screenshot' : 'idea'

    const sourceSummaryMatch = promptText.match(/sourceSummary:\s*(.+)/)
    const sourceSummary = sourceSummaryMatch?.[1]?.trim() || 'summary-from-mock'
    const titleMatch = promptText.match(/titleHint:\s*(.+)/)
    const title = (titleMatch?.[1]?.trim() || 'Mock Title').replace('(none)', 'Mock Title')

    const spec = buildMockGameSpec({
      sourceType,
      sourceSummary,
      genrePrimary: genre,
      title,
    })
    const responseBody = {
      id: 'chatcmpl-mock',
      object: 'chat.completion',
      choices: [
        {
          index: 0,
          finish_reason: 'stop',
          message: {
            role: 'assistant',
            content: JSON.stringify(spec),
          },
        },
      ],
    }
    return new Response(JSON.stringify(responseBody), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  })

  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const baseEnvSnapshot = {
  configSource: process.env.GAME_SPEC_LLM_CONFIG_SOURCE,
  apiKey: process.env.GAME_SPEC_LLM_API_KEY,
  model: process.env.GAME_SPEC_LLM_MODEL,
  baseUrl: process.env.GAME_SPEC_LLM_BASE_URL,
  timeoutMs: process.env.GAME_SPEC_LLM_TIMEOUT_MS,
  runtimeModelConfigPath: process.env.RUNTIME_MODEL_CONFIG_PATH,
  sourceProjectEnvPath: process.env.SOURCE_PROJECT_ENV_PATH,
  databaseUrl: process.env.DATABASE_URL,
}

const runtimeModelConfigTestPath = path.resolve(__dirname, '.tmp-runtime-model-config.json')
const sourceEnvEmptyTestPath = path.resolve(__dirname, '.tmp-source-project-empty.env')

beforeEach(() => {
  process.env.GAME_SPEC_LLM_CONFIG_SOURCE = 'env'
  process.env.GAME_SPEC_LLM_API_KEY = 'test-key'
  process.env.GAME_SPEC_LLM_MODEL = 'test-model'
  process.env.GAME_SPEC_LLM_BASE_URL = 'https://mock-llm.local/v1'
  process.env.GAME_SPEC_LLM_TIMEOUT_MS = '10000'
  process.env.RUNTIME_MODEL_CONFIG_PATH = runtimeModelConfigTestPath
  delete process.env.SOURCE_PROJECT_ENV_PATH
  if (fs.existsSync(runtimeModelConfigTestPath)) {
    fs.unlinkSync(runtimeModelConfigTestPath)
  }
  if (fs.existsSync(sourceEnvEmptyTestPath)) {
    fs.unlinkSync(sourceEnvEmptyTestPath)
  }
  resetSourceEnvCacheForTests()
  installMockLlmFetch()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  resetSourceEnvCacheForTests()

  if (baseEnvSnapshot.configSource === undefined) delete process.env.GAME_SPEC_LLM_CONFIG_SOURCE
  else process.env.GAME_SPEC_LLM_CONFIG_SOURCE = baseEnvSnapshot.configSource

  if (baseEnvSnapshot.apiKey === undefined) delete process.env.GAME_SPEC_LLM_API_KEY
  else process.env.GAME_SPEC_LLM_API_KEY = baseEnvSnapshot.apiKey

  if (baseEnvSnapshot.model === undefined) delete process.env.GAME_SPEC_LLM_MODEL
  else process.env.GAME_SPEC_LLM_MODEL = baseEnvSnapshot.model

  if (baseEnvSnapshot.baseUrl === undefined) delete process.env.GAME_SPEC_LLM_BASE_URL
  else process.env.GAME_SPEC_LLM_BASE_URL = baseEnvSnapshot.baseUrl

  if (baseEnvSnapshot.timeoutMs === undefined) delete process.env.GAME_SPEC_LLM_TIMEOUT_MS
  else process.env.GAME_SPEC_LLM_TIMEOUT_MS = baseEnvSnapshot.timeoutMs

  if (baseEnvSnapshot.runtimeModelConfigPath === undefined) delete process.env.RUNTIME_MODEL_CONFIG_PATH
  else process.env.RUNTIME_MODEL_CONFIG_PATH = baseEnvSnapshot.runtimeModelConfigPath

  if (baseEnvSnapshot.sourceProjectEnvPath === undefined) delete process.env.SOURCE_PROJECT_ENV_PATH
  else process.env.SOURCE_PROJECT_ENV_PATH = baseEnvSnapshot.sourceProjectEnvPath

  if (baseEnvSnapshot.databaseUrl === undefined) delete process.env.DATABASE_URL
  else process.env.DATABASE_URL = baseEnvSnapshot.databaseUrl

  if (fs.existsSync(runtimeModelConfigTestPath)) {
    fs.unlinkSync(runtimeModelConfigTestPath)
  }
  if (fs.existsSync(sourceEnvEmptyTestPath)) {
    fs.unlinkSync(sourceEnvEmptyTestPath)
  }
})

describe('phase1 runtime migration', () => {
  it('should complete submit -> worker -> run lifecycle for runtime smoke task', async () => {
    const runtime = createGameCreatorRuntime()
    const collectedRunEventTypes: string[] = []

    runtime.runPublisher.subscribe((event) => {
      collectedRunEventTypes.push(event.eventType)
    })

    const submitResult = await runtime.submitter.submitTask({
      userId: 'u-001',
      projectId: 'p-001',
      type: TASK_TYPE.RUNTIME_SMOKE,
      targetType: 'runtime',
      targetId: 'phase1',
      payload: {
        message: 'hello runtime',
      },
      dedupeKey: null,
      requestId: 'req-001',
    })

    expect(submitResult.success).toBe(true)
    expect(submitResult.async).toBe(true)
    expect(submitResult.deduped).toBe(false)
    expect(typeof submitResult.taskId).toBe('string')
    expect(typeof submitResult.runId).toBe('string')

    await waitForCondition(() => {
      const task = runtime.taskStore.getTaskById(submitResult.taskId)
      return task?.status === TASK_STATUS.COMPLETED
    })

    const task = runtime.taskStore.getTaskById(submitResult.taskId)
    expect(task).not.toBeNull()
    expect(task?.status).toBe(TASK_STATUS.COMPLETED)

    const run = runtime.runService.getRunById(submitResult.runId as string)
    expect(run).not.toBeNull()
    expect(run?.status).toBe(RUN_STATUS.COMPLETED)

    // 断言具体 run 事件序列包含关键节点（非空泛 toHaveBeenCalled）。
    expect(collectedRunEventTypes).toContain(RUN_EVENT_TYPE.RUN_START)
    expect(collectedRunEventTypes).toContain(RUN_EVENT_TYPE.STEP_START)
    expect(collectedRunEventTypes).toContain(RUN_EVENT_TYPE.STEP_COMPLETE)
    expect(collectedRunEventTypes).toContain(RUN_EVENT_TYPE.RUN_COMPLETE)
  })

  it('should return deduped task when dedupe key is reused', async () => {
    const runtime = createGameCreatorRuntime()

    const first = await runtime.submitter.submitTask({
      userId: 'u-001',
      projectId: 'p-001',
      type: TASK_TYPE.RUNTIME_SMOKE,
      targetType: 'runtime',
      targetId: 'same-target',
      payload: { message: 'same dedupe' },
      dedupeKey: 'dedupe-1',
      requestId: 'req-a',
    })

    const second = await runtime.submitter.submitTask({
      userId: 'u-001',
      projectId: 'p-001',
      type: TASK_TYPE.RUNTIME_SMOKE,
      targetType: 'runtime',
      targetId: 'same-target',
      payload: { message: 'same dedupe' },
      dedupeKey: 'dedupe-1',
      requestId: 'req-b',
    })

    expect(second.deduped).toBe(true)
    expect(second.taskId).toBe(first.taskId)
  })

  it('should fail explicitly when submitting unsupported task type', async () => {
    const runtime = createGameCreatorRuntime()

    await expect(async () => {
      await runtime.submitter.submitTask({
        userId: 'u-001',
        projectId: 'p-001',
        // 受控构造非法输入：仅用于验证 submitter 的显式失败行为。
        type: 'unknown_task_type' as unknown as (typeof TASK_TYPE)[keyof typeof TASK_TYPE],
        targetType: 'runtime',
        targetId: 'x',
        payload: {},
        dedupeKey: null,
      })
    }).rejects.toThrowError(/unsupported workflow mapping/i)
  })
})

describe('phase2 game design pipeline', () => {
  it('should generate validated GameSpec from idea text', async () => {
    const runtime = createGameCreatorRuntime()

    const submitResult = await submitGameSpecFromIdea(runtime, {
      userId: 'u-g1',
      projectId: 'p-g1',
      targetId: 'idea-001',
      ideaText: '做一个2D塔防微信小游戏，包含波次进攻、炮塔升级和首领关。',
      titleHint: 'Tower Mini',
    })

    await waitForCondition(() => {
      const task = runtime.taskStore.getTaskById(submitResult.taskId)
      return task?.status === TASK_STATUS.COMPLETED
    })

    const run = runtime.runService.getRunById(submitResult.runId as string)
    expect(run).not.toBeNull()
    expect(run?.status).toBe(RUN_STATUS.COMPLETED)

    const output = (run?.output ?? {}) as Record<string, unknown>
    const outputEnvelope = (output.output ?? {}) as Record<string, unknown>
    const gameSpec = (outputEnvelope.gameSpec ?? {}) as Record<string, unknown>

    expect(outputEnvelope.taskType).toBe(TASK_TYPE.GAME_SPEC_FROM_IDEA)
    expect(gameSpec.schemaVersion).toBe('game-spec/v1')
    expect(gameSpec.sourceType).toBe('idea')

    const game = (gameSpec.game ?? {}) as Record<string, unknown>
    expect(game.genrePrimary).toBe('tower-defense')

    const technical = (gameSpec.technical ?? {}) as Record<string, unknown>
    const engine = (technical.engine ?? {}) as Record<string, unknown>
    const wechat = (technical.wechatMiniGame ?? {}) as Record<string, unknown>
    expect(engine.name).toBe('unity')
    expect(engine.mode).toBe('2d')
    expect(wechat.networkMode).toBe('weak-network-tolerant')
  })

  it('should support MMO keyword and generate mmorpg genre spec', async () => {
    const runtime = createGameCreatorRuntime()

    const submitResult = await submitGameSpecFromIdea(runtime, {
      userId: 'u-gmmo',
      projectId: 'p-gmmo',
      targetId: 'idea-mmo-001',
      ideaText: '做一个2D的MMO项目，支持公会、副本和交易行。',
      titleHint: '2D MMO Demo',
    })

    await waitForCondition(() => {
      const task = runtime.taskStore.getTaskById(submitResult.taskId)
      return task?.status === TASK_STATUS.COMPLETED
    })

    const run = runtime.runService.getRunById(submitResult.runId as string)
    expect(run).not.toBeNull()
    expect(run?.status).toBe(RUN_STATUS.COMPLETED)

    const output = (run?.output ?? {}) as Record<string, unknown>
    const outputEnvelope = (output.output ?? {}) as Record<string, unknown>
    const gameSpec = (outputEnvelope.gameSpec ?? {}) as Record<string, unknown>
    const game = (gameSpec.game ?? {}) as Record<string, unknown>
    expect(game.genrePrimary).toBe('mmorpg')
  })

  it('should generate GameSpec from screenshot summary when visionSummary is provided', async () => {
    const runtime = createGameCreatorRuntime()

    const submitResult = await submitGameSpecFromScreenshot(runtime, {
      userId: 'u-g2',
      projectId: 'p-g2',
      targetId: 'shot-001',
      screenshotUrl: 'https://example.com/shot.png',
      visionSummary: '画面是横版平台跳跃，角色需要躲避机关并收集金币。',
      titleHint: 'Jump Shot',
    })

    await waitForCondition(() => {
      const task = runtime.taskStore.getTaskById(submitResult.taskId)
      return task?.status === TASK_STATUS.COMPLETED
    })

    const run = runtime.runService.getRunById(submitResult.runId as string)
    expect(run).not.toBeNull()
    expect(run?.status).toBe(RUN_STATUS.COMPLETED)

    const output = (run?.output ?? {}) as Record<string, unknown>
    const outputEnvelope = (output.output ?? {}) as Record<string, unknown>
    const gameSpec = (outputEnvelope.gameSpec ?? {}) as Record<string, unknown>
    const game = (gameSpec.game ?? {}) as Record<string, unknown>
    expect(outputEnvelope.taskType).toBe(TASK_TYPE.GAME_SPEC_FROM_SCREENSHOT)
    expect(gameSpec.sourceType).toBe('screenshot')
    expect(game.genrePrimary).toBe('platformer')
  })

  it('should fail run explicitly when file mode is enabled but runtime model config is missing', async () => {
    const runtime = createGameCreatorRuntime()
    process.env.GAME_SPEC_LLM_CONFIG_SOURCE = 'file'
    delete process.env.GAME_SPEC_LLM_API_KEY
    delete process.env.GAME_SPEC_LLM_MODEL

    const submitResult = await submitGameSpecFromIdea(runtime, {
      userId: 'u-g3',
      projectId: 'p-g3',
      targetId: 'idea-missing-env',
      ideaText: '做一个2D项目，偏轻量多人玩法。',
      titleHint: 'Missing Env',
    })

    await waitForCondition(() => {
      const task = runtime.taskStore.getTaskById(submitResult.taskId)
      return task?.status === TASK_STATUS.FAILED
    })

    const task = runtime.taskStore.getTaskById(submitResult.taskId)
    expect(task?.status).toBe(TASK_STATUS.FAILED)
    expect(task?.errorCode).toBe('WORKER_EXECUTION_FAILED')
    expect(task?.errorMessage).toMatch(/analysisModel not configured/i)

    const run = runtime.runService.getRunById(submitResult.runId as string)
    expect(run?.status).toBe(RUN_STATUS.FAILED)
    expect(run?.errorMessage).toMatch(/analysisModel not configured/i)
  })

  it('should fail explicitly in source-db mode when DATABASE_URL is missing', async () => {
    const runtime = createGameCreatorRuntime()
    process.env.GAME_SPEC_LLM_CONFIG_SOURCE = 'source-db'
    delete process.env.GAME_SPEC_LLM_API_KEY
    delete process.env.GAME_SPEC_LLM_MODEL
    delete process.env.DATABASE_URL

    fs.writeFileSync(sourceEnvEmptyTestPath, 'NEXTAUTH_SECRET=test-secret-only\n', 'utf8')
    process.env.SOURCE_PROJECT_ENV_PATH = sourceEnvEmptyTestPath
    resetSourceEnvCacheForTests()

    const submitResult = await submitGameSpecFromIdea(runtime, {
      userId: 'u-g4',
      projectId: 'p-g4',
      targetId: 'idea-source-db-missing-url',
      ideaText: '做一个2D微信小游戏，包含每日挑战。',
      titleHint: 'SourceDb Missing Url',
    })

    await waitForCondition(() => {
      const task = runtime.taskStore.getTaskById(submitResult.taskId)
      return task?.status === TASK_STATUS.FAILED
    })

    const task = runtime.taskStore.getTaskById(submitResult.taskId)
    expect(task?.status).toBe(TASK_STATUS.FAILED)
    expect(task?.errorMessage).toMatch(/missing source env: DATABASE_URL/i)

    const run = runtime.runService.getRunById(submitResult.runId as string)
    expect(run?.status).toBe(RUN_STATUS.FAILED)
    expect(run?.errorMessage).toMatch(/missing source env: DATABASE_URL/i)
  })

  it('should fail explicitly when GAME_SPEC_LLM_CONFIG_SOURCE is invalid', async () => {
    const runtime = createGameCreatorRuntime()
    process.env.GAME_SPEC_LLM_CONFIG_SOURCE = 'invalid-mode'

    const submitResult = await submitGameSpecFromIdea(runtime, {
      userId: 'u-g5',
      projectId: 'p-g5',
      targetId: 'idea-invalid-mode',
      ideaText: '做一个2D解谜微信小游戏。',
      titleHint: 'Invalid Mode',
    })

    await waitForCondition(() => {
      const task = runtime.taskStore.getTaskById(submitResult.taskId)
      return task?.status === TASK_STATUS.FAILED
    })

    const task = runtime.taskStore.getTaskById(submitResult.taskId)
    expect(task?.status).toBe(TASK_STATUS.FAILED)
    expect(task?.errorMessage).toMatch(/GAME_SPEC_LLM_CONFIG_SOURCE must be one of/i)

    const run = runtime.runService.getRunById(submitResult.runId as string)
    expect(run?.status).toBe(RUN_STATUS.FAILED)
    expect(run?.errorMessage).toMatch(/GAME_SPEC_LLM_CONFIG_SOURCE must be one of/i)
  })
})
