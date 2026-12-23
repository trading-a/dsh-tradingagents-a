// Shared constants for the Host and the browser client.  Keep this module
// dependency-free: the Host imports it directly, while client data comes from
// the HTTP bootstrap endpoint.

export const PACKAGE_NAME = 'dsh-tradingagents-a'
export const ROUTE_PREFIX = '/dsh-tradingagents-a'
export const SCHEMA_VERSION = 1
export const PIPELINE_VERSION = '1.0.0'
export const PROMPT_VERSION = '1.0.0'
export const PROMPT_SOURCE_COMMIT = 'b03da1cb41f275bd3d9b67fecc7f47c1bccfc231'

/** Order of the analyst selection in the backend default (also graph order). */
export const ANALYST_DEFS = [
  {
    key: 'market',
    label: '市场技术分析师',
    shortLabel: '技术面',
    reportKey: 'market_report',
    description: '行情、均线、MACD、RSI、布林带与量价',
  },
  {
    key: 'fundamentals',
    label: '基本面分析师',
    shortLabel: '基本面',
    reportKey: 'fundamentals_report',
    description: '估值、盈利能力、财务健康、成长与现金流',
  },
  {
    key: 'news',
    label: '新闻分析师',
    shortLabel: '新闻',
    reportKey: 'news_report',
    description: '最近 7 天新闻、公告与事件影响',
  },
  {
    key: 'social',
    label: '市场情绪分析师',
    shortLabel: '情绪',
    reportKey: 'sentiment_report',
    description: '仅基于新闻/公告的媒体倾向；社交平台数据缺失',
  },
]

export const ANALYST_KEYS = ANALYST_DEFS.map((a) => a.key)
export const ANALYST_BY_KEY = new Map(ANALYST_DEFS.map((a) => [a.key, a]))
export const DEFAULT_ANALYSTS = ['market', 'fundamentals', 'news', 'social']

/** Original report state keys (13).  Page rendering de-duplicates to 12. */
export const CANONICAL_MODULE_KEYS = [
  'market_report',
  'sentiment_report',
  'news_report',
  'fundamentals_report',
  'bull_researcher',
  'bear_researcher',
  'research_team_decision',
  'trader_investment_plan',
  'risky_analyst',
  'safe_analyst',
  'neutral_analyst',
  'risk_management_decision',
  'final_trade_decision',
]

/** Fixed business order for the 12 visible modules after merging duplicates. */
export const DISPLAY_MODULES = [
  { key: 'market_report', title: '市场技术分析', actor: '市场分析师' },
  { key: 'sentiment_report', title: '市场情绪分析', actor: '情绪分析师' },
  { key: 'news_report', title: '新闻事件分析', actor: '新闻分析师' },
  { key: 'fundamentals_report', title: '基本面分析', actor: '基本面分析师' },
  { key: 'bull_researcher', title: '多头研究员', actor: '看多研究员' },
  { key: 'bear_researcher', title: '空头研究员', actor: '看空研究员' },
  { key: 'research_team_decision', title: '研究经理决策', actor: '研究经理' },
  { key: 'trader_investment_plan', title: '交易员计划', actor: '交易员' },
  { key: 'risky_analyst', title: '激进分析师', actor: '激进风险角色' },
  { key: 'safe_analyst', title: '保守分析师', actor: '保守风险角色' },
  { key: 'neutral_analyst', title: '中性分析师', actor: '中性风险角色' },
  { key: 'final_trade_decision', title: '最终交易决策', actor: '风控经理' },
]

/** Compatibility aliases.  Values must equal their canonical module. */
export const MODULE_ALIASES = {
  investment_plan: 'research_team_decision',
  risk_management_decision: 'final_trade_decision',
}

/** Depth matrix copied from app/services/simple_analysis_service.py. */
export const DEPTHS = {
  '快速': {
    label: '快速',
    debateRounds: 1,
    riskRounds: 1,
    memory: false,
    fundamentalTier: '基础',
    quarters: 4,
    annual: 3,
  },
  '基础': {
    label: '基础',
    debateRounds: 1,
    riskRounds: 1,
    memory: true,
    fundamentalTier: '标准',
    quarters: 4,
    annual: 3,
  },
  '标准': {
    label: '标准',
    debateRounds: 1,
    riskRounds: 2,
    memory: true,
    fundamentalTier: '标准',
    quarters: 4,
    annual: 3,
  },
  '深度': {
    label: '深度',
    debateRounds: 2,
    riskRounds: 2,
    memory: true,
    fundamentalTier: '完整',
    quarters: 8,
    annual: 5,
  },
  '全面': {
    label: '全面',
    debateRounds: 3,
    riskRounds: 3,
    memory: true,
    fundamentalTier: '全面',
    quarters: 8,
    annual: 5,
  },
}
export const DEPTH_NAMES = Object.keys(DEPTHS)
export const DEFAULT_DEPTH = '标准'

export const RUN_STATUSES = ['queued', 'running', 'completed', 'failed', 'cancelled', 'interrupted']

export function normalizeDepth(value) {
  return typeof value === 'string' && Object.hasOwn(DEPTHS, value) ? value : undefined
}

export function normalizeAnalysts(value) {
  if (value === undefined || value === null) return [...DEFAULT_ANALYSTS]
  if (!Array.isArray(value)) throw new Error('analysts 必须是分析师 key 数组')
  const selected = []
  for (const raw of value) {
    const key = typeof raw === 'string' ? raw.trim() : ''
    if (!ANALYST_BY_KEY.has(key)) throw new Error(`未知分析师：${String(raw)}（可选：${ANALYST_KEYS.join(', ')}）`)
    if (!selected.includes(key)) selected.push(key)
  }
  if (selected.length === 0) throw new Error('至少选择一名分析师')
  // Preserve the original default execution order.
  return ANALYST_KEYS.filter((key) => selected.includes(key))
}

export function moduleExists(key) {
  return DISPLAY_MODULES.some((m) => m.key === key) || Object.hasOwn(MODULE_ALIASES, key)
}

/** Build a Markdown export from the report in its original module order. */
export function renderReportMarkdown(report, modules) {
  const lines = []
  lines.push(`# ${report.stock_name || report.stock_symbol || ''}（${report.stock_symbol || ''}）研究分析报告`)
  lines.push('')
  lines.push(`- 分析模式：当前时点（不做历史时点分析）`)
  lines.push(`- 分析日期：${report.analysis_date || ''}`)
  lines.push(`- 数据冻结截止：${report.captured_at || ''}`)
  lines.push(`- 研究深度：${report.research_depth || ''}`)
  lines.push(`- 参与分析师：${(report.analysts || []).join('、')}`)
  lines.push(`- 模型：${report.model_info || ''}`)
  lines.push(`- 风险提示：本报告由模型基于公开数据生成，仅供研究参考，不构成投资建议。`)
  lines.push('')
  lines.push('## 执行摘要')
  lines.push('')
  lines.push(report.summary || '（未生成）')
  lines.push('')
  if (Array.isArray(report.key_points) && report.key_points.length > 0) {
    lines.push('## 关键要点')
    lines.push('')
    for (const point of report.key_points) lines.push(`- ${point}`)
    lines.push('')
  }
  for (const mod of modules || DISPLAY_MODULES) {
    const content = report.reports?.[mod.key]
    lines.push(`## ${mod.title}`)
    lines.push('')
    lines.push(content ? content.trim() : '（暂无内容）')
    lines.push('')
  }
  const gapDetails = Array.isArray(report.data_gap_details) ? report.data_gap_details : []
  if (gapDetails.length > 0) {
    lines.push('## 数据缺口与限制')
    lines.push('')
    const titles = new Map((modules || DISPLAY_MODULES).map((m) => [m.key, m.title]))
    for (const gap of gapDetails) {
      lines.push(`### ${gap.title || '数据限制'}（${gap.categoryLabel || gap.category || '数据限制'}）`)
      lines.push('')
      lines.push(gap.detail || '')
      lines.push('')
      if (Array.isArray(gap.affectedModules) && gap.affectedModules.length > 0) {
        lines.push(`- 影响模块：${gap.affectedModules.map((key) => titles.get(key) || key).join('、')}`)
      }
      if (gap.impact) {
        const label = gap.impact === 'high' ? '高' : gap.impact === 'medium' ? '中' : gap.impact === 'low' ? '低' : gap.impact
        lines.push(`- 影响程度：${label}`)
      }
      if (gap.status) lines.push(`- 状态：${gap.status}`)
      if (gap.action) lines.push(`- 建议：${gap.action}`)
      lines.push('')
    }
  } else if (Array.isArray(report.data_gaps) && report.data_gaps.length > 0) {
    lines.push('## 数据缺口与限制')
    lines.push('')
    for (const gap of report.data_gaps) lines.push(`- ${gap}`)
    lines.push('')
  }
  return lines.join('\n')
}
