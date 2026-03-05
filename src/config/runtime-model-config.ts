import fs from 'node:fs'
import path from 'node:path'

/**
 * Runtime Model Config（从源项目配置模型思路迁移而来）
 * ============================================================================
 * 背景：
 * - 源项目模型选择是“provider::modelId”复合键 + 项目优先级覆盖
 * - runtime 当前无数据库，因此改为本地 JSON 配置文件承载同类语义
 *
 * 配置优先级（显式）：
 * 1) 项目级 analysisModel（projects[projectId].analysisModel）
 * 2) 默认级 analysisModel（defaults.analysisModel）
 * 3) 无 -> 抛错（禁止静默降级）
 *
 * 文件路径：
 * - 默认：{runtime_root}/runtime-model-config.json
 * - 可通过环境变量 RUNTIME_MODEL_CONFIG_PATH 覆盖
 */

type JsonRecord = Record<string, unknown>

export type ParsedModelKey = {
  provider: string
  modelId: string
}

export type RuntimeProviderConfig = {
  /**
   * provider ID（例如 openai / openrouter / azure-openai）
   */
  provider: string
  /**
   * 对应 provider API 的 baseUrl（可为空；为空时使用 OpenAI 官方默认）
   */
  baseUrl: string | null
  /**
   * 本地验收场景下直接放 apiKey（生产建议改为 secret manager）
   */
  apiKey: string
  /**
   * 是否启用该 provider
   */
  enabled: boolean
}

export type RuntimeProjectModelConfig = {
  analysisModel: string | null
}

export type RuntimeModelConfigDocument = {
  version: 1
  defaults: RuntimeProjectModelConfig
  projects: Record<string, RuntimeProjectModelConfig>
  providers: Record<string, RuntimeProviderConfig>
  updatedAt: string
}

export type ResolvedAnalysisModelConfig = {
  source: 'project' | 'default'
  modelKey: string
  provider: string
  modelId: string
  baseUrl: string
  apiKey: string
}

const DEFAULT_CONFIG_FILE_NAME = 'runtime-model-config.json'
const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1'

function asObject(value: unknown): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return value as JsonRecord
}

function asString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed || null
}

function toAbsoluteConfigPath(): string {
  const fromEnv = process.env.RUNTIME_MODEL_CONFIG_PATH
  if (fromEnv && fromEnv.trim()) {
    return path.resolve(fromEnv.trim())
  }
  return path.resolve(process.cwd(), DEFAULT_CONFIG_FILE_NAME)
}

/**
 * 严格解析模型键：provider::modelId
 */
export function parseModelKeyStrict(modelKey: string): ParsedModelKey | null {
  const trimmed = modelKey.trim()
  if (!trimmed) return null
  const parts = trimmed.split('::')
  if (parts.length !== 2) return null
  const provider = parts[0]?.trim() || ''
  const modelId = parts[1]?.trim() || ''
  if (!provider || !modelId) return null
  return { provider, modelId }
}

function requireString(value: unknown, field: string): string {
  const text = asString(value)
  if (!text) {
    throw new Error(`${field} must be a non-empty string`)
  }
  return text
}

function requireBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new Error(`${field} must be boolean`)
  }
  return value
}

function normalizeProviderConfig(raw: unknown, fieldPrefix: string): RuntimeProviderConfig {
  const row = asObject(raw)
  const provider = requireString(row.provider, `${fieldPrefix}.provider`)
  const apiKey = requireString(row.apiKey, `${fieldPrefix}.apiKey`)
  const enabled = requireBoolean(row.enabled, `${fieldPrefix}.enabled`)
  const baseUrl = asString(row.baseUrl)
  return {
    provider,
    apiKey,
    enabled,
    baseUrl,
  }
}

function normalizeProjectModelConfig(raw: unknown, fieldPrefix: string): RuntimeProjectModelConfig {
  const row = asObject(raw)
  const analysisModel = asString(row.analysisModel)
  if (analysisModel) {
    const parsed = parseModelKeyStrict(analysisModel)
    if (!parsed) {
      throw new Error(`${fieldPrefix}.analysisModel must be provider::modelId`)
    }
  }
  return {
    analysisModel: analysisModel || null,
  }
}

function createDefaultDocument(): RuntimeModelConfigDocument {
  return {
    version: 1,
    defaults: { analysisModel: null },
    projects: {},
    providers: {},
    updatedAt: new Date().toISOString(),
  }
}

export function loadRuntimeModelConfig(): RuntimeModelConfigDocument {
  const configPath = toAbsoluteConfigPath()
  if (!fs.existsSync(configPath)) {
    return createDefaultDocument()
  }
  const rawText = fs.readFileSync(configPath, 'utf8')
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch (error) {
    throw new Error(`runtime model config parse failed: ${error instanceof Error ? error.message : String(error)}`)
  }

  const root = asObject(parsed)
  const version = root.version
  if (version !== 1) {
    throw new Error('runtime model config version must be 1')
  }

  const defaults = normalizeProjectModelConfig(root.defaults, 'defaults')
  const rawProjects = asObject(root.projects)
  const projects: Record<string, RuntimeProjectModelConfig> = {}
  for (const [projectId, rawProject] of Object.entries(rawProjects)) {
    projects[projectId] = normalizeProjectModelConfig(rawProject, `projects.${projectId}`)
  }

  const rawProviders = asObject(root.providers)
  const providers: Record<string, RuntimeProviderConfig> = {}
  for (const [providerKey, rawProvider] of Object.entries(rawProviders)) {
    const normalized = normalizeProviderConfig(rawProvider, `providers.${providerKey}`)
    if (normalized.provider !== providerKey) {
      throw new Error(`providers.${providerKey}.provider must equal key "${providerKey}"`)
    }
    providers[providerKey] = normalized
  }

  return {
    version: 1,
    defaults,
    projects,
    providers,
    updatedAt: asString(root.updatedAt) || new Date().toISOString(),
  }
}

export function saveRuntimeModelConfig(next: RuntimeModelConfigDocument): string {
  const configPath = toAbsoluteConfigPath()
  const normalized: RuntimeModelConfigDocument = {
    version: 1,
    defaults: normalizeProjectModelConfig(next.defaults, 'defaults'),
    projects: (() => {
      const rows: Record<string, RuntimeProjectModelConfig> = {}
      for (const [projectId, projectConfig] of Object.entries(next.projects || {})) {
        rows[projectId] = normalizeProjectModelConfig(projectConfig, `projects.${projectId}`)
      }
      return rows
    })(),
    providers: (() => {
      const rows: Record<string, RuntimeProviderConfig> = {}
      for (const [providerKey, providerConfig] of Object.entries(next.providers || {})) {
        const normalizedProvider = normalizeProviderConfig(providerConfig, `providers.${providerKey}`)
        if (normalizedProvider.provider !== providerKey) {
          throw new Error(`providers.${providerKey}.provider must equal key "${providerKey}"`)
        }
        rows[providerKey] = normalizedProvider
      }
      return rows
    })(),
    updatedAt: new Date().toISOString(),
  }

  const jsonText = `${JSON.stringify(normalized, null, 2)}\n`
  fs.writeFileSync(configPath, jsonText, 'utf8')
  return configPath
}

export function resolveAnalysisModelConfig(projectId: string): ResolvedAnalysisModelConfig {
  const doc = loadRuntimeModelConfig()
  const projectConfig = doc.projects[projectId]
  const modelKey = projectConfig?.analysisModel || doc.defaults.analysisModel
  const source: 'project' | 'default' = projectConfig?.analysisModel ? 'project' : 'default'

  if (!modelKey) {
    throw new Error(`analysisModel not configured for project "${projectId}" and defaults`)
  }

  const parsed = parseModelKeyStrict(modelKey)
  if (!parsed) {
    throw new Error(`analysisModel is invalid modelKey: ${modelKey}`)
  }

  const providerConfig = doc.providers[parsed.provider]
  if (!providerConfig) {
    throw new Error(`provider config not found for "${parsed.provider}"`)
  }
  if (!providerConfig.enabled) {
    throw new Error(`provider "${parsed.provider}" is disabled`)
  }
  if (!providerConfig.apiKey.trim()) {
    throw new Error(`provider "${parsed.provider}" apiKey is empty`)
  }

  return {
    source,
    modelKey,
    provider: parsed.provider,
    modelId: parsed.modelId,
    baseUrl: providerConfig.baseUrl || DEFAULT_OPENAI_BASE_URL,
    apiKey: providerConfig.apiKey,
  }
}

/**
 * 对外给 Web API 使用的脱敏视图：
 * - apiKey 只保留前后片段，避免页面明文暴露
 */
export function maskRuntimeModelConfig(doc: RuntimeModelConfigDocument): RuntimeModelConfigDocument {
  const maskedProviders: Record<string, RuntimeProviderConfig> = {}
  for (const [providerKey, providerConfig] of Object.entries(doc.providers)) {
    const key = providerConfig.apiKey
    const maskedKey = key.length <= 8
      ? '********'
      : `${key.slice(0, 4)}****${key.slice(-4)}`
    maskedProviders[providerKey] = {
      ...providerConfig,
      apiKey: maskedKey,
    }
  }
  return {
    ...doc,
    providers: maskedProviders,
  }
}

