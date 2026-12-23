// P2: deterministic, assumption-driven three-stage FCFF scenario valuation.
// The LLM only explains the computed table; it does not do the arithmetic.

const ROUND_EPS = 1e-9

function num(value) {
  if (value === null || value === undefined || value === '') return undefined
  const n = Number(value)
  return Number.isFinite(n) ? n : NaN
}

function round(value, digits = 2) {
  return typeof value === 'number' && Number.isFinite(value) ? Number(value.toFixed(digits)) : null
}

/**
 * Validate optional user assumptions from the form/tool/API.
 * Returns null when scenario valuation is not enabled. Percent inputs are
 * percentage points (e.g. 6 means 6%).
 */
export function normalizeValuationAssumptions(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const waccPct = num(raw.waccPct)
  const erpPct = num(raw.erpPct)
  const stage1GrowthPct = num(raw.stage1GrowthPct)
  const terminalGrowthPct = num(raw.terminalGrowthPct)
  const stage1Years = num(raw.stage1Years)
  const fadeYears = num(raw.fadeYears)
  const active = [waccPct, erpPct, stage1GrowthPct, terminalGrowthPct].some((v) => v !== undefined)
    || (stage1Years !== undefined && stage1Years !== 5)
    || (fadeYears !== undefined && fadeYears !== 5)
  if (!active) return null
  for (const [label, v] of [['WACC', waccPct], ['ERP', erpPct], ['高增长增长率', stage1GrowthPct], ['永续增长率', terminalGrowthPct], ['高增长年数', stage1Years], ['过渡年数', fadeYears]]) {
    if (Number.isNaN(v)) throw new Error(`${label} 必须是数字`)
  }
  if (stage1GrowthPct === undefined) throw new Error('启用情景估值需要填写高增长增长率（%）')
  if (terminalGrowthPct === undefined) throw new Error('启用情景估值需要填写永续增长率（%）')
  if (waccPct === undefined && erpPct === undefined) throw new Error('启用情景估值需要填写 WACC（%），或填写股权风险溢价 ERP（%）以自动测算 WACC')
  const s1y = stage1Years === undefined ? 5 : Math.round(stage1Years)
  const fy = fadeYears === undefined ? 5 : Math.round(fadeYears)
  if (s1y < 1 || s1y > 15) throw new Error('高增长年数必须在 1–15 年')
  if (fy < 0 || fy > 15) throw new Error('过渡年数必须在 0–15 年')
  if (stage1GrowthPct < -20 || stage1GrowthPct > 40) throw new Error('高增长增长率需在 -20% 至 40% 之间')
  if (terminalGrowthPct < -5 || terminalGrowthPct > 8) throw new Error('永续增长率需在 -5% 至 8% 之间')
  if (waccPct !== undefined && (waccPct < 1 || waccPct > 40)) throw new Error('WACC 需在 1% 至 40% 之间')
  if (erpPct !== undefined && (erpPct < 0 || erpPct > 20)) throw new Error('ERP 需在 0% 至 20% 之间')
  return {
    waccPct, erpPct, stage1GrowthPct, terminalGrowthPct, stage1Years: s1y, fadeYears: fy,
    unit: 'percent_points',
  }
}

/** Extract the latest annual FCFF proxy and balance-sheet items from Hithink's frozen pack. */
export function extractDcfInputs(data) {
  const annual = data?.statements?.annual || {}
  const latest = (kind) => {
    const rows = Array.isArray(annual[kind]?.records) ? annual[kind].records : []
    if (!rows.length) return null
    return [...rows].sort((a, b) => (Number(b.fiscal_year) || 0) - (Number(a.fiscal_year) || 0))[0]
  }
  const income = latest('income')
  const balance = latest('balance')
  const cash = latest('cash')
  if (!income || !balance || !cash) {
    return { ok: false, error: '缺少最近年度利润表、资产负债表或现金流量表，无法计算 DCF 基期。' }
  }
  const cfo = Number(cash.act_cash_flow_net)
  const capex = Number(cash.pay_fixed_assets_etc_cash)
  const interest = Number(income.interest_expenses)
  const tax = Number(income.income_tax_expense)
  const pretax = Number(income.profit_total)
  const totalDebt = Number.isFinite(Number(balance.total_debt)) ? Number(balance.total_debt) : 0
  const cashBalance = Number.isFinite(Number(balance.cash)) ? Number(balance.cash) : 0
  if (!Number.isFinite(cfo) || !Number.isFinite(capex)) {
    return { ok: false, error: '年度经营现金流净额或购建固定资产等现金支出缺失，无法计算 DCF 基期。' }
  }
  if (!Number.isFinite(tax) || !Number.isFinite(pretax) || pretax <= 0) {
    return { ok: false, error: '利润总额或所得税费用缺失，无法计算有效税率。' }
  }
  const taxRate = Math.min(0.5, Math.max(0, tax / pretax))
  const interestExpense = Number.isFinite(interest) && interest > 0 ? interest : 0
  const fcff = cfo + interestExpense * (1 - taxRate) - capex
  return {
    ok: true,
    fiscalYear: Number(income.fiscal_year) || null,
    period: `${income.fiscal_year || '最近'} 财年`,
    cfo, capex, interestExpense, taxRate, taxRateBeforeClamp: tax / pretax, fcff,
    totalDebt, cash: cashBalance, netDebt: totalDebt - cashBalance,
    currency: income.currency || 'CNY',
    note: '简化 FCFF = 经营现金流净额 + 利息费用×(1−有效税率) − 购建固定资产等支付的现金；未逐项调整租赁、资本化研发、营运资金等全部项目。',
  }
}

function solveWacc({ assumptions, base, riskFreePct, beta, marketValue }) {
  if (assumptions.waccPct !== undefined) {
    return {
      ok: true, source: 'user', waccPct: assumptions.waccPct,
      costOfEquityPct: null, costOfDebtPct: null, afterTaxCostOfDebtPct: null,
      weightEquity: null, weightDebt: null, riskFreePct: riskFreePct ?? null, beta: beta ?? null, erpPct: assumptions.erpPct ?? null,
    }
  }
  if (riskFreePct === null || riskFreePct === undefined) return { ok: false, error: '未取得 10 年期国债收益率，无法自动测算 WACC；请直接填写 WACC。' }
  if (beta === null || beta === undefined) return { ok: false, error: '未取得有效 Beta，无法自动测算 WACC；请直接填写 WACC。' }
  if (assumptions.erpPct === undefined) return { ok: false, error: '自动测算 WACC 需要填写股权风险溢价 ERP（%）。' }
  const equity = Number(marketValue)
  if (!Number.isFinite(equity) || equity <= 0) return { ok: false, error: '缺少 Wind 总市值，无法自动测算 WACC；请直接填写 WACC。' }
  const debt = Math.max(0, base.totalDebt || 0)
  if (debt <= 0) return { ok: false, error: '公司总债务为 0 或缺失，无法用目标资本结构测算 WACC；请直接填写 WACC。' }
  const weightEquity = equity / (equity + debt)
  const weightDebt = debt / (equity + debt)
  const costOfDebt = base.interestExpense > 0 ? Math.min(0.3, base.interestExpense / debt) : 0.04
  const rf = riskFreePct / 100
  const erp = assumptions.erpPct / 100
  const ke = rf + beta * erp
  const kdAfterTax = costOfDebt * (1 - base.taxRate)
  const wacc = weightEquity * ke + weightDebt * kdAfterTax
  return {
    ok: true, source: 'computed',
    waccPct: wacc * 100, costOfEquityPct: ke * 100, costOfDebtPct: costOfDebt * 100,
    afterTaxCostOfDebtPct: kdAfterTax * 100, weightEquity: weightEquity * 100, weightDebt: weightDebt * 100,
    riskFreePct, beta, erpPct: assumptions.erpPct,
    costOfDebtFallback: !(base.interestExpense > 0),
  }
}

function dcfAt({ base, waccPct, stage1GrowthPct, terminalGrowthPct, stage1Years, fadeYears }) {
  const wacc = waccPct / 100
  const g1 = stage1GrowthPct / 100
  const gT = terminalGrowthPct / 100
  if (wacc <= gT + 0.002) return { ok: false, error: 'WACC 必须高于永续增长率至少 0.2 个百分点' }
  let fcf = base.fcff
  let pv = 0
  let year = 0
  for (let i = 0; i < stage1Years; i++) {
    year += 1
    fcf *= (1 + g1)
    pv += fcf / Math.pow(1 + wacc, year)
  }
  for (let i = 1; i <= fadeYears; i++) {
    year += 1
    const g = g1 + (gT - g1) * (i / (fadeYears + 1))
    fcf *= (1 + g)
    pv += fcf / Math.pow(1 + wacc, year)
  }
  const tv = fcf * (1 + gT) / (wacc - gT)
  const pvTv = tv / Math.pow(1 + wacc, year)
  const enterpriseValue = pv + pvTv
  const equityValue = enterpriseValue - base.netDebt
  return {
    ok: true, waccPct, stage1GrowthPct, terminalGrowthPct,
    enterpriseValue, equityValue, pvExplicit: pv, pvTerminal: pvTv,
    terminalValueSharePct: enterpriseValue > 0 ? (pvTv / enterpriseValue) * 100 : null,
  }
}

/**
 * Compute base/optimistic/conservative scenarios and a 3×3 sensitivity grid
 * from user assumptions plus the frozen DCF base and Wind-derived inputs.
 */
export function computeScenarioModel({
  base, assumptions, riskFreePct = null, beta = null,
  marketValue = null, marketPrice = null, betaInfo = null, riskFreeInfo = null,
}) {
  if (!base?.ok) return { ok: false, error: base?.error || 'DCF 基期数据不足' }
  if (!assumptions) return { ok: false, error: '未提供估值假设' }
  if (base.fcff <= 0) return { ok: false, error: '基期简化 FCFF 非正，标准 DCF 不适用；本插件不编造永续正值。', base }
  const waccInfo = solveWacc({ assumptions, base, riskFreePct, beta, marketValue })
  if (!waccInfo.ok) return { ok: false, error: waccInfo.error, base }
  if (waccInfo.waccPct <= assumptions.terminalGrowthPct + 0.2) {
    return { ok: false, error: 'WACC 必须高于永续增长率至少 0.2 个百分点。', base, wacc: waccInfo }
  }
  const waccBase = waccInfo.waccPct
  const scenariosInput = [
    { name: '保守', waccPct: waccBase + 1, stage1GrowthPct: assumptions.stage1GrowthPct - 1, terminalGrowthPct: assumptions.terminalGrowthPct - 0.5 },
    { name: '基准', waccPct: waccBase, stage1GrowthPct: assumptions.stage1GrowthPct, terminalGrowthPct: assumptions.terminalGrowthPct },
    { name: '乐观', waccPct: waccBase - 1, stage1GrowthPct: assumptions.stage1GrowthPct + 1, terminalGrowthPct: assumptions.terminalGrowthPct + 0.5 },
  ]
  const scenarios = []
  for (const s of scenariosInput) {
    const r = dcfAt({ base, ...s, stage1Years: assumptions.stage1Years, fadeYears: assumptions.fadeYears })
    if (!r.ok) { scenarios.push({ name: s.name, ...s, ok: false, error: r.error }); continue }
    const ev = r.enterpriseValue
    const eq = r.equityValue
    const comparable = Number.isFinite(Number(marketValue)) && Number(marketValue) > 0
    const impliedPrice = comparable && Number.isFinite(Number(marketPrice)) && Number(marketPrice) > 0
      ? Number(marketPrice) * eq / Number(marketValue) : null
    const upsidePct = comparable ? (eq / Number(marketValue) - 1) * 100 : null
    scenarios.push({
      name: s.name, ok: true, waccPct: round(s.waccPct, 3), stage1GrowthPct: s.stage1GrowthPct, terminalGrowthPct: s.terminalGrowthPct,
      enterpriseValueYi: round(ev / 1e8, 2), equityValueYi: round(eq / 1e8, 2),
      impliedPrice: round(impliedPrice, 2), upsidePct: round(upsidePct, 2),
      terminalValueSharePct: round(r.terminalValueSharePct, 2),
    })
  }
  const baseScenario = scenarios.find((s) => s.name === '基准')
  if (!baseScenario?.ok) return { ok: false, error: baseScenario?.error || '基准情景无效', base, wacc: waccInfo }
  const waccAxis = [round(waccBase - 1, 3), round(waccBase, 3), round(waccBase + 1, 3)]
  const growthAxis = [round(assumptions.terminalGrowthPct - 0.5, 3), round(assumptions.terminalGrowthPct, 3), round(assumptions.terminalGrowthPct + 0.5, 3)]
  const sensitivity = []
  for (const w of waccAxis) {
    const row = { waccPct: w, cells: [] }
    for (const g of growthAxis) {
      const r = dcfAt({ base, waccPct: w, stage1GrowthPct: assumptions.stage1GrowthPct, terminalGrowthPct: g, stage1Years: assumptions.stage1Years, fadeYears: assumptions.fadeYears })
      let impliedPrice = null
      let upsidePct = null
      if (r.ok && Number.isFinite(Number(marketValue)) && Number(marketValue) > 0) {
        impliedPrice = Number(marketPrice) > 0 ? round(Number(marketPrice) * r.equityValue / Number(marketValue), 2) : null
        upsidePct = round((r.equityValue / Number(marketValue) - 1) * 100, 2)
      }
      row.cells.push({ terminalGrowthPct: g, ok: r.ok, impliedPrice, upsidePct, error: r.ok ? undefined : r.error })
    }
    sensitivity.push(row)
  }
  const warnings = []
  const hasMarketValue = Number.isFinite(Number(marketValue)) && Number(marketValue) > 0
  if (waccInfo.source === 'computed') {
    if (waccBase < 5) warnings.push(`自动测算 WACC 仅 ${round(waccBase, 2)}%，处于较低水平，结果对折现率高度敏感；请检查 ERP/Beta 假设，或直接填写 WACC。`)
    if (waccBase > 20) warnings.push(`自动测算 WACC 为 ${round(waccBase, 2)}%，处于较高水平，请检查 ERP/Beta 与债务成本假设。`)
  }
  if (!hasMarketValue) warnings.push('未取得总市值（Wind MCP 未启用或不可用），无法换算隐含股价或相对当前市值的上涨空间；仅输出企业价值与股权价值。')
  if (scenarios.some((s) => !s.ok)) warnings.push('部分机械情景因 WACC 未高于永续增长率至少 0.2 个百分点而无效。')
  return {
    ok: true,
    assumptions: { ...assumptions, waccPct: round(waccBase, 3) },
    wacc: { ...waccInfo, waccPct: round(waccBase, 3), costOfEquityPct: round(waccInfo.costOfEquityPct, 3), costOfDebtPct: round(waccInfo.costOfDebtPct, 3), afterTaxCostOfDebtPct: round(waccInfo.afterTaxCostOfDebtPct, 3), weightEquity: round(waccInfo.weightEquity, 2), weightDebt: round(waccInfo.weightDebt, 2), riskFreePct: round(waccInfo.riskFreePct, 3), erpPct: round(waccInfo.erpPct, 3) },
    riskFreeInfo: riskFreeInfo || null,
    betaInfo: betaInfo || null,
    base: {
      fiscalYear: base.fiscalYear, period: base.period, fcffYi: round(base.fcff / 1e8, 2), cfoYi: round(base.cfo / 1e8, 2), capexYi: round(base.capex / 1e8, 2), interestExpenseYi: round(base.interestExpense / 1e8, 2),
      taxRatePct: round(base.taxRate * 100, 2), totalDebtYi: round(base.totalDebt / 1e8, 2), cashYi: round(base.cash / 1e8, 2), netDebtYi: round(base.netDebt / 1e8, 2),
      note: base.note,
    },
    market: { marketValue: Number.isFinite(Number(marketValue)) ? Number(marketValue) : null, marketValueYi: Number.isFinite(Number(marketValue)) ? round(Number(marketValue) / 1e8, 2) : null, price: Number.isFinite(Number(marketPrice)) ? Number(marketPrice) : null },
    scenarios, sensitivity, growthAxis,
    warnings,
    disclaimer: '情景估值是基于用户填写假设的机械敏感性测算，不是公司预测、投资建议或可靠目标价；更换任一假设会改变结果。',
  }
}
