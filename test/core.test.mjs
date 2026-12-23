import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { computeIndicators } from '../src/indicators.js'
import { parseJsonObject, recommendationFromDecision, validateDecisionText } from '../src/decision.js'
import { buildAnalystPrompt, adaptedTemplate, extractionPrompt, promptPackHashes, renderTemplate } from '../src/prompts.js'
import { ResearchStore } from '../src/store.js'
import { ResearchEngine } from '../src/engine.js'
import { selectIndustry, summarizePeerValuations } from '../src/industry.js'
import { dataFacts, formatFundamentalsForAnalyst } from '../src/format.js'
import {
  parseNumber, normalizeValuation, normalizeRealtime, normalizeEstimate, normalizeTenYearYield, findWindToolName,
} from '../src/wind.js'
import {
  normalizeValuationAssumptions, extractDcfInputs, computeScenarioModel,
} from '../src/valuation.js'
import { registerRoutes } from '../src/routes.js'
import { registerTools } from '../src/tools.js'
import { STOCK_RESEARCH_SKILL, registerStockResearchSkill } from '../src/skill.js'
import { ROUTE_PREFIX } from '../src/common.js'
import { renderReportMarkdown, DISPLAY_MODULES, MODULE_ALIASES } from '../src/common.js'
import { buildGapDetails } from '../src/data.js'

function barsFromCloses(closes) {
  return closes.map((close, i) => ({
    date_ms: Date.UTC(2026, 0, 1 + i),
    open_price: close - 0.2, high_price: close + 0.5, low_price: close - 0.5,
    close_price: close, volume: 1000 + i, turnover: 10000 + i,
  }))
}

test('indicator arithmetic mirrors original pandas calls', () => {
  const closes = Array.from({ length: 20 }, (_, i) => i + 1)
  const r = computeIndicators(barsFromCloses(closes))
  assert.equal(r.ok, true)
  assert.equal(r.bars, 20)
  assert.equal(r.ma.ma5, 18)
  assert.equal(r.ma.ma10, 15.5)
  assert.equal(r.ma.ma60, 10.5) // min_periods=1 keeps the short-window mean
  assert.equal(r.ma.aboveMa5, true)
  assert.equal(r.boll.mid, 10.5)
  const expectedStd = Math.sqrt(35) // ddof=1 over 1..20: sum squares 665 / 19
  assert.ok(Math.abs(r.boll.std - expectedStd) < 1e-4)
  assert.ok(Math.abs(r.boll.upper - (10.5 + 2 * expectedStd)) < 1e-4)
  assert.ok(Math.abs(r.boll.positionPct - (0.5 + 9.5 / (4 * expectedStd)) * 100) < 1e-3)
  assert.equal(r.rsi.rsi6, 100)
  assert.equal(r.rsi.rsi12, 100)
  assert.equal(r.rsi.rsi24, 100)
  assert.equal(r.rsi.arrangement, '震荡整理')
  // hist = 2*(DIF-DEA)
  assert.ok(Math.abs(r.macd.hist - 2 * (r.macd.dif - r.macd.dea)) < 1e-3)
  // last 5 bars high = 20.5, low = 15.5, avgClose = 18, avgVolume = 1017
  assert.equal(r.priceStats.high, 20.5)
  assert.equal(r.priceStats.low, 15.5)
  assert.equal(r.priceStats.avgClose, 18)
  assert.equal(r.priceStats.avgVolume, 1017)
})

test('RSI zero-loss and all-flat boundaries never output NaN', () => {
  const up = computeIndicators(barsFromCloses(Array.from({ length: 30 }, (_, i) => 10 + i)))
  assert.equal(up.rsi.rsi6, 100)
  const flat = computeIndicators(barsFromCloses(new Array(30).fill(10)))
  assert.equal(flat.ok, true)
  assert.equal(flat.rsi.rsi6, null)
  assert.equal(flat.rsi.rsi14, null)
  const serialized = JSON.stringify(flat)
  assert.equal(serialized.includes('NaN'), false)
  assert.equal(flat.boll.bandWidth, 0)
  assert.equal(flat.boll.positionPct, null)
  assert.equal(flat.macd.signal, null)
})

test('indicator input supports open_price-style bars and rejects empty input', () => {
  const r = computeIndicators(barsFromCloses([10, 12, 9, 13, 11, 14]))
  assert.equal(r.ok, true)
  assert.equal(r.bars, 6)
  assert.equal(computeIndicators([]).ok, false)
  assert.equal(computeIndicators([{}]).ok, false)
})

test('decision validator requires fields and never invents a default hold', () => {
  const raw = JSON.stringify({
    action: '买入', target_price: 12.3, confidence: 0.72, risk_score: 0.4,
    reasoning: '数据包支持的简要理由', summary: '建议买入，但需关注风险。',
    key_points: ['要点一', '要点二'], risk_level: null,
  })
  const good = validateDecisionText('```json\n' + raw + '\n```')
  assert.equal(good.ok, true)
  assert.equal(good.decision.action, '买入')
  assert.equal(good.decision.target_price, 12.3)
  assert.equal(good.decision.risk_level, '中') // derived from risk_score 0.4
  assert.equal(recommendationFromDecision(good.decision).includes('投资建议：买入。'), true)

  const bad = validateDecisionText(JSON.stringify({ action: 'maybe', target_price: null, reasoning: '', key_points: [] }))
  assert.equal(bad.ok, false)
  assert.equal(bad.decision.action, null)
  assert.equal(bad.decision.confidence, null)
  assert.equal(bad.decision.risk_score, null)
  assert.ok(bad.errors.length >= 3)
  assert.throws(() => parseJsonObject('not json'))
})

test('decision validator accepts null target price and string numeric values', () => {
  const result = validateDecisionText(JSON.stringify({
    action: '持有', target_price: null, confidence: '0.6', risk_score: 0.3,
    reasoning: '数据不足，维持观察', summary: '维持观察，等待更多数据。',
    key_points: ['理由一', '理由二'], risk_level: '低',
  }))
  assert.equal(result.ok, true)
  assert.equal(result.decision.target_price, null)
  assert.equal(result.decision.confidence, 0.6)
  assert.equal(result.decision.risk_level, '低')
})

test('prompt adaptation removes forced target price and keeps baseline hashes', () => {
  const trader = adaptedTemplate('trader')
  assert.equal(trader.includes('**必须提供具体的目标价位，不允许设置为null或空值**'), false)
  assert.equal(trader.includes('强制要求提供具体数值'), false)
  assert.equal(adaptedTemplate('research_manager').includes('您必须提供具体的目标价格'), false)
  const hashes = promptPackHashes()
  assert.equal(typeof hashes.market_analyst, 'string')
  assert.equal(hashes.market_analyst.length, 16)
  assert.ok(buildAnalystPrompt('market', { name: '贵州茅台', ticker: '600519', thscode: '600519.SH', exchange: 'SH' }).includes('贵州茅台'))
  assert.ok(buildAnalystPrompt('fundamentals', { name: '贵州茅台', ticker: '600519', thscode: '600519.SH', exchange: 'SH' }).includes('不能编造'))
  assert.ok(extractionPrompt('final text').system.includes('target_price'))
  assert.equal(renderTemplate('a {known} {unknown}', { known: 'ok' }), 'a ok {unknown}')
})

test('store serializes writes, persists reports and marks orphan runs interrupted', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsr-store-'))
  try {
    const store = new ResearchStore({ baseDir: dir })
    await store.init()
    const runId = store.newRunId()
    await store.createRun({ runId, status: 'running', createdAt: Date.now(), stages: [{ key: 'a', status: 'running' }] })
    await store.updateRun(runId, (r) => { r.progress = 12 })
    await store.updateRun(runId, (r) => ({ progress: 24 }))
    assert.equal(store.getRun(runId).progress, 24)
    await store.saveArtifact(runId, 'report.json', JSON.stringify({ status: 'completed', reports: {} }))
    assert.equal((await store.readReport(runId)).status, 'completed')

    const store2 = new ResearchStore({ baseDir: dir })
    await store2.init()
    const interrupted = store2.getRun(runId)
    assert.equal(interrupted.status, 'interrupted')
    assert.equal(interrupted.stages[0].status, 'interrupted')
    assert.match(interrupted.error, /中断/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('report markdown includes all 12 displayed modules and keeps duplicates as aliases', () => {
  const reports = Object.fromEntries(DISPLAY_MODULES.map((m, i) => [m.key, `# module ${i + 1}`]))
  reports.investment_plan = reports.research_team_decision
  reports.risk_management_decision = reports.final_trade_decision
  assert.equal(reports.risk_management_decision, reports.final_trade_decision)
  const md = renderReportMarkdown({
    stock_name: '测试股', stock_symbol: '000001', analysis_date: '2026-12-23',
    captured_at: '2026-12-23T00:00:00.000Z', research_depth: '标准', analysts: ['market'],
    model_info: 'quick/deep', summary: '摘要', key_points: ['要点'], reports,
    data_gap_details: [{
      code: 'total_market_cap_unavailable', categoryLabel: '同花顺数据未提供', title: '总市值',
      detail: '缺少总股本字段。', affectedModules: ['fundamentals_report'], impact: 'low',
      status: '可接入补充数据源', action: '补充总股本字段。',
    }],
  }, DISPLAY_MODULES)
  for (const m of DISPLAY_MODULES) assert.ok(md.includes(`## ${m.title}`))
  assert.equal(MODULE_ALIASES.risk_management_decision, 'final_trade_decision')
  assert.equal(md.includes('## 投资组合经理'), false)
  assert.equal((md.match(/## 最终交易决策/g) || []).length, 1)
  assert.ok(md.includes('## 数据缺口与限制'))
  assert.ok(md.includes('### 总市值（同花顺数据未提供）'))
  assert.ok(md.includes('影响模块：基本面分析'))
})

test('engine queues and cancels a task without starting model calls', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsr-engine-'))
  try {
    const store = new ResearchStore({ baseDir: dir })
    await store.init()
    const fakeCtx = {
      get(name) {
        if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'test-provider', model: 'test-model', reasoningEffort: 'low' }) }
        if (name === 'modelController') return { catalog: async () => ({ default: { provider: 'test-provider', model: 'test-model' }, groups: [] }) }
        return undefined
      },
    }
    // maxConcurrent=0 keeps the row queued so this test never needs a model.
    const engine = new ResearchEngine(fakeCtx, { store, maxConcurrent: 0 })
    engine.ready = Promise.resolve()
    const run = await engine.startAnalysis({ symbol: '600519', researchDepth: '标准' })
    assert.equal(run.status, 'queued')
    assert.equal(run.models.quick.provider, 'test-provider')
    assert.deepEqual(run.analysts, ['market', 'fundamentals', 'news', 'social'])
    assert.equal(run.useWind, true)
    const cancelled = await engine.cancel(run.runId)
    assert.equal(cancelled.status, 'cancelled')
    assert.match(cancelled.error, /取消/)
    const detail = await engine.getRunDetail(run.runId)
    assert.equal(detail.run.status, 'cancelled')

    const noWind = await engine.startAnalysis({ symbol: '600519', researchDepth: '标准', useWind: false })
    assert.equal(noWind.useWind, false)
    assert.equal((await engine.getRunDetail(noWind.runId)).run.useWind, false)
    await engine.cancel(noWind.runId)

    const manual = await engine.startAnalysis({
      symbol: '600519', useWind: false,
      valuationAssumptions: { waccPct: 8.5, stage1GrowthPct: 5, terminalGrowthPct: 2 },
    })
    assert.equal(manual.useWind, false)
    assert.equal(manual.valuationAssumptions.waccPct, 8.5)
    await engine.cancel(manual.runId)

    await assert.rejects(engine.startAnalysis({
      symbol: '600519', useWind: false,
      valuationAssumptions: { erpPct: 6, stage1GrowthPct: 5, terminalGrowthPct: 2 },
    }), /未启用 Wind MCP 时无法自动测算 WACC/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('industry selection picks the smallest containing 881 index as primary', () => {
  const universe = {
    fetchedAt: 1797957611374,
    stale: false,
    failed: [],
    catalogTotal: 320,
    indices: [
      { code: '881133.TI', name: '饮料制造', members: [{ thscode: '600519.SH' }, { thscode: '000858.SZ' }, { thscode: '000568.SZ' }] },
      { code: '881273.TI', name: '白酒', members: [{ thscode: '600519.SH' }, { thscode: '000568.SZ' }] },
    ],
  }
  const primary = selectIndustry(universe, '600519.SH')
  assert.equal(primary.code, '881273.TI')
  assert.equal(primary.name, '白酒')
  assert.equal(primary.alternatives.length, 1)
  assert.equal(primary.alternatives[0].name, '饮料制造')
  assert.equal(selectIndustry(universe, '601398.SH'), undefined)
})

test('peer valuation summary uses positive multiples only and reports percentile', () => {
  const peers = [
    { thscode: 'A.SH', ticker: 'A', name: 'A', pe_ttm: 10, pb_mrq: 1.0 },
    { thscode: 'B.SH', ticker: 'B', name: 'B', pe_ttm: 20, pb_mrq: -1.5 },
    { thscode: 'C.SH', ticker: 'C', name: 'C', pe_ttm: 30, pb_mrq: 2.0 },
  ]
  const summary = summarizePeerValuations(peers, { pe_ttm: 15, pb_mrq: -0.5 })
  assert.equal(summary.items.length, 3)
  assert.equal(summary.stats.pe_ttm.count, 3)
  assert.equal(summary.stats.pe_ttm.median, 20)
  assert.equal(summary.stats.pe_ttm.p25, 15)
  assert.equal(summary.stats.pe_ttm.p75, 25)
  assert.equal(summary.stats.pe_ttm.percentile, 33.3)
  assert.equal(summary.stats.pb_mrq.count, 2)
  assert.equal(summary.stats.pb_mrq.median, 1.5)
  assert.equal(summary.stats.pb_mrq.current, null)
  assert.equal(summary.stats.pb_mrq.percentile, null)
})

test('fundamental pack exposes industry peers, peer multiples and trailing cash dividend yield', () => {
  const capturedAt = Date.UTC(2026, 11, 23, 3, 0, 0)
  const data = {
    thscode: '600519.SH', ticker: '600519', stockName: '贵州茅台',
    capturedAt, latestTradingDay: '2026-12-22', cliVersion: '0.2.11',
    window: { quarters: 4, annual: 3 },
    valuation: { timestamp: capturedAt, item: { pe_ttm: 23.28, pe_mrq: 22.25, pb_mrq: 7.05, ps_ttm: 10.96, pcf_ttm: 17.81 } },
    statements: { quarterly: {}, annual: {} },
    indicatorSeries: [],
    industry: {
      ok: true, code: '881273.TI', name: '白酒', source: '同花顺行业指数（881 级）+ 成分股',
      fetchedAt: capturedAt, stale: false, memberCount: 19, peerTotal: 18, peerCount: 18,
      peers: [{ thscode: '000568.SZ', ticker: '000568', name: '泸州老窖' }],
      alternatives: [], peerSampleCapped: false,
      valuation: {
        ok: true, timestamp: capturedAt, sampleCount: 18, items: [],
        stats: { pe_ttm: { label: 'PE(TTM)', current: 23.28, count: 17, median: 25, p25: 20, p75: 30, min: 15, max: 40, percentile: 40 } },
      },
    },
    dividendYield: {
      ok: true, windowStartMs: capturedAt - 365 * 86400000, windowEndMs: capturedAt,
      eventCount: 1, events: [{ ex_date: '2026-06-20', dividend_per_share: 25, per_share_bonus: 0 }],
      cashPerShare: 25, currentPrice: 1500, priceSource: '实时快照最新价',
      trailing12mPct: 1.667, note: '税前、按除权日事件汇总、用当前价近似。',
    },
    gaps: ['总市值：缺失'], gapDetails: [],
  }
  const text = formatFundamentalsForAnalyst(data)
  assert.ok(text.includes('行业归属与同业可比估值'))
  assert.ok(text.includes('白酒（881273.TI）'))
  assert.ok(text.includes('泸州老窖（000568）'))
  assert.ok(text.includes('PE(TTM)'))
  assert.ok(text.includes('近 12 个月现金股息率（近似）= 1.67%'))
  const noWindText = formatFundamentalsForAnalyst({
    ...data,
    wind: { enabled: false, attempted: false, valuation: { ok: false }, realtime: { ok: false }, consensus: { ok: false } },
  })
  assert.ok(noWindText.includes('用户选择不使用 Wind MCP 补充数据'))
  const facts = dataFacts(data)
  assert.equal(facts.industry.name, '白酒')
  assert.equal(facts.industry.peerCount, 18)
  assert.equal(facts.dividendYield.trailing12mPct, 1.667)
  assert.equal(facts.gapDetails.length, 0)
})

test('Wind payload normalization keeps valuation history, market cap and consensus separate', () => {
  assert.equal(parseNumber('19199.25亿'), 1919925000000)
  assert.equal(parseNumber('3.49%'), 3.49)
  assert.equal(parseNumber('1,234.5万'), 12345000)
  const valuation = normalizeValuation({
    windCode: '600519.SH', 注释: 'PE为PE(TTM)，PB为PB(LF/MRQ)',
    自身当前估值: { PE: 23.28, PB: 8.0, PS: 10.96, PCF: 17.81, 企业倍数: 16.18, 股息率: 3.5 },
    自身估值趋势分析: { PE: { 当前值: 23.28, '所处3年分位点(%)': 73.07, '所处5年分位点(%)': 43.72, '3年中位数': 21.75, '所处3年中位数': 21.75, '3年20%分位值': 19.91, '3年80%分位值': 24.01, '5年20%分位值': 20.3, '5年80%分位值': 37.33 } },
    可比公司: { 可比公司列表: [{ windCode: '000858.SZ', 证券简称: '五粮液' }] },
    可比公司相对估值分析: { PB: { 中位数: 2.62 } },
  })
  assert.equal(valuation.current.pe, 23.28)
  assert.equal(valuation.trends.pe.percentile3y, 73.07)
  assert.equal(valuation.trends.pe.percentile5y, 43.72)
  assert.equal(valuation.comparableList[0].windCode, '000858.SZ')
  const realtime = normalizeRealtime({
    TradingTime: '2026-12-23T15:30:26',
    基础行情: { name: '贵州茅台', last: '1535.84', marketvalue: '19199.25亿', pettm: '23.368', pb: '8.026', dividendyield: '3.49' },
  })
  assert.equal(realtime.marketValue, 1919925000000)
  assert.equal(realtime.marketValueYi, 19199.25)
  assert.equal(realtime.last, 1535.84)
  const estimate = normalizeEstimate({
    windCode: '600519.SH', 当前机构评级: { 一致评级: '买入-', 评级机构家数: 48, 一致目标价: 1669.11, 当前价: 1530, '上涨空间(%)': 9.09 },
    未来三个财年的一致预测: { '2026年预测EPS': 67.09, '2028年预测EPS': 75.36, 其他字段: 'x' },
  })
  assert.equal(estimate.institutionCount, 48)
  assert.equal(estimate.consensusTargetPrice, 1669.11)
  assert.equal(estimate.forecasts['2026年预测EPS'], 67.09)
  assert.equal(estimate.forecasts['其他字段'], undefined)
  const yieldInfo = normalizeTenYearYield({
    metrics: [{ meta: { code: 'M1000037', name: '中国:银行间国债到期收益率:10年', unit: '%' }, date: ['20261221', '20261222'], value: [1.515, 1.5207] }],
  })
  assert.equal(yieldInfo.code, 'M1000037')
  assert.equal(yieldInfo.valuePct, 1.5207)
})

test('scenario DCF uses explicit assumptions, supports auto WACC and flags invalid inputs', () => {
  const base = extractDcfInputs({
    statements: {
      annual: {
        income: { records: [{ fiscal_year: 2025, currency: 'CNY', interest_expenses: 1e9, profit_total: 1e10, income_tax_expense: 2.5e9 }] },
        balance: { records: [{ fiscal_year: 2025, total_debt: 5e9, cash: 2e9 }] },
        cash: { records: [{ fiscal_year: 2025, act_cash_flow_net: 6e9, pay_fixed_assets_etc_cash: 1e9 }] },
      },
    },
  })
  assert.equal(base.ok, true)
  assert.equal(base.fcff, 5.75e9)
  assert.equal(base.netDebt, 3e9)
  assert.equal(normalizeValuationAssumptions({}), null)
  assert.throws(() => normalizeValuationAssumptions({ stage1GrowthPct: 5 }), /永续增长率/)
  const assumptions = normalizeValuationAssumptions({ waccPct: 8, stage1GrowthPct: 5, terminalGrowthPct: 2 })
  assert.equal(assumptions.stage1Years, 5)
  const manual = computeScenarioModel({ base, assumptions, marketValue: 1e11, marketPrice: 100 })
  assert.equal(manual.ok, true)
  assert.equal(manual.scenarios.length, 3)
  assert.equal(manual.sensitivity.length, 3)
  assert.equal(manual.wacc.source, 'user')
  assert.ok(manual.scenarios.find((s) => s.name === '基准').impliedPrice > 0)
  const autoAssumptions = normalizeValuationAssumptions({ erpPct: 6, stage1GrowthPct: 5, terminalGrowthPct: 2 })
  const auto = computeScenarioModel({ base, assumptions: autoAssumptions, riskFreePct: 1.5207, beta: 0.616, marketValue: 1e11, marketPrice: 100 })
  assert.equal(auto.ok, true)
  assert.equal(auto.wacc.source, 'computed')
  assert.ok(auto.wacc.waccPct > 2.2)
  const invalid = computeScenarioModel({ base, assumptions: normalizeValuationAssumptions({ waccPct: 2.2, stage1GrowthPct: 5, terminalGrowthPct: 2 }), marketValue: 1e11, marketPrice: 100 })
  assert.equal(invalid.ok, false)
  assert.match(invalid.error, /WACC 必须高于永续增长率/)
  const noMarket = computeScenarioModel({ base, assumptions })
  assert.equal(noMarket.ok, true)
  assert.equal(noMarket.wacc.source, 'user')
  assert.equal(noMarket.scenarios[0].impliedPrice, null)
  assert.ok(noMarket.warnings.some((w) => w.includes('未取得总市值')))
})

test('wind opt-out produces user-choice gaps, facts and tool option', () => {
  const wind = {
    enabled: false, requested: false, attempted: false, available: true, skipReason: 'user_disabled',
    valuation: { ok: false, error: '已按用户选择关闭 Wind MCP 补充数据' },
    realtime: { ok: false, error: '已按用户选择关闭 Wind MCP 补充数据' },
    consensus: { ok: false, error: '已按用户选择关闭 Wind MCP 补充数据' },
  }
  const details = buildGapDetails({
    snapshotOk: true,
    valuationOk: true,
    statements: {
      quarterly: { income: { ok: true, records: [] }, balance: { ok: true, records: [] }, cash: { ok: true, records: [] } },
      annual: { income: { ok: true, records: [] }, balance: { ok: true, records: [] }, cash: { ok: true, records: [] } },
    },
    indicatorSeries: [],
    news: { items: [{}], pages: 1, truncated: false },
    notices: { items: [{}], pages: 1, truncated: false },
    indicators: {},
    industry: { ok: true, name: '白酒', code: '881273.TI', stale: false, failedIndexCount: 0, peerTotal: 1, peerCount: 0, valuation: { ok: true } },
    industryError: null,
    dividendYield: { ok: true },
    wind,
    valuationScenario: null,
    attention: { ok: true, errors: [] },
  })
  const windGaps = details.filter((d) => ['valuation_history_unavailable', 'total_market_cap_unavailable', 'consensus_unavailable'].includes(d.code))
  assert.equal(windGaps.length, 3)
  for (const gap of windGaps) {
    assert.match(gap.detail, /用户选择/)
    assert.match(gap.status, /用户选择/)
    assert.match(gap.action, /使用 Wind MCP 补充数据/)
  }
  const facts = dataFacts({ wind })
  assert.equal(facts.wind.enabled, false)
  assert.equal(facts.wind.requested, false)
  assert.equal(facts.wind.attempted, false)
  assert.equal(facts.wind.skipReason, 'user_disabled')

  const fakeCtx = { tools: { getAll: () => [{ name: 'mcp__wind-tools__market_call_tool' }] } }
  assert.equal(findWindToolName(fakeCtx), 'mcp__wind-tools__market_call_tool')
  assert.equal(findWindToolName({ tools: { getAll: () => [] } }), null)

  const defs = []
  registerTools({ effect(fn) { fn() }, tools: { register(def) { defs.push(def); return () => {} } } }, { ready: Promise.resolve() })
  const start = defs.find((d) => d.name === 'stock_research_start')
  assert.equal(start.parameters.properties.useWind.type, 'boolean')
  assert.ok(start.parameters.properties.useWind.description.includes('默认 true'))
})

test('guide route exposes bundled tutorial sections for the in-plugin tutorial dialog', async () => {
  let route
  registerRoutes({ webServer: { register(r) { route = r; return () => {} } } }, { ready: Promise.resolve() })
  assert.ok(route && typeof route.handler === 'function')
  let status = 0
  let body = ''
  const req = { url: `${ROUTE_PREFIX}/api/guide`, method: 'GET' }
  const res = { writeHead(code) { status = code }, end(chunk) { body = String(chunk) } }
  await route.handler(req, res)
  assert.equal(status, 200)
  const payload = JSON.parse(body)
  assert.equal(payload.ok, true)
  const sections = payload.value.sections
  assert.deepEqual(sections.map((s) => s.key), ['quickstart', 'install', 'usage', 'data', 'lineage'])
  assert.ok(sections.find((s) => s.key === 'install').content.includes('Wind MCP'))
  assert.ok(sections.find((s) => s.key === 'install').content.includes('https://fuyao.aicubes.cn/'))
  assert.ok(sections.find((s) => s.key === 'install').content.includes('https://market.windalice.com/#/faq'))
  assert.ok(sections.find((s) => s.key === 'quickstart').content.includes('https://fuyao.aicubes.cn/'))
  assert.ok(sections.find((s) => s.key === 'quickstart').content.includes('https://market.windalice.com/#/faq'))
  assert.ok(sections.find((s) => s.key === 'usage').content.includes('使用教程'))
  assert.ok(sections.find((s) => s.key === 'lineage').content.includes('https://github.com/tauricresearch/tradingagents'))
  assert.ok(sections.find((s) => s.key === 'lineage').content.includes('不是上游官方发行版'))
  assert.ok(sections.find((s) => s.key === 'quickstart').content.includes('TauricResearch/TradingAgents'))
  assert.ok(sections.every((s) => !s.error && s.content.length > 100))
})

test('plugin bundles a thin user/model-invocable stock-research skill', () => {
  assert.equal(STOCK_RESEARCH_SKILL.name, 'stock-research')
  assert.match(STOCK_RESEARCH_SKILL.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  assert.ok(STOCK_RESEARCH_SKILL.description.includes('A股单股研究'))
  assert.equal(STOCK_RESEARCH_SKILL.source, 'runtime')
  assert.equal(STOCK_RESEARCH_SKILL.invocation.modelInvocable, true)
  assert.equal(STOCK_RESEARCH_SKILL.invocation.userInvocable, true)
  const content = STOCK_RESEARCH_SKILL.content
  for (const tool of [
    'stock_research_start', 'stock_research_status', 'stock_research_get_report',
    'stock_research_list_reports', 'stock_research_cancel',
  ]) assert.ok(content.includes(tool), `skill content should mention ${tool}`)
  assert.ok(content.includes('/stock-research'))
  assert.ok(content.includes('useWind=false'))
  assert.ok(content.includes('valuationAssumptions'))
  assert.ok(content.length < 2500, 'skill should stay thin')

  const registered = []
  const disposer = () => {}
  const result = registerStockResearchSkill({ register(skill) { registered.push(skill); return disposer } })
  assert.equal(registered.length, 1)
  assert.equal(registered[0], STOCK_RESEARCH_SKILL)
  assert.equal(result, disposer)
})
