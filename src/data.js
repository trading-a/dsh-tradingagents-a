// Current-time data collection and freezing.  One run uses one data pack:
// snapshot + 365 calendar days of forward-adjusted bars + latest disclosed
// statements + their ratio indicators + roughly seven days of news/notices.

import { DEPTHS, normalizeAnalysts } from './common.js'
import { HithinkClient, cliVersion } from './hithink.js'
import { computeIndicators } from './indicators.js'
import { fmtDate, fmtDateTime, indicatorGroupsToObject } from './format.js'
import { getIndustryUniverse, selectIndustry, summarizePeerValuations } from './industry.js'
import {
  computeBeta, normalizeEstimate, normalizeRealtime, normalizeTenYearYield, normalizeValuation,
} from './wind.js'
import { computeScenarioModel, extractDcfInputs, normalizeValuationAssumptions } from './valuation.js'

const DAY_MS = 24 * 60 * 60 * 1000
const NEWS_WINDOW_DAYS = 7
const MAX_NEWS_PAGES = 3
const MAX_NOTICE_PAGES = 3
const MAX_NOTICE_DETAILS = 4

function errorText(error) {
  if (!error) return '未知错误'
  return String(error.message || error.code || error).slice(0, 500)
}

async function settle(promise) {
  try {
    return { ok: true, value: await promise }
  } catch (error) {
    return { ok: false, error: errorText(error), code: error?.code || 'ERROR' }
  }
}

async function settleWithRetry(factory, signal, attempts = 2, delayMs = 350) {
  let last
  for (let attempt = 0; attempt < attempts; attempt++) {
    last = await settle(factory())
    if (last.ok || signal?.aborted) return last
    if (attempt < attempts - 1) await new Promise((resolve) => setTimeout(resolve, delayMs))
  }
  return last
}

function reportCodeFromRecord(record) {
  const year = Number(record?.fiscal_year)
  if (!Number.isInteger(year) || year < 1990 || year > 2100) return null
  const raw = String(record?.fiscal_period || '').toUpperCase()
  const quarter = raw === 'FY' ? 4 : raw === 'Q1' ? 1 : raw === 'Q2' ? 2 : raw === 'Q3' ? 3 : raw === 'Q4' ? 4 : null
  if (quarter === null) return null
  return `${year}-${quarter}`
}

function parseReportCode(code) {
  const m = /^(\d{4})-([1-4])$/.exec(code)
  return m ? Number(m[1]) * 10 + Number(m[2]) : 0
}

const GAP_CATEGORY = {
  provider_contract: '同花顺数据未提供',
  provider_failure: '本次取数失败',
  requires_assumption: '需要显式假设',
  scope_limit: '产品范围限制',
  methodology: '口径提示',
}

function gapDetail({ code, category, title, detail, affectedModules, impact, status, action }) {
  return {
    code,
    category,
    categoryLabel: GAP_CATEGORY[category] || category,
    title,
    detail,
    affectedModules: affectedModules || [],
    impact: impact || 'medium',
    status: status || '未补齐',
    action: action || '',
  }
}

function buildDividendYield(actionsR, currentPrice, priceSource, capturedAt) {
  const windowStartMs = capturedAt - 365 * DAY_MS
  if (!actionsR.ok) {
    return {
      ok: false, windowStartMs, windowEndMs: capturedAt,
      currentPrice: Number.isFinite(currentPrice) && currentPrice > 0 ? currentPrice : null,
      priceSource: priceSource || null,
      error: actionsR.error || '同花顺公司行动接口未返回数据',
    }
  }
  const events = (actionsR.value.items || [])
    .filter((event) => {
      const ex = Number(event?.ex_date_ms)
      return Number.isFinite(ex) && ex >= windowStartMs && ex <= capturedAt
    })
    .map((event) => ({
      ex_date_ms: Number(event.ex_date_ms),
      ex_date: fmtDate(Number(event.ex_date_ms)),
      dividend_per_share: Number.isFinite(Number(event.dividend_per_share)) ? Number(event.dividend_per_share) : 0,
      per_share_bonus: Number.isFinite(Number(event.per_share_bonus)) ? Number(event.per_share_bonus) : 0,
    }))
    .sort((a, b) => a.ex_date_ms - b.ex_date_ms)
  const cashPerShare = events.reduce((sum, event) => sum + (event.dividend_per_share > 0 ? event.dividend_per_share : 0), 0)
  const price = Number.isFinite(currentPrice) && currentPrice > 0 ? currentPrice : null
  const trailing12mPct = price ? (cashPerShare / price) * 100 : null
  return {
    ok: true,
    windowStartMs,
    windowEndMs: capturedAt,
    eventCount: events.length,
    events,
    cashPerShare: Math.round(cashPerShare * 1_000_000) / 1_000_000,
    currentPrice: price,
    priceSource: priceSource || null,
    trailing12mPct: trailing12mPct === null ? null : Math.round(trailing12mPct * 1000) / 1000,
    note: '税前、按除权日事件汇总、用当前价近似；不是公司承诺股息率，也不等同于严格 TTM 会计口径。',
  }
}

async function fetchAttention(client, stock, bars, capturedAt, signal) {
  const errors = []
  const startDate = fmtDate(capturedAt - 30 * DAY_MS)
  const endDate = fmtDate(capturedAt)
  const [hotR, trendR] = await Promise.all([
    settleWithRetry(() => client.hotStock({ limit: 100, period: 'day' }, { signal }), signal),
    settleWithRetry(() => client.hotStockTrend(stock.thscode, startDate, endDate, { signal }), signal),
  ])
  let hotStock
  if (hotR.ok) {
    const item = (hotR.value.items || []).find((x) => x && x.thscode === stock.thscode)
    hotStock = {
      ok: true, timestamp: hotR.value.timestamp ?? null, listSize: (hotR.value.items || []).length,
      inTop100: Boolean(item), rank: item?.rank ?? null, heat: item?.heat ?? null,
      rankChange: item?.rank_change ?? null, rankTrend: item?.rank_trend ?? null,
    }
  } else {
    hotStock = { ok: false, error: hotR.error, inTop100: false }
    errors.push(`热股榜：${hotR.error}`)
  }
  let hotTrend
  if (trendR.ok) {
    const rows = (trendR.value.items || [])
      .filter((x) => x && typeof x.date === 'string' && Number.isFinite(Number(x.rank)))
      .map((x) => ({ date: x.date, rank: Number(x.rank) }))
      .sort((a, b) => a.date.localeCompare(b.date))
    if (rows.length > 0) {
      const ranks = rows.map((x) => x.rank)
      hotTrend = {
        ok: true, startDate: startDate, endDate: endDate, count: rows.length,
        latestDate: rows[rows.length - 1].date, latestRank: ranks[ranks.length - 1],
        firstRank: ranks[0], bestRank: Math.min(...ranks), worstRank: Math.max(...ranks),
        averageRank: Math.round((ranks.reduce((s, n) => s + n, 0) / ranks.length) * 10) / 10,
        series: rows,
      }
    } else {
      hotTrend = { ok: false, error: '近 30 天没有热榜排名数据', startDate: startDate, endDate: endDate, count: 0 }
    }
  } else {
    hotTrend = { ok: false, error: trendR.error, startDate: startDate, endDate: endDate, count: 0 }
    errors.push(`热榜趋势：${trendR.error}`)
  }
  const dates = [...new Set((bars || []).map((b) => fmtDate(b.date_ms)))].sort().slice(-3)
  const matches = []
  const checkedDates = []
  const dragonErrors = []
  for (const date of dates) {
    const r = await settleWithRetry(() => client.dragonTiger(date, { signal }), signal)
    if (!r.ok) { dragonErrors.push({ date, error: r.error }); continue }
    checkedDates.push(date)
    for (const item of r.value.data?.stock_items || []) {
      if (item?.thscode !== stock.thscode) continue
      matches.push({
        date, rangeDays: item.range_days ?? null, netValue: item.net_value ?? null, netRate: item.net_rate ?? null,
        change: item.change ?? null, limitReason: item.limit_reason ?? null, hotRank: item.hot_rank ?? null,
        orgNetValue: item.org_net_value ?? null, hotMoneyNetValue: item.hot_money_net_value ?? null,
      })
    }
  }
  const dragonTiger = {
    ok: checkedDates.length > 0 || dates.length === 0, checkedDates, matchedCount: matches.length, matches,
    ...(dragonErrors.length ? { errors: dragonErrors } : {}),
  }
  return {
    ok: true, source: '同花顺热榜与龙虎榜（市场关注度代理，非社交情绪）', capturedAt,
    window: { startDate, endDate },
    hotStock, hotTrend, dragonTiger,
    errors,
  }
}

async function fetchNews(client, thscode, capturedAt, signal) {
  const windowStartMs = capturedAt - NEWS_WINDOW_DAYS * DAY_MS
  const seen = new Set()
  const items = []
  let offset = 'first'
  let pages = 0
  let hasMore = false
  let excludedUnknownTime = 0
  let excludedAfterCutoff = 0
  let excludedBeforeWindow = 0
  let oldestSeen = Number.POSITIVE_INFINITY
  const errors = []
  try {
    while (pages < MAX_NEWS_PAGES) {
      const res = await client.newsTimelinePage(thscode, offset, { signal })
      pages += 1
      const data = res.data || {}
      const list = Array.isArray(data.items) ? data.items : []
      for (const item of list) {
        if (!item) continue
        const t = Number(item.publish_time_ms)
        if (!Number.isFinite(t) || t <= 0) {
          excludedUnknownTime += 1
          continue
        }
        oldestSeen = Math.min(oldestSeen, t)
        if (t > capturedAt) {
          excludedAfterCutoff += 1
          continue
        }
        if (t < windowStartMs) {
          excludedBeforeWindow += 1
          continue
        }
        const id = String(item.id ?? `${item.source ?? ''}:${t}:${item.title ?? ''}`)
        if (seen.has(id)) continue
        seen.add(id)
        items.push(item)
      }
      hasMore = data.has_more === true
      offset = data.offset
      if (!hasMore || !offset) break
      if (oldestSeen < windowStartMs) break
      if (list.length === 0) break
    }
  } catch (error) {
    errors.push(errorText(error))
  }
  items.sort((a, b) => Number(b.publish_time_ms) - Number(a.publish_time_ms))
  const coveredTimes = items.map((x) => Number(x.publish_time_ms)).filter(Number.isFinite)
  const truncated = hasMore && pages >= MAX_NEWS_PAGES && !(oldestSeen < windowStartMs)
  return {
    windowStartMs,
    windowEndMs: capturedAt,
    coverageFrom: coveredTimes.length ? Math.min(...coveredTimes) : null,
    coverageTo: coveredTimes.length ? Math.max(...coveredTimes) : null,
    items,
    pages,
    hasMore,
    truncated,
    excludedUnknownTime,
    excludedAfterCutoff,
    excludedBeforeWindow,
    error: errors.length ? errors.join('；') : undefined,
  }
}

function noticeSummaryText(detail) {
  const summary = detail?.summary
  if (!summary || summary.notice_type === 'NO_INTERPRETATION' || summary.notice_type === 'NONE') return ''
  if (typeof summary === 'string') return summary
  const items = Array.isArray(summary.items) ? summary.items : []
  const parts = []
  for (const item of items.slice(0, 8)) {
    if (!item) continue
    const title = typeof item.title === 'string' ? item.title.trim() : ''
    const content = typeof item.content === 'string' ? item.content.trim() : ''
    if (title || content) parts.push(`${title}${title && content ? '：' : ''}${content}`)
  }
  return parts.join('\n')
}

async function fetchNotices(client, thscode, capturedAt, signal) {
  const windowStartMs = capturedAt - NEWS_WINDOW_DAYS * DAY_MS
  const cutoffDate = fmtDate(capturedAt)
  const windowStartDate = fmtDate(windowStartMs)
  const seen = new Set()
  const items = []
  let ctime = '0'
  let pages = 0
  let truncated = false
  let hasMore = false
  let oldestDate = null
  const errors = []
  try {
    while (pages < MAX_NOTICE_PAGES) {
      const res = await client.noticePage(thscode, ctime, { signal })
      pages += 1
      const data = res.data || {}
      const list = Array.isArray(data.items) ? data.items : []
      let added = 0
      for (const item of list) {
        if (!item) continue
        const date = typeof item.date === 'string' ? item.date : null
        if (!date) continue
        if (oldestDate === null || date < oldestDate) oldestDate = date
        if (date > cutoffDate || date < windowStartDate) continue
        const seq = String(item.seq ?? item.guid ?? `${date}:${item.title ?? ''}`)
        if (seen.has(seq)) continue
        seen.add(seq)
        items.push({
          seq: item.seq,
          guid: item.guid ?? null,
          title: item.title ?? '',
          date,
          pc_url: item.pc_url ?? '',
          note_type: item.note_type ?? null,
        })
        added += 1
      }
      const next = typeof data.next_ctime === 'string' ? data.next_ctime : null
      hasMore = list.length > 0 && Boolean(next)
      if (list.length === 0 || !next || added === 0 && oldestDate !== null && oldestDate < windowStartDate) break
      if (oldestDate !== null && oldestDate < windowStartDate) break
      ctime = next
    }
  } catch (error) {
    errors.push(errorText(error))
  }
  items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
  truncated = hasMore && pages >= MAX_NOTICE_PAGES && !(oldestDate !== null && oldestDate < windowStartDate)

  // Details are optional: the list already yields titles/links.  Only the
  // newest few are interpreted so we keep the number of CLI calls bounded.
  const details = {}
  const detailTargets = items.slice(0, MAX_NOTICE_DETAILS).filter((item) => item.seq)
  const detailResults = await Promise.allSettled(
    detailTargets.map((item) => client.noticeDetail(item.seq, { signal })),
  )
  for (let i = 0; i < detailTargets.length; i++) {
    const result = detailResults[i]
    if (result.status !== 'fulfilled') continue
    const text = noticeSummaryText(result.value)
    if (text) details[detailTargets[i].seq] = { summaryText: text }
  }
  return {
    windowStartDate,
    windowEndDate: cutoffDate,
    items,
    details,
    pages,
    truncated,
    error: errors.length ? errors.join('；') : undefined,
  }
}

export function buildGapDetails({
  snapshotOk, valuationOk, statements, indicatorSeries, news, notices, indicators,
  industry, industryError, dividendYield, wind, valuationScenario, attention,
}) {
  const details = []

  details.push(gapDetail({
    code: 'social_sentiment_unavailable',
    category: 'provider_contract',
    title: '社交平台情绪数据',
    detail: '社交平台真实讨论、KOL 观点、散户—机构情绪分歧：同花顺与当前 Wind MCP 均未提供该数据；情绪分析师仅基于媒体与公告倾向分析，并可参考同花顺热榜/龙虎榜市场关注度代理，不编造社交讨论或 1–10 分评分。',
    affectedModules: ['sentiment_report', 'news_report'],
    impact: 'medium',
    status: '需授权数据源，当前不可补齐',
    action: '可接入经授权的社交媒体/投资者互动数据源；当前继续以媒体/公告倾向作为可验证部分，并明确标注差异。',
  }))

  if (!industry?.ok) {
    details.push(gapDetail({
      code: 'industry_peers_unavailable',
      category: 'provider_failure',
      title: '行业归属与同业公司',
      detail: industryError || '本次未取得同花顺行业指数成分，或无法确定该股票的行业归属。',
      affectedModules: ['fundamentals_report'],
      impact: 'medium',
      status: '可重试或检查连接',
      action: '检查同花顺行业指数目录（index catalog --tag industry）与成分接口后重试；当前基本面报告不得编造行业、同业或可比估值。',
    }))
  } else {
    if (industry.stale) {
      details.push(gapDetail({
        code: 'industry_cache_stale',
        category: 'provider_failure',
        title: '行业分类缓存',
        detail: '行业指数缓存已超过刷新周期，本次刷新失败，暂用上一次成功缓存；行业归属可能不是最新。',
        affectedModules: ['fundamentals_report'],
        impact: 'low',
        status: '使用旧缓存',
        action: '检查网络或同花顺接口后重试，刷新行业指数成分缓存。',
      }))
    }
    if (industry.failedIndexCount > 0) {
      details.push(gapDetail({
        code: 'industry_mapping_partial',
        category: 'provider_failure',
        title: '行业指数成分覆盖不完整',
        detail: `部分同花顺行业指数成分获取失败（${industry.failedIndexCount} 个），已识别的主要行业可能遗漏其他行业归属或备选行业。`,
        affectedModules: ['fundamentals_report'],
        impact: 'low',
        status: '可重试',
        action: '下一轮刷新行业指数缓存后重试。',
      }))
    }
    if (industry.peerTotal === 0) {
      details.push(gapDetail({
        code: 'peer_list_empty',
        category: 'provider_failure',
        title: '同业公司样本',
        detail: `行业「${industry.name}」成员中除本公司外没有可用于比较的 A 股样本。`,
        affectedModules: ['fundamentals_report'],
        impact: 'medium',
        status: '行业样本为空',
        action: '检查行业指数成分或换用更上层行业分类；当前不生成可比估值结论。',
      }))
    } else if (industry.valuation && !industry.valuation.ok) {
      details.push(gapDetail({
        code: 'peer_valuation_unavailable',
        category: 'provider_failure',
        title: '同业可比估值',
        detail: `已识别行业「${industry.name}」（${industry.code}），但同业估值快照失败：${industry.valuation.error || '未返回有效数据'}。`,
        affectedModules: ['fundamentals_report'],
        impact: 'medium',
        status: '可重试',
        action: '重试同花顺 valuation snapshot 批量接口；当前不能给出同业中位数或分位。',
      }))
    }
  }

  if (!wind?.valuation?.ok) {
    const off = wind?.enabled === false
    const why = wind?.valuation?.error || (wind?.attempted ? 'Wind MCP 未返回有效的估值趋势数据' : '当前 DSH 环境未配置或无法调用 Wind MCP')
    details.push(gapDetail({
      code: 'valuation_history_unavailable',
      category: 'provider_failure',
      title: '估值历史分位、历史 PE/PB 区间',
      detail: off
        ? '本次未启用 Wind MCP（用户选择），未获取 Wind 估值历史数据。同花顺当前估值快照不含历史估值序列或分位，不用它推导历史结论。'
        : `Wind 估值历史数据未取得：${why}。同花顺当前估值快照不含历史估值序列或分位，不用它推导历史结论。`,
      affectedModules: ['fundamentals_report'],
      impact: 'low',
      status: off ? '未启用 Wind MCP（用户选择）' : '配置 Wind MCP 后可补齐',
      action: off
        ? '如需补齐，请在新建分析中勾选「使用 Wind MCP 补充数据」后重新运行；Wind 历史分位仅作为当前估值参照，不是历史日期分析或回测。'
        : '在 DSH 启用并授权 wind-tools MCP 后重试；Wind 历史分位仅作为当前估值参照，不是历史日期分析或回测。',
    }))
  }

  if (!wind?.realtime?.ok || !(Number(wind.realtime.marketValue) > 0)) {
    const off = wind?.enabled === false
    const why = wind?.realtime?.error || (wind?.attempted ? 'Wind 实时接口未返回有效总市值' : '当前 DSH 环境未配置或无法调用 Wind MCP')
    details.push(gapDetail({
      code: 'total_market_cap_unavailable',
      category: 'provider_failure',
      title: '总市值',
      detail: off
        ? '本次未启用 Wind MCP（用户选择），未获取 Wind 总市值。同花顺快照、报表与标的目录中没有总股本/流通股本字段，不用不可靠方式反算。'
        : `Wind 总市值数据未取得：${why}。同花顺快照、报表与标的目录中没有总股本/流通股本字段，不用不可靠方式反算。`,
      affectedModules: ['fundamentals_report'],
      impact: 'low',
      status: off ? '未启用 Wind MCP（用户选择）' : '配置 Wind MCP 后可补齐',
      action: off
        ? '如需补齐，请在新建分析中勾选「使用 Wind MCP 补充数据」后重新运行；当前不显示总市值。'
        : '启用 wind-tools MCP 并使用 stock_get_realtime_analysis 的 marketvalue 字段；当前不显示总市值。',
    }))
  }

  if (!wind?.consensus?.ok) {
    const off = wind?.enabled === false
    const why = wind?.consensus?.error || (wind?.attempted ? 'Wind 盈利预测接口未返回有效一致预期' : '当前 DSH 环境未配置或无法调用 Wind MCP')
    details.push(gapDetail({
      code: 'consensus_unavailable',
      category: 'provider_failure',
      title: '市场一致预期与目标价预测',
      detail: off
        ? '本次未启用 Wind MCP（用户选择），未获取 Wind 机构一致预期。目标价只能基于报告内真实数据与显式情景假设。'
        : `Wind 机构一致预期未取得：${why}。目标价只能基于报告内真实数据与显式情景假设。`,
      affectedModules: ['fundamentals_report', 'research_team_decision'],
      impact: 'medium',
      status: off ? '未启用 Wind MCP（用户选择）' : '配置 Wind MCP 后可补齐',
      action: off
        ? '如需补齐，请在新建分析中勾选「使用 Wind MCP 补充数据」后重新运行；一致预期作为第三方参考展示，不冒充本报告目标价。'
        : '启用 wind-tools MCP 并使用 stock_get_company_earnings_estimate；一致预期作为第三方参考展示，不冒充本报告目标价。',
    }))
  }

  if (!valuationScenario) {
    details.push(gapDetail({
      code: 'dcf_assumptions',
      category: 'requires_assumption',
      title: 'DCF / WACC 假设参数',
      detail: '本次未填写情景估值假设，因此不输出 DCF 内在价值或目标价；同花顺与 Wind 数据本身不提供预测期、WACC、永续增长率等估值假设。',
      affectedModules: ['fundamentals_report'],
      impact: 'medium',
      status: '可由用户假设补齐',
      action: '在页面「情景估值（可选）」或 stock_research_start 的 valuationAssumptions 中显式填写假设；不填时继续不输出伪精确目标价。',
    }))
  } else if (!valuationScenario.ok) {
    details.push(gapDetail({
      code: 'valuation_scenario_failed',
      category: 'provider_failure',
      title: '情景估值未生成',
      detail: `已填写估值假设，但情景估值未生成：${String(valuationScenario.error || '输入或数据不足').replace(/[。.]+$/, '')}。`,
      affectedModules: ['fundamentals_report'],
      impact: 'medium',
      status: '可修正假设或重试',
      action: '检查假设（WACC 必须高于永续增长率至少 0.2 个百分点，基期 FCFF 需为正）以及 Wind 无风险利率、总市值和 Beta 数据。',
    }))
  }

  if (attention?.errors?.length) {
    details.push(gapDetail({
      code: 'attention_proxy_partial',
      category: 'provider_failure',
      title: '市场关注度代理部分未取得',
      detail: `同花顺热榜/龙虎榜代理指标获取有失败项：${attention.errors.join('；').slice(0, 300)}。这些指标本来只是关注度代理，不等同于社交情绪。`,
      affectedModules: ['sentiment_report', 'news_report'],
      impact: 'low',
      status: '可重试',
      action: '检查同花顺 special hot-stock / hot-stock-trend / dragon-tiger 接口后重试；当前仍保留已有代理数据。',
    }))
  }

  if (!dividendYield?.ok) {
    details.push(gapDetail({
      code: 'dividend_yield_unavailable',
      category: 'provider_failure',
      title: '近 12 个月现金股息率',
      detail: `同花顺公司行动接口未能计算近似股息率：${dividendYield?.error || '未返回有效数据'}。`,
      affectedModules: ['fundamentals_report'],
      impact: 'low',
      status: '可重试或检查连接',
      action: '重试同花顺 market corporate-actions 接口；当前不显示股息率。',
    }))
  }

  if (!snapshotOk) {
    details.push(gapDetail({
      code: 'market_snapshot_unavailable', category: 'provider_failure', title: '实时行情快照',
      detail: '实时行情快照未取得或为空；最新价以日线收盘及快照时间分别标注。',
      affectedModules: ['market_report', 'fundamentals_report'], impact: 'low', status: '可重试',
      action: '重试同花顺 market snapshot；当前以日线最新收盘及时间标注。',
    }))
  }
  if (!valuationOk) {
    details.push(gapDetail({
      code: 'valuation_snapshot_unavailable', category: 'provider_failure', title: '估值快照',
      detail: '估值快照未取得或为空；估值相关章节只能标记为数据不足。',
      affectedModules: ['fundamentals_report'], impact: 'medium', status: '可重试',
      action: '重试同花顺 valuation snapshot；当前不输出估值结论。',
    }))
  }
  for (const periodKey of ['quarterly', 'annual']) {
    const group = statements?.[periodKey] || {}
    for (const kind of ['income', 'balance', 'cash']) {
      const entry = group[kind]
      const label = `${periodKey === 'quarterly' ? '季度' : '年度'}${kind === 'income' ? '利润表' : kind === 'balance' ? '资产负债表' : '现金流量表'}`
      if (!entry?.ok) {
        details.push(gapDetail({
          code: 'financial_statement_missing', category: 'provider_failure', title: label,
          detail: entry?.error || '未取得数据',
          affectedModules: ['fundamentals_report'], impact: 'medium', status: '可重试',
          action: '检查同花顺财务报表接口或重试。',
        }))
      } else if (!entry.records?.length) {
        details.push(gapDetail({
          code: 'financial_statement_empty', category: 'provider_failure', title: label,
          detail: '接口未返回记录', affectedModules: ['fundamentals_report'], impact: 'medium',
          status: '可重试', action: '检查该报告期是否有已披露数据或稍后重试。',
        }))
      }
    }
  }
  const failedIndicators = (indicatorSeries || []).filter((x) => !x.indicators)
  if (failedIndicators.length) {
    details.push(gapDetail({
      code: 'financial_indicator_missing', category: 'provider_failure', title: '部分财务指标',
      detail: `财务指标缺失报告期：${failedIndicators.map((x) => x.report).join('、')}`,
      affectedModules: ['fundamentals_report'], impact: 'low', status: '可重试',
      action: '重试对应报告期的同花顺 financials indicators 接口。',
    }))
  }
  if (news.error) {
    details.push(gapDetail({
      code: 'news_fetch_failed', category: 'provider_failure', title: '个股新闻',
      detail: news.error, affectedModules: ['news_report', 'sentiment_report'], impact: 'medium',
      status: '可重试', action: '检查同花顺新闻接口或重试；当前新闻/情绪章节不得编造新闻。',
    }))
  }
  if (news.truncated) {
    details.push(gapDetail({
      code: 'news_window_truncated', category: 'provider_failure', title: '个股新闻窗口覆盖',
      detail: `达到最大分页页数（${news.pages} 页），覆盖窗口可能不完整。`,
      affectedModules: ['news_report', 'sentiment_report'], impact: 'low', status: '可重试',
      action: '保留当前实际覆盖窗口并显示在报告中；必要时增加分页上限或重试。',
    }))
  }
  if (!news.items?.length && !news.error) {
    details.push(gapDetail({
      code: 'news_empty', category: 'provider_failure', title: '个股新闻',
      detail: '最近约 7 天未取得可用个股新闻。', affectedModules: ['news_report', 'sentiment_report'],
      impact: 'low', status: '可能无新闻', action: '检查覆盖窗口或是否为低关注度个股；报告中已标注无新闻。',
    }))
  }
  if (notices.error) {
    details.push(gapDetail({
      code: 'notices_fetch_failed', category: 'provider_failure', title: '公告列表',
      detail: notices.error, affectedModules: ['news_report', 'sentiment_report'], impact: 'low',
      status: '可重试', action: '检查同花顺公告接口或重试。',
    }))
  }
  if (notices.truncated) {
    details.push(gapDetail({
      code: 'notices_window_truncated', category: 'provider_failure', title: '公告窗口覆盖',
      detail: `达到最大分页页数（${notices.pages} 页），覆盖窗口可能不完整。`,
      affectedModules: ['news_report', 'sentiment_report'], impact: 'low', status: '可重试',
      action: '保留当前实际覆盖窗口并显示在报告中；必要时增加分页上限。',
    }))
  }
  if (indicators?.notes?.length) {
    for (const note of indicators.notes) {
      details.push(gapDetail({
        code: 'indicator_note', category: 'methodology', title: '指标口径提示',
        detail: note, affectedModules: ['market_report'], impact: 'low', status: '口径说明',
        action: '按指标口径解读，不把边界或短样本结果作为强结论。',
      }))
    }
  }
  return details
}

/**
 * Resolve the A-share and fetch a frozen data pack for the current time.
 * Only missing/unusable price history is fatal.  Other failures degrade into
 * transparent data gaps and let the report continue.
 */
export async function collectResearchData({
  query,
  depth,
  analysts,
  capturedAt,
  signal,
  cacheDir,
  client = new HithinkClient(),
  windClient = null,
  useWind = true,
  valuationAssumptions = null,
}) {
  const startedAt = Date.now()
  const cfg = DEPTHS[depth]
  if (!cfg) throw new Error(`未知研究深度：${depth}`)
  const selectedAnalysts = normalizeAnalysts(analysts)
  const stock = await client.searchSymbol(query, { signal })

  // Auth check is cached by the client; when disconnected, fail early with the
  // same guidance the Hithink plugin uses.
  const auth = await client.authStatus({ signal })
  if (!auth.connected) {
    const error = new Error('同花顺金融数据账号尚未连接。请先在「同花顺金融数据」插件的账号/设置页连接，然后重试。')
    error.code = 'HITHINK_NOT_CONNECTED'
    throw error
  }

  const windowStartMs = capturedAt - 365 * DAY_MS
  const statementPlan = [
    ['quarterly', 'income', cfg.quarters],
    ['quarterly', 'balance', cfg.quarters],
    ['quarterly', 'cash', cfg.quarters],
    ['annual', 'income', cfg.annual],
    ['annual', 'balance', cfg.annual],
    ['annual', 'cash', cfg.annual],
  ]
  const windRequested = useWind !== false
  const windReady = Boolean(windRequested && windClient && windClient.available)
  const windSkipReason = !windRequested ? 'user_disabled' : (!windClient || !windClient.available ? 'unavailable' : null)
  const windSkipError = windSkipReason === 'user_disabled'
    ? '已按用户选择关闭 Wind MCP 补充数据'
    : '当前 DSH 环境未配置或无法调用 Wind MCP'
  const windTask = (fn) => windReady ? settle(fn()) : Promise.resolve({ ok: false, error: windSkipError })
  const [snapR, valR, histR, newsR, noticesR, actionsR, universeR, windValR, windRealtimeR, windEstR, ...statementResults] = await Promise.all([
    settle(client.marketSnapshot(stock.thscode, { signal })),
    settle(client.valuationSnapshot(stock.thscode, { signal })),
    settle(client.marketHistory(stock.thscode, windowStartMs, capturedAt, { signal })),
    settle(fetchNews(client, stock.thscode, capturedAt, signal)),
    settle(fetchNotices(client, stock.thscode, capturedAt, signal)),
    settleWithRetry(() => client.corporateActions(stock.thscode, { signal }), signal),
    settle(getIndustryUniverse({ signal, cacheDir })),
    windTask(() => windClient.companyValuation(stock.thscode, { signal })),
    windTask(() => windClient.realtimeAnalysis(stock.thscode, { signal })),
    windTask(() => windClient.earningsEstimate(stock.thscode, { signal })),
    ...statementPlan.map(([periodKey, kind], index) => {
      const limit = statementPlan[index][2]
      return settleWithRetry(() => client.statement(kind, stock.thscode, periodKey, limit, { signal }), signal)
    }),
  ])
  if (signal?.aborted) {
    const error = new Error('任务已取消')
    error.name = 'AbortError'
    throw error
  }
  if (!histR.ok) throw new Error(`无法取得 ${stock.thscode} 的历史日线：${histR.error}`)
  const bars = histR.value.bars || []
  if (bars.length === 0) throw new Error(`同花顺没有返回 ${stock.thscode} 的日线数据，无法进行技术分析`)
  const indicators = computeIndicators(bars)
  if (!indicators.ok) throw new Error(indicators.error || '日线数据处理失败')
  const attentionPromise = settle(fetchAttention(client, stock, bars, capturedAt, signal))

  const statements = { quarterly: {}, annual: {} }
  statementPlan.forEach(([periodKey, kind], index) => {
    const result = statementResults[index]
    if (result.ok) {
      statements[periodKey][kind] = {
        ok: true,
        records: result.value.records || [],
        timestamp: result.value.timestamp ?? null,
        meta: result.value.meta || {},
      }
    } else {
      statements[periodKey][kind] = { ok: false, records: [], error: result.error, code: result.code }
    }
  })
  const recordByPeriod = new Map()
  for (const periodKey of ['quarterly', 'annual']) {
    for (const kind of ['income', 'balance', 'cash']) {
      for (const record of statements[periodKey][kind].records || []) {
        const code = reportCodeFromRecord(record)
        if (!code) continue
        if (!recordByPeriod.has(code)) recordByPeriod.set(code, { report: code })
      }
    }
  }
  const codes = [...recordByPeriod.keys()].sort((a, b) => parseReportCode(b) - parseReportCode(a))
  const indicatorResults = await Promise.all(codes.map((report) => settle(client.financialIndicators(stock.thscode, report, { signal }))))
  if (signal?.aborted) {
    const error = new Error('任务已取消')
    error.name = 'AbortError'
    throw error
  }
  const indicatorSeries = codes.map((report, index) => {
    const r = indicatorResults[index]
    if (!r.ok) return { report, error: r.error, code: r.code }
    const indicatorsObj = indicatorGroupsToObject(r.value.data)
    return { report, indicators: indicatorsObj, meta: r.value.meta || {} }
  })

  const snapshot = snapR.ok ? snapR.value : { timestamp: null, item: null, error: snapR.error }
  const valuation = valR.ok ? valR.value : { timestamp: null, item: null, error: valR.error }
  const rawNews = newsR.ok ? newsR.value : {
    windowStartMs: capturedAt - NEWS_WINDOW_DAYS * DAY_MS,
    windowEndMs: capturedAt,
    items: [], pages: 0, truncated: false, error: newsR.error,
  }
  const rawNotices = noticesR.ok ? noticesR.value : {
    windowStartDate: fmtDate(capturedAt - NEWS_WINDOW_DAYS * DAY_MS),
    windowEndDate: fmtDate(capturedAt),
    items: [], details: {}, pages: 0, truncated: false, error: noticesR.error,
  }

  const priceFromSnapshot = snapshot?.item && Number.isFinite(Number(snapshot.item.last_price)) && Number(snapshot.item.last_price) > 0
    ? Number(snapshot.item.last_price)
    : null
  const currentPrice = priceFromSnapshot ?? (Number.isFinite(indicators.last.close) ? indicators.last.close : null)
  const priceSource = priceFromSnapshot !== null ? '实时快照最新价' : '最新交易日收盘价（前复权）'
  const dividendYield = buildDividendYield(actionsR, currentPrice, priceSource, capturedAt)

  let industry = null
  let industryError = null
  if (universeR.ok) {
    const selection = selectIndustry(universeR.value, stock.thscode)
    if (!selection) {
      industryError = `同花顺行业指数（${universeR.value.indices?.length || 0} 个）中没有找到 ${stock.thscode} 的成分归属。`
    } else {
      const peerCandidates = selection.members.filter((member) => (
        member.thscode !== stock.thscode && !/\*?ST|退市/.test(member.name || '')
      ))
      const PEER_LIMIT = 60
      const peerSample = peerCandidates.slice(0, PEER_LIMIT)
      industry = {
        ok: true,
        code: selection.code,
        name: selection.name,
        source: '同花顺行业指数（881 级）+ 成分股',
        fetchedAt: selection.fetchedAt,
        stale: selection.stale,
        memberCount: selection.memberCount,
        alternatives: selection.alternatives,
        failedIndexCount: selection.failedIndexCount,
        peerTotal: peerCandidates.length,
        peerCount: peerSample.length,
        peers: peerSample,
        peerSampleCapped: peerCandidates.length > PEER_LIMIT,
        valuation: { ok: false, error: '未取得同业估值快照' },
      }
      if (peerSample.length > 0) {
        const peerR = await settleWithRetry(() => client.valuationSnapshots(peerSample.map((p) => p.thscode), { signal }), signal)
        if (peerR.ok) {
          const summary = summarizePeerValuations(peerR.value.items, valuation?.item)
          industry.valuation = {
            ok: true,
            timestamp: peerR.value.timestamp ?? null,
            items: summary.items,
            stats: summary.stats,
            sampleCount: summary.items.length,
          }
        } else {
          industry.valuation = { ok: false, error: peerR.error }
        }
      } else {
        industry.valuation = { ok: false, error: '行业内没有可用的同业公司样本' }
      }
    }
  } else {
    industryError = universeR.error
  }

  const wind = {
    enabled: windRequested,
    requested: windRequested,
    attempted: windReady,
    available: Boolean(windClient && windClient.available),
    skipReason: windReady ? null : windSkipReason,
    source: 'Wind MCP（wind-tools：估值、盈利预测、实时行情、指数与利率）',
    fetchedAt: Date.now(),
    valuation: windValR.ok ? normalizeValuation(windValR.value) : { ok: false, error: windValR.error || 'Wind 估值历史数据未取得' },
    realtime: windRealtimeR.ok ? normalizeRealtime(windRealtimeR.value) : { ok: false, error: windRealtimeR.error || 'Wind 实时行情未取得' },
    consensus: windEstR.ok ? normalizeEstimate(windEstR.value) : { ok: false, error: windEstR.error || 'Wind 一致预期未取得' },
  }
  for (const key of ['valuation', 'realtime', 'consensus']) {
    if (!wind[key]) wind[key] = { ok: false, error: `Wind ${key} 返回空数据` }
  }

  let valuationScenario = null
  if (valuationAssumptions) {
    try {
      const normalizedAssumptions = normalizeValuationAssumptions(valuationAssumptions)
      if (normalizedAssumptions) {
        const base = extractDcfInputs({ statements })
        let riskFreePct = null
        let beta = null
        let riskFreeInfo = null
        let betaInfo = null
        if (normalizedAssumptions.waccPct === undefined) {
          if (windReady) {
            const [rfR, idxR] = await Promise.all([
              settleWithRetry(() => windClient.tenYearYield({ signal }), signal),
              settleWithRetry(() => windClient.indexTrend(
                '000300.SH', fmtDate(capturedAt - 365 * DAY_MS), fmtDate(capturedAt), { signal },
              ), signal),
            ])
            if (rfR.ok) {
              const rf = normalizeTenYearYield(rfR.value)
              if (rf) { riskFreePct = rf.valuePct; riskFreeInfo = rf } else riskFreeInfo = { ok: false, error: 'Wind 10 年期国债收益率返回空数据' }
            } else {
              riskFreeInfo = { ok: false, error: rfR.error }
            }
            if (idxR.ok) {
              betaInfo = computeBeta(bars, idxR.value)
              if (betaInfo.ok) {
                const raw = betaInfo.beta
                betaInfo.rawBeta = raw
                betaInfo.adjustedBeta = Math.round((0.67 * raw + 0.33) * 10000) / 10000
                betaInfo.beta = betaInfo.adjustedBeta
                betaInfo.method = `${betaInfo.method}；使用 Blume 调整 β = 0.67×原始β + 0.33×1`
                beta = betaInfo.beta
              }
            } else {
              betaInfo = { ok: false, error: idxR.error }
            }
          } else {
            const why = windSkipReason === 'user_disabled'
              ? '本次已按用户选择关闭 Wind MCP 补充数据，无法自动测算 WACC；请直接填写 WACC（%）'
              : '当前 DSH 环境未配置或无法调用 Wind MCP，无法自动测算 WACC；请直接填写 WACC（%）'
            riskFreeInfo = { ok: false, error: why }
            betaInfo = { ok: false, error: why }
          }
        }
        const marketValue = wind.realtime?.ok ? wind.realtime.marketValue : null
        const marketPrice = wind.realtime?.ok && Number.isFinite(wind.realtime.last) ? wind.realtime.last : currentPrice
        valuationScenario = computeScenarioModel({
          base, assumptions: normalizedAssumptions, riskFreePct, beta, marketValue, marketPrice,
          betaInfo, riskFreeInfo,
        })
        valuationScenario.requested = true
      }
    } catch (error) {
      valuationScenario = { ok: false, error: errorText(error), requested: true }
    }
  }
  if (signal?.aborted) {
    const error = new Error('任务已取消')
    error.name = 'AbortError'
    throw error
  }
  const attentionR = await attentionPromise
  const attention = attentionR.ok
    ? attentionR.value
    : { ok: false, error: attentionR.error, errors: [attentionR.error || '市场关注度代理未取得'] }

  const gapDetails = buildGapDetails({
    snapshotOk: Boolean(snapshot.item),
    valuationOk: Boolean(valuation.item),
    statements,
    indicatorSeries,
    news: rawNews,
    notices: rawNotices,
    indicators,
    industry,
    industryError,
    dividendYield,
    wind,
    valuationScenario,
    attention,
  })
  const gaps = gapDetails.map((gap) => `${gap.title}：${gap.detail}`)
  const news = {
    ...rawNews,
    items: (rawNews.items || []).map((x) => ({
      id: x.id, title: x.title, source: x.source, author: x.author ?? null,
      summary: x.summary ?? null, publish_time_ms: x.publish_time_ms, jump_url: x.jump_url,
    })),
    error: rawNews.error,
  }
  const notices = {
    ...rawNotices,
    items: (rawNotices.items || []).map((x) => ({
      seq: x.seq, guid: x.guid, title: x.title, date: x.date, pc_url: x.pc_url, note_type: x.note_type,
    })),
  }
  const data = {
    schemaVersion: 1,
    capturedAt,
    capturedAtText: fmtDateTime(capturedAt),
    thscode: stock.thscode,
    ticker: stock.ticker,
    stockName: stock.name,
    exchange: stock.exchange,
    candidates: stock.candidates,
    latestTradingDay: fmtDate(indicators.end),
    window: { startMs: windowStartMs, endMs: capturedAt, quarters: cfg.quarters, annual: cfg.annual },
    snapshot,
    valuation,
    industry,
    industryError,
    dividendYield,
    wind,
    valuationScenario,
    attention,
    market: { timestamp: histR.value.timestamp ?? null, bars, meta: histR.value.meta || {} },
    indicators,
    statements,
    indicatorSeries,
    news,
    notices,
    gaps,
    gapDetails,
    analysts: selectedAnalysts,
    researchDepth: depth,
    cliVersion: cliVersion(),
    provenance: {
      source: '同花顺金融数据 CLI',
      supplementarySource: windReady
        ? 'Wind MCP（wind-tools，可选）'
        : (windSkipReason === 'user_disabled' ? '未使用 Wind MCP（用户选择关闭）' : 'Wind MCP 未配置/不可用'),
      wind: { enabled: windRequested, attempted: windReady, skipReason: windReady ? null : windSkipReason },
      capturedAt,
      fetchedAt: Date.now(),
      durationMs: Date.now() - startedAt,
      endpoints: [
        'symbol search', 'auth status', 'market snapshot', 'valuation snapshot',
        'market corporate-actions', 'index catalog --tag industry', 'index constituents',
        'valuation snapshot batch (peers)',
        'special hot-stock', 'special hot-stock-trend', 'special dragon-tiger (recent 3 trading days)',
        ...(windReady ? [
          'Wind MCP: stock_get_company_valuation', 'Wind MCP: stock_get_company_earnings_estimate',
          'Wind MCP: stock_get_realtime_analysis',
          ...(valuationScenario?.wacc?.source === 'computed' ? ['Wind MCP: economic_get_indicator_series(M1000037)', 'Wind MCP: securities_get_trend(000300.SH, beta)'] : []),
        ] : []),
        'market history(adjust=forward)', 'financials income-batch/balance-sheet-batch/cash-flow-batch',
        'financials indicators', 'news stock-timeline-list', 'news notice-list', 'news notice-detail(optional)',
      ],
    },
  }
  return data
}
