// Queue, lifecycle and catalog facade for the research pipeline.

import {
  ANALYST_DEFS, ANALYST_KEYS, DEFAULT_ANALYSTS, DEFAULT_DEPTH, DEPTH_NAMES, DEPTHS,
  DISPLAY_MODULES, PACKAGE_NAME, normalizeAnalysts, normalizeDepth,
} from './common.js'
import { HithinkClient } from './hithink.js'
import { executePipeline } from './pipeline.js'
import { ResearchStore } from './store.js'
import { renderReportMarkdown } from './common.js'
import { normalizeValuationAssumptions } from './valuation.js'
import { findWindToolName } from './wind.js'

function publicRun(run) {
  if (!run) return undefined
  return {
    schemaVersion: run.schemaVersion,
    runId: run.runId,
    status: run.status,
    createdAt: run.createdAt,
    startedAt: run.startedAt || null,
    completedAt: run.completedAt || null,
    capturedAt: run.capturedAt || null,
    symbolQuery: run.symbolQuery,
    thscode: run.thscode || null,
    ticker: run.ticker || null,
    stockName: run.stockName || null,
    researchDepth: run.researchDepth,
    analysts: run.analysts || [],
    models: run.models || null,
    currentStage: run.currentStage || '',
    stageKey: run.stageKey || '',
    progress: typeof run.progress === 'number' ? run.progress : 0,
    totalUnits: run.totalUnits || 0,
    completedUnits: run.completedUnits || 0,
    stages: run.stages || [],
    tokensUsed: run.tokensUsed || 0,
    executionTime: run.executionTime || 0,
    reportReady: run.reportReady === true,
    resultStatus: run.resultStatus || null,
    incomplete: run.incomplete === true,
    warnings: run.warnings || [],
    error: run.error || null,
    latestTradingDay: run.latestTradingDay || null,
    dataGaps: run.dataGaps || [],
    dataGapDetails: run.dataGapDetails || [],
    dataFacts: run.dataFacts || null,
    valuationAssumptions: run.valuationAssumptions || null,
    useWind: run.useWind !== false,
  }
}

function cloneSelection(selection) {
  if (!selection) return undefined
  return {
    provider: selection.provider,
    model: selection.model,
    ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
  }
}

export class ResearchEngine {
  constructor(ctx, { store, client, maxConcurrent = 2 } = {}) {
    this.ctx = ctx
    this.store = store || new ResearchStore()
    this.client = client || new HithinkClient()
    this.maxConcurrent = maxConcurrent
    this.running = 0
    this.queue = []
    this.controllers = new Map()
    this.runAgents = new Map()
    this.stopping = false
  }

  async init() {
    await this.store.init()
  }

  async getModelCatalog() {
    const controller = this.ctx.get('modelController')
    if (controller && typeof controller.catalog === 'function') {
      try {
        return await controller.catalog()
      } catch (error) {
        console.warn('[dsh-tradingagents-a] model catalog failed:', String(error?.message || error).slice(0, 200))
      }
    }
    const llm = this.ctx.get('llm')
    if (!llm) return { default: null, groups: [], routableProviders: [], failures: [] }
    const providers = typeof llm.listProviders === 'function' ? await llm.listProviders() : []
    const groups = []
    for (const p of providers) {
      try {
        const models = await llm.listModels(p.id)
        groups.push({
          id: p.id,
          name: p.name || p.id,
          models: models.map((m) => ({ id: m.id, name: m.name || m.id, description: m.description })),
        })
      } catch {
        // Keep other providers usable.
      }
    }
    return { default: null, groups, routableProviders: groups.map((g) => g.id), failures: [] }
  }

  async getDefaultSelection() {
    try {
      const service = this.ctx.get('agentDefaultModel')
      if (service && typeof service.currentSelection === 'function') {
        const s = service.currentSelection()
        if (s?.provider && s?.model) return cloneSelection(s)
      }
    } catch (error) {
      console.warn('[dsh-tradingagents-a] default model lookup failed:', String(error?.message || error).slice(0, 200))
    }
    try {
      const catalog = await this.getModelCatalog()
      if (catalog.default?.provider && catalog.default?.model) return cloneSelection(catalog.default)
      for (const group of catalog.groups || []) {
        const first = group.models?.[0]
        if (first?.id) return { provider: group.id, model: first.id }
      }
    } catch {
      // No default is available; startAnalysis will report a clear error.
    }
    return undefined
  }

  normalizeSelection(raw, fallback, label) {
    const base = raw && typeof raw === 'object' ? raw : {}
    const provider = typeof base.provider === 'string' && base.provider.trim()
      ? base.provider.trim()
      : fallback?.provider
    const model = typeof base.model === 'string' && base.model.trim()
      ? base.model.trim()
      : fallback?.model
    if (!provider || !model) throw new Error(`${label}未配置：请先在 DSH 设置模型或选择一个模型`)
    const out = { provider, model }
    if (typeof base.reasoningEffort === 'string' && base.reasoningEffort.trim()) out.reasoningEffort = base.reasoningEffort.trim()
    else if (base.reasoningEffort === undefined && fallback?.provider === provider && fallback?.model === model && fallback?.reasoningEffort) out.reasoningEffort = fallback.reasoningEffort
    return out
  }

  async startAnalysis(input = {}, options = {}) {
    const symbolQuery = String(input.symbol ?? input.stock ?? input.query ?? '').trim()
    if (!symbolQuery) throw new Error('请输入股票代码或名称')
    const depthRaw = input.researchDepth ?? input.depth
    const researchDepth = depthRaw === undefined || depthRaw === null || depthRaw === ''
      ? DEFAULT_DEPTH
      : normalizeDepth(depthRaw)
    if (!researchDepth) throw new Error(`未知研究深度：${String(depthRaw)}（可选：${DEPTH_NAMES.join(' / ')}）`)
    const analysts = normalizeAnalysts(input.analysts)
    const fallback = await this.getDefaultSelection()
    const quick = this.normalizeSelection(input.quickModel ?? input.quick, fallback, '快速模型')
    const deep = this.normalizeSelection(input.deepModel ?? input.deep, fallback, '深度模型')
    const useWind = !(input.useWind === false || input.useWind === 'false' || input.useWind === 0 || input.useWind === '0')
    let valuationAssumptions = null
    try {
      valuationAssumptions = normalizeValuationAssumptions(input.valuationAssumptions ?? input.valuation ?? null)
    } catch (error) {
      error.status = 400
      throw error
    }
    if (valuationAssumptions && valuationAssumptions.waccPct === undefined && !useWind) {
      const error = new Error('未启用 Wind MCP 时无法自动测算 WACC；请在情景估值中直接填写 WACC（%），或勾选「使用 Wind MCP 补充数据」。')
      error.status = 400
      throw error
    }
    const now = Date.now()
    const runId = this.store.newRunId()
    const run = {
      schemaVersion: 1,
      runId,
      status: 'queued',
      createdAt: now,
      startedAt: null,
      completedAt: null,
      capturedAt: null,
      symbolQuery,
      thscode: null,
      ticker: null,
      stockName: null,
      researchDepth,
      analysts,
      models: { quick, deep },
      valuationAssumptions: valuationAssumptions || null,
      useWind,
      currentStage: '排队中',
      stageKey: 'queued',
      progress: 0,
      totalUnits: 0,
      completedUnits: 0,
      stages: [],
      tokensUsed: 0,
      warnings: [],
      reportReady: false,
      error: null,
    }
    await this.store.createRun(run)
    await this.store.saveArtifact(runId, 'request.json', {
      symbol: symbolQuery, researchDepth, analysts, models: { quick, deep },
      useWind,
      ...(valuationAssumptions ? { valuationAssumptions } : {}),
      requestedAt: new Date(now).toISOString(), mode: 'current-time',
    })
    if (options.agent) this.runAgents.set(runId, options.agent)
    this.queue.push(runId)
    this.pump()
    return publicRun(this.store.getRun(runId))
  }

  pump() {
    if (this.stopping) return
    while (this.running < this.maxConcurrent && this.queue.length > 0) {
      const runId = this.queue.shift()
      const run = this.store.getRun(runId)
      if (!run || run.status !== 'queued') continue
      const controller = new AbortController()
      this.controllers.set(runId, controller)
      this.running += 1
      const startedAt = Date.now()
      const agent = this.runAgents.get(runId)
      void this.store.updateRun(runId, (r) => {
        r.status = 'running'
        r.startedAt = r.startedAt || startedAt
        r.capturedAt = r.capturedAt || startedAt
      }).then(() => executePipeline({
        ctx: this.ctx, store: this.store, runId, signal: controller.signal, client: this.client, agent,
      })).catch(async (error) => {
        const current = this.store.getRun(runId)
        const aborted = controller.signal.aborted || error?.name === 'AbortError'
        if (aborted) {
          if (current?.status !== 'cancelled' && current?.status !== 'interrupted') {
            const status = this.stopping ? 'interrupted' : 'cancelled'
            const message = status === 'interrupted' ? '插件卸载或 DSH 退出导致任务中断；已完成阶段已保存。' : '任务已取消'
            await this.store.updateRun(runId, (r) => {
              r.status = status
              r.completedAt = Date.now()
              r.error = message
              r.currentStage = status === 'interrupted' ? '已中断' : '已取消'
              r.stageKey = status
              const s = [...(r.stages || [])].reverse().find((x) => x.status === 'running')
              if (s) {
                s.status = status
                s.completedAt = Date.now()
                s.error = message
              }
            }).catch(() => {})
          }
          return
        }
        const message = String(error?.message || error).slice(0, 1000)
        console.warn(`[dsh-tradingagents-a] run ${runId} failed: ${message}`)
        await this.store.updateRun(runId, (r) => {
          r.status = 'failed'
          r.completedAt = Date.now()
          r.error = message
          r.currentStage = '失败'
          r.stageKey = 'failed'
          const s = [...(r.stages || [])].reverse().find((x) => x.status === 'running')
          if (s) {
            s.status = 'failed'
            s.completedAt = Date.now()
            s.error = message
          }
        }).catch(() => {})
      }).finally(() => {
        this.controllers.delete(runId)
        this.runAgents.delete(runId)
        this.running -= 1
        this.pump()
      })
    }
  }

  async cancel(runId) {
    const run = await this.store.loadRun(runId)
    if (!run) throw new Error('分析任务不存在')
    if (run.status === 'completed' || run.status === 'failed' || run.status === 'cancelled' || run.status === 'interrupted') {
      return publicRun(run)
    }
    this.queue = this.queue.filter((id) => id !== runId)
    const controller = this.controllers.get(runId)
    if (controller) controller.abort()
    await this.store.updateRun(runId, (r) => {
      r.status = 'cancelled'
      r.completedAt = Date.now()
      r.error = '任务已取消'
      r.currentStage = '已取消'
      r.stageKey = 'cancelled'
      const s = [...(r.stages || [])].reverse().find((x) => x.status === 'running')
      if (s) {
        s.status = 'cancelled'
        s.completedAt = Date.now()
        s.error = '任务已取消'
      }
    })
    return publicRun(this.store.getRun(runId))
  }

  async dispose() {
    this.stopping = true
    this.queue = []
    for (const controller of this.controllers.values()) controller.abort()
    for (const runId of [...this.controllers.keys()]) {
      const run = this.store.getRun(runId)
      if (run && run.status === 'running') {
        await this.store.updateRun(runId, (r) => {
          r.status = 'interrupted'
          r.completedAt = Date.now()
          r.error = '插件卸载或 DSH 退出导致任务中断；已完成阶段已保存。'
          r.currentStage = '已中断'
          r.stageKey = 'interrupted'
          const s = [...(r.stages || [])].reverse().find((x) => x.status === 'running')
          if (s) {
            s.status = 'interrupted'
            s.completedAt = Date.now()
            s.error = r.error
          }
        }).catch(() => {})
      }
    }
    this.controllers.clear()
  }

  listRuns(filter = {}) {
    let runs = this.store.listRuns()
    if (filter.status) runs = runs.filter((r) => r.status === filter.status)
    if (filter.symbol) {
      const q = String(filter.symbol).toLowerCase()
      runs = runs.filter((r) => `${r.ticker || ''} ${r.thscode || ''} ${r.stockName || ''} ${r.symbolQuery || ''}`.toLowerCase().includes(q))
    }
    return runs.map(publicRun)
  }

  async getRunDetail(runId) {
    const run = await this.store.loadRun(runId)
    if (!run) return undefined
    const report = await this.store.readReport(runId)
    return { run: publicRun(run), report: report || null }
  }

  async reportMarkdown(runId) {
    const report = await this.store.readReport(runId)
    if (!report) return undefined
    return renderReportMarkdown(report, DISPLAY_MODULES)
  }

  async authStatus({ refresh = false } = {}) {
    return this.client.authStatus({ refresh })
  }

  async bootstrap() {
    const windTool = findWindToolName(this.ctx)
    const [auth, catalog, defaultSelection] = await Promise.all([
      this.authStatus({ refresh: false }),
      this.getModelCatalog().catch(() => ({ default: null, groups: [], routableProviders: [], failures: [] })),
      this.getDefaultSelection().catch(() => undefined),
    ])
    return {
      packageName: PACKAGE_NAME,
      auth,
      catalog,
      defaultSelection: defaultSelection || null,
      defaults: { depth: DEFAULT_DEPTH, analysts: DEFAULT_ANALYSTS },
      depths: DEPTH_NAMES.map((name) => ({ name, ...DEPTHS[name] })),
      analysts: ANALYST_KEYS.map((key) => ANALYST_DEFS.find((a) => a.key === key)),
      modules: DISPLAY_MODULES,
      reports: this.listRuns(),
      dataDir: this.store.baseDir,
      wind: { available: Boolean(windTool), toolName: windTool || null },
    }
  }

  publicRun(runOrId) {
    const run = typeof runOrId === 'string' ? this.store.getRun(runOrId) : runOrId
    return publicRun(run)
  }
}
