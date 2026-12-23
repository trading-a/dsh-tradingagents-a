// Thin skill bundled with the plugin. It is registered through ctx.skills at
// plugin load, so installing/reloading the plugin also installs the skill —
// users do not need a separate skill installation step.

const CONTENT = [
  '# A股单股研究',
  '',
  '当用户输入 `/stock-research <代码或名称> [深度] [其他要求]`，或明确要求分析某只 A 股时，使用本插件提供的 `stock_research_*` 工具。',
  '',
  '## 工作流',
  '1. 解析标的与要求：默认研究深度为「标准」，四名分析师全部启用，`useWind=true`。',
  '2. 调用 `stock_research_start` 创建任务，记住返回的 `runId`。任务在后台运行，不要同步等待完成。',
  '3. 按需调用 `stock_research_status` 查询进度；完成后用 `stock_research_get_report` 读取报告概览。',
  '4. 需要某个模块全文时，再调用 `stock_research_get_report` 并传 `module`（如 `final_trade_decision`、`fundamentals_report`）。历史报告用 `stock_research_list_reports`，取消任务用 `stock_research_cancel`。',
  '',
  '## 约定',
  '- 用户要求不使用 Wind MCP 时传 `useWind=false`；未指定则默认 `true`。关闭 Wind 后自动 WACC 不可用，应提示用户直接填写 WACC（%）。',
  '- 情景估值只在用户给出假设时传入 `valuationAssumptions`；不要编造 WACC、增长率或目标价。',
  '- 报告中的数据缺口要如实说明；不要编造缺失数据。',
  '- 创建任务后先告知用户 `runId` 和后台运行状态，再按需要查询进度或读取报告。',
].join('\n')

export const STOCK_RESEARCH_SKILL = {
  name: 'stock-research',
  description: 'A股单股研究：用 stock_research_* 工具发起分析、查询进度并读取报告。',
  whenToUse: '用户要求分析某只 A 股、查询单股研究进度、查看历史研究报告，或输入 /stock-research 时。',
  source: 'runtime',
  invocation: { modelInvocable: true, userInvocable: true },
  content: CONTENT,
}

export function registerStockResearchSkill(skills) {
  return skills.register(STOCK_RESEARCH_SKILL)
}
