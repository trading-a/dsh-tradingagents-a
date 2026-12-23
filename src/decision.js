// Extract and validate the structured decision returned by the quick model.
// Missing or invalid values stay missing; no default "持有" or synthetic price
// is manufactured here.

export function parseJsonObject(text) {
  if (typeof text !== 'string') throw new Error('模型输出不是文本')
  let s = text.trim()
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
  try {
    const v = JSON.parse(s)
    if (v && typeof v === 'object' && !Array.isArray(v)) return v
  } catch {
    // Fall through to a balanced first-{ ... last-} attempt.
  }
  const first = s.indexOf('{')
  const last = s.lastIndexOf('}')
  if (first >= 0 && last > first) {
    const v = JSON.parse(s.slice(first, last + 1))
    if (v && typeof v === 'object' && !Array.isArray(v)) return v
  }
  throw new Error('输出不是 JSON 对象')
}

function numberIn01(v) {
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1) return v
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    if (Number.isFinite(n) && n >= 0 && n <= 1) return n
  }
  return null
}

function positiveNumberOrNull(v) {
  if (v === null || v === undefined || v === '') return { value: null, error: null }
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return { value: v, error: null }
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.replace(/[¥￥$元,\s]/g, ''))
    if (Number.isFinite(n) && n > 0) return { value: n, error: null }
  }
  return { value: null, error: `target_price 不是有效正数或 null：${JSON.stringify(v)}` }
}

/**
 * @returns {{ok: boolean, errors: string[], decision: object}}
 */
export function validateDecision(raw) {
  const errors = []
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const actionMap = { BUY: '买入', SELL: '卖出', HOLD: '持有', buy: '买入', sell: '卖出', hold: '持有' }
  let action = typeof obj.action === 'string' ? obj.action.trim() : ''
  action = actionMap[action] || action
  if (!['买入', '持有', '卖出'].includes(action)) {
    if (action) errors.push(`action 非法：${action}`)
    else errors.push('缺少 action')
    action = null
  }

  const targetResult = positiveNumberOrNull(obj.target_price)
  if (targetResult.error) errors.push(targetResult.error)
  const targetPrice = targetResult.value

  const confidence = numberIn01(obj.confidence)
  if (confidence === null) errors.push('confidence 缺失或不在 0–1 范围')
  const riskScore = numberIn01(obj.risk_score)
  if (riskScore === null) errors.push('risk_score 缺失或不在 0–1 范围')

  const reasoning = typeof obj.reasoning === 'string' ? obj.reasoning.trim() : ''
  if (!reasoning) errors.push('reasoning 为空')

  const summary = typeof obj.summary === 'string' ? obj.summary.trim() : ''
  if (!summary) errors.push('summary 为空')

  let keyPoints = []
  if (Array.isArray(obj.key_points)) {
    keyPoints = obj.key_points.filter((x) => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim()).slice(0, 5)
  }
  if (keyPoints.length < 2 || keyPoints.length > 5) errors.push('key_points 应为 2–5 条非空文本')

  let riskLevel = null
  if (typeof obj.risk_level === 'string' && ['低', '中', '高'].includes(obj.risk_level.trim())) {
    riskLevel = obj.risk_level.trim()
  } else if (obj.risk_level !== null && obj.risk_level !== undefined && obj.risk_level !== '') {
    errors.push(`risk_level 非法：${String(obj.risk_level)}`)
  }
  if (riskLevel === null && riskScore !== null) {
    riskLevel = riskScore < 0.35 ? '低' : riskScore < 0.65 ? '中' : '高'
  }
  if (riskLevel === null) errors.push('risk_level 缺失且无法由 risk_score 推导')

  const decision = {
    action,
    target_price: targetPrice,
    confidence,
    risk_score: riskScore,
    reasoning: reasoning || null,
    summary: summary || null,
    key_points: keyPoints,
    risk_level: riskLevel,
  }
  return { ok: errors.length === 0, errors, decision }
}

export function validateDecisionText(text) {
  try {
    return validateDecision(parseJsonObject(text))
  } catch (error) {
    return {
      ok: false,
      errors: [`无法解析为 JSON：${String(error?.message || error).slice(0, 200)}`],
      decision: validateDecision({}).decision,
    }
  }
}

export function recommendationFromDecision(decision) {
  if (!decision || !decision.action) return ''
  let text = `投资建议：${decision.action}。`
  if (typeof decision.target_price === 'number' && Number.isFinite(decision.target_price)) {
    text += `目标价格：${decision.target_price}元。`
  }
  if (decision.reasoning) text += `决策依据：${decision.reasoning}`
  return text
}
