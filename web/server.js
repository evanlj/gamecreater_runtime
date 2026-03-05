/**
 * gamecreater_runtime - Web Acceptance Server (Scheme B)
 * ============================================================================
 * 目标：
 * - 仅提供“第一步网页能力”：提交 idea/screenshot -> 生成 GameSpec
 * - 复用 runtime 核心链路，不引入父项目复杂依赖（auth/i18n/workspace）
 *
 * 设计边界：
 * - 这是最小验收服务，不是生产网关
 * - 数据均在内存中（进程重启后 task/run 状态会清空）
 * - 仅用于本机/内网快速验收
 *
 * 路由：
 * - GET  /health
 * - GET  /acceptance (或 /, /acceptance.html)
 * - POST /api/llm-config/precheck
 * - POST /api/game-design/spec-from-idea
 * - POST /api/game-design/spec-from-screenshot
 * - GET  /api/tasks/:taskId
 * - GET  /api/runs/:runId
 */

'use strict'

const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { URL } = require('node:url')

const PROJECT_ROOT = path.resolve(__dirname, '..')
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public')
const ACCEPTANCE_HTML_PATH = path.join(PUBLIC_DIR, 'acceptance.html')
const DEFAULT_PORT = 3900

/**
 * 延迟加载 dist/index.js：
 * - 要求先执行 npm run build
 * - 若 dist 不存在，给出清晰错误而不是静默失败
 */
function loadRuntimeModuleOrThrow() {
  const distEntry = path.join(PROJECT_ROOT, 'dist', 'index.js')
  if (!fs.existsSync(distEntry)) {
    throw new Error(
      `dist entry not found: ${distEntry}. Please run "npm run build" before starting web server.`,
    )
  }
  // eslint-disable-next-line global-require, import/no-dynamic-require
  return require(distEntry)
}

const runtimeModule = loadRuntimeModuleOrThrow()
const runtime = runtimeModule.createGameCreatorRuntime()

/**
 * LLM 配置就绪检查：
 * - 网页层用于提示“为什么提交失败”
 * - 不在这里拦截请求，保持失败来源在业务层（worker）显式可见
 */
function readLlmConfigMode() {
  const raw = (process.env.GAME_SPEC_LLM_CONFIG_SOURCE || '').trim().toLowerCase()
  if (!raw) return 'source-db'
  return raw
}

function maskSecret(raw) {
  if (!raw || typeof raw !== 'string') return '(empty)'
  if (raw.length <= 8) return '********'
  return `${raw.slice(0, 4)}****${raw.slice(-4)}`
}

function requireProjectId(projectId, scene) {
  const text = typeof projectId === 'string' ? projectId.trim() : ''
  if (!text) {
    throw new Error(`${scene} requires non-empty projectId`)
  }
  return text
}

/**
 * 解析“当前模式 + 指定 projectId”下的有效 LLM 配置。
 * ----------------------------------------------------------------------------
 * 注意：
 * - 这里仅返回脱敏快照，用于诊断与回显。
 * - 真正调用 LLM 时仍由 runtime 内部再次读取配置，保证行为一致。
 */
async function resolveLlmConfigSnapshot(projectId) {
  const mode = readLlmConfigMode()

  if (mode === 'env') {
    const apiKey = process.env.GAME_SPEC_LLM_API_KEY
    const model = process.env.GAME_SPEC_LLM_MODEL
    const baseUrl = (process.env.GAME_SPEC_LLM_BASE_URL || 'https://api.openai.com/v1').trim()
    if (!apiKey || !apiKey.trim() || !model || !model.trim()) {
      throw new Error('env mode requires GAME_SPEC_LLM_API_KEY + GAME_SPEC_LLM_MODEL')
    }
    return {
      mode,
      projectId: projectId || null,
      source: 'env',
      provider: '(from-env)',
      modelId: model.trim(),
      baseUrl,
      apiKeyMasked: maskSecret(apiKey.trim()),
    }
  }

  if (mode === 'file') {
    const projectIdForFile = requireProjectId(projectId, 'file mode precheck')
    const config = runtimeModule.resolveAnalysisModelConfig(projectIdForFile)
    return {
      mode,
      projectId: projectIdForFile,
      source: config.source,
      provider: config.provider,
      modelId: config.modelId,
      modelKey: config.modelKey,
      baseUrl: config.baseUrl,
      apiKeyMasked: maskSecret(config.apiKey),
    }
  }

  if (mode === 'source-db') {
    const projectIdForDb = requireProjectId(projectId, 'source-db mode precheck')
    const config = await runtimeModule.resolveAnalysisModelConfigFromSourceDb(projectIdForDb)
    return {
      mode,
      projectId: projectIdForDb,
      source: config.source,
      provider: config.provider,
      modelId: config.modelId,
      modelKey: config.modelKey,
      baseUrl: config.baseUrl,
      apiKeyMasked: maskSecret(config.apiKey),
    }
  }

  throw new Error('env GAME_SPEC_LLM_CONFIG_SOURCE must be one of: source-db | env | file')
}

async function buildHealthLlmStatus() {
  const mode = readLlmConfigMode()
  const healthProjectId = (process.env.RUNTIME_WEB_HEALTH_PROJECT_ID || '').trim()

  // health 接口不阻断服务，因此 projectId 未配置时返回“未就绪 + 明确提示”。
  if (!healthProjectId && (mode === 'source-db' || mode === 'file')) {
    return {
      ready: false,
      mode,
      projectId: null,
      reason: 'RUNTIME_WEB_HEALTH_PROJECT_ID is empty',
    }
  }

  try {
    const snapshot = await resolveLlmConfigSnapshot(healthProjectId)
    return {
      ready: true,
      mode,
      projectId: snapshot.projectId,
      snapshot,
    }
  } catch (error) {
    return {
      ready: false,
      mode,
      projectId: healthProjectId || null,
      reason: error instanceof Error ? error.message : String(error),
    }
  }
}

async function assertLlmConfigReadyForProject(projectId, scene) {
  const mode = readLlmConfigMode()
  try {
    return await resolveLlmConfigSnapshot(projectId)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`[${scene}] llm config not ready (mode=${mode}, projectId=${projectId}): ${message}`)
  }
}

async function handlePrecheckLlmConfig(req, res) {
  try {
    const body = await parseJsonBody(req)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new Error('precheck payload must be an object')
    }
    const projectId = requireProjectId(body.projectId, 'llm config precheck')
    const snapshot = await resolveLlmConfigSnapshot(projectId)
    sendJson(res, 200, {
      success: true,
      ready: true,
      mode: snapshot.mode,
      projectId: snapshot.projectId,
      snapshot,
      ts: new Date().toISOString(),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    sendError(res, 400, 'LLM_CONFIG_PRECHECK_FAILED', message, {
      mode: readLlmConfigMode(),
      ts: new Date().toISOString(),
    })
  }
}

/**
 * LLM 配置就绪检查：
 * - 网页层用于提示“为什么提交失败”
 * - 不在这里拦截请求，保持失败来源在业务层（worker）显式可见
 */
function getLlmConfigTips() {
  const mode = readLlmConfigMode()
  if (mode === 'source-db') {
    return [
      'GAME_SPEC_LLM_CONFIG_SOURCE=source-db',
      '需设置 SOURCE_PROJECT_ENV_PATH（可选）并保证 DATABASE_URL 可读',
      '建议设置 RUNTIME_WEB_HEALTH_PROJECT_ID 供 /health 主动校验',
    ]
  }
  if (mode === 'file') {
    return [
      'GAME_SPEC_LLM_CONFIG_SOURCE=file',
      '需配置 runtime-model-config.json（provider::modelId + providers）',
    ]
  }
  if (mode === 'env') {
    return [
      'GAME_SPEC_LLM_CONFIG_SOURCE=env',
      '需配置 GAME_SPEC_LLM_API_KEY + GAME_SPEC_LLM_MODEL',
    ]
  }
  return [
    `unknown GAME_SPEC_LLM_CONFIG_SOURCE=${mode}`,
    '合法值：source-db | env | file',
  ]
}

/**
 * 统一 JSON 响应，避免各路由重复 header 代码。
 */
function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload, null, 2)
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

/**
 * 统一错误响应（显式失败）。
 */
function sendError(res, statusCode, code, message, details) {
  sendJson(res, statusCode, {
    success: false,
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
    ts: new Date().toISOString(),
  })
}

/**
 * 读取并解析 JSON 请求体。
 * - 默认上限 1MB，超限直接拒绝（防止异常大 payload）
 */
function parseJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let totalBytes = 0
    const chunks = []

    req.on('data', (chunk) => {
      totalBytes += chunk.length
      if (totalBytes > maxBytes) {
        reject(new Error(`request body too large: ${totalBytes} bytes`))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })

    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({})
        return
      }
      const text = Buffer.concat(chunks).toString('utf8')
      try {
        const parsed = JSON.parse(text)
        resolve(parsed)
      } catch (error) {
        reject(new Error(`invalid json body: ${error instanceof Error ? error.message : String(error)}`))
      }
    })

    req.on('error', (error) => {
      reject(error)
    })
  })
}

/**
 * 返回静态验收页面。
 */
function sendAcceptanceHtml(res) {
  if (!fs.existsSync(ACCEPTANCE_HTML_PATH)) {
    sendError(res, 500, 'ACCEPTANCE_PAGE_NOT_FOUND', `missing file: ${ACCEPTANCE_HTML_PATH}`)
    return
  }
  const html = fs.readFileSync(ACCEPTANCE_HTML_PATH, 'utf8')
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(html)
}

/**
 * 获取本地模型配置（脱敏）
 */
function handleGetModelConfig(res) {
  try {
    const doc = runtimeModule.loadRuntimeModelConfig()
    const masked = runtimeModule.maskRuntimeModelConfig(doc)
    sendJson(res, 200, {
      success: true,
      config: masked,
      tips: [
        'apiKey is masked in this response',
        'submit full apiKey when updating config',
      ],
    })
  } catch (error) {
    sendError(res, 400, 'MODEL_CONFIG_READ_FAILED', error instanceof Error ? error.message : String(error))
  }
}

/**
 * 更新本地模型配置（全量覆盖）。
 */
async function handlePutModelConfig(req, res) {
  try {
    const body = await parseJsonBody(req)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new Error('model config payload must be an object')
    }
    const root = body
    const config = root.config && typeof root.config === 'object' && !Array.isArray(root.config)
      ? root.config
      : root

    const savedPath = runtimeModule.saveRuntimeModelConfig(config)
    const latest = runtimeModule.maskRuntimeModelConfig(runtimeModule.loadRuntimeModelConfig())
    sendJson(res, 200, {
      success: true,
      savedPath,
      config: latest,
    })
  } catch (error) {
    sendError(res, 400, 'MODEL_CONFIG_WRITE_FAILED', error instanceof Error ? error.message : String(error))
  }
}

/**
 * 提交 idea -> GameSpec 任务。
 */
async function handleSpecFromIdea(req, res) {
  try {
    const body = await parseJsonBody(req)
    const projectId = typeof body.projectId === 'string' ? body.projectId.trim() : ''
    const llmConfigSnapshot = await assertLlmConfigReadyForProject(projectId, 'spec-from-idea')
    const result = await runtimeModule.submitGameSpecFromIdea(runtime, body)
    sendJson(res, 200, {
      success: true,
      route: 'spec-from-idea',
      llmConfigSnapshot,
      ...result,
    })
  } catch (error) {
    sendError(
      res,
      400,
      'SPEC_FROM_IDEA_FAILED',
      error instanceof Error ? error.message : String(error),
    )
  }
}

/**
 * 提交 screenshot -> GameSpec 任务。
 */
async function handleSpecFromScreenshot(req, res) {
  try {
    const body = await parseJsonBody(req)
    const projectId = typeof body.projectId === 'string' ? body.projectId.trim() : ''
    const llmConfigSnapshot = await assertLlmConfigReadyForProject(projectId, 'spec-from-screenshot')
    const result = await runtimeModule.submitGameSpecFromScreenshot(runtime, body)
    sendJson(res, 200, {
      success: true,
      route: 'spec-from-screenshot',
      llmConfigSnapshot,
      ...result,
    })
  } catch (error) {
    sendError(
      res,
      400,
      'SPEC_FROM_SCREENSHOT_FAILED',
      error instanceof Error ? error.message : String(error),
    )
  }
}

/**
 * task 查询接口：
 * - 用于前端展示 task 状态（queued/processing/completed/failed）
 */
function handleGetTask(res, taskId) {
  const task = runtime.taskStore.getTaskById(taskId)
  if (!task) {
    sendError(res, 404, 'TASK_NOT_FOUND', `task not found: ${taskId}`)
    return
  }
  sendJson(res, 200, {
    success: true,
    task,
  })
}

/**
 * run 查询接口：
 * - 返回 run 基础信息、step 投影、事件列表
 * - 支持 afterSeq 增量读取 events
 */
function handleGetRun(res, runId, query) {
  const runSnapshot = runtime.runService.getRunSnapshot(runId)
  if (!runSnapshot) {
    sendError(res, 404, 'RUN_NOT_FOUND', `run not found: ${runId}`)
    return
  }

  const afterSeqRaw = query.get('afterSeq')
  const afterSeq = Number.isFinite(Number(afterSeqRaw)) ? Math.max(0, Math.floor(Number(afterSeqRaw))) : 0
  const limitRaw = query.get('limit')
  const limit = Number.isFinite(Number(limitRaw)) ? Math.max(1, Math.min(2000, Math.floor(Number(limitRaw)))) : 200
  const events = runtime.runService.listRunEventsAfterSeq({
    runId,
    userId: runSnapshot.run.userId,
    afterSeq,
    limit,
  })

  sendJson(res, 200, {
    success: true,
    run: runSnapshot.run,
    steps: runSnapshot.steps,
    events,
  })
}

/**
 * 创建并启动 HTTP 服务。
 */
function createServer() {
  return http.createServer(async (req, res) => {
    // 显式处理预检请求（便于本地跨端调试）
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      })
      res.end()
      return
    }

    // 简单 CORS 允许（仅验收场景）
    res.setHeader('Access-Control-Allow-Origin', '*')

    if (!req.url) {
      sendError(res, 400, 'INVALID_URL', 'request url is empty')
      return
    }

    const requestUrl = new URL(req.url, 'http://127.0.0.1')
    const pathname = requestUrl.pathname

    try {
      if (req.method === 'GET' && pathname === '/health') {
        const llmConfigStatus = await buildHealthLlmStatus()
        sendJson(res, 200, {
          success: true,
          service: 'gamecreater_runtime_web',
          llmConfigReady: llmConfigStatus.ready,
          llmConfigMode: readLlmConfigMode(),
          llmConfigProjectId: llmConfigStatus.projectId,
          llmConfigReason: llmConfigStatus.reason || null,
          llmConfigSnapshot: llmConfigStatus.snapshot || null,
          llmConfigTips: getLlmConfigTips(),
          ts: new Date().toISOString(),
        })
        return
      }

      if (req.method === 'GET' && (pathname === '/' || pathname === '/acceptance' || pathname === '/acceptance.html')) {
        sendAcceptanceHtml(res)
        return
      }

      if (req.method === 'POST' && pathname === '/api/game-design/spec-from-idea') {
        await handleSpecFromIdea(req, res)
        return
      }

      if (req.method === 'POST' && pathname === '/api/game-design/spec-from-screenshot') {
        await handleSpecFromScreenshot(req, res)
        return
      }

      if (req.method === 'POST' && pathname === '/api/llm-config/precheck') {
        await handlePrecheckLlmConfig(req, res)
        return
      }

      if (req.method === 'GET' && pathname === '/api/model-config') {
        handleGetModelConfig(res)
        return
      }

      if (req.method === 'PUT' && pathname === '/api/model-config') {
        await handlePutModelConfig(req, res)
        return
      }

      if (req.method === 'GET' && pathname.startsWith('/api/tasks/')) {
        const taskId = pathname.slice('/api/tasks/'.length).trim()
        if (!taskId) {
          sendError(res, 400, 'INVALID_TASK_ID', 'task id is required')
          return
        }
        handleGetTask(res, taskId)
        return
      }

      if (req.method === 'GET' && pathname.startsWith('/api/runs/')) {
        const runId = pathname.slice('/api/runs/'.length).trim()
        if (!runId) {
          sendError(res, 400, 'INVALID_RUN_ID', 'run id is required')
          return
        }
        handleGetRun(res, runId, requestUrl.searchParams)
        return
      }

      sendError(res, 404, 'ROUTE_NOT_FOUND', `${req.method} ${pathname} is not defined`)
    } catch (error) {
      sendError(res, 500, 'INTERNAL_ERROR', error instanceof Error ? error.message : String(error))
    }
  })
}

function startServer() {
  const port = Number.parseInt(process.env.RUNTIME_WEB_PORT || '', 10) || DEFAULT_PORT
  const host = process.env.RUNTIME_WEB_HOST || '127.0.0.1'
  const server = createServer()
  server.listen(port, host, () => {
    // eslint-disable-next-line no-console
    console.log(`[runtime-web] started at http://${host}:${port}/acceptance`)
  })
  return server
}

if (require.main === module) {
  startServer()
}

module.exports = {
  createServer,
  startServer,
}
