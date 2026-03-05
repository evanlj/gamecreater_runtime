import { GAME_SPEC_SCHEMA_VERSION, type GameGenre, type GameSourceType, type GameSpecV1 } from './game-spec-schema'

/**
 * 阶段 2 新增文件（GameSpec 生成器）
 * ---------------------------------------------------------------------------
 * 说明:
 * - 阶段 2 先用规则驱动生成（非 LLM），确保可测试/可复现。
 * - 阶段 3 可替换成 LLM 编排，但必须保留本文件的输出 contract。
 */

type GenreRule = {
  genre: GameGenre
  keywords: string[]
  defaultCamera: '2d-side' | '2d-topdown'
  defaultArtStyle: string
}

const GENRE_RULES: GenreRule[] = [
  { genre: 'platformer', keywords: ['平台跳跃', 'platformer', '跳跃'], defaultCamera: '2d-side', defaultArtStyle: 'stylized-pixel' },
  { genre: 'tower-defense', keywords: ['塔防', 'tower defense', '守塔'], defaultCamera: '2d-topdown', defaultArtStyle: 'stylized-flat' },
  {
    genre: 'mmorpg',
    keywords: ['mmo', 'mmorpg', '大型多人在线', '多人在线', '网游'],
    defaultCamera: '2d-topdown',
    defaultArtStyle: 'fantasy-anime',
  },
  { genre: 'runner', keywords: ['跑酷', 'runner', '冲刺'], defaultCamera: '2d-side', defaultArtStyle: 'neon-cartoon' },
  { genre: 'idle', keywords: ['放置', 'idle'], defaultCamera: '2d-topdown', defaultArtStyle: 'clean-minimal' },
  { genre: 'puzzle', keywords: ['解谜', 'puzzle', '益智'], defaultCamera: '2d-topdown', defaultArtStyle: 'clean-vector' },
  { genre: 'roguelike', keywords: ['roguelike', '肉鸽', '随机地牢'], defaultCamera: '2d-topdown', defaultArtStyle: 'dark-pixel' },
  { genre: 'simulation', keywords: ['模拟经营', 'simulation', '经营'], defaultCamera: '2d-topdown', defaultArtStyle: 'friendly-cartoon' },
  { genre: 'action-rpg', keywords: ['动作rpg', 'action rpg', 'arpg'], defaultCamera: '2d-topdown', defaultArtStyle: 'anime-handpainted' },
  { genre: 'shooting', keywords: ['射击', 'shooting', '弹幕'], defaultCamera: '2d-topdown', defaultArtStyle: 'sci-fi-flat' },
]

function pickGenreRule(sourceText: string): GenreRule {
  const normalized = sourceText.toLowerCase()
  const matched = GENRE_RULES.find((rule) => rule.keywords.some((keyword) => normalized.includes(keyword.toLowerCase())))
  if (!matched) {
    throw new Error(
      'cannot infer genre from input. Please include one keyword: 平台跳跃/塔防/MMO/跑酷/放置/解谜/肉鸽/模拟经营/动作RPG/射击',
    )
  }
  return matched
}

function inferSessionLengthMinutes(genre: GameGenre): number {
  if (genre === 'idle') return 8
  if (genre === 'puzzle') return 6
  if (genre === 'tower-defense') return 12
  if (genre === 'mmorpg') return 25
  return 10
}

function inferTitle(sourceText: string, titleHint: string | null, sourceType: GameSourceType): string {
  if (titleHint) return titleHint
  const short = sourceText.replace(/\s+/g, ' ').trim().slice(0, 16)
  if (!short) {
    throw new Error('cannot infer title from empty input')
  }
  return sourceType === 'idea' ? `${short}-原型案` : `${short}-截图案`
}

function inferCoreLoop(genre: GameGenre): string[] {
  switch (genre) {
    case 'tower-defense':
      return ['放置防御单位', '拦截波次敌人', '收集资源升级防线']
    case 'mmorpg':
      return ['创建角色并进入主城', '组队完成副本/野外事件', '获取装备并参与公会成长']
    case 'platformer':
      return ['移动与跳跃', '规避障碍与敌人', '收集关键道具到达终点']
    case 'runner':
      return ['自动前进', '躲避障碍并收集分数道具', '阶段结算并解锁能力']
    case 'idle':
      return ['部署生产单位', '离线累积收益', '回流后升级效率']
    case 'puzzle':
      return ['观察谜题结构', '执行有限操作', '达到目标状态解锁下一关']
    case 'roguelike':
      return ['进入随机房间', '战斗获取临时构筑', '失败重开并进行元成长']
    case 'simulation':
      return ['规划资源与设施', '满足顾客/居民需求', '扩展经营规模']
    case 'action-rpg':
      return ['探索区域并触发战斗', '技能连携击败敌人', '获取装备并强化角色']
    case 'shooting':
      return ['移动规避弹幕', '持续输出伤害', '击败首领并进入下一波次']
  }
}

function inferControlScheme(genre: GameGenre): string[] {
  if (genre === 'runner') return ['左侧虚拟摇杆', '右侧跳跃/冲刺按钮']
  if (genre === 'tower-defense') return ['点击放置单位', '拖拽调整防线']
  if (genre === 'mmorpg') return ['左手移动摇杆', '右手技能轮盘与交互按钮']
  if (genre === 'puzzle') return ['点击交换/旋转', '长按查看提示']
  return ['左手移动摇杆', '右手主动作按钮']
}

function inferCameraDescription(camera: '2d-side' | '2d-topdown'): string {
  return camera === '2d-side' ? '横版2D镜头，镜头跟随主角水平移动' : '俯视2D镜头，强调战场或关卡全局可读性'
}

function buildMilestones(sourceType: GameSourceType): Array<{ name: string; exitCriteria: string[] }> {
  return [
    {
      name: 'M1-可玩核心循环',
      exitCriteria: ['核心循环可在 3 分钟内完整体验 1 次', '关键输入延迟可控且无阻断性 bug'],
    },
    {
      name: 'M2-Unity 2D 版本稳定',
      exitCriteria: ['Unity 场景结构和资源命名统一', '主要设备上稳定达到目标帧率'],
    },
    {
      name: 'M3-微信小游戏适配',
      exitCriteria: ['包体与启动时间满足预算', '弱网与低端机场景可正常进入并完成首局'],
    },
    {
      name: sourceType === 'idea' ? 'M4-想法闭环验收' : 'M4-截图还原验收',
      exitCriteria: ['设计文档与实际玩法一致', '验收 checklist 全部通过'],
    },
  ]
}

export function generateGameSpecFromSource(params: {
  sourceType: GameSourceType
  sourceText: string
  sourceSummary: string
  titleHint: string | null
}): GameSpecV1 {
  const sourceText = params.sourceText.trim()
  if (!sourceText) {
    throw new Error('sourceText must not be empty')
  }
  const sourceSummary = params.sourceSummary.trim()
  if (!sourceSummary) {
    throw new Error('sourceSummary must not be empty')
  }

  const rule = pickGenreRule(sourceText)
  const title = inferTitle(sourceText, params.titleHint, params.sourceType)
  const sessionLengthMinutes = inferSessionLengthMinutes(rule.genre)
  const cameraDescription = inferCameraDescription(rule.defaultCamera)

  return {
    schemaVersion: GAME_SPEC_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    sourceType: params.sourceType,
    sourceSummary,
    game: {
      title,
      highConcept: `基于输入构建的${rule.genre}类型微信小游戏，强调短局循环与快速反馈。`,
      genrePrimary: rule.genre,
      targetAudience: '微信小游戏轻度到中度用户',
      sessionLengthMinutes,
    },
    gameplay: {
      coreLoop: inferCoreLoop(rule.genre),
      controlScheme: inferControlScheme(rule.genre),
      failState: '生命值归零或关键目标被摧毁',
      winState: '完成关卡目标并进入结算',
    },
    content: {
      artStyle: `${rule.defaultArtStyle}; ${cameraDescription}`,
      camera: rule.defaultCamera,
      levelStructure: '章节关卡制（每章 6-10 关），每关支持 1-3 星评价',
      uiStyle: '信息分层明确，移动端单手可操作优先',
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
      milestones: buildMilestones(params.sourceType),
      acceptanceCriteria: [
        'GameSpec 字段完整且通过 schema 校验',
        'Unity 2D 原型可在本地运行并完成至少 1 局',
        '微信小游戏目标性能指标满足预算约束',
      ],
    },
    risks: [
      {
        risk: '玩法核心循环不够清晰，用户流失快',
        mitigation: '在 M1 前进行 5~10 人可用性快测并快速迭代',
      },
      {
        risk: '微信小游戏包体与启动性能超预算',
        mitigation: '尽早执行资源分包与加载时机优化，建立性能门禁',
      },
    ],
  }
}
