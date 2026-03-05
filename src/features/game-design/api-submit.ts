import type { GameCreatorRuntime } from '../../core/bootstrap/create-runtime'
import { TASK_TYPE, type SubmitTaskResult } from '../../core/task/types'
import {
  parseSpecFromIdeaInput,
  parseSpecFromScreenshotInput,
  type SpecFromIdeaInput,
  type SpecFromScreenshotInput,
} from './contracts'

/**
 * 阶段 2 新增文件（“API层”提交适配器）
 * ---------------------------------------------------------------------------
 * 作用:
 * - 用严格 contract 解析输入
 * - 转换成 submitTask 所需结构
 *
 * 说明:
 * - 当前是函数式 API（非 Next route），便于在任意调用端复用。
 * - 阶段 2.1 可直接把这层挂到 HTTP route。
 */

function buildIdeaDedupeKey(input: SpecFromIdeaInput): string {
  return `idea:${input.projectId}:${input.targetId}:${input.ideaText.slice(0, 64)}`
}

function buildScreenshotDedupeKey(input: SpecFromScreenshotInput): string {
  return `screenshot:${input.projectId}:${input.targetId}:${input.screenshotUrl}`
}

export async function submitGameSpecFromIdea(
  runtime: GameCreatorRuntime,
  rawPayload: unknown,
): Promise<SubmitTaskResult> {
  const input = parseSpecFromIdeaInput(rawPayload)
  return await runtime.submitter.submitTask({
    userId: input.userId,
    projectId: input.projectId,
    type: TASK_TYPE.GAME_SPEC_FROM_IDEA,
    targetType: 'game_design_spec',
    targetId: input.targetId,
    payload: {
      ideaText: input.ideaText,
      titleHint: input.titleHint,
    },
    dedupeKey: buildIdeaDedupeKey(input),
  })
}

export async function submitGameSpecFromScreenshot(
  runtime: GameCreatorRuntime,
  rawPayload: unknown,
): Promise<SubmitTaskResult> {
  const input = parseSpecFromScreenshotInput(rawPayload)
  return await runtime.submitter.submitTask({
    userId: input.userId,
    projectId: input.projectId,
    type: TASK_TYPE.GAME_SPEC_FROM_SCREENSHOT,
    targetType: 'game_design_spec',
    targetId: input.targetId,
    payload: {
      screenshotUrl: input.screenshotUrl,
      visionSummary: input.visionSummary,
      titleHint: input.titleHint,
    },
    dedupeKey: buildScreenshotDedupeKey(input),
  })
}

