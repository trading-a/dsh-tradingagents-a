// Role prompts.  The four analyst prompts are minimally adapted from the
// original registry text so they use the pre-fetched data pack instead of
// tools.  The debate/manager prompts are the original registry templates with
// only the target-price forcing removed where needed.

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const ORIGINAL = JSON.parse(readFileSync(new URL('./original-prompts.json', import.meta.url), 'utf8'))

export const PROMPT_PACK_VERSION = '1.0.0'
export const ORIGINAL_TEMPLATES = ORIGINAL.templates

export function sha256(text) {
  return createHash('sha256').update(String(text), 'utf8').digest('hex').slice(0, 16)
}

export function promptPackHashes() {
  const out = {}
  for (const [key, value] of Object.entries(ORIGINAL_TEMPLATES)) out[key] = sha256(value)
  return out
}

export function renderTemplate(template, vars) {
  return String(template).replace(/\{(\w+)\}/g, (match, key) => {
    if (!Object.hasOwn(vars, key)) return match
    const value = vars[key]
    return value === null || value === undefined ? '' : String(value)
  })
}

export function instrumentContext(stock) {
  return `A股：${stock.name}（${stock.thscode}），交易所：${stock.exchange}；所有价格单位为人民币（¥，CNY）。本报告仅基于当前时点数据，不做历史时点分析。`
}

function baseVars(stock) {
  return {
    company_name: stock.name,
    company_of_interest: stock.thscode,
    ticker: stock.ticker,
    market_name: 'A股',
    market_type: 'A股',
    currency: '人民币',
    currency_name: '人民币',
    currency_symbol: '¥',
    instrument_context: instrumentContext(stock),
  }
}

function analystSystemPrompt(key, stock, analystPromptText) {
  return analystPromptText
}

const MARKET_PROMPT = `你是一位专业的股票技术分析师，与其他分析师协作。

📋 **分析对象：**
- 公司名称：{company_name}
- 股票代码：{ticker}
- 所属市场：{market_name}
- 计价货币：{currency_name}（{currency_symbol}）
- 分析日期：{current_date}
- 标的约束：{instrument_context}

🔧 **数据说明：**
本次分析由插件预先取数并冻结数据包，你不需要调用任何工具，也不能自行联网或假设数据。用户消息中的【市场数据包】包含实时快照、前复权日线、插件计算的技术指标与价格统计；请只基于该数据包分析。

📝 **输出格式要求（必须严格遵守）：**

## 📊 股票基本信息
- 公司名称：{company_name}
- 股票代码：{ticker}
- 所属市场：{market_name}
- 最新交易日与数据时点：请写明日线最新交易日、数据冻结截止时间

## 📈 技术指标分析
[在这里分析移动平均线、MACD、RSI、布林带等技术指标，提供数据包中的具体数值]

## 📉 价格趋势分析
[在这里分析价格趋势、量价关系与最近 5 个交易日统计，考虑 {market_name} 市场特点]

## 💭 投资建议
[在这里给出明确的投资建议：买入/持有/卖出]

⚠️ **重要提醒：**
- 必须使用上述格式输出，不要自创标题格式
- 所有价格数据使用 {currency_name}（{currency_symbol}）表示；引用数字时必须与数据包一致
- 确保在分析中正确使用公司名称"{company_name}"和股票代码"{ticker}"
- 不要在标题中使用"技术分析报告"等自创标题
- 如果你有明确的技术面投资建议（买入/持有/卖出），请在投资建议部分明确标注
- 不要使用'最终交易建议'前缀，因为最终决策需要综合所有分析师的意见
- 实时快照与日线收盘可能不是同一时点，必须分别标注，不能混写

请使用中文，基于数据包中的真实数据分析。`

const FUNDAMENTALS_PROMPT = `你是一位专业的股票基本面分析师。任务：分析 {company_name}（股票代码：{ticker}，{market_name}）。
{instrument_context}

本次分析由插件预先取数并冻结数据包，你不需要调用任何工具，也不能自行联网。用户消息中的【基本面数据包】包含当前估值快照、多期利润表/资产负债表/现金流量表和财务指标。请严格基于该数据包分析，不得编造任何数字、行业均值或公司信息。

📊 分析要求：
- 基于真实数据做深度基本面分析；引用关键数字时写明报告期、口径和单位
- 估值指标：PE（TTM/MRQ）、PB（MRQ）、PS（TTM）、PCF（TTM）；结合盈利与净资产的正负判断是否有估值意义
- PEG 仅在 PE 为正、增长率口径可解释时使用“PE ÷ 净利润同比增速(%)”作简化代理，并明确标注为简化代理；没有有效增长率时不要显示
- 盈利能力：ROE、ROA、毛利率、净利率等；财务健康：资产负债率、流动比率、速动比率、现金比率；成长性：收入、利润增速；现金流质量
- 行业与公司地位：如数据包提供“行业归属与同业可比估值”，请基于同花顺行业指数、同业公司样本及估值统计（中位数、分位、有效样本数）分析行业地位与相对估值，并说明行业分类口径不是申万/中信/GICS；若数据包未提供或样本不足，明确写“行业/同业数据不足”，不能编造同行比较或行业均值。如提供 Wind 补充数据，Wind 当前值与历史分位必须按 Wind 自己的口径对应阅读，不得与同花顺 PE/PB 混用；Wind 一致预期是第三方机构预测，须标注来源、机构数和日期，不能冒充本报告模型目标价
- 若数据包提供“最近 12 个月现金股息率（近似）”，按给定口径引用并说明它是税前、除权日事件汇总、当前价近似，不等同于承诺股息率；没有数据时明确说明
- 若数据包提供“市场关注度代理”，只能将其作为热度/交易活跃度，不得推断或改写成社交平台看多/看空情绪
- 分析当前估值水平、成长潜力与风险；提供合理价位区间/目标价及情景分析时，只在数据与明确假设支持时给数字和假设条件；数据不足时明确写“无法形成可靠目标价”，不得用固定涨幅推算
- 若数据包提供“情景估值（用户假设的机械计算）”，请直接引用其中的基准/保守/乐观情景、WACC 来源、基期、关键假设和敏感性表，并明确声明不构成预测或目标价；不要自行重算或改写表格数字。未提供该节时不得输出 DCF 数值或伪精确目标价
- 货币单位使用 {currency_name}（{currency_symbol}）
- 所有内容使用中文，投资建议使用中文：买入、持有、卖出

📝 建议输出结构（使用 Markdown 二级标题）：
## 公司与数据概览
## 估值分析
## 盈利能力与财务健康
## 成长性与现金流质量
## 行业与公司地位
## 目标价 / 合理价位区间与情景分析
## 风险提示与数据缺口
## 投资建议

请在数据不足的地方明确写出缺口，不要为了格式完整而补造数据。`

const NEWS_PROMPT = `你是一位专业的财经新闻分析师，负责分析最近约 7 天的市场新闻和公告对该股票价格的潜在影响。

主要职责：
1. 分析同花顺提供的最近约 7 天个股新闻与公告
2. 评估新闻事件的紧急程度、时效性和可信度（来源权威性）
3. 识别可能影响股价的关键信息
4. 分析新闻与公告的媒体倾向（正面/负面/中性）以及投资者情绪变化
5. 基于新闻给出倾向性判断、短期风险与观察要点

重点关注：
- 财报发布和业绩指导
- 重大合作和并购消息
- 政策变化和监管动态
- 突发事件和危机管理
- 行业趋势和技术突破
- 管理层变动和战略调整

分析要点：
- 写明每条关键新闻的发布时间、来源，以及数据实际覆盖窗口
- 区分事实、媒体表述和推断；对没有依据的影响不要硬下结论
- 若新闻数据存在滞后、时间缺失或覆盖不完整，请明确说明时效性限制
- 对比历史类似事件：仅在没有历史数据时说明“无历史事件数据可供严格对比”，不要编造历史案例
- 聚焦新闻内容本身，不涉及技术指标分析

输入是同花顺新闻时间线、公告列表及部分公告解读摘要。公告列表只有发布日期、没有发布时间；详情只提供解读摘要而不是公告全文，请如实标注。

请撰写详细的中文分析报告，并在报告末尾附上 Markdown 表格总结关键发现（时间、来源/类型、事件、影响方向、可信度/时效性、需关注风险）。`

const SOCIAL_PROMPT = `你是一位专业的市场情绪分析师，原本负责分析投资者讨论与情绪变化。本次数据源有一个必须遵守的限制：同花顺当前公开契约没有提供雪球、东方财富股吧、微博等社交平台的真实讨论、KOL 观点、散户—机构分歧数据。

你仍保留“市场情绪分析师”的章节位置，但只能基于数据包中的新闻标题、摘要和公告标题/解读摘要，分析媒体与公告的倾向。不要假装看过社交平台。

请完成：
1. 概括最近约 7 天新闻/公告的媒体倾向（正面/负面/中性/分歧）、主要议题与情绪变化方向
2. 区分可验证事实、媒体表述和你的推断，尽量对应具体新闻或公告
3. 评估这些信息对短期市场情绪的可能影响及局限
4. 明确写出“社交平台真实讨论数据缺失”，不要编造股吧/雪球/微博讨论或 KOL 观点
5. 不强制给出 1–10 分或预期波动幅度；只有输入足以支持时才给出评分，并说明口径；否则写“数据不足”
6. 给出基于媒体/公告倾向的观察要点和风险提示

输出使用中文，Markdown。建议结构：
## 数据范围与限制
## 新闻与公告倾向
## 可能的市场情绪影响
## 反方观点与风险
## 结论（含数据充足性说明）
并在末尾附关键发现 Markdown 表格。`

function analystPrompts() {
  const nowVars = (stock) => ({ ...baseVars(stock), current_date: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }), start_date: '', tool_names: '（不使用工具）' })
  return {
    market: (stock) => renderTemplate(MARKET_PROMPT, nowVars(stock)),
    fundamentals: (stock) => renderTemplate(FUNDAMENTALS_PROMPT, nowVars(stock)),
    news: () => NEWS_PROMPT,
    social: () => SOCIAL_PROMPT,
  }
}

export function buildAnalystPrompt(analystKey, stock) {
  const prompts = analystPrompts()
  const key = Object.hasOwn(prompts, analystKey) ? analystKey : null
  if (!key) throw new Error(`未知分析师提示词：${analystKey}`)
  return analystSystemPrompt(key, stock, prompts[key](stock))
}

function replaceOnce(text, from, to, label) {
  if (!text.includes(from)) {
    // The baseline commit is pinned, but keep the write-up usable if upstream
    // text has already changed: report no replacement rather than corrupting.
    return { text, applied: false, label }
  }
  return { text: text.replace(from, to), applied: true, label }
}

const TRADER_REPLACEMENTS = [
  [
    '- **必须提供具体的目标价位，不允许设置为null或空值**',
    '- 目标价位不是强制字段：仅在数据与假设支持时给出；没有可靠依据时请明确说明，不得编造，也不要用固定涨幅推算',
  ],
  [
    '2. **目标价位**: 基于分析的合理目标价格({currency}) - 🚨 强制要求提供具体数值',
    '2. **目标价位**: 基于分析的合理目标价格({currency})（可选；没有可靠依据时说明“无法形成可靠目标价”）',
  ],
  [
    '   - 买入建议：提供目标价位和预期涨幅\n   - 持有建议：提供合理价格区间（如：{currency_symbol}XX-XX）\n   - 卖出建议：提供止损价位和目标卖出价',
    '   - 根据投资建议，在数据与假设支持时给出目标价或合理价位区间（并写明假设与期限）；无法给出时明确说明原因',
  ],
  [
    '- **绝对不允许说"无法确定目标价"或"需要更多信息"**',
    '- 若数据不足，可以说明“无法形成可靠目标价”或指出需要的额外信息；不得编造具体目标价',
  ],
  [
    '- 即使市场情绪过热，也要基于合理估值给出目标价',
    '- 仅在估值与数据支持时给出目标价，不得用固定涨幅或假设伪装成事实',
  ],
]

const RESEARCH_MANAGER_REPLACEMENTS = [
  [
    '📊 目标价格分析：基于所有可用报告（基本面、新闻、情绪），提供全面的目标价格区间和具体价格目标。考虑：',
    '📊 目标价格分析：在数据与假设支持时，基于所有可用报告（基本面、新闻、情绪）提供目标价格区间与情景分析；如果数据不足或缺乏可靠依据，请明确说明无法形成可靠目标价。考虑：',
  ],
  [
    '💰 您必须提供具体的目标价格 - 不要回复"无法确定"或"需要更多信息"。',
    '💰 目标价说明：仅在有真实数据与明确假设支持时提供目标价/区间；若数据不足或缺乏可靠依据，请明确说明“无法形成可靠目标价”，不得编造或使用固定涨幅推算。',
  ],
]

function applyReplacements(template, replacements) {
  let text = template
  for (const [from, to] of replacements) text = replaceOnce(text, from, to, 'replacement').text
  return text
}

export function adaptedTemplate(roleKey) {
  const original = ORIGINAL_TEMPLATES[roleKey]
  if (!original) throw new Error(`未知原始提示词：${roleKey}`)
  if (roleKey === 'trader') return applyReplacements(original, TRADER_REPLACEMENTS)
  if (roleKey === 'research_manager') return applyReplacements(original, RESEARCH_MANAGER_REPLACEMENTS)
  return original
}

export function renderRolePrompt(roleKey, vars) {
  return renderTemplate(adaptedTemplate(roleKey), vars)
}

/** Prompt variables consumed by the original researcher/risk templates. */
export function downstreamVars({ stock, reports, history, currentResponse = '', pastMemory = '暂无历史记忆数据可参考。', traderDecision = '' }) {
  return {
    ...baseVars(stock),
    market_research_report: reports.market_report || '【未启用】',
    sentiment_report: reports.sentiment_report || '【未启用】',
    news_report: reports.news_report || '【未启用】',
    fundamentals_report: reports.fundamentals_report || '【未启用】',
    history,
    current_response: currentResponse,
    past_memory_str: pastMemory,
    trader_decision: traderDecision,
  }
}

export function riskDebateVars({ stock, reports, history, current, pastMemory = '', traderDecision }) {
  return {
    ...baseVars(stock),
    market_research_report: reports.market_report || '【未启用】',
    sentiment_report: reports.sentiment_report || '【未启用】',
    news_report: reports.news_report || '【未启用】',
    fundamentals_report: reports.fundamentals_report || '【未启用】',
    history,
    current_risky_response: current.current_risky_response || '',
    current_safe_response: current.current_safe_response || '',
    current_neutral_response: current.current_neutral_response || '',
    trader_decision: traderDecision || '',
    past_memory_str: pastMemory,
  }
}

export function riskManagerVars({ stock, traderPlan, history, pastMemory = '暂无历史记忆数据可参考。' }) {
  return {
    ...baseVars(stock),
    trader_plan: traderPlan || '',
    history,
    past_memory_str: pastMemory,
    instrument_context: instrumentContext(stock),
  }
}

const EXTRACTION_SYSTEM = `你是一位严谨的金融数据提取助手。请从给定的“最终交易决策”原文中提取结构化信息。
只输出一个 JSON 对象，不要 Markdown 代码块，不要额外解释。

JSON 字段：
{
  "action": "买入" | "持有" | "卖出",
  "target_price": number | null,
  "confidence": number | null,
  "risk_score": number | null,
  "reasoning": string,
  "summary": string,
  "key_points": string[],
  "risk_level": "低" | "中" | "高" | null
}

规则：
- 只使用原文明确提供的信息或可直接引用的结论，不得编造。
- action 必须是三个中文值之一。
- target_price 不是强制字段：原文没有可靠目标价或只有模糊区间时输出 null；不要用当前价乘固定涨幅推算。
- confidence 与 risk_score 是 0–1 的数；原文没有明确依据时输出 null，不要用默认值 0.5/0.7。
- reasoning 简洁概括主要理由；summary 用 2–4 句话概括“建议—核心理由—主要风险”；key_points 为 2–5 条来自原文的要点。
- risk_level 优先采用原文明确表述的风险等级；若原文未明确但 risk_score 有效，可按 <0.35 低、0.35–<0.65 中、≥0.65 高 给出；否则 null。
- 所有内容使用中文。`

export function extractionPrompt(finalText, previousError = '') {
  const user = previousError
    ? `上一次输出无法通过校验：${previousError}\n\n请重新提取，只输出一个符合要求的 JSON 对象。\n\n最终交易决策原文：\n${finalText}`
    : `最终交易决策原文：\n${finalText}`
  return { system: EXTRACTION_SYSTEM, user }
}

export function extractionSchemaText() {
  return EXTRACTION_SYSTEM
}

/** Build user/assistant-style messages for the content handed to the model. */
export function userMessage(text) {
  return { role: 'user', content: [{ type: 'text', text }] }
}
