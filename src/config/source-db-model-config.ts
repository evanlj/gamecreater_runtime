import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import mysql from 'mysql2/promise'
import { parseModelKeyStrict, type ResolvedAnalysisModelConfig } from './runtime-model-config'

/**
 * Source DB Model Config Resolver
 * ============================================================================
 * 目标：
 * - 复用源项目数据库中的模型配置逻辑（项目优先 + 用户偏好）
 * - 读取源项目 DATABASE_URL，并解析 user_preferences.customProviders
 * - 解密 provider apiKey（与源项目 crypto-utils 兼容）
 *
 * 关键约束：
 * - 配置缺失、模型键非法、provider 不存在、apiKey 解密失败时均显式失败
 * - 不做“静默默认 provider”或“猜测 model”的隐式兜底
 */

type JsonRecord = Record<string, unknown>

type SourceDbProjectRow = {
  userId: string
  projectAnalysisModel: string | null
  userAnalysisModel: string | null
  customProviders: string | null
}

type CustomProvider = {
  id: string
  name: string
  baseUrl?: string
  apiKey?: string
  apiMode?: 'gemini-sdk' | 'openai-official'
}

const DEFAULT_SOURCE_ENV_PATH = path.resolve(process.cwd(), '..', '.env')
const API_KEY_ALGO = 'aes-256-gcm'
const API_KEY_SALT = 'waoowaoo-api-key-salt-v1'
const API_KEY_DERIVED_LEN = 32
const OPENAI_DEFAULT_BASE_URL = 'https://api.openai.com/v1'
const OPENROUTER_DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1'

let cachedSourceEnvMap: Record<string, string> | null = null

/**
 * 仅用于测试：清空 SOURCE_PROJECT_ENV_PATH 的解析缓存。
 * ----------------------------------------------------------------------------
 * 说明：
 * - 运行期会缓存 .env 读取结果以减少 IO；
 * - 测试里若频繁切换 SOURCE_PROJECT_ENV_PATH，需要显式清缓存。
 */
export function resetSourceEnvCacheForTests(): void {
  cachedSourceEnvMap = null
}

function asObject(value: unknown): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return value as JsonRecord
}

function readTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function parseDotEnvFile(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) return {}
  const text = fs.readFileSync(filePath, 'utf8')
  const result: Record<string, string> = {}
  const lines = text.split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx <= 0) continue
    const key = trimmed.slice(0, eqIdx).trim()
    let value = trimmed.slice(eqIdx + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    result[key] = value
  }
  return result
}

function readSourceEnvValue(name: string): string | null {
  const fromProcess = process.env[name]
  if (fromProcess && fromProcess.trim()) return fromProcess.trim()

  if (!cachedSourceEnvMap) {
    const sourceEnvPath = process.env.SOURCE_PROJECT_ENV_PATH?.trim() || DEFAULT_SOURCE_ENV_PATH
    cachedSourceEnvMap = parseDotEnvFile(sourceEnvPath)
  }
  const fromFile = cachedSourceEnvMap[name]
  return fromFile && fromFile.trim() ? fromFile.trim() : null
}

function mustReadSourceEnv(name: string): string {
  const value = readSourceEnvValue(name)
  if (!value) {
    throw new Error(`missing source env: ${name}`)
  }
  return value
}

function normalizeProviderBaseUrl(providerId: string, rawBaseUrl?: string): string {
  const baseUrl = readTrimmedString(rawBaseUrl)
  const providerKey = getProviderKey(providerId)

  // 明确 provider 默认地址（仅少数官方 provider），其余 provider 必须显式提供。
  if (!baseUrl) {
    if (providerKey === 'openai') return OPENAI_DEFAULT_BASE_URL
    if (providerKey === 'openrouter') return OPENROUTER_DEFAULT_BASE_URL
    throw new Error(`provider "${providerId}" baseUrl is empty`)
  }

  // 与源项目逻辑一致：openai-compatible 类型若缺少 /v1，则补齐。
  if (providerKey !== 'openai-compatible') return baseUrl
  try {
    const parsed = new URL(baseUrl)
    const hasV1 = parsed.pathname.split('/').filter(Boolean).includes('v1')
    if (hasV1) return baseUrl
    const trimmedPath = parsed.pathname.replace(/\/+$/, '')
    parsed.pathname = `${trimmedPath === '' || trimmedPath === '/' ? '' : trimmedPath}/v1`
    return parsed.toString()
  } catch {
    // 不吞错：保留原值给后续 HTTP 调用报错，便于定位配置问题。
    return baseUrl
  }
}

function parseCustomProviders(rawProviders: string | null | undefined): CustomProvider[] {
  if (!rawProviders) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(rawProviders)
  } catch {
    throw new Error('customProviders is not valid JSON')
  }
  if (!Array.isArray(parsed)) {
    throw new Error('customProviders must be an array')
  }

  const providers: CustomProvider[] = []
  for (let i = 0; i < parsed.length; i += 1) {
    const raw = parsed[i]
    const row = asObject(raw)
    const id = readTrimmedString(row.id)
    const name = readTrimmedString(row.name)
    if (!id || !name) {
      throw new Error(`customProviders[${i}] missing id or name`)
    }
    if (providers.some((existing) => existing.id.toLowerCase() === id.toLowerCase())) {
      throw new Error(`customProviders[${i}] duplicated id: ${id}`)
    }
    const apiModeRaw = row.apiMode
    const apiMode = apiModeRaw === 'gemini-sdk' || apiModeRaw === 'openai-official'
      ? apiModeRaw
      : undefined

    const next: CustomProvider = {
      id,
      name,
    }
    const baseUrl = readTrimmedString(row.baseUrl)
    const apiKey = readTrimmedString(row.apiKey)
    if (baseUrl) next.baseUrl = baseUrl
    if (apiKey) next.apiKey = apiKey
    if (apiMode) next.apiMode = apiMode
    providers.push(next)
  }
  return providers
}

function getProviderKey(providerId: string): string {
  const idx = providerId.indexOf(':')
  return idx === -1 ? providerId : providerId.slice(0, idx)
}

function deriveEncryptionKey(): Buffer {
  const secret = readSourceEnvValue('API_ENCRYPTION_KEY') || readSourceEnvValue('NEXTAUTH_SECRET')
  if (!secret) {
    throw new Error('API_ENCRYPTION_KEY or NEXTAUTH_SECRET is required to decrypt provider apiKey')
  }
  return crypto.pbkdf2Sync(secret, API_KEY_SALT, 100000, API_KEY_DERIVED_LEN, 'sha256')
}

function decryptApiKey(ciphertext: string): string {
  const raw = ciphertext.trim()
  if (!raw) throw new Error('encrypted apiKey is empty')
  const parts = raw.split(':')
  if (parts.length !== 3) {
    // 兼容可能明文存储的历史场景：不做自动掩盖，直接抛错更安全。
    throw new Error('encrypted apiKey format invalid (expected iv:authTag:ciphertext)')
  }
  const ivHex = parts[0]
  const authTagHex = parts[1]
  const encryptedHex = parts[2]
  if (!ivHex || !authTagHex || !encryptedHex) {
    throw new Error('encrypted apiKey format invalid (missing iv/authTag/ciphertext)')
  }
  const iv = Buffer.from(ivHex, 'hex')
  const authTag = Buffer.from(authTagHex, 'hex')
  const encrypted = Buffer.from(encryptedHex, 'hex')

  const decipher = crypto.createDecipheriv(API_KEY_ALGO, deriveEncryptionKey(), iv)
  decipher.setAuthTag(authTag)
  const plain = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
  if (!plain.trim()) {
    throw new Error('decrypted apiKey is empty')
  }
  return plain
}

async function fetchProjectModelRow(projectId: string): Promise<SourceDbProjectRow> {
  const databaseUrl = mustReadSourceEnv('DATABASE_URL')
  const connection = await mysql.createConnection(databaseUrl)
  try {
    const sql = `
      SELECT
        p.userId AS userId,
        n.analysisModel AS projectAnalysisModel,
        u.analysisModel AS userAnalysisModel,
        u.customProviders AS customProviders
      FROM projects p
      LEFT JOIN novel_promotion_projects n ON n.projectId = p.id
      LEFT JOIN user_preferences u ON u.userId = p.userId
      WHERE p.id = ?
      LIMIT 1
    `
    const [rows] = await connection.query(sql, [projectId])
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new Error(`project not found in source db: ${projectId}`)
    }
    const row = rows[0] as SourceDbProjectRow
    if (!row.userId) {
      throw new Error(`project "${projectId}" row missing userId`)
    }
    return row
  } finally {
    await connection.end()
  }
}

export async function resolveAnalysisModelConfigFromSourceDb(projectId: string): Promise<ResolvedAnalysisModelConfig> {
  const projectIdTrimmed = projectId.trim()
  if (!projectIdTrimmed) {
    throw new Error('resolveAnalysisModelConfigFromSourceDb requires non-empty projectId')
  }

  const row = await fetchProjectModelRow(projectIdTrimmed)
  const modelKeyRaw = readTrimmedString(row.projectAnalysisModel) || readTrimmedString(row.userAnalysisModel)
  if (!modelKeyRaw) {
    throw new Error(`analysisModel not configured in source db for project "${projectIdTrimmed}"`)
  }
  const parsedModelKey = parseModelKeyStrict(modelKeyRaw)
  if (!parsedModelKey) {
    throw new Error(`analysisModel must be provider::modelId, got: ${modelKeyRaw}`)
  }

  const providers = parseCustomProviders(row.customProviders)
  const provider = providers.find((item) => item.id === parsedModelKey.provider)
  if (!provider) {
    throw new Error(`provider "${parsedModelKey.provider}" not found in user_preferences.customProviders`)
  }
  if (provider.apiMode === 'gemini-sdk') {
    throw new Error(`provider "${provider.id}" apiMode=gemini-sdk is not supported by chat/completions runtime`)
  }
  if (!provider.apiKey || !provider.apiKey.trim()) {
    throw new Error(`provider "${provider.id}" apiKey is empty`)
  }

  const decryptedApiKey = decryptApiKey(provider.apiKey)
  const modelKey = `${parsedModelKey.provider}::${parsedModelKey.modelId}`
  return {
    source: readTrimmedString(row.projectAnalysisModel) ? 'project' : 'default',
    modelKey,
    provider: parsedModelKey.provider,
    modelId: parsedModelKey.modelId,
    baseUrl: normalizeProviderBaseUrl(provider.id, provider.baseUrl),
    apiKey: decryptedApiKey,
  }
}
