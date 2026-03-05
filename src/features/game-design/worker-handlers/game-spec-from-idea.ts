import type { TaskJobData } from '../../../core/task/types'
import { refineGameSpecWithLlm } from '../llm-refiner'

/**
 * 阶段 2 新增文件（worker handler）
 * ---------------------------------------------------------------------------
 * 输入约束:
 * - payload.ideaText 必填
 * - payload.titleHint 可选
 *
 * 输出:
 * - schema 校验通过的 GameSpec v1
 */
export async function handleGameSpecFromIdeaTask(job: TaskJobData): Promise<Record<string, unknown>> {
  const payload = job.payload ?? {}
  const ideaText = typeof payload.ideaText === 'string' ? payload.ideaText.trim() : ''
  const titleHint = typeof payload.titleHint === 'string' ? payload.titleHint.trim() : null

  if (!ideaText) {
    throw new Error('GAME_SPEC_FROM_IDEA requires payload.ideaText')
  }

  const spec = await refineGameSpecWithLlm({
    projectId: job.projectId,
    sourceType: 'idea',
    sourceText: ideaText,
    sourceSummary: ideaText.length > 120 ? `${ideaText.slice(0, 120)}...` : ideaText,
    titleHint,
  })
  return {
    taskType: job.type,
    taskId: job.taskId,
    gameSpec: spec,
  }
}
