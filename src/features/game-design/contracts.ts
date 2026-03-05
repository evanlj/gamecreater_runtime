/**
 * 阶段 2 新增文件（Game Design API 合同定义）
 * ---------------------------------------------------------------------------
 * 设计目标:
 * - 明确“想法/截图 -> GameSpec”的输入 contract
 * - 在 submit 前做严格校验，失败必须显式报错
 */

function mustNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${field} must be a string`)
  }
  const trimmed = value.trim()
  if (!trimmed) {
    throw new Error(`${field} must be a non-empty string`)
  }
  return trimmed
}

function normalizeOptionalString(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') {
    throw new Error('optional field must be a string when provided')
  }
  const trimmed = value.trim()
  return trimmed || null
}

function validateUrl(value: string, field: string): string {
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new Error(`${field} must be a valid URL`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${field} must use http or https protocol`)
  }
  return parsed.toString()
}

export type SpecFromIdeaInput = {
  userId: string
  projectId: string
  targetId: string
  ideaText: string
  titleHint?: string | null
}

/**
 * 说明：
 * - `visionSummary` 是上游视觉识别步骤（OCR/VLM）提供的文本摘要。
 * - 阶段 2 不做图片内容识别，要求调用方显式传入 visionSummary。
 */
export type SpecFromScreenshotInput = {
  userId: string
  projectId: string
  targetId: string
  screenshotUrl: string
  visionSummary: string
  titleHint?: string | null
}

export function parseSpecFromIdeaInput(payload: unknown): SpecFromIdeaInput {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('idea request payload must be an object')
  }
  const input = payload as Record<string, unknown>
  return {
    userId: mustNonEmptyString(input.userId, 'userId'),
    projectId: mustNonEmptyString(input.projectId, 'projectId'),
    targetId: mustNonEmptyString(input.targetId, 'targetId'),
    ideaText: mustNonEmptyString(input.ideaText, 'ideaText'),
    titleHint: normalizeOptionalString(input.titleHint),
  }
}

export function parseSpecFromScreenshotInput(payload: unknown): SpecFromScreenshotInput {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('screenshot request payload must be an object')
  }
  const input = payload as Record<string, unknown>
  const screenshotUrl = validateUrl(mustNonEmptyString(input.screenshotUrl, 'screenshotUrl'), 'screenshotUrl')
  return {
    userId: mustNonEmptyString(input.userId, 'userId'),
    projectId: mustNonEmptyString(input.projectId, 'projectId'),
    targetId: mustNonEmptyString(input.targetId, 'targetId'),
    screenshotUrl,
    visionSummary: mustNonEmptyString(input.visionSummary, 'visionSummary'),
    titleHint: normalizeOptionalString(input.titleHint),
  }
}

