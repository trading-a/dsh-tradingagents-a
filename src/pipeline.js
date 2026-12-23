// The explicit research state machine.  It mirrors TradingAgents-A's
// sequential analysts → bull/bear research debate → research manager → trader
// → aggressive/neutral/conservative risk debate → risk manager → decision
// extraction, with the user-approved correction that the risk manager reads
// the *trader* plan (trader_investment_plan), not research_manager's plan.

import { randomUUID } from 'node:crypto'
import {
  ANALYST_BY_KEY, ANALYST_KEYS, CANONICAL_MODULE_KEYS, DEPTHS, DISPLAY_MODULES,
  PIPELINE_VERSION, PROMPT_SOURCE_COMMIT, SCHEMA_VERSION, renderReportMarkdown,
} from './common.js'
import { collectResearchData } from './data.js'
import { HithinkClient } from './hithink.js'
import { WindClient } from './wind.js'
import { addUsage, callModel, totalTokens } from './llm.js'
import {
  PROMPT_PACK_VERSION, buildAnalystPrompt, extractionPrompt, promptPackHashes,
  renderRolePrompt, riskDebateVars, riskManagerVars, downstreamVars, sha256, adaptedTemplate,
} from './prompts.js'
import {
  dataFacts, fmtDateTime, formatFundamentalsForAnalyst, formatMarketForAnalyst,
  formatNewsForAnalyst, todayShanghai,
} from './format.js'
import { recommendationFromDecision, validateDecisionText } from './decision.js'

const ZERO_USAGE = () => ({
  inputTokens: 0, outputTokens: 0, totalTokens: 0,
  cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0,
})

const RISK_ROLES = [
  { role: 'risky', promptKey: 'aggressive_debator', label: '激进风险分析师', speaker: 'Risky Analyst', stateKey: 'risky_history', currentKey: 'current_risky_response' },
  { role: 'safe', promptKey: 'conservative_debator', label: '保守风险分析师', speaker: 'Safe Analyst', stateKey: 'safe_history', currentKey: 'current_safe_response' },
  { role: 'neutral', promptKey: 'neutral_debator', label: '中性风险分析师', speaker: 'Neutral Analyst', stateKey: 'neutral_history', currentKey: 'current_neutral_response' },
]

const RISK_MANAGER_SUPPLEMENT = [
  '',
  '---',
  '本插件结构化字段补充要求：请在最终决策中明确写出投资建议（买入/持有/卖出），并明确给出“置信度（0-1）”与“风险评分（0-1，越接近 1 风险越高）”。',
  '有可靠依据时给出目标价；没有可靠依据时明确写“无法形成可靠目标价”，不得编造或用固定涨幅推算。请保留完整论证。',
].join('\n')

function abortError() {
  const e = new Error('任务已取消')
  e.name = 'AbortError'
  return e
}
function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError()
}
function sleep(ms, signal) {
  return new Promise((resolveSleep, reject) => {
    if (signal?.aborted) return reject(abortError())
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolveSleep()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
function isRetryableModelError(error) {
  const c = String(error?.code || '')
  return c === 'MODEL_TIMEOUT' || c === 'MODEL_STREAM_ERROR' || c === 'MODEL_EMPTY'
    || c === 'MODEL_RATE_LIMIT' || c === 'MODEL_HTTP_429' || /^MODEL_HTTP_5\d\d$/.test(c)
    || c === 'MODEL_ABORTED'
}
function safeStageName(stageKey) {
  return stageKey.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase()
}
function modelLabel(m) {
  if (!m) return '未配置'
  return `${m.provider}/${m.model}${m.reasoningEffort ? ` (${m.reasoningEffort})` : ''}`
}

/**
 * Execute one run to completion under the given AbortSignal.  This function
 * persists run progress throughout.  Errors propagate to the engine, which
 * marks the run failed/cancelled/interrupted.
 */
export async function executePipeline({ ctx, store, runId, signal, client = new HithinkClient(), agent = undefined }) {
  const run = store.getRun(runId)
  if (!run) throw new Error(`运行不存在：${runId}`)
  const cfg = DEPTHS[run.researchDepth]
  if (!cfg) throw new Error(`未知研究深度：${run.researchDepth}`)
  const selectedAnalysts = ANALYST_KEYS.filter((k) => run.analysts.includes(k))
  const totalUnits = 1 + selectedAnalysts.length + 2 * cfg.debateRounds + 1 + 1 + 3 * cfg.riskRounds + 1 + 1 + 1
  const startedAt = Date.now()
  await store.updateRun(runId, (r) => {
    r.status = 'running'
    r.startedAt = r.startedAt || startedAt
    r.capturedAt = r.capturedAt || startedAt
    r.totalUnits = totalUnits
    r.completedUnits = 0
    r.progress = 0
    r.stages = []
    r.usage = ZERO_USAGE()
    r.tokensUsed = 0
    r.warnings = []
    r.currentStage = '准备数据'
  })
  const capturedAt = store.getRun(runId).capturedAt
  const warnings = []
  const memoryText = cfg.memory
    ? '暂无历史记忆数据可参考。'
    : '（当前为快速模式：历史记忆已关闭，暂无历史记忆可参考。）'

  async function startStage(stageKey, label) {
    await store.updateRun(runId, (r) => {
      const s = { key: stageKey, label, status: 'running', startedAt: Date.now() }
      r.stages.push(s)
      r.currentStage = label
      r.stageKey = stageKey
    })
  }
  async function completeStage(stageKey, detail) {
    await store.updateRun(runId, (r) => {
      const s = [...r.stages].reverse().find((x) => x.key === stageKey && x.status === 'running')
      if (s) {
        s.status = 'completed'
        s.completedAt = Date.now()
        s.durationMs = s.completedAt - s.startedAt
        if (detail) s.detail = detail
      }
      r.completedUnits = (r.completedUnits || 0) + 1
      r.progress = Math.min(99, Math.round(((r.completedUnits || 0) / Math.max(1, r.totalUnits || totalUnits)) * 100))
      r.lastStage = stageKey
    })
  }
  async function recordUsage(stageKey, usage) {
    if (!usage) return
    await store.updateRun(runId, (r) => {
      r.usage = addUsage(r.usage, usage)
      r.tokensUsed = totalTokens(r.usage)
      const s = [...(r.stages || [])].reverse().find((x) => x.key === stageKey)
      if (s) s.usage = addUsage(s.usage, usage)
    })
  }

  async function generateText({
    stageKey, roleLabel, system, user, model, maxTokens = 32768, artifactName,
    maxAttempts = 2, timeoutMs = 300_000,
  }) {
    if (!model?.provider || !model?.model) throw new Error('模型配置缺失（provider/model）')
    let lastError
    const stageStartedAt = Date.now()
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      throwIfAborted(signal)
      try {
        const result = await callModel(ctx, {
          provider: model.provider,
          model: model.model,
          reasoningEffort: model.reasoningEffort,
          system,
          user,
          maxTokens,
          signal,
          timeoutMs,
        })
        await recordUsage(stageKey, result.usage)
        if (artifactName) {
          await store.saveArtifact(runId, `stages/${safeStageName(artifactName)}.json`, {
            stageKey, role: roleLabel, model: {
              provider: model.provider, model: model.model, reasoningEffort: model.reasoningEffort || null,
            },
            startedAt: stageStartedAt, elapsedMs: Date.now() - stageStartedAt,
            usage: result.usage, output: result.text,
          })
        }
        return result
      } catch (error) {
        lastError = error
        if (signal?.aborted) throw abortError()
        if (error?.usage) await recordUsage(stageKey, error.usage).catch(() => {})
        if (attempt < maxAttempts && isRetryableModelError(error)) {
          await sleep(1200, signal)
          continue
        }
        throw error
      }
    }
    throw lastError || new Error('模型调用失败')
  }

  // ---------------------------------------------------------------- data
  await startStage('data', '数据获取与指标计算')
  const windClient = new WindClient(ctx, { agent })
  const data = await collectResearchData({
    query: run.symbolQuery, depth: run.researchDepth, analysts: selectedAnalysts,
    capturedAt, signal, client, cacheDir: store.baseDir, windClient,
    useWind: run.useWind !== false,
    valuationAssumptions: run.valuationAssumptions || null,
  })
  throwIfAborted(signal)
  const facts = dataFacts(data)
  await store.saveArtifact(runId, 'data/data-pack.json', data)
  await store.saveArtifact(runId, 'data/provenance.json', {
    provenance: data.provenance, gaps: data.gaps, gapDetails: data.gapDetails, window: data.window,
    capturedAt: data.capturedAt, latestTradingDay: data.latestTradingDay, cliVersion: data.cliVersion,
  })
  await store.updateRun(runId, (r) => {
    r.thscode = data.thscode
    r.ticker = data.ticker
    r.stockName = data.stockName
    r.exchange = data.exchange
    r.capturedAt = data.capturedAt
    r.latestTradingDay = data.latestTradingDay
    r.dataGaps = data.gaps
    r.dataGapDetails = data.gapDetails
    r.dataFacts = facts
    r.analysts = selectedAnalysts
  })
  await completeStage('data', `${data.stockName}（${data.thscode}）｜${data.indicators.bars} 个交易日｜新闻 ${data.news.items.length} 条｜公告 ${data.notices.items.length} 条`)

  const stock = { name: data.stockName, ticker: data.ticker, thscode: data.thscode, exchange: data.exchange }
  const reports = Object.fromEntries([...CANONICAL_MODULE_KEYS, 'investment_plan'].map((k) => [k, '']))

  // ------------------------------------------------------------- analysts
  for (const key of ANALYST_KEYS) {
    const def = ANALYST_BY_KEY.get(key)
    if (!selectedAnalysts.includes(key)) {
      reports[def.reportKey] = '【未启用】用户未选择该分析师，本次分析不包含此角色的结论。'
      continue
    }
    const stageKey = `analyst:${key}`
    await startStage(stageKey, `${def.label} · 分析`)
    throwIfAborted(signal)
    const system = buildAnalystPrompt(key, stock)
    let user
    if (key === 'market') user = formatMarketForAnalyst(data)
    else if (key === 'fundamentals') user = formatFundamentalsForAnalyst(data)
    else if (key === 'news') user = formatNewsForAnalyst(data)
    else user = formatNewsForAnalyst(data, { sentiment: true })
    const result = await generateText({
      stageKey, roleLabel: def.label, system, user,
      model: run.models.quick, maxTokens: 32768, artifactName: `analyst-${key}`,
    })
    reports[def.reportKey] = result.text
    await completeStage(stageKey, `输出 ${result.text.length} 字符`)
  }

  // ------------------------------------------------------ research debate
  const debate = {
    history: '', bull_history: '', bear_history: '',
    judge_decision: '', current_response: '', count: 0,
  }
  let lastBull = ''
  let lastBear = ''
  for (let round = 1; round <= cfg.debateRounds; round++) {
    const bullKey = `debate:bull:${round}`
    await startStage(bullKey, `研究辩论 · 看多发言（第 ${round} 轮）`)
    throwIfAborted(signal)
    const bullVars = downstreamVars({
      stock, reports, history: debate.history.trim(), currentResponse: lastBear || '（尚无看空发言）', pastMemory: memoryText,
    })
    const bull = await generateText({
      stageKey: bullKey, roleLabel: '看多研究员',
      system: renderRolePrompt('bull_researcher', bullVars),
      user: '请开始本轮看多发言。直接输出你的中文论证，不要复述指令。',
      model: run.models.quick, artifactName: `debate-bull-${round}`,
    })
    lastBull = bull.text
    const bullLine = `Bull Analyst: ${bull.text}`
    debate.history += `${debate.history ? '\n' : ''}${bullLine}`
    debate.bull_history += `${debate.bull_history ? '\n' : ''}${bullLine}`
    debate.current_response = bull.text
    debate.count += 1
    await completeStage(bullKey, `输出 ${bull.text.length} 字符`)

    const bearKey = `debate:bear:${round}`
    await startStage(bearKey, `研究辩论 · 看空发言（第 ${round} 轮）`)
    throwIfAborted(signal)
    const bearVars = downstreamVars({
      stock, reports, history: debate.history.trim(), currentResponse: lastBull, pastMemory: memoryText,
    })
    const bear = await generateText({
      stageKey: bearKey, roleLabel: '看空研究员',
      system: renderRolePrompt('bear_researcher', bearVars),
      user: '请开始本轮看空发言。直接输出你的中文论证，不要复述指令。',
      model: run.models.quick, artifactName: `debate-bear-${round}`,
    })
    lastBear = bear.text
    const bearLine = `Bear Analyst: ${bear.text}`
    debate.history += `${debate.history ? '\n' : ''}${bearLine}`
    debate.bear_history += `${debate.bear_history ? '\n' : ''}${bearLine}`
    debate.current_response = bear.text
    debate.count += 1
    await completeStage(bearKey, `输出 ${bear.text.length} 字符`)
  }
  reports.bull_researcher = debate.bull_history
  reports.bear_researcher = debate.bear_history

  // ------------------------------------------------------- research manager
  await startStage('research_manager', '研究经理 · 投资计划')
  throwIfAborted(signal)
  const managerVars = downstreamVars({
    stock, reports, history: debate.history.trim(), currentResponse: lastBull, pastMemory: memoryText,
  })
  const manager = await generateText({
    stageKey: 'research_manager', roleLabel: '研究经理',
    system: renderRolePrompt('research_manager', managerVars),
    user: '请批判性评估研究辩论，给出明确的研究经理决策与投资计划。直接输出中文报告正文。',
    model: run.models.deep, artifactName: 'research-manager',
  })
  const researchPlan = manager.text
  reports.research_team_decision = researchPlan
  reports.investment_plan = researchPlan
  debate.judge_decision = researchPlan
  await completeStage('research_manager', `输出 ${researchPlan.length} 字符`)

  // --------------------------------------------------------------- trader
  await startStage('trader', '交易员 · 交易计划')
  throwIfAborted(signal)
  const traderVars = downstreamVars({ stock, reports, history: '', pastMemory: memoryText })
  const traderUser = [
    '研究经理投资计划（Proposed Investment Plan）：',
    researchPlan,
    '',
    '以下是四份上游分析师报告原文，供核验：',
    '',
    '### 市场研究报告',
    reports.market_report,
    '',
    '### 市场情绪报告',
    reports.sentiment_report,
    '',
    '### 新闻报告',
    reports.news_report,
    '',
    '### 基本面报告',
    reports.fundamentals_report,
  ].join('\n')
  const trader = await generateText({
    stageKey: 'trader', roleLabel: '交易员',
    system: renderRolePrompt('trader', traderVars),
    user: traderUser,
    model: run.models.quick, artifactName: 'trader',
  })
  const traderPlan = trader.text
  reports.trader_investment_plan = traderPlan
  await completeStage('trader', `输出 ${traderPlan.length} 字符`)

  // ----------------------------------------------------------- risk debate
  const riskState = {
    history: '', risky_history: '', safe_history: '', neutral_history: '',
    current_risky_response: '', current_safe_response: '', current_neutral_response: '',
    latest_speaker: '', count: 0,
  }
  for (let round = 1; round <= cfg.riskRounds; round++) {
    for (const r of RISK_ROLES) {
      const stageKey = `risk:${r.role}:${round}`
      await startStage(stageKey, `风险辩论 · ${r.label}（第 ${round} 轮）`)
      throwIfAborted(signal)
      const vars = riskDebateVars({
        stock, reports, history: riskState.history.trim(), current: riskState,
        pastMemory: memoryText, traderDecision: traderPlan,
      })
      const result = await generateText({
        stageKey, roleLabel: r.label,
        system: renderRolePrompt(r.promptKey, vars),
        user: '请开始本轮风险发言。直接输出你的中文论证，不要复述指令。',
        model: run.models.quick, artifactName: `risk-${r.role}-${round}`,
      })
      const line = `${r.speaker}: ${result.text}`
      riskState.history += `${riskState.history ? '\n' : ''}${line}`
      riskState[r.stateKey] += `${riskState[r.stateKey] ? '\n' : ''}${line}`
      riskState[r.currentKey] = result.text
      riskState.latest_speaker = r.role
      riskState.count += 1
      await completeStage(stageKey, `输出 ${result.text.length} 字符`)
    }
  }
  reports.risky_analyst = riskState.risky_history
  reports.safe_analyst = riskState.safe_history
  reports.neutral_analyst = riskState.neutral_history

  // ----------------------------------------------------------- risk manager
  await startStage('risk_manager', '风控经理 · 最终交易决策')
  throwIfAborted(signal)
  const riskManagerPrompt = renderRolePrompt('risk_manager', riskManagerVars({
    stock, traderPlan, history: riskState.history.trim(), pastMemory: memoryText,
  }))
  const riskManager = await generateText({
    stageKey: 'risk_manager', roleLabel: '风控经理',
    system: `${riskManagerPrompt}${RISK_MANAGER_SUPPLEMENT}`,
    user: '请根据以上风险辩论给出最终交易决策。直接输出完整的中文决策正文。',
    model: run.models.deep, artifactName: 'risk-manager',
  })
  const finalDecision = riskManager.text
  reports.risk_management_decision = finalDecision
  reports.final_trade_decision = finalDecision
  // Invariant: the legacy risk key and final key are the same single output.
  if (reports.risk_management_decision !== reports.final_trade_decision) throw new Error('内部错误：风控兼容键与最终决策不一致')
  await completeStage('risk_manager', `输出 ${finalDecision.length} 字符`)

  // ------------------------------------------------------- decision extract
  await startStage('extract', '信号处理器 · 结构化决策提取')
  throwIfAborted(signal)
  let parsed = null
  let extractionErrors = []
  let repairUsed = false
  async function attemptExtract(previousErrors, artifactName, maxAttempts) {
    const prompt = extractionPrompt(finalDecision, previousErrors)
    const result = await generateText({
      stageKey: 'extract', roleLabel: '信号处理器',
      system: prompt.system, user: prompt.user,
      model: run.models.quick, maxTokens: 4096, artifactName, maxAttempts,
    })
    return validateDecisionText(result.text)
  }
  try {
    parsed = await attemptExtract('', 'extract-attempt-1', 2)
  } catch (error) {
    if (signal?.aborted || error?.name === 'AbortError') throw abortError()
    extractionErrors.push(`首次提取失败：${String(error?.message || error).slice(0, 300)}`)
  }
  if (!parsed?.ok) {
    if (parsed?.errors?.length) extractionErrors = parsed.errors.slice()
    repairUsed = true
    throwIfAborted(signal)
    try {
      parsed = await attemptExtract(extractionErrors.join('；'), 'extract-attempt-2', 2)
      if (!parsed.ok) extractionErrors = parsed.errors.slice()
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') throw abortError()
      extractionErrors.push(`修复提取失败：${String(error?.message || error).slice(0, 300)}`)
    }
  }
  const complete = Boolean(parsed?.ok)
  const decision = parsed?.decision || validateDecisionText('{}').decision
  if (!complete) warnings.push(`结构化决策提取不完整：${extractionErrors.join('；')}`)
  await completeStage('extract', complete ? '结构化提取成功' : '结构化提取不完整，已保留报告正文')

  // ------------------------------------------------------------- finalize
  await startStage('finalize', '校验并保存报告')
  throwIfAborted(signal)
  const liveRun = store.getRun(runId)
  const elapsed = (Date.now() - (liveRun.startedAt || startedAt)) / 1000
  const usage = liveRun.usage || ZERO_USAGE()
  const tokensUsed = totalTokens(usage)
  const modelInfo = `快速模型：${modelLabel(liveRun.models.quick)}；深度模型：${modelLabel(liveRun.models.deep)}`
  const analysisId = randomUUID()
  const report = {
    schemaVersion: SCHEMA_VERSION,
    analysis_id: analysisId,
    runId,
    analysis_date: todayShanghai(data.capturedAt),
    market_type: 'A股',
    stock_symbol: data.ticker,
    stock_code: data.ticker,
    stock_name: data.stockName,
    thscode: data.thscode,
    exchange: data.exchange,
    status: complete ? 'completed' : 'incomplete',
    summary: decision.summary || '',
    recommendation: recommendationFromDecision(decision),
    confidence_score: decision.confidence,
    risk_level: decision.risk_level,
    key_points: decision.key_points || [],
    decision: {
      action: decision.action,
      target_price: decision.target_price,
      confidence: decision.confidence,
      risk_score: decision.risk_score,
      reasoning: decision.reasoning,
    },
    reports,
    analysts: selectedAnalysts,
    research_depth: run.researchDepth,
    model_info: modelInfo,
    execution_time: Number(elapsed.toFixed(2)),
    tokens_used: tokensUsed,
    captured_at: new Date(data.capturedAt).toISOString(),
    captured_at_text: fmtDateTime(data.capturedAt),
    latest_trading_day: data.latestTradingDay,
    data_gaps: data.gaps,
    data_gap_details: data.gapDetails || [],
    valuation_scenario: data.valuationScenario || null,
    extraction: {
      complete,
      repair_attempted: repairUsed,
      errors: extractionErrors,
      source: 'final_trade_decision',
    },
    meta: {
      schemaVersion: SCHEMA_VERSION,
      pipelineVersion: PIPELINE_VERSION,
      promptVersion: PROMPT_PACK_VERSION,
      promptSourceCommit: PROMPT_SOURCE_COMMIT,
      promptHashes: promptPackHashes(),
      adaptedPromptHashes: {
        trader: sha256(adaptedTemplate('trader')),
        research_manager: sha256(adaptedTemplate('research_manager')),
      },
      extractionSchemaVersion: 1,
      riskLevelThresholds: { lowBelow: 0.35, highAtOrAbove: 0.65 },
      models: liveRun.models,
      usage,
      capturedAt: data.capturedAt,
      latestTradingDay: data.latestTradingDay,
      dataFacts: facts,
      cliVersion: data.cliVersion,
      generatedAt: Date.now(),
      currentTimeOnly: true,
      useWind: data.wind?.enabled !== false,
      windUsed: data.wind?.attempted === true,
      corrections: ['risk_manager reads trader_investment_plan'],
      warnings,
    },
  }
  // Compatibility invariants before the immutable report is written.
  if (report.reports.investment_plan !== report.reports.research_team_decision) throw new Error('内部错误：投资计划兼容别名不一致')
  if (report.reports.risk_management_decision !== report.reports.final_trade_decision) throw new Error('内部错误：风控模块重复键不一致')
  await store.saveArtifact(runId, 'report.json', JSON.stringify(report, null, 2))
  await store.saveArtifact(runId, 'report.md', renderReportMarkdown(report, DISPLAY_MODULES))
  await completeStage('finalize', complete ? '报告已完成' : '报告已生成，但结构化决策提取不完整')
  await store.updateRun(runId, (r) => {
    r.status = 'completed'
    r.progress = 100
    r.completedAt = Date.now()
    r.reportReady = true
    r.resultStatus = report.status
    r.incomplete = report.status !== 'completed'
    r.tokensUsed = tokensUsed
    r.executionTime = report.execution_time
    r.analysisId = analysisId
    r.warnings = warnings
    r.currentStage = '完成'
    r.stageKey = 'done'
    r.error = null
  })
  return report
}
