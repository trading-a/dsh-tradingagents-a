// Human- and model-readable projections of the frozen current-time data pack.
// Every number in these texts comes from the same Hithink snapshot that is
// written to the run's data/ directory; nothing here calls a model or invents a
// missing value.

const TZ = 'Asia/Shanghai'
const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
const dateTimeFmt = new Intl.DateTimeFormat('sv-SE', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
})

export function fmtDate(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '未知'
  return dateFmt.format(new Date(ms))
}
export function fmtDateTime(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '未知'
  return dateTimeFmt.format(new Date(ms)).replace(',', '')
}
export function nowShanghai(ms = Date.now()) {
  return fmtDateTime(ms)
}
export function todayShanghai(ms = Date.now()) {
  return fmtDate(ms)
}

function money(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '缺失'
  if (Math.abs(v) >= 1e8) return `${(v / 1e8).toFixed(2)} 亿元`
  if (Math.abs(v) >= 1e4) return `${(v / 1e4).toFixed(2)} 万元`
  return `${v.toFixed(2)} 元`
}
function num(v, digits = 2) {
  return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : '无定义'
}
function nullable(v) {
  return v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v)
}
function compactSummary(text, max = 600) {
  if (typeof text !== 'string') return ''
  const s = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  return s.length > max ? `${s.slice(0, max)}…` : s
}
function safeJson(value) {
  return JSON.stringify(value, null, 2)
}

export function basicHeader(data) {
  return [
    `- 股票：${data.stockName || ''}（${data.thscode} / ${data.ticker}）`,
    `- 市场：A股（人民币，CNY，¥）`,
    `- 分析生成日期：${fmtDate(data.capturedAt)}（本次报告生成日期，不是用户指定的历史分析日期）`,
    `- 数据冻结截止（Asia/Shanghai）：${fmtDateTime(data.capturedAt)}`,
    `- 最新交易日（日线）：${data.latestTradingDay || '未知'}`,
    `- 数据来源：同花顺金融数据 CLI ${data.cliVersion || ''}`,
    `- 分析范围：仅当前时点；不支持历史时点回放`,
  ].join('\n')
}

export function formatMarketForAnalyst(data) {
  const s = data.snapshot || {}
  const snap = s.item
  const ind = data.indicators || {}
  const lines = []
  lines.push('# 市场数据包（同花顺，当前时点）')
  lines.push('')
  lines.push(basicHeader(data))
  lines.push('')
  lines.push('## 实时行情快照（与日线收盘不是同一时点，需分别标注）')
  if (snap) {
    lines.push(`- 快照上游时间戳：${s.timestamp ? fmtDateTime(s.timestamp) : '缺失'}`)
    lines.push(safeJson(snap))
  } else {
    lines.push(`缺失：${s.error || '同花顺快照未返回数据'}`)
  }
  lines.push('')
  lines.push('## 日线行情与技术指标（前复权；按插件内与原始 A 股实现一致的公式计算）')
  if (ind.ok) {
    lines.push(`- 样本：${ind.bars} 个交易日，${fmtDate(ind.start)} 至 ${fmtDate(ind.end)}`)
    lines.push(`- 最新交易日：${fmtDate(ind.last.date_ms)}；开盘 ${num(ind.last.open)} 最高 ${num(ind.last.high)} 最低 ${num(ind.last.low)} 收盘 ${num(ind.last.close)}`)
    lines.push(`- 最新涨跌额：${num(ind.last.priceChange)}；涨跌幅：${num(ind.last.changePct)}%；成交量：${num(ind.last.volume, 0)} 股；成交额：${money(ind.last.turnover)}`)
    lines.push('')
    lines.push('### 移动平均线（MA）')
    lines.push(`- MA5=${num(ind.ma.ma5)}；MA10=${num(ind.ma.ma10)}；MA20=${num(ind.ma.ma20)}；MA60=${num(ind.ma.ma60)}`)
    lines.push(`- 收盘价相对均线：MA5 ${ind.ma.aboveMa5 === null ? '缺失' : ind.ma.aboveMa5 ? '上方' : '下方'}；MA10 ${ind.ma.aboveMa10 === null ? '缺失' : ind.ma.aboveMa10 ? '上方' : '下方'}；MA20 ${ind.ma.aboveMa20 === null ? '缺失' : ind.ma.aboveMa20 ? '上方' : '下方'}；MA60 ${ind.ma.aboveMa60 === null ? '缺失' : ind.ma.aboveMa60 ? '上方' : '下方'}`)
    lines.push('')
    lines.push('### MACD（EMA12/EMA26，DEA=EMA9(DIF)，柱状值=2×(DIF−DEA)）')
    lines.push(`- DIF=${num(ind.macd.dif, 4)}；DEA=${num(ind.macd.dea, 4)}；柱状值=${num(ind.macd.hist, 4)}`)
    lines.push(`- 最近交易日信号：${ind.macd.signal || '无金叉/死叉信号'}`)
    lines.push('')
    lines.push('### RSI（RSI6/12/24 使用同花顺/通达信式 ewm(com=N−1, adjust=True)；RSI14 为 14 日简单均值参考）')
    lines.push(`- RSI6=${num(ind.rsi.rsi6)}；RSI12=${num(ind.rsi.rsi12)}；RSI24=${num(ind.rsi.rsi24)}；RSI14=${num(ind.rsi.rsi14)}`)
    lines.push(`- 排列：${ind.rsi.arrangement}`)
    lines.push('')
    lines.push('### 布林带 BOLL(20, 2σ)')
    lines.push(`- 上轨=${num(ind.boll.upper)}；中轨=${num(ind.boll.mid)}；下轨=${num(ind.boll.lower)}；标准差=${num(ind.boll.std)}（ddof=1）`)
    lines.push(`- 收盘价带内位置：${ind.boll.positionPct === null ? '无定义' : `${num(ind.boll.positionPct)}%`}；带宽=${num(ind.boll.bandWidth)}`)
    lines.push('')
    lines.push('### 最近 5 个交易日价格统计')
    lines.push(`- 样本 ${ind.priceStats.days} 日；最高价=${num(ind.priceStats.high)}；最低价=${num(ind.priceStats.low)}；均价（收盘价均值）=${num(ind.priceStats.avgClose)}；平均成交量=${num(ind.priceStats.avgVolume, 0)} 股`)
    lines.push('')
    lines.push('### 最近 5 个交易日原始行情与指标值')
    lines.push(safeJson(ind.recent || []))
    if (ind.notes?.length) {
      lines.push('')
      lines.push('### 指标边界提示')
      for (const note of ind.notes) lines.push(`- ${note}`)
    }
  } else {
    lines.push(`缺失：${ind.error || '日线数据不足，无法计算技术指标'}`)
  }
  lines.push('')
  lines.push('## 数据缺口与限制')
  for (const gap of data.gaps || []) lines.push(`- ${gap}`)
  return lines.join('\n')
}

export function indicatorGroupsToObject(data) {
  const abilities = data?.abilities
  if (!Array.isArray(abilities)) return null
  const out = {}
  for (const group of abilities) {
    if (!group || !Array.isArray(group.indicators)) continue
    const values = {}
    for (const item of group.indicators) {
      if (item && typeof item.index_id === 'string') values[item.index_id] = item.value === undefined ? null : item.value
    }
    if (typeof group.ability === 'string') out[group.ability] = values
  }
  return out
}

function formatValuationScenarioLines(vs) {
  const lines = []
  lines.push('')
  lines.push('## 情景估值（用户假设的机械计算，不是预测或目标价）')
  if (!vs?.ok) {
    lines.push(`未生成情景估值：${vs?.error || '数据不足'}`)
    return lines
  }
  const w = vs.wacc || {}
  lines.push(`- 基准 WACC：${num(w.waccPct)}%（${w.source === 'user' ? '用户直接填写' : '自动测算'}）。${w.source === 'computed' ? `无风险利率 ${num(w.riskFreePct)}% + Beta ${num(w.beta)} × ERP ${num(w.erpPct)}%；税前债务成本 ${num(w.costOfDebtPct)}%；税后债务成本 ${num(w.afterTaxCostOfDebtPct)}%；股权权重 ${num(w.weightEquity)}%，债务权重 ${num(w.weightDebt)}%。` : ''}`)
  if (vs.riskFreeInfo?.ok) lines.push(`- 无风险利率来源：${vs.riskFreeInfo.name}（${vs.riskFreeInfo.code}），${vs.riskFreeInfo.date}，${num(vs.riskFreeInfo.valuePct)}%。`)
  if (vs.betaInfo?.ok) lines.push(`- Beta：采用 ${num(vs.betaInfo.beta)}（原始 β ${num(vs.betaInfo.rawBeta ?? vs.betaInfo.beta)}，Blume 调整），样本 ${vs.betaInfo.observations} 个日收益率，区间 ${vs.betaInfo.fromDate} 至 ${vs.betaInfo.toDate}；${vs.betaInfo.method}。`)
  const b = vs.base || {}
  lines.push(`- 基期：${b.period || '最近年度'}；简化 FCFF=${num(b.fcffYi)} 亿元（经营现金流净额 ${num(b.cfoYi)} 亿元 + 利息费用×(1−税率) − 购建固定资产等现金支出 ${num(b.capexYi)} 亿元）；有效税率 ${num(b.taxRatePct)}%；总债务 ${num(b.totalDebtYi)} 亿元 − 现金 ${num(b.cashYi)} 亿元 = 净债务 ${num(b.netDebtYi)} 亿元。`)
  lines.push(`- 口径说明：${b.note || ''}`)
  if (vs.market) lines.push(`- 对照市值：Wind 总市值 ${vs.market.marketValueYi ?? '无定义'} 亿元；当前价 ${num(vs.market.price)} 元。`)
  lines.push('- 关键假设：高增长阶段 ' + (vs.assumptions?.stage1Years ?? '?') + ' 年，年增长 ' + num(vs.assumptions?.stage1GrowthPct) + '%；过渡阶段 ' + (vs.assumptions?.fadeYears ?? '?') + ' 年（线性过渡）；永续增长 ' + num(vs.assumptions?.terminalGrowthPct) + '%。保守/乐观情景为机械调整：WACC ±1 个百分点、高增长 ±1 个百分点、永续增长 ±0.5 个百分点。')
  if (vs.warnings?.length) lines.push(`- **测算提示：${vs.warnings.join('；')}**`)
  lines.push('| 情景 | WACC | 高增长增长率 | 永续增长率 | 企业价值（亿元） | 股权价值（亿元） | 隐含股价（元） | 相对当前市值空间 | 终值占企业价值 |')
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
  for (const s of vs.scenarios || []) {
    if (!s.ok) { lines.push(`| ${s.name} | ${num(s.waccPct)}% | ${num(s.stage1GrowthPct)}% | ${num(s.terminalGrowthPct)}% | 无效 | — | — | — | — |`); continue }
    lines.push(`| ${s.name} | ${num(s.waccPct)}% | ${num(s.stage1GrowthPct)}% | ${num(s.terminalGrowthPct)}% | ${num(s.enterpriseValueYi)} | ${num(s.equityValueYi)} | ${num(s.impliedPrice)} | ${num(s.upsidePct)}% | ${num(s.terminalValueSharePct)}% |`)
  }
  lines.push('')
  lines.push('### 敏感性表：隐含股价（元，行=WACC，列=永续增长率）')
  const growthAxis = vs.growthAxis || []
  lines.push(`| WACC \\ 永续增长率 | ${growthAxis.map((g) => `${num(g)}%`).join(' | ')} |`)
  lines.push(`| --- | ${growthAxis.map(() => '---:').join(' | ')} |`)
  for (const row of vs.sensitivity || []) {
    lines.push(`| ${num(row.waccPct)}% | ${row.cells.map((c) => c.ok ? (c.impliedPrice != null ? num(c.impliedPrice) : '—') : '无效').join(' | ')} |`)
  }
  lines.push('')
  lines.push(`- **声明：${vs.disclaimer || '情景估值是基于用户假设的机械测算，不是预测或目标价。'}**`)
  return lines
}

export function formatFundamentalsForAnalyst(data) {
  const v = data.valuation || {}
  const lines = []
  lines.push('# 基本面数据包（同花顺，当前时点）')
  lines.push('')
  lines.push(basicHeader(data))
  lines.push('')
  lines.push('## 当前估值快照')
  if (v.item) {
    lines.push(`- 上游时间戳：${v.timestamp ? fmtDateTime(v.timestamp) : '缺失或非同步'}`)
    lines.push(safeJson(v.item))
    lines.push('- 字段：pe_ttm / pe_mrq / pb_mrq / ps_ttm / pcf_ttm；负值或 null 原样使用，不当作“越便宜越好”。')
  } else {
    lines.push(`缺失：${v.error || '估值快照未返回数据'}`)
  }
  lines.push('- 同花顺当前估值快照不提供总市值与历史估值分位；现金股息率按公司行动近似计算（见下）。')
  lines.push('')
  lines.push('## 行业归属与同业可比估值（同花顺行业指数 881 级）')
  const industry = data.industry
  if (industry?.ok) {
    lines.push(`- 主要行业：${industry.name}（${industry.code}）；分类来源：${industry.source}；成分缓存时间：${fmtDateTime(industry.fetchedAt)}${industry.stale ? '（旧缓存，刷新失败）' : ''}；行业成员数：${industry.memberCount}`)
    if (industry.alternatives?.length) {
      lines.push(`- 该股票同时属于的其他行业指数（备选，不用于主要同业统计）：${industry.alternatives.map((a) => `${a.name}（${a.code}，${a.size} 家）`).join('；')}`)
    }
    lines.push(`- 同业样本：剔除自身及 ST/退市后 ${industry.peerTotal} 家，本次使用 ${industry.peerCount} 家${industry.peerSampleCapped ? '（超过 60 家上限，按原顺序截取）' : ''}；仅正数有效值参与统计，负值/空值不当作便宜。`)
    if (industry.peers?.length) {
      lines.push(`- 同业公司列表：${industry.peers.map((p) => `${p.name}（${p.ticker}）`).join('、')}`)
    }
    if (industry.valuation?.ok) {
      lines.push(`- 同业估值快照时间戳：${industry.valuation.timestamp ? fmtDateTime(industry.valuation.timestamp) : '缺失或非同步'}`)
      lines.push('| 指标 | 本公司 | 有效样本数 | 中位数 | P25 | P75 | 最小 | 最大 | 本公司分位（0%=最低，100%=最高） |')
      lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
      for (const key of ['pe_ttm', 'pe_mrq', 'pb_mrq', 'ps_ttm', 'pcf_ttm']) {
        const s = industry.valuation.stats?.[key]
        if (!s) continue
        lines.push(`| ${s.label} | ${s.current ?? '无定义'} | ${s.count} | ${s.median ?? '无定义'} | ${s.p25 ?? '无定义'} | ${s.p75 ?? '无定义'} | ${s.min ?? '无定义'} | ${s.max ?? '无定义'} | ${s.percentile ?? '无定义'} |`)
      }
      lines.push('- 注：同业估值统计基于同花顺行业指数成分中的 A 股及 valuation snapshot 批量快照；行业分类为同花顺行业口径，不等同于申万/中信/GICS。样本较小、公司处于亏损/负净资产或分类不同时，可比性有限，必须在报告中说明。')
    } else {
      lines.push(`- 同业估值快照缺失：${industry.valuation?.error || '未返回有效数据'}`)
    }
  } else {
    lines.push(`缺失：${data.industryError || '行业归属或同业数据未取得'}`)
  }
  lines.push('')
  lines.push('## 最近 12 个月现金股息率（近似）')
  const dy = data.dividendYield
  if (dy?.ok) {
    if (dy.trailing12mPct !== null && dy.trailing12mPct !== undefined) {
      lines.push(`- 近 12 个月现金股息率（近似）= ${num(dy.trailing12mPct)}%；每股现金分红合计（税前、除权日事件汇总）= ${num(dy.cashPerShare, 4)} 元；当前价 = ${num(dy.currentPrice)} 元（${dy.priceSource || '来源未知'}）。`)
    } else {
      lines.push('- 当前价或公司行动数据不足，无法计算近 12 个月现金股息率。')
    }
    lines.push(`- 统计窗口：${fmtDate(dy.windowStartMs)} 至 ${fmtDate(dy.windowEndMs)}；现金分红事件数：${dy.eventCount || 0}。`)
    if (dy.events?.length) {
      lines.push(`- 现金分红事件：${dy.events.map((e) => `${e.ex_date} 每股 ${num(e.dividend_per_share, 4)} 元（送股 ${num(e.per_share_bonus, 4)}）`).join('；')}`)
    }
    lines.push(`- 口径说明：${dy.note}`)
  } else {
    lines.push(`缺失：${dy?.error || '同花顺公司行动接口未返回数据'}`)
  }
  lines.push('')
  lines.push('## 多期财务报表（合并口径，原币元；basic_eps 为元/股）')
  lines.push('数据窗口：季度最多 ' + (data.window?.quarters ?? '?') + ' 期、年度最多 ' + (data.window?.annual ?? '?') + ' 期；仅取本次已披露的最新报表，按报告期倒序。')
  const statements = data.statements || {}
  for (const [periodKey, label] of [['quarterly', '季度报表'], ['annual', '年度报表']]) {
    const group = statements[periodKey] || {}
    for (const [kind, kindLabel] of [['income', '利润表'], ['balance', '资产负债表'], ['cash', '现金流量表']]) {
      lines.push('')
      lines.push(`### ${label} · ${kindLabel}`)
      const entry = group[kind]
      if (entry?.ok && Array.isArray(entry.records) && entry.records.length > 0) {
        const records = entry.records.map((r) => {
          // Keep the real values and the report/disclosure dates; drop duplicate
          // identity fields that every record repeats.
          const { thscode: _t, ticker: _k, currency: _c, ...rest } = r
          return { ...rest, report_date: fmtDate(r.report_date_ms), period_end: fmtDate(r.period_end_ms) }
        })
        lines.push(safeJson(records))
      } else {
        lines.push(`缺失：${entry?.error || '未返回该报表数据'}`)
      }
    }
  }
  lines.push('')
  lines.push('## 财务指标（按报告期；接口 value 为原始数值字符串，百分比类按百分数解释，缺失为 null）')
  const indList = data.indicatorSeries || []
  if (indList.length === 0) lines.push('缺失：未取得任何报告期的财务指标')
  for (const entry of indList) {
    lines.push('')
    lines.push(`### 报告期 ${entry.report}`)
    if (entry.indicators) {
      lines.push(safeJson(entry.indicators))
    } else {
      lines.push(`缺失：${entry.error || '指标接口未返回数据'}`)
    }
  }
  lines.push('')
  lines.push('## Wind 补充数据（与同花顺口径分开使用）')
  const wind = data.wind
  if (wind?.attempted) {
    if (wind.valuation?.ok) {
      const wv = wind.valuation
      const cur = wv.current || {}
      lines.push(`- 当前估值（Wind）：PE(TTM)=${num(cur.pe)}；PB(LF/MRQ)=${num(cur.pb)}；PS(TTM)=${num(cur.ps)}；PCF(TTM)=${num(cur.pcf)}；EV/企业倍数=${num(cur.ev)}；股息率(TTM)=${num(cur.dividendYieldPct)}%。注释：${wv.note || 'Wind 估值口径'}`)
      lines.push('| Wind 指标 | 当前值 | 3年分位 | 3年中位数 | 3年20%/80%区间 | 5年分位 | 5年中位数 | 5年20%/80%区间 |')
      lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
      for (const [key, label] of [['pe', 'PE'], ['pb', 'PB'], ['ps', 'PS'], ['pcf', 'PCF'], ['ev', 'EV/企业倍数'], ['dividendYield', '股息率']]) {
        const t = wv.trends?.[key]
        if (!t) continue
        lines.push(`| ${label} | ${t.current ?? '无定义'} | ${t.percentile3y ?? '无定义'}% | ${t.median3y ?? '无定义'} | ${t.p20_3y ?? '无定义'} / ${t.p80_3y ?? '无定义'} | ${t.percentile5y ?? '无定义'}% | ${t.median5y ?? '无定义'} | ${t.p20_5y ?? '无定义'} / ${t.p80_5y ?? '无定义'} |`)
      }
      lines.push('- 注：Wind 的 PE/PB/PS/PCF 与同花顺估值快照口径可能不同（例如 PB 为 LF/MRQ 口径）；**历史分位必须与 Wind 自己的当前值对应阅读，不要跨来源混用**。分位仅作为当前估值参照，不是历史日期分析。')
      if (wv.comparableList?.length) {
        lines.push(`- Wind 可比公司列表：${wv.comparableList.map((x) => `${x['证券简称'] || x.windCode || ''}（${x.windCode || ''}）`).join('、')}`)
      }
      if (wv.comparableRelative && Object.keys(wv.comparableRelative).length > 0) {
        lines.push(`- Wind 可比公司相对估值分析（原始字段）：${safeJson(wv.comparableRelative)}`)
      }
    } else {
      lines.push(`- Wind 估值历史数据缺失：${wind.valuation?.error || '未返回数据'}`)
    }
    if (wind.realtime?.ok) {
      lines.push(`- 总市值（Wind）：${wind.realtime.marketValueYi ?? '无定义'} 亿元；最新价：${num(wind.realtime.last)} 元；PE(TTM)：${num(wind.realtime.peTtm)}；PB：${num(wind.realtime.pb)}；股息率：${num(wind.realtime.dividendYieldPct)}%；交易时间：${wind.realtime.tradingTime || '未知'}`)
    } else {
      lines.push(`- Wind 总市值/实时行情缺失：${wind.realtime?.error || '未返回数据'}`)
    }
    if (wind.consensus?.ok) {
      const c = wind.consensus
      lines.push(`- 机构一致预期（Wind 第三方数据）：一致评级「${c.rating || '缺失'}」；评级机构数 ${c.institutionCount ?? '缺失'} 家；一致目标价 ${c.consensusTargetPrice ?? '缺失'} 元；当前价 ${c.currentPrice ?? '缺失'} 元；上涨空间 ${c.upsidePct ?? '缺失'}%。**这是第三方机构预测，不是本报告模型目标价**。`)
      if (c.forecasts && Object.keys(c.forecasts).length > 0) {
        lines.push(`- 未来财年一致预测：${Object.entries(c.forecasts).map(([k, v]) => `${k}=${v}`).join('；')}`)
      }
      if (c.ratingDetails?.length) {
        lines.push(`- 最新评级明细（最多列 8 条）：${c.ratingDetails.map((r) => `${r.date || ''} ${r.institution || ''} ${r.rating || ''}${r.targetPrice != null ? ` 目标价${r.targetPrice}` : ''}`).join('；')}`)
      }
    } else {
      lines.push(`- Wind 机构一致预期缺失：${wind.consensus?.error || '未返回数据'}`)
    }
  } else if (wind?.enabled === false) {
    lines.push('未启用：用户选择不使用 Wind MCP 补充数据；历史估值分位、总市值、机构一致预期和自动 WACC 所需数据未提供。')
  } else {
    lines.push('缺失：当前 DSH 环境未配置或无法调用 Wind MCP（wind-tools）；历史估值分位、总市值和一致预期不可用。')
  }
  lines.push('')
  lines.push('## 市场关注度代理（同花顺热榜/龙虎榜，不能等同于社交情绪）')
  const attention = data.attention
  if (attention?.ok) {
    const hot = attention.hotStock
    if (hot?.ok) {
      lines.push(`- 当日热股榜（Top100）：${hot.inTop100 ? `排名第 ${hot.rank} 位，热度 ${hot.heat ?? '未知'}，排名变化 ${hot.rankChange ?? '未知'}` : '未进入 Top100'}；榜单时间戳 ${hot.timestamp ? fmtDateTime(hot.timestamp) : '未知'}。`)
    } else if (hot?.error) lines.push(`- 当日热股榜未取得：${hot.error}`)
    const tr = attention.hotTrend
    if (tr?.ok) {
      lines.push(`- 近 30 天热榜排名走势：样本 ${tr.count} 日，最新（${tr.latestDate}）第 ${tr.latestRank} 位；区间最好第 ${tr.bestRank} 位、最差第 ${tr.worstRank} 位、平均第 ${tr.averageRank} 位。`)
    } else if (tr) lines.push(`- 近 30 天热榜排名走势：${tr.error || '无数据'}`)
    const dt = attention.dragonTiger
    if (dt) {
      lines.push(`- 龙虎榜：检查最近交易日 ${dt.checkedDates?.join('、') || '无'}；${dt.matchedCount > 0 ? `本次上榜匹配 ${dt.matchedCount} 条：${dt.matches.map((m) => `${m.date}（${m.rangeDays || '?'}日榜，净买入 ${money(m.netValue)}，涨跌幅 ${num((m.change ?? 0) * 100)}%，原因：${m.limitReason || '未提供'}）`).join('；')}` : '未出现在所检查交易日的龙虎榜股票榜中'}。`)
    }
    lines.push('- **这些是市场关注度/交易热度代理指标，不代表看多或看空情绪，不能用来推断散户—机构情绪分歧或替代社交平台数据。**')
  } else {
    lines.push(`缺失：${attention?.error || '市场关注度代理未取得'}`)
  }
  if (data.valuationScenario) lines.push(...formatValuationScenarioLines(data.valuationScenario))
  lines.push('')
  lines.push('## 分析口径提示')
  lines.push('- PEG 仅可在 PE>0、增长率口径可解释时用“PE ÷ 净利润同比增速(%)”作为简化代理并明确标注；没有有效增长率时不显示。')
  lines.push('- 行业分类与同业可比估值来自同花顺行业指数（881 级）及同业估值快照；行业口径不属于申万/中信/GICS，若样本缺失或过小必须在报告中标注。Wind 一致预期是第三方预测，须单独标注来源、机构数与日期，不得冒充本报告模型目标价。')
  lines.push('- Wind 历史估值分位必须和 Wind 自己口径的当前值对应阅读，不要与同花顺 PB/PE 混用；市场关注度代理不得写成社交情绪。')
  lines.push('- DCF/WACC/永续增长率等参数属于显式假设；只有数据包提供“情景估值（用户假设）”时才可引用其中的计算表，并须说明假设、区间、敏感性和不构成目标价；未提供时不得输出伪精确目标价。')
  lines.push('')
  lines.push('## 数据缺口与限制')
  for (const gap of data.gaps || []) lines.push(`- ${gap}`)
  return lines.join('\n')
}

export function formatNewsForAnalyst(data, { sentiment = false } = {}) {
  const news = data.news || {}
  const notices = data.notices || {}
  const lines = []
  lines.push(sentiment ? '# 新闻、公告与媒体倾向数据包（同花顺，当前时点）' : '# 新闻与公告数据包（同花顺，当前时点）')
  lines.push('')
  lines.push(basicHeader(data))
  lines.push('')
  lines.push('## 最近约 7 天个股新闻')
  lines.push(`- 窗口：${fmtDateTime(news.windowStartMs || 0)} 至 ${fmtDateTime(news.windowEndMs || 0)}；实际覆盖：${news.coverageFrom ? fmtDateTime(news.coverageFrom) : '未知'} 至 ${news.coverageTo ? fmtDateTime(news.coverageTo) : '未知'}；页数 ${news.pages || 0}${news.truncated ? '（达到最大分页上限，可能未覆盖完整窗口）' : ''}`)
  if (news.error) lines.push(`- 获取错误：${news.error}`)
  if (Array.isArray(news.items) && news.items.length > 0) {
    news.items.forEach((item, index) => {
      const title = compactSummary(item.title, 200)
      const summary = compactSummary(item.summary, 600)
      lines.push(`${index + 1}. [${fmtDateTime(item.publish_time_ms)}] ${item.source || '来源未知'}：${title}`)
      if (summary) lines.push(`   摘要：${summary}`)
      if (item.jump_url) lines.push(`   链接：${item.jump_url}`)
    })
  } else if (!news.error) lines.push('无可用新闻条目。')
  if (news.excludedUnknownTime || news.excludedAfterCutoff || news.excludedBeforeWindow) {
    lines.push(`- 过滤统计：时间缺失/无法判断 ${news.excludedUnknownTime || 0} 条，晚于冻结截止 ${news.excludedAfterCutoff || 0} 条，早于窗口 ${news.excludedBeforeWindow || 0} 条（未进入上下文）。`)
  }
  lines.push('')
  lines.push('## 最近约 7 天公告')
  lines.push(`- 页数 ${notices.pages || 0}${notices.truncated ? '（达到最大分页上限）' : ''}；公告列表仅提供发布日期（YYYY-MM-DD），没有发布时间。`)
  if (notices.error) lines.push(`- 获取错误：${notices.error}`)
  if (Array.isArray(notices.items) && notices.items.length > 0) {
    notices.items.forEach((item, index) => {
      lines.push(`${index + 1}. [${item.date || '日期未知'}] ${item.title || '（无标题）'}`)
      const detail = notices.details?.[item.seq]
      if (detail?.summaryText) lines.push(`   公告解读摘要：${compactSummary(detail.summaryText, 600)}`)
      if (item.pc_url) lines.push(`   链接：${item.pc_url}`)
    })
  } else if (!notices.error) lines.push('无可用公告条目。')
  lines.push('')
  if (sentiment && data.attention?.ok) {
    const att = data.attention
    lines.push('## 市场关注度代理（同花顺热榜/龙虎榜，不能等同于社交情绪）')
    if (att.hotStock?.ok) lines.push(`- 当日热股榜 Top100：${att.hotStock.inTop100 ? `排名第 ${att.hotStock.rank} 位` : '未进入 Top100'}；热度 ${att.hotStock.heat ?? '未知'}；排名变化 ${att.hotStock.rankChange ?? '未知'}。`)
    if (att.hotTrend?.ok) lines.push(`- 近 30 天热榜排名：最新（${att.hotTrend.latestDate}）第 ${att.hotTrend.latestRank} 位，区间最好第 ${att.hotTrend.bestRank} 位、最差第 ${att.hotTrend.worstRank} 位、平均第 ${att.hotTrend.averageRank} 位。`)
    if (att.dragonTiger) lines.push(`- 龙虎榜：检查最近交易日 ${att.dragonTiger.checkedDates?.join('、') || '无'}；上榜匹配 ${att.dragonTiger.matchedCount ?? 0} 条。`)
    lines.push('- **以上只是市场关注度/交易热度代理，不代表看多或看空情绪，不能用来替代社交平台真实讨论、KOL 观点或散户—机构分歧数据。**')
    lines.push('')
  }
  if (sentiment) {
    lines.push('## 重要限制（必须遵守）')
    lines.push('- 当前同花顺 CLI 契约没有社交平台真实讨论、KOL 观点、散户—机构情绪分歧数据；只能基于上述新闻标题、摘要和公告标题/解读分析媒体与公告倾向。')
    lines.push('- 不得编造股吧、雪球、微博等平台讨论或情绪评分；无足够输入时明确写“数据不足”，不要强制给 1–10 分或波动幅度。')
    lines.push('- 每条判断尽量对应到上面的具体新闻/公告；区分事实、媒体倾向和你的推断。')
  } else {
    lines.push('## 数据说明')
    lines.push('- 同花顺新闻接口没有日期范围参数，只能游标分页；请留意实际覆盖窗口和过滤统计。')
    lines.push('- 公告列表只有日级日期；公告详情只提供解读摘要，不提供原文全文。')
  }
  lines.push('')
  lines.push('## 数据缺口与限制')
  for (const gap of data.gaps || []) lines.push(`- ${gap}`)
  return lines.join('\n')
}

/** Compact data facts shown in the UI/report metadata. */
export function dataFacts(data) {
  return {
    thscode: data.thscode,
    ticker: data.ticker,
    stockName: data.stockName,
    capturedAt: data.capturedAt,
    latestTradingDay: data.latestTradingDay,
    snapshotTimestamp: data.snapshot?.timestamp ?? null,
    valuationTimestamp: data.valuation?.timestamp ?? null,
    bars: data.indicators?.bars ?? 0,
    windowStart: data.indicators?.start ?? null,
    windowEnd: data.indicators?.end ?? null,
    newsCount: data.news?.items?.length ?? 0,
    noticeCount: data.notices?.items?.length ?? 0,
    newsPages: data.news?.pages ?? 0,
    noticePages: data.notices?.pages ?? 0,
    gaps: data.gaps || [],
    industry: data.industry?.ok ? {
      code: data.industry.code,
      name: data.industry.name,
      peerTotal: data.industry.peerTotal,
      peerCount: data.industry.peerCount,
      peerSampleCapped: data.industry.peerSampleCapped,
      valuationOk: data.industry.valuation?.ok === true,
      valuationTimestamp: data.industry.valuation?.timestamp ?? null,
      stats: data.industry.valuation?.ok ? data.industry.valuation.stats : null,
    } : null,
    industryError: data.industryError || null,
    dividendYield: data.dividendYield ? {
      ok: data.dividendYield.ok === true,
      trailing12mPct: data.dividendYield.trailing12mPct ?? null,
      cashPerShare: data.dividendYield.cashPerShare ?? null,
      currentPrice: data.dividendYield.currentPrice ?? null,
      eventCount: data.dividendYield.eventCount ?? 0,
      error: data.dividendYield.error || null,
    } : null,
    gapDetails: data.gapDetails || [],
    wind: data.wind ? {
      enabled: typeof data.wind.enabled === 'boolean' ? data.wind.enabled : null,
      requested: typeof data.wind.requested === 'boolean' ? data.wind.requested : null,
      attempted: data.wind.attempted === true,
      skipReason: data.wind.skipReason || null,
      valuationOk: data.wind.valuation?.ok === true,
      valuationError: data.wind.valuation?.ok ? null : (data.wind.valuation?.error || null),
      current: data.wind.valuation?.ok ? data.wind.valuation.current : null,
      trends: data.wind.valuation?.ok ? data.wind.valuation.trends : null,
      realtimeOk: data.wind.realtime?.ok === true,
      realtimeError: data.wind.realtime?.ok ? null : (data.wind.realtime?.error || null),
      realtime: data.wind.realtime?.ok ? {
        marketValue: data.wind.realtime.marketValue, marketValueYi: data.wind.realtime.marketValueYi,
        last: data.wind.realtime.last, peTtm: data.wind.realtime.peTtm, pb: data.wind.realtime.pb,
        dividendYieldPct: data.wind.realtime.dividendYieldPct, tradingTime: data.wind.realtime.tradingTime,
      } : null,
      consensusOk: data.wind.consensus?.ok === true,
      consensusError: data.wind.consensus?.ok ? null : (data.wind.consensus?.error || null),
      consensus: data.wind.consensus?.ok ? {
        rating: data.wind.consensus.rating, institutionCount: data.wind.consensus.institutionCount,
        consensusTargetPrice: data.wind.consensus.consensusTargetPrice,
        currentPrice: data.wind.consensus.currentPrice, upsidePct: data.wind.consensus.upsidePct,
      } : null,
    } : null,
    attention: data.attention ? {
      ok: data.attention.ok === true,
      source: data.attention.source || null,
      hotStock: data.attention.hotStock || null,
      hotTrend: data.attention.hotTrend ? {
        ok: data.attention.hotTrend.ok, error: data.attention.hotTrend.error || null,
        window: data.attention.hotTrend.count ?? 0, latestDate: data.attention.hotTrend.latestDate || null,
        latestRank: data.attention.hotTrend.latestRank ?? null, firstRank: data.attention.hotTrend.firstRank ?? null,
        bestRank: data.attention.hotTrend.bestRank ?? null, worstRank: data.attention.hotTrend.worstRank ?? null,
        averageRank: data.attention.hotTrend.averageRank ?? null,
      } : null,
      dragonTiger: data.attention.dragonTiger ? {
        ok: data.attention.dragonTiger.ok === true, checkedDates: data.attention.dragonTiger.checkedDates || [],
        matchedCount: data.attention.dragonTiger.matchedCount ?? 0, matches: data.attention.dragonTiger.matches || [],
      } : null,
      errors: data.attention.errors || [],
    } : null,
    valuationScenario: data.valuationScenario || null,
    cliVersion: data.cliVersion,
    provenance: data.provenance || {},
  }
}

export function safeNumber(v) {
  const n = nullable(v)
  return n
}
