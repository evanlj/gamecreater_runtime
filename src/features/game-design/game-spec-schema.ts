/**
 * 阶段 2 新增文件（GameSpec v1）
 * ---------------------------------------------------------------------------
 * 设计原则:
 * - 输出必须结构化，供 Unity 2D 与微信小游戏链路直接消费
 * - 无“随便字符串”兜底，字段不完整时直接抛错
 */

export const GAME_SPEC_SCHEMA_VERSION = 'game-spec/v1' as const

export type GameSourceType = 'idea' | 'screenshot'

export type GameGenre =
  | 'platformer'
  | 'tower-defense'
  | 'mmorpg'
  | 'runner'
  | 'idle'
  | 'puzzle'
  | 'roguelike'
  | 'simulation'
  | 'action-rpg'
  | 'shooting'

export type GameSpecV1 = {
  schemaVersion: typeof GAME_SPEC_SCHEMA_VERSION
  generatedAt: string
  sourceType: GameSourceType
  sourceSummary: string
  game: {
    title: string
    highConcept: string
    genrePrimary: GameGenre
    targetAudience: string
    sessionLengthMinutes: number
  }
  gameplay: {
    coreLoop: string[]
    controlScheme: string[]
    failState: string
    winState: string
  }
  content: {
    artStyle: string
    camera: '2d-side' | '2d-topdown'
    levelStructure: string
    uiStyle: string
  }
  technical: {
    engine: {
      name: 'unity'
      mode: '2d'
      minVersion: string
      renderPipeline: 'urp'
    }
    wechatMiniGame: {
      packageBudgetMB: number
      startupTargetSeconds: number
      fpsTarget: 30 | 45 | 60
      memoryBudgetMB: number
      networkMode: 'weak-network-tolerant'
    }
  }
  delivery: {
    milestones: Array<{
      name: string
      exitCriteria: string[]
    }>
    acceptanceCriteria: string[]
  }
  risks: Array<{
    risk: string
    mitigation: string
  }>
}

function mustString(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new Error(`${field} must be a string`)
  const trimmed = value.trim()
  if (!trimmed) throw new Error(`${field} must be a non-empty string`)
  return trimmed
}

function mustNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${field} must be a finite number`)
  }
  return value
}

function mustStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) throw new Error(`${field} must be an array`)
  const normalized = value.map((item, index) => mustString(item, `${field}[${index}]`))
  if (normalized.length === 0) throw new Error(`${field} must not be empty`)
  return normalized
}

function mustObject(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${field} must be an object`)
  }
  return value as Record<string, unknown>
}

function assertGenre(value: string): GameGenre {
  const allowed: GameGenre[] = [
    'platformer',
    'tower-defense',
    'mmorpg',
    'runner',
    'idle',
    'puzzle',
    'roguelike',
    'simulation',
    'action-rpg',
    'shooting',
  ]
  if (!allowed.includes(value as GameGenre)) {
    throw new Error(`game.genrePrimary has unsupported genre: ${value}`)
  }
  return value as GameGenre
}

/**
 * validateGameSpecV1:
 * - 运行于 worker 输出后，保证写入/传输之前 schema 已合规
 * - 返回强类型对象供后续流程使用
 */
export function validateGameSpecV1(input: unknown): GameSpecV1 {
  const root = mustObject(input, 'gameSpec')
  const schemaVersion = mustString(root.schemaVersion, 'schemaVersion')
  if (schemaVersion !== GAME_SPEC_SCHEMA_VERSION) {
    throw new Error(`schemaVersion must be "${GAME_SPEC_SCHEMA_VERSION}"`)
  }
  const sourceType = mustString(root.sourceType, 'sourceType')
  if (sourceType !== 'idea' && sourceType !== 'screenshot') {
    throw new Error('sourceType must be "idea" or "screenshot"')
  }

  const game = mustObject(root.game, 'game')
  const gameplay = mustObject(root.gameplay, 'gameplay')
  const content = mustObject(root.content, 'content')
  const technical = mustObject(root.technical, 'technical')
  const engine = mustObject(technical.engine, 'technical.engine')
  const wechat = mustObject(technical.wechatMiniGame, 'technical.wechatMiniGame')
  const delivery = mustObject(root.delivery, 'delivery')

  const milestonesRaw = delivery.milestones
  if (!Array.isArray(milestonesRaw) || milestonesRaw.length === 0) {
    throw new Error('delivery.milestones must be a non-empty array')
  }
  const milestones = milestonesRaw.map((item, index) => {
    const row = mustObject(item, `delivery.milestones[${index}]`)
    return {
      name: mustString(row.name, `delivery.milestones[${index}].name`),
      exitCriteria: mustStringArray(row.exitCriteria, `delivery.milestones[${index}].exitCriteria`),
    }
  })

  const risksRaw = root.risks
  if (!Array.isArray(risksRaw) || risksRaw.length === 0) {
    throw new Error('risks must be a non-empty array')
  }
  const risks = risksRaw.map((item, index) => {
    const row = mustObject(item, `risks[${index}]`)
    return {
      risk: mustString(row.risk, `risks[${index}].risk`),
      mitigation: mustString(row.mitigation, `risks[${index}].mitigation`),
    }
  })

  const camera = mustString(content.camera, 'content.camera')
  if (camera !== '2d-side' && camera !== '2d-topdown') {
    throw new Error('content.camera must be "2d-side" or "2d-topdown"')
  }

  const fpsTarget = mustNumber(wechat.fpsTarget, 'technical.wechatMiniGame.fpsTarget')
  if (fpsTarget !== 30 && fpsTarget !== 45 && fpsTarget !== 60) {
    throw new Error('technical.wechatMiniGame.fpsTarget must be 30, 45, or 60')
  }

  const engineName = mustString(engine.name, 'technical.engine.name')
  if (engineName !== 'unity') throw new Error('technical.engine.name must be "unity"')
  const engineMode = mustString(engine.mode, 'technical.engine.mode')
  if (engineMode !== '2d') throw new Error('technical.engine.mode must be "2d"')
  const renderPipeline = mustString(engine.renderPipeline, 'technical.engine.renderPipeline')
  if (renderPipeline !== 'urp') throw new Error('technical.engine.renderPipeline must be "urp"')

  const networkMode = mustString(wechat.networkMode, 'technical.wechatMiniGame.networkMode')
  if (networkMode !== 'weak-network-tolerant') {
    throw new Error('technical.wechatMiniGame.networkMode must be "weak-network-tolerant"')
  }

  return {
    schemaVersion: GAME_SPEC_SCHEMA_VERSION,
    generatedAt: mustString(root.generatedAt, 'generatedAt'),
    sourceType,
    sourceSummary: mustString(root.sourceSummary, 'sourceSummary'),
    game: {
      title: mustString(game.title, 'game.title'),
      highConcept: mustString(game.highConcept, 'game.highConcept'),
      genrePrimary: assertGenre(mustString(game.genrePrimary, 'game.genrePrimary')),
      targetAudience: mustString(game.targetAudience, 'game.targetAudience'),
      sessionLengthMinutes: mustNumber(game.sessionLengthMinutes, 'game.sessionLengthMinutes'),
    },
    gameplay: {
      coreLoop: mustStringArray(gameplay.coreLoop, 'gameplay.coreLoop'),
      controlScheme: mustStringArray(gameplay.controlScheme, 'gameplay.controlScheme'),
      failState: mustString(gameplay.failState, 'gameplay.failState'),
      winState: mustString(gameplay.winState, 'gameplay.winState'),
    },
    content: {
      artStyle: mustString(content.artStyle, 'content.artStyle'),
      camera,
      levelStructure: mustString(content.levelStructure, 'content.levelStructure'),
      uiStyle: mustString(content.uiStyle, 'content.uiStyle'),
    },
    technical: {
      engine: {
        name: 'unity',
        mode: '2d',
        minVersion: mustString(engine.minVersion, 'technical.engine.minVersion'),
        renderPipeline: 'urp',
      },
      wechatMiniGame: {
        packageBudgetMB: mustNumber(wechat.packageBudgetMB, 'technical.wechatMiniGame.packageBudgetMB'),
        startupTargetSeconds: mustNumber(wechat.startupTargetSeconds, 'technical.wechatMiniGame.startupTargetSeconds'),
        fpsTarget,
        memoryBudgetMB: mustNumber(wechat.memoryBudgetMB, 'technical.wechatMiniGame.memoryBudgetMB'),
        networkMode: 'weak-network-tolerant',
      },
    },
    delivery: {
      milestones,
      acceptanceCriteria: mustStringArray(delivery.acceptanceCriteria, 'delivery.acceptanceCriteria'),
    },
    risks,
  }
}
