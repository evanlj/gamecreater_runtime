import { GAME_SPEC_SCHEMA_VERSION, type GameSourceType, type GameSpecV1, validateGameSpecV1 } from './game-spec-schema'
import { resolveAnalysisModelConfig } from '../../config/runtime-model-config'
import { resolveAnalysisModelConfigFromSourceDb } from '../../config/source-db-model-config'

/**
 * 阶段 3 前置：大模型细化器（LLM Refiner）
 * ============================================================================
 * 背景：
 * - 用户要求将“玩家输入 -> 详细设计”改为大模型细化
 * - 但仍需保留结构化门禁（GameSpec v1 schema）
 *
 * 设计原则：
 * 1) LLM 是生成器，Schema 校验是门禁（必须通过）
 * 2) 配置缺失/响应异常/JSON 非法 -> 直接失败（显式失败，不做静默回退）
 * 3) 默认从源项目数据库读取模型配置（与源项目配置中心保持一致）
 * 4) 可通过 GAME_SPEC_LLM_CONFIG_SOURCE 显式切换配置源（无隐式降级）
 */

type JsonRecord = Record<string, unknown>

type LlmRefineInput = {
  projectId: string
  sourceType: GameSourceType
  sourceText: string
  sourceSummary: string
  titleHint: string | null
}

type LlmConfig = {
  apiKey: string
  baseUrl: string
  model: string
  timeoutMs: number
}

type LlmConfigSourceMode = 'source-db' | 'env' | 'file'

function readOptionalIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]
  if (!raw || !raw.trim()) return fallback
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`invalid env ${name}: must be positive integer`)
  }
  return parsed
}

function loadLlmConfig(): LlmConfig {
  const envApiKey = process.env.GAME_SPEC_LLM_API_KEY?.trim() || ''
  const envModel = process.env.GAME_SPEC_LLM_MODEL?.trim() || ''
  const baseUrl = (process.env.GAME_SPEC_LLM_BASE_URL || 'https://api.openai.com/v1').trim()
  const timeoutMs = readOptionalIntEnv('GAME_SPEC_LLM_TIMEOUT_MS', 30_000)
  // 环境变量要么全配，要么不配；只配一半视为配置错误。
  if ((envApiKey && !envModel) || (!envApiKey && envModel)) {
    throw new Error('env GAME_SPEC_LLM_API_KEY and GAME_SPEC_LLM_MODEL must be provided together')
  }
  if (!envApiKey || !envModel) {
    throw new Error('env llm config incomplete')
  }
  return {
    apiKey: envApiKey,
    baseUrl,
    model: envModel,
    timeoutMs,
  }
}

function loadLlmConfigFromRuntimeFile(projectId: string): LlmConfig {
  const timeoutMs = readOptionalIntEnv('GAME_SPEC_LLM_TIMEOUT_MS', 30_000)
  const fromProject = resolveAnalysisModelConfig(projectId)
  return {
    apiKey: fromProject.apiKey,
    baseUrl: fromProject.baseUrl,
    model: fromProject.modelId,
    timeoutMs,
  }
}

async function loadLlmConfigFromSourceDb(projectId: string): Promise<LlmConfig> {
  const timeoutMs = readOptionalIntEnv('GAME_SPEC_LLM_TIMEOUT_MS', 30_000)
  const fromSourceDb = await resolveAnalysisModelConfigFromSourceDb(projectId)
  return {
    apiKey: fromSourceDb.apiKey,
    baseUrl: fromSourceDb.baseUrl,
    model: fromSourceDb.modelId,
    timeoutMs,
  }
}

/**
 * 读取配置来源模式（严格模式，不接受未知值）。
 * ----------------------------------------------------------------------------
 * 默认值说明：
 * - 默认 source-db：满足“使用源项目数据库配置”的迁移目标。
 * - 若你在离线/无数据库环境验收，可临时设置 env 或 file。
 */
function readConfigSourceMode(): LlmConfigSourceMode {
  const raw = process.env.GAME_SPEC_LLM_CONFIG_SOURCE?.trim().toLowerCase()
  if (!raw) return 'source-db'
  if (raw === 'source-db' || raw === 'env' || raw === 'file') {
    return raw
  }
  throw new Error('env GAME_SPEC_LLM_CONFIG_SOURCE must be one of: source-db | env | file')
}

function asObject(value: unknown): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return value as JsonRecord
}

function asString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed || null
}

/**
 * 从 chat.completions 返回中提取文本：
 * - 兼容 content 为 string 或分块数组
 */
function extractMessageContent(responseJson: JsonRecord): string {
  const choices = responseJson.choices
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new Error('llm response missing choices[0]')
  }
  const choice0 = asObject(choices[0])
  const message = asObject(choice0.message)
  const content = message.content

  if (typeof content === 'string') {
    const trimmed = content.trim()
    if (!trimmed) {
      throw new Error('llm response message.content is empty')
    }
    return trimmed
  }

  if (Array.isArray(content)) {
    const parts = content
      .map((part) => {
        const row = asObject(part)
        return asString(row.text) || asString(row.content) || ''
      })
      .filter(Boolean)
    if (parts.length === 0) {
      throw new Error('llm response message.content[] has no text')
    }
    return parts.join('\n').trim()
  }

  throw new Error('llm response message.content has unsupported format')
}

function extractJsonText(rawText: string): string {
  let text = rawText.trim()
  // 去掉 markdown fence 包裹，避免 JSON.parse 失败。
  text = text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/, '')
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end < 0 || end <= start) {
    throw new Error('llm output does not contain valid json object boundary')
  }
  return text.slice(start, end + 1)
}

function buildSystemPrompt(): string {
  return [
    'You are a senior game design architect.',
    'Return ONLY one JSON object that strictly conforms to GameSpec v1.',
    'Do not include markdown, explanation, or extra keys.',
    'Hard constraints:',
    `- schemaVersion must be "${GAME_SPEC_SCHEMA_VERSION}"`,
    '- technical.engine.name must be "unity"',
    '- technical.engine.mode must be "2d"',
    '- technical.engine.renderPipeline must be "urp"',
    '- technical.wechatMiniGame.networkMode must be "weak-network-tolerant"',
    '- sourceType must exactly match user provided sourceType',
  ].join('\n')
}

function buildUserPrompt(params: {
  sourceType: GameSourceType
  sourceSummary: string
  sourceText: string
  titleHint: string | null
}): string {
  return [
    'Input context:',
    `- sourceType: ${params.sourceType}`,
    `- sourceSummary: ${params.sourceSummary}`,
    `- titleHint: ${params.titleHint ?? '(none)'}`,
    '',
    'Player input text:',
    params.sourceText,
    '',
    'Now return refined GameSpec JSON only.',
  ].join('\n')
}

async function postChatCompletion(config: LlmConfig, messages: Array<{ role: 'system' | 'user'; content: string }>) {
  const endpoint = `${config.baseUrl.replace(/\/$/, '')}/chat/completions`
  const abort = new AbortController()
  const timer = setTimeout(() => {
    abort.abort()
  }, config.timeoutMs)

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages,
      }),
      signal: abort.signal,
    })

    const rawText = await response.text()
    if (!response.ok) {
      throw new Error(`llm http error ${response.status}: ${rawText.slice(0, 500)}`)
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(rawText)
    } catch (error) {
      throw new Error(`llm response is not valid json: ${error instanceof Error ? error.message : String(error)}`)
    }
    return asObject(parsed)
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`llm request timeout after ${config.timeoutMs}ms`)
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export async function refineGameSpecWithLlm(input: LlmRefineInput): Promise<GameSpecV1> {
  const projectId = input.projectId.trim()
  if (!projectId) {
    throw new Error('refineGameSpecWithLlm requires non-empty projectId')
  }
  const sourceText = input.sourceText.trim()
  const sourceSummary = input.sourceSummary.trim()
  if (!sourceText) {
    throw new Error('refineGameSpecWithLlm requires non-empty sourceText')
  }
  if (!sourceSummary) {
    throw new Error('refineGameSpecWithLlm requires non-empty sourceSummary')
  }

  const configMode = readConfigSourceMode()
  let config: LlmConfig
  if (configMode === 'source-db') {
    config = await loadLlmConfigFromSourceDb(projectId)
  } else if (configMode === 'env') {
    config = loadLlmConfig()
  } else {
    config = loadLlmConfigFromRuntimeFile(projectId)
  }

  const messages = [
    { role: 'system' as const, content: buildSystemPrompt() },
    {
      role: 'user' as const,
      content: buildUserPrompt({
        sourceType: input.sourceType,
        sourceSummary,
        sourceText,
        titleHint: input.titleHint,
      }),
    },
  ]

  const completion = await postChatCompletion(config, messages)
  const rawContent = extractMessageContent(completion)
  const jsonText = extractJsonText(rawContent)

  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch (error) {
    throw new Error(`llm output json parse failed: ${error instanceof Error ? error.message : String(error)}`)
  }

  const validated = validateGameSpecV1(parsed)
  if (validated.sourceType !== input.sourceType) {
    throw new Error(`llm output sourceType mismatch: expected ${input.sourceType}, got ${validated.sourceType}`)
  }
  return validated
}
