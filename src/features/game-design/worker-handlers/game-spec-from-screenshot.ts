import type { TaskJobData } from '../../../core/task/types'
import { refineGameSpecWithLlm } from '../llm-refiner'

/**
 * 阶段 2 新增文件（worker handler）
 * ---------------------------------------------------------------------------
 * 说明:
 * - 当前版本不直接解析图片二进制内容
 * - 要求上游传入 visionSummary（来自 OCR/VLM/人工摘要）
 */
export async function handleGameSpecFromScreenshotTask(job: TaskJobData): Promise<Record<string, unknown>> {
  const payload = job.payload ?? {}
  const screenshotUrl = typeof payload.screenshotUrl === 'string' ? payload.screenshotUrl.trim() : ''
  const visionSummary = typeof payload.visionSummary === 'string' ? payload.visionSummary.trim() : ''
  const titleHint = typeof payload.titleHint === 'string' ? payload.titleHint.trim() : null

  if (!screenshotUrl) {
    throw new Error('GAME_SPEC_FROM_SCREENSHOT requires payload.screenshotUrl')
  }
  if (!visionSummary) {
    throw new Error('GAME_SPEC_FROM_SCREENSHOT requires payload.visionSummary')
  }

  // URL 语义校验：确保是 http(s) 可访问地址（不做隐式容错）。
  let parsedUrl: URL
  try {
    parsedUrl = new URL(screenshotUrl)
  } catch {
    throw new Error('payload.screenshotUrl must be a valid URL')
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('payload.screenshotUrl must use http or https')
  }

  const spec = await refineGameSpecWithLlm({
    projectId: job.projectId,
    sourceType: 'screenshot',
    sourceText: visionSummary,
    sourceSummary: `screenshot=${parsedUrl.toString()}; summary=${visionSummary}`,
    titleHint,
  })

  return {
    taskType: job.type,
    taskId: job.taskId,
    screenshotUrl: parsedUrl.toString(),
    gameSpec: spec,
  }
}
