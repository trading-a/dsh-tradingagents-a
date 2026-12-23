// Technical indicators ported from the A-share formatter in
// tradingagents/dataflows/data_source_manager.py.  The arithmetic intentionally
// mirrors the pandas calls there, including min_periods=1 and ddof=1 for BOLL.

function round(value, digits = 6) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Number(value.toFixed(digits))
    : null
}

function ema(values, span) {
  const alpha = 2 / (span + 1)
  const out = new Array(values.length)
  let prev = 0
  for (let i = 0; i < values.length; i++) {
    const x = Number(values[i])
    if (!Number.isFinite(x)) {
      out[i] = Number.NaN
      continue
    }
    prev = i === 0 ? x : alpha * x + (1 - alpha) * prev
    out[i] = prev
  }
  return out
}

function rollingMean(values, window) {
  const out = new Array(values.length).fill(Number.NaN)
  let sum = 0
  let n = 0
  for (let i = 0; i < values.length; i++) {
    sum += values[i]
    n++
    if (n > window) {
      sum -= values[i - window]
      n--
    }
    out[i] = sum / n
  }
  return out
}

function rollingStd(values, window) {
  const out = new Array(values.length).fill(Number.NaN)
  for (let i = 0; i < values.length; i++) {
    const start = Math.max(0, i - window + 1)
    const slice = values.slice(start, i + 1)
    const n = slice.length
    if (n < 2) {
      out[i] = Number.NaN
      continue
    }
    const mean = slice.reduce((a, b) => a + b, 0) / n
    const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)
    out[i] = Math.sqrt(variance)
  }
  return out
}

/** ewm(com=N-1, adjust=True).mean(): Chinese-style SMA RSI. */
function ewmAdjustedMean(values, com) {
  const alpha = 1 / (1 + com)
  const out = new Array(values.length)
  let num = 0
  let den = 0
  for (let i = 0; i < values.length; i++) {
    num = (1 - alpha) * num + values[i]
    den = (1 - alpha) * den + 1
    out[i] = num / den
  }
  return out
}

function rsiFromAverages(gain, loss) {
  if (gain === null || loss === null || !Number.isFinite(gain) || !Number.isFinite(loss)) return null
  if (loss === 0) return gain > 0 ? 100 : null
  return 100 - 100 / (1 + gain / loss)
}

export function computeIndicators(rawBars) {
  if (!Array.isArray(rawBars) || rawBars.length === 0) {
    return { ok: false, error: '没有可用日线行情', bars: 0, recent: [], notes: [] }
  }
  // Deduplicate by date, sort ascending, and discard malformed rows.
  const byDate = new Map()
  for (const row of rawBars) {
    if (!row || typeof row !== 'object') continue
    const date = Number(row.date_ms)
    const close = Number(row.close_price)
    if (!Number.isFinite(date) || !Number.isFinite(close)) continue
    byDate.set(date, {
      date_ms: date,
      open: Number(row.open_price),
      high: Number(row.high_price),
      low: Number(row.low_price),
      close,
      volume: Number(row.volume),
      turnover: Number(row.turnover),
    })
  }
  const bars = [...byDate.values()].sort((a, b) => a.date_ms - b.date_ms)
  if (bars.length === 0) return { ok: false, error: '没有有效的日线行情', bars: 0, recent: [], notes: [] }

  const closes = bars.map((b) => b.close)
  const ma = {
    5: rollingMean(closes, 5),
    10: rollingMean(closes, 10),
    20: rollingMean(closes, 20),
    60: rollingMean(closes, 60),
  }
  const ema12 = ema(closes, 12)
  const ema26 = ema(closes, 26)
  const dif = closes.map((_, i) => ema12[i] - ema26[i])
  const dea = ema(dif, 9)
  const hist = dif.map((v, i) => 2 * (v - dea[i]))

  const delta = closes.map((close, i) => (i === 0 ? 0 : close - closes[i - 1]))
  const gains = delta.map((d) => (d > 0 ? d : 0))
  const losses = delta.map((d) => (d < 0 ? -d : 0))
  const rsiSeries = {}
  for (const n of [6, 12, 24]) {
    const avgGain = ewmAdjustedMean(gains, n - 1)
    const avgLoss = ewmAdjustedMean(losses, n - 1)
    rsiSeries[n] = avgGain.map((_v, i) => rsiFromAverages(avgGain[i], avgLoss[i]))
  }
  const gain14 = rollingMean(gains, 14)
  const loss14 = rollingMean(losses, 14)
  const rsi14 = gain14.map((_v, i) => rsiFromAverages(gain14[i], loss14[i]))

  const bollMid = rollingMean(closes, 20)
  const bollStd = rollingStd(closes, 20)
  const bollUpper = bollMid.map((m, i) => (Number.isFinite(m) && Number.isFinite(bollStd[i]) ? m + 2 * bollStd[i] : null))
  const bollLower = bollMid.map((m, i) => (Number.isFinite(m) && Number.isFinite(bollStd[i]) ? m - 2 * bollStd[i] : null))

  const i = bars.length - 1
  const last = bars[i]
  const prev = i > 0 ? bars[i - 1] : null
  const priceChange = prev ? last.close - prev.close : null
  const changePct = prev && prev.close !== 0 ? (priceChange / prev.close) * 100 : null

  const above = (v) => (v === null || v === undefined || !Number.isFinite(v) ? null : last.close > v)
  const macdPrevDif = i > 0 ? dif[i - 1] : null
  const macdPrevDea = i > 0 ? dea[i - 1] : null
  let macdSignal = null
  if (macdPrevDif !== null && Number.isFinite(macdPrevDif) && Number.isFinite(macdPrevDea)) {
    if (macdPrevDif <= macdPrevDea && dif[i] > dea[i]) macdSignal = '金叉'
    else if (macdPrevDif >= macdPrevDea && dif[i] < dea[i]) macdSignal = '死叉'
  }
  let rsiArrangement = '数据不足'
  if (Number.isFinite(rsiSeries[6][i]) && Number.isFinite(rsiSeries[12][i]) && Number.isFinite(rsiSeries[24][i])) {
    if (rsiSeries[6][i] > rsiSeries[12][i] && rsiSeries[12][i] > rsiSeries[24][i]) rsiArrangement = '多头排列'
    else if (rsiSeries[6][i] < rsiSeries[12][i] && rsiSeries[12][i] < rsiSeries[24][i]) rsiArrangement = '空头排列'
    else rsiArrangement = '震荡整理'
  }
  const lastUpper = Number.isFinite(bollUpper[i]) ? bollUpper[i] : null
  const lastLower = Number.isFinite(bollLower[i]) ? bollLower[i] : null
  const bandWidth = lastUpper !== null && lastLower !== null ? lastUpper - lastLower : null
  const bollPositionPct = bandWidth !== null && bandWidth !== 0
    ? ((last.close - lastLower) / bandWidth) * 100
    : null
  const recentBars = bars.slice(Math.max(0, bars.length - 5))
  const priceStats = {
    days: recentBars.length,
    high: Math.max(...recentBars.map((b) => b.high)),
    low: Math.min(...recentBars.map((b) => b.low)),
    avgClose: recentBars.reduce((a, b) => a + b.close, 0) / recentBars.length,
    avgVolume: recentBars.reduce((a, b) => a + b.volume, 0) / recentBars.length,
  }
  const recent = []
  for (let j = Math.max(0, i - 4); j <= i; j++) {
    recent.push({
      date_ms: bars[j].date_ms,
      open: round(bars[j].open, 4),
      high: round(bars[j].high, 4),
      low: round(bars[j].low, 4),
      close: round(bars[j].close, 4),
      volume: round(bars[j].volume, 2),
      ma5: round(ma[5][j], 4),
      ma10: round(ma[10][j], 4),
      ma20: round(ma[20][j], 4),
      ma60: round(ma[60][j], 4),
      dif: round(dif[j], 4),
      dea: round(dea[j], 4),
      macd: round(hist[j], 4),
      rsi6: round(rsiSeries[6][j], 3),
      rsi12: round(rsiSeries[12][j], 3),
      rsi24: round(rsiSeries[24][j], 3),
      rsi14: round(rsi14[j], 3),
    })
  }
  const notes = []
  if (bars.length < 60) notes.push(`日线样本仅 ${bars.length} 个交易日，不足 60 日，长期均线等指标解释需谨慎`)
  if (bandWidth === 0) notes.push('布林带带宽为 0，价格带内位置无定义')
  if (rsiSeries[6][i] === null) notes.push('RSI 在样本内无有效定义（平均涨幅与平均跌幅均为 0）')
  if (bollStd[i] !== null && !Number.isFinite(bollStd[i])) notes.push('布林带标准差样本不足，无有效值')

  return {
    ok: true,
    bars: bars.length,
    start: bars[0].date_ms,
    end: bars[i].date_ms,
    last: {
      date_ms: last.date_ms,
      open: round(last.open, 4),
      high: round(last.high, 4),
      low: round(last.low, 4),
      close: round(last.close, 4),
      volume: round(last.volume, 2),
      turnover: round(last.turnover, 2),
      priceChange: round(priceChange, 4),
      changePct: round(changePct, 4),
    },
    ma: {
      ma5: round(ma[5][i], 4), ma10: round(ma[10][i], 4),
      ma20: round(ma[20][i], 4), ma60: round(ma[60][i], 4),
      aboveMa5: above(ma[5][i]), aboveMa10: above(ma[10][i]),
      aboveMa20: above(ma[20][i]), aboveMa60: above(ma[60][i]),
    },
    macd: {
      dif: round(dif[i], 4), dea: round(dea[i], 4), hist: round(hist[i], 4),
      prevDif: round(macdPrevDif, 4), prevDea: round(macdPrevDea, 4), signal: macdSignal,
    },
    rsi: {
      rsi6: round(rsiSeries[6][i], 3), rsi12: round(rsiSeries[12][i], 3),
      rsi24: round(rsiSeries[24][i], 3), rsi14: round(rsi14[i], 3),
      arrangement: rsiArrangement,
    },
    boll: {
      mid: round(bollMid[i], 4), upper: round(lastUpper, 4), lower: round(lastLower, 4),
      std: round(bollStd[i], 4), bandWidth: round(bandWidth, 4), positionPct: round(bollPositionPct, 3),
    },
    priceStats: {
      days: priceStats.days,
      high: round(priceStats.high, 4),
      low: round(priceStats.low, 4),
      avgClose: round(priceStats.avgClose, 4),
      avgVolume: round(priceStats.avgVolume, 2),
    },
    recent,
    notes,
  }
}

/** Small helper used by the data formatter. */
export function formatPct(value, digits = 2) {
  return typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(digits)}%` : '无定义'
}
