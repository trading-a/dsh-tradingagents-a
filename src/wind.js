// Optional Wind MCP supplementary data (P1/P2).
//
// DSH exposes the Wind MCP server through the generic tool
// `mcp__wind-tools__market_call_tool`; this adapter executes that tool through
// DSH's tool registry (never reading credentials itself), then normalizes the
// Chinese-keyed payloads into small deterministic structures for the report.

import { fmtDate } from './format.js'

const DEFAULT_CALL_TOOL = 'mcp__wind-tools__market_call_tool'
let callSequence = 0

function errorText(error) {
  return String(error?.message || error || '未知错误').slice(0, 500)
}

function finite(value) {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/,/g, '').trim())
  return Number.isFinite(n) ? n : null
}

/** Parse Wind display numbers such as "19199.25亿", "3.49%" or "1535.84". */
export function parseNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null
  const text = value.trim().replace(/,/g, '')
  const m = /^(-?\d+(?:\.\d+)?)\s*(万亿|亿|万|%)?$/.exec(text)
  if (!m) return finite(text)
  const base = Number(m[1])
  if (!Number.isFinite(base)) return null
  const unit = m[2] || ''
  if (unit === '万亿') return base * 1e12
  if (unit === '亿') return base * 1e8
  if (unit === '万') return base * 1e4
  if (unit === '%') return base
  return base
}

function round(value, digits = 4) {
  return typeof value === 'number' && Number.isFinite(value) ? Number(value.toFixed(digits)) : null
}

function textFromResult(result) {
  if (!result) return ''
  if (typeof result === 'string') return result
  if (result.structuredContent && typeof result.structuredContent === 'object') return JSON.stringify(result.structuredContent)
  if (Array.isArray(result.content)) {
    const text = result.content
      .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text).join('\n')
    if (text) return text
  }
  if (result.value !== undefined && result.value !== null) {
    return typeof result.value === 'string' ? result.value : JSON.stringify(result.value)
  }
  if (result.result) {
    const text = textFromResult(result.result)
    if (text) return text
  }
  return ''
}

function parseWindText(text) {
  try { return JSON.parse(text) } catch {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try { return JSON.parse(text.slice(start, end + 1)) } catch { /* fall through */ }
    }
    throw new Error(`Wind 返回非 JSON 内容：${String(text).slice(0, 180)}`)
  }
}

export function findWindToolName(ctx, agent = undefined) {
  const names = []
  for (const scope of [agent, undefined]) {
    try {
      const all = ctx?.tools?.getAll ? ctx.tools.getAll(scope) : []
      if (Array.isArray(all)) names.push(...all.map((t) => t?.name).filter(Boolean))
    } catch { /* scope may not expose a root; fall back to the conventional name */ }
  }
  return names.find((name) => name.endsWith('wind-tools__market_call_tool')) || null
}

function windToolName(ctx, agent) {
  return findWindToolName(ctx, agent) || DEFAULT_CALL_TOOL
}

export class WindClient {
  constructor(ctx, { agent = undefined, callToolName = undefined } = {}) {
    this.ctx = ctx
    this.agent = agent
    this.callToolName = callToolName
    this.lastErrors = []
    this._queue = Promise.resolve()
    this._lastCallAt = 0
    this._minIntervalMs = 900
  }

  get available() {
    return typeof this.ctx?.tools?.execute === 'function'
  }

  async invoke(dataTool, args, { signal } = {}) {
    const run = async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const wait = Math.max(0, this._minIntervalMs - (Date.now() - this._lastCallAt))
        if (wait > 0) await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, wait)
          const onAbort = () => { clearTimeout(timer); reject(Object.assign(new Error('任务已取消'), { name: 'AbortError' })) }
          if (signal?.aborted) onAbort()
          else signal?.addEventListener('abort', onAbort, { once: true })
        })
        this._lastCallAt = Date.now()
        try {
          return await this._invokeOnce(dataTool, args, { signal })
        } catch (error) {
          if (/QPS|每秒请求|频率|限流|rate.?limit|too many requests|429/i.test(String(error?.message || error)) && attempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, 1600 * (attempt + 1)))
            continue
          }
          throw error
        }
      }
      throw new Error(`Wind MCP ${dataTool} 调用失败`)
    }
    const next = this._queue.then(run, run)
    this._queue = next.catch(() => {})
    return next
  }

  async _invokeOnce(dataTool, args, { signal } = {}) {
    if (!this.available) throw new Error('当前 DSH 环境未提供工具调用服务，无法访问 Wind MCP')
    const toolName = this.callToolName || windToolName(this.ctx, this.agent)
    const call = {
      type: 'tool-call',
      id: `wind_${Date.now()}_${++callSequence}`,
      name: toolName,
      arguments: JSON.stringify({ toolName: dataTool, arguments: JSON.stringify(args || {}) }),
    }
    const batch = await this.ctx.tools.execute({
      calls: [call],
      signal: signal || new AbortController().signal,
      ...(this.agent ? { agent: this.agent } : {}),
    })
    const result = batch?.results?.[0]
    const text = textFromResult(result)
    if (!result) throw new Error(`Wind MCP ${dataTool} 未返回结果`)
    if (result.isError) throw new Error(`Wind MCP ${dataTool} 调用失败：${(text || '未知错误').slice(0, 300)}`)
    if (!text) throw new Error(`Wind MCP ${dataTool} 返回空内容`)
    const parsed = parseWindText(text)
    if (parsed && typeof parsed === 'object' && parsed.error) throw new Error(`Wind MCP ${dataTool}：${String(parsed.error).slice(0, 300)}`)
    return parsed
  }

  async companyValuation(windCode, opts = {}) {
    return this.invoke('stock_get_company_valuation', { windCode }, opts)
  }

  async realtimeAnalysis(windCode, opts = {}) {
    return this.invoke('stock_get_realtime_analysis', { windCode }, opts)
  }

  async earningsEstimate(windCode, opts = {}) {
    return this.invoke('stock_get_company_earnings_estimate', { windCode }, opts)
  }

  async tenYearYield(opts = {}) {
    // S0059749/M1000166 are restricted on the currently connected Wind account;
    // M1000037 (银行间国债到期收益率:10年) is available and is the configured proxy.
    return this.invoke('economic_get_indicator_series', { metricCodes: ['M1000037'], numOfObservation: 3 }, opts)
  }

  async indexTrend(windCode, startDate, endDate, opts = {}) {
    return this.invoke('securities_get_trend', { windCode, startDate, endDate }, opts)
  }
}

function normalizeTrendRow(row) {
  if (!row || typeof row !== 'object') return null
  return {
    current: finite(row['当前值']),
    percentile3y: finite(row['所处3年分位点(%)']),
    percentile5y: finite(row['所处5年分位点(%)']),
    median3y: finite(row['所处3年中位数']),
    median5y: finite(row['所处5年中位数']),
    p20_3y: finite(row['3年20%分位值']),
    p80_3y: finite(row['3年80%分位值']),
    p20_5y: finite(row['5年20%分位值']),
    p80_5y: finite(row['5年80%分位值']),
  }
}

export function normalizeValuation(payload) {
  if (!payload || typeof payload !== 'object') return null
  const currentRaw = payload['自身当前估值'] || {}
  const trendRaw = payload['自身估值趋势分析'] || {}
  const current = {
    pe: finite(currentRaw['PE']),
    pb: finite(currentRaw['PB']),
    ps: finite(currentRaw['PS']),
    pcf: finite(currentRaw['PCF']),
    ev: finite(currentRaw['企业倍数']),
    dividendYieldPct: finite(currentRaw['股息率']),
  }
  const trends = {}
  for (const [label, key] of [['PE', 'pe'], ['PB', 'pb'], ['PS', 'ps'], ['PCF', 'pcf'], ['企业倍数', 'ev'], ['股息率', 'dividendYield']]) {
    const row = normalizeTrendRow(trendRaw[label])
    if (row) trends[key] = row
  }
  const comparable = payload['可比公司'] || {}
  const relative = payload['可比公司相对估值分析'] || {}
  return {
    ok: true,
    windCode: payload.windCode || null,
    note: payload['注释'] || '',
    current,
    trends,
    comparableList: Array.isArray(comparable['可比公司列表']) ? comparable['可比公司列表'] : [],
    comparableRelative: relative && typeof relative === 'object' ? relative : {},
  }
}

export function normalizeRealtime(payload) {
  if (!payload || typeof payload !== 'object') return null
  const base = payload['基础行情'] || {}
  const marketValue = parseNumber(base.marketvalue)
  const last = parseNumber(base.last)
  const dividendYieldPct = parseNumber(base.dividendyield)
  return {
    ok: true,
    windCode: base.windcode || payload.windCode || null,
    name: base.name || payload.name || null,
    tradingTime: payload.TradingTime || null,
    last,
    marketValue,
    marketValueYi: marketValue !== null ? round(marketValue / 1e8, 2) : null,
    peTtm: parseNumber(base.pettm),
    pb: parseNumber(base.pb),
    dividendYieldPct,
    turnoverRatePct: parseNumber(base.turnover),
    volumeRatio: parseNumber(base.volumeratio),
    amount: base.amount || null,
    priceChgPct: parseNumber(base.price_chg_pct),
  }
}

function compactForecast(forecast) {
  if (!forecast || typeof forecast !== 'object') return {}
  const out = {}
  for (const [key, value] of Object.entries(forecast)) {
    if (/^20\d{2}/.test(key)) out[key] = value
  }
  return out
}

export function normalizeEstimate(payload) {
  if (!payload || typeof payload !== 'object') return null
  const rating = payload['当前机构评级'] || {}
  const details = Array.isArray(payload['最新评级及预测明细']) ? payload['最新评级及预测明细'] : []
  return {
    ok: true,
    windCode: payload.windCode || null,
    rating: rating['一致评级'] || null,
    institutionCount: finite(rating['评级机构家数']),
    consensusTargetPrice: finite(rating['一致目标价']),
    currentPrice: finite(rating['当前价']),
    upsidePct: finite(rating['上涨空间(%)']),
    forecasts: compactForecast(payload['未来三个财年的一致预测']),
    ratingDetails: details.slice(0, 8).map((row) => ({
      institution: row['研究机构'] || null,
      analyst: row['研究员'] || null,
      rating: row['评级'] || null,
      targetPrice: finite(row['目标价']),
      date: row['日期'] || null,
    })).filter((row) => row.institution || row.rating),
  }
}

export function normalizeTenYearYield(payload) {
  if (!payload || typeof payload !== 'object') return null
  const metrics = Array.isArray(payload.metrics) ? payload.metrics : []
  const chosen = metrics.find((m) => m?.meta?.code === 'M1000037')
    || metrics.find((m) => m?.meta?.unit === '%' && Array.isArray(m?.value) && m.value.length > 0)
  if (!chosen) return null
  const values = Array.isArray(chosen.value) ? chosen.value : []
  const dates = Array.isArray(chosen.date) ? chosen.date : []
  let idx = -1
  for (let i = values.length - 1; i >= 0; i--) {
    if (finite(values[i]) !== null) { idx = i; break }
  }
  if (idx < 0) return null
  return {
    ok: true, code: chosen.meta?.code || null, name: chosen.meta?.name || '10年期国债到期收益率',
    unit: chosen.meta?.unit || '%', source: chosen.meta?.source || 'Wind', date: dates[idx] || null,
    valuePct: finite(values[idx]),
  }
}

/**
 * Estimate a one-year daily-return beta from Hithink forward-adjusted stock
 * bars and Wind CSI 300 closing prices (aligned by trading date).
 */
export function computeBeta(stockBars, indexTrend, { minObservations = 60 } = {}) {
  const dates = Array.isArray(indexTrend?.dates) ? indexTrend.dates : []
  const closes = indexTrend?.series?.['收盘价(元)'] || []
  const indexByDate = new Map()
  for (let i = 0; i < dates.length; i++) {
    const n = finite(closes[i])
    if (n !== null && n > 0) indexByDate.set(`${String(dates[i]).slice(0, 4)}-${String(dates[i]).slice(4, 6)}-${String(dates[i]).slice(6, 8)}`, n)
  }
  const stockByDate = new Map()
  for (const bar of stockBars || []) {
    const ms = finite(bar?.date_ms)
    const n = finite(bar?.close_price ?? bar?.close)
    if (ms !== null && n !== null && n > 0) stockByDate.set(fmtDate(ms), n)
  }
  const points = []
  for (const date of [...stockByDate.keys()].sort()) {
    if (indexByDate.has(date) && stockByDate.has(date)) points.push({ date, stock: stockByDate.get(date), index: indexByDate.get(date) })
  }
  if (points.length < minObservations + 1) return { ok: false, error: `重叠交易日不足（${points.length} 日），无法稳健估计 Beta` }
  const stockReturns = []
  const indexReturns = []
  for (let i = 1; i < points.length; i++) {
    stockReturns.push(Math.log(points[i].stock / points[i - 1].stock))
    indexReturns.push(Math.log(points[i].index / points[i - 1].index))
  }
  const mean = (arr) => arr.reduce((s, v) => s + v, 0) / arr.length
  const ms = mean(stockReturns)
  const mi = mean(indexReturns)
  let cov = 0
  let variance = 0
  for (let i = 0; i < stockReturns.length; i++) {
    cov += (stockReturns[i] - ms) * (indexReturns[i] - mi)
    variance += (indexReturns[i] - mi) ** 2
  }
  if (variance <= 0) return { ok: false, error: '指数收益率方差为 0，无法估计 Beta' }
  return {
    ok: true, beta: round(cov / variance, 4), observations: stockReturns.length,
    fromDate: points[0].date, toDate: points[points.length - 1].date,
    method: '个股与沪深300日对数收益率协方差 / 沪深300方差（过去约一年）',
  }
}

export { errorText as windErrorText }
