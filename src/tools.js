// DSH agent tools registered on the Host.  They call the same ResearchEngine
// as the Web workbench, so agent and UI share one durable run store.

import {
  ANALYST_KEYS, ANALYST_DEFS, CANONICAL_MODULE_KEYS, DEPTH_NAMES, DEPTHS,
  DISPLAY_MODULES, MODULE_ALIASES,
} from './common.js'

const STATUS_LABELS = {
  queued: '排队中', running: '运行中', completed: '已完成',
  failed: '失败', cancelled: '已取消', interrupted: '已中断',
}
function statusLabel(s) { return STATUS_LABELS[s] || s || '未知' }

function modelSchema(description) {
  return {
    type: 'object',
    additionalProperties: false,
    description,
    properties: {
      provider: { type: 'string', description: 'DSH 模型 provider route（默认继承 DSH 当前默认模型）' },
      model: { type: 'string', description: '模型 id（默认继承 DSH 当前默认模型）' },
      reasoningEffort: { type: 'string', description: '可选推理强度，例如 low/medium/high' },
    },
  }
}

function textOutput(args, value) {
  const text = typeof value === 'string' ? value : value?.text
  return [{ type: 'text', text: text || '' }]
}

function registerTool(ctx, definition) {
  ctx.effect(() => {
    const dispose = ctx.tools.register(definition)
    return typeof dispose === 'function' ? dispose : () => {}
  }, `dsh-tradingagents-a: tool ${definition.name}`)
}

function runLine(run) {
  const stock = run.stockName ? `${run.stockName}（${run.thscode || run.ticker || ''}）` : (run.symbolQuery || '未知标的')
  const pct = typeof run.progress === 'number' ? ` ${run.progress}%` : ''
  const err = run.error ? `｜错误：${String(run.error).slice(0, 180)}` : ''
  const result = run.status === 'completed' && run.incomplete ? '｜报告不完整' : ''
  return `- ${run.runId}｜${statusLabel(run.status)}｜${stock}｜${run.researchDepth}${run.incomplete ? '｜提取不完整' : ''}${run.error ? err : ''}\n  阶段：${run.currentStage || '—'}${pct}｜tokens ${run.tokensUsed || 0}｜创建于 ${run.createdAt ? new Date(run.createdAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) : '未知'}`
}

export function registerTools(ctx, engine) {
  registerTool(ctx, {
    name: 'stock_research_start',
    description: '发起一次 A 股单股研究（仅当前行情/当前数据，不做历史时点分析）。'
      + '返回 runId 后立即结束工具调用，任务在后台运行；之后用 stock_research_status 查询进度、stock_research_get_report 读取报告。'
      + '默认四名分析师、标准深度、继承 DSH 当前默认模型；可用 quickModel/deepModel 指定双模型。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        symbol: { type: 'string', description: 'A 股代码或名称，例如 600519 / 600519.SH / 贵州茅台' },
        researchDepth: { type: 'string', enum: DEPTH_NAMES, description: '研究深度：快速/基础/标准/深度/全面，默认标准' },
        analysts: { type: 'array', items: { type: 'string', enum: ANALYST_KEYS }, description: '参与分析的分析师 key：market/fundamentals/news/social；默认四名全部启用' },
        useWind: { type: 'boolean', description: '是否使用 Wind MCP 补充数据（估值历史分位、总市值、机构一致预期，以及自动 WACC 所需的无风险利率与 Beta）。默认 true；设为 false 时本次仅使用同花顺数据，不调用 Wind MCP。' },
        quickModel: modelSchema('快速模型（分析师、辩论、交易员、风控角色、决策提取）'),
        deepModel: modelSchema('深度模型（研究经理、风控经理）'),
        valuationAssumptions: {
          type: 'object',
          additionalProperties: false,
          description: '可选 P2 情景估值假设；不填则不生成 DCF。WACC 与 ERP 二选一（填 WACC 直接用；只填 ERP 时自动用 Wind 无风险利率、Beta 和税后债务成本测算 WACC，需要启用 Wind MCP）。百分比传百分点数字（例如 6 表示 6%）。',
          properties: {
            waccPct: { type: 'number', description: '用户指定 WACC（%），如 8.5' },
            erpPct: { type: 'number', description: '股权风险溢价假设（%），自动 WACC 时使用，如 6' },
            stage1Years: { type: 'integer', description: '高增长阶段年数，默认 5' },
            stage1GrowthPct: { type: 'number', description: '高增长阶段年增长率（%），开启情景估值时必填' },
            fadeYears: { type: 'integer', description: '线性过渡阶段年数，默认 5' },
            terminalGrowthPct: { type: 'number', description: '永续增长率（%），开启情景估值时必填' },
          },
        },
      },
      required: ['symbol'],
    },
    output: { schema: {}, render: textOutput },
    async execute(args, exec) {
      await engine.ready
      const run = await engine.startAnalysis(args || {}, { agent: exec?.agent })
      return {
        text: [
          `已创建当前时点研究任务：${run.runId}`,
          `标的：${run.symbolQuery}；深度：${run.researchDepth}；分析师：${run.analysts.join('、')}`,
          `Wind MCP 补充数据：${run.useWind === false ? '不使用（仅同花顺数据）' : '使用（不可用时相关项标记为缺口）'}`,
          `状态：${statusLabel(run.status)}。任务将在后台运行（标准深度通常约 16 次模型调用，需要数分钟）。`,
          `查询进度：stock_research_status({ runId: "${run.runId}" })`,
          `读取报告：stock_research_get_report({ runId: "${run.runId}" })`,
        ].join('\n'),
      }
    },
  })

  registerTool(ctx, {
    name: 'stock_research_status',
    description: '查询单股研究任务的阶段、进度、错误和是否可读报告。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        runId: { type: 'string', description: 'stock_research_start 返回的 runId' },
      },
      required: ['runId'],
    },
    output: { schema: {}, render: textOutput },
    async execute(args) {
      await engine.ready
      const run = await engine.store.loadRun(args.runId)
      if (!run) return { text: `任务不存在：${args.runId}` }
      const pub = engine.publicRun(run)
      const lines = [
        `任务 ${pub.runId}：${statusLabel(pub.status)}${pub.incomplete ? '（报告结构化提取不完整）' : ''}`,
        runLine(pub).split('\n')[1] || '',
        `标的：${pub.stockName ? `${pub.stockName}（${pub.thscode || pub.ticker}）` : (pub.symbolQuery || '解析中')}`,
        `深度：${pub.researchDepth}；分析师：${(pub.analysts || []).join('、')}`,
        `报告可读：${pub.reportReady ? '是' : '否'}`,
      ]
      if (pub.latestTradingDay) lines.push(`最新交易日：${pub.latestTradingDay}`)
      if (pub.startedAt) lines.push(`开始：${new Date(pub.startedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`)
      if (pub.completedAt) lines.push(`结束：${new Date(pub.completedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`)
      if (pub.error) lines.push(`错误：${pub.error}`)
      if (pub.warnings?.length) lines.push(`提醒：${pub.warnings.join('；')}`)
      if (Array.isArray(pub.stages) && pub.stages.length) {
        const last = pub.stages.slice(-3)
        lines.push('最近阶段：')
        for (const s of last) lines.push(`- ${s.label}：${statusLabel(s.status)}${s.detail ? `（${s.detail}）` : ''}${s.error ? `（${s.error}）` : ''}`)
      }
      return { text: lines.filter(Boolean).join('\n') }
    },
  })

  registerTool(ctx, {
    name: 'stock_research_cancel',
    description: '取消排队中或运行中的单股研究任务；已完成的报告不会被删除。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        runId: { type: 'string', description: '要取消的 runId' },
      },
      required: ['runId'],
    },
    output: { schema: {}, render: textOutput },
    async execute(args) {
      await engine.ready
      const run = await engine.cancel(args.runId)
      return { text: `任务 ${run.runId}：${statusLabel(run.status)}。${run.status === 'cancelled' ? '已取消，已完成阶段和已有报告仍保留。' : '任务已处于终态，无需取消。'}` }
    },
  })

  registerTool(ctx, {
    name: 'stock_research_list_reports',
    description: '分页/筛选列出本地保存的单股研究报告任务，按创建时间倒序。可按股票（代码或名称）和状态筛选。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        symbol: { type: 'string', description: '按股票代码/名称筛选（模糊匹配）' },
        status: { type: 'string', description: '按任务状态筛选：queued/running/completed/failed/cancelled/interrupted' },
        limit: { type: 'integer', description: '最多返回条数，默认 10，最大 50' },
      },
    },
    output: { schema: {}, render: textOutput },
    async execute(args = {}) {
      await engine.ready
      const limit = Math.min(50, Math.max(1, Number(args.limit) || 10))
      const runs = engine.listRuns({ symbol: args.symbol, status: args.status }).slice(0, limit)
      if (!runs.length) return { text: '暂无匹配的单股研究任务。' }
      return { text: [`共找到 ${runs.length} 条（最多显示 ${limit} 条）：`, ...runs.map(runLine)].join('\n') }
    },
  })

  registerTool(ctx, {
    name: 'stock_research_get_report',
    description: '读取单股研究报告。未指定 module 时返回元信息、摘要、关键指标和 12 个模块索引（避免一次塞满上下文）；'
      + '指定 module 时返回该模块完整 Markdown 正文。可用模块 key：market_report, sentiment_report, news_report, fundamentals_report, '
      + 'bull_researcher, bear_researcher, research_team_decision, trader_investment_plan, risky_analyst, safe_analyst, neutral_analyst, final_trade_decision。'
      + '报告 JSON 保留 13 个原始键（risk_management_decision 与 final_trade_decision 同文，页面合并展示）；investment_plan 是研究经理决策别名。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        runId: { type: 'string', description: '报告对应的 runId' },
        module: { type: 'string', description: '可选：要读取的模块 key（支持上述 12 个键及两种兼容别名）' },
      },
      required: ['runId'],
    },
    output: { schema: {}, render: textOutput },
    async execute(args) {
      await engine.ready
      const detail = await engine.getRunDetail(args.runId)
      if (!detail) return { text: `任务不存在：${args.runId}` }
      const { run, report } = detail
      if (!report) {
        const why = run.status === 'failed' || run.status === 'cancelled' || run.status === 'interrupted'
          ? `任务${statusLabel(run.status)}：${run.error || ''}`
          : `报告尚未生成，当前阶段：${run.currentStage || '—'}（${run.progress || 0}%）`
        return { text: why }
      }
      if (args.module) {
        let key = String(args.module).trim()
        if (Object.hasOwn(MODULE_ALIASES, key)) key = MODULE_ALIASES[key]
        if (key === 'investment_plan') key = 'research_team_decision'
        const meta = DISPLAY_MODULES.find((m) => m.key === key)
        if (!meta) return { text: `未知模块：${args.module}。可用：${DISPLAY_MODULES.map((m) => m.key).join(', ')}` }
        const content = report.reports?.[key] || '（无内容）'
        return { text: `# ${meta.title}（${meta.actor}）\n\n${content}` }
      }
      const conf = typeof report.confidence_score === 'number' ? `${Math.round(report.confidence_score * 100)}%` : '未提取到'
      const decision = report.decision || {}
      const lines = [
        `# ${report.stock_name || ''}（${report.stock_symbol || ''}）单股研究报告`,
        `- runId：${report.runId || args.runId}；报告状态：${report.status === 'completed' ? '完成' : '不完整'}${report.extraction?.complete === false ? '（结构化决策提取不完整）' : ''}`,
        `- 分析日期：${report.analysis_date || ''}；数据冻结截止：${report.captured_at_text || report.captured_at || ''}；最新交易日：${report.latest_trading_day || '未知'}`,
        `- 研究深度：${report.research_depth || ''}；参与分析师：${(report.analysts || []).join('、')}`,
        `- 模型：${report.model_info || ''}`,
        `- 耗时：${report.execution_time ?? '未知'} 秒；tokens：${report.tokens_used ?? '未知'}`,
      ]
      const windFact = report.meta?.dataFacts?.wind
      const scenario = report.valuation_scenario
      if (windFact?.attempted) {
        lines.push('', '## Wind 补充数据（第三方）')
        if (windFact.valuationOk) {
          const pe = windFact.trends?.pe || {}
          lines.push(`- 估值历史分位：PE(TTM) 当前 ${pe.current ?? '—'}，3年分位 ${pe.percentile3y ?? '—'}%，5年分位 ${pe.percentile5y ?? '—'}%；PB 当前 ${windFact.current?.pb ?? '—'}，3年分位 ${windFact.trends?.pb?.percentile3y ?? '—'}%，5年分位 ${windFact.trends?.pb?.percentile5y ?? '—'}%（Wind 自身口径）。`)
        } else lines.push(`- 估值历史分位：未取得（${windFact.valuationError || 'Wind 不可用'}）`)
        if (windFact.realtimeOk) lines.push(`- 总市值（Wind）：${windFact.realtime?.marketValueYi ?? '—'} 亿元；最新价 ${windFact.realtime?.last ?? '—'} 元。`)
        else lines.push(`- 总市值：未取得（${windFact.realtimeError || 'Wind 不可用'}）`)
        if (windFact.consensusOk) lines.push(`- 机构一致预期（第三方，不是本报告目标价）：${windFact.consensus?.rating || '—'}；${windFact.consensus?.institutionCount ?? '—'} 家；一致目标价 ${windFact.consensus?.consensusTargetPrice ?? '—'} 元。`)
        else lines.push(`- 一致预期：未取得（${windFact.consensusError || 'Wind 不可用'}）`)
      } else if (windFact?.enabled === false) {
        lines.push('', '## Wind 补充数据（第三方）', '- 本次未使用 Wind MCP 补充数据（用户选择关闭）。')
      }
      if (scenario) {
        lines.push('', '## 情景估值（用户假设的机械测算，不是预测或目标价）')
        if (scenario.ok) {
          lines.push(`- 基准 WACC ${scenario.wacc?.waccPct ?? '—'}%（${scenario.wacc?.source === 'user' ? '用户填写' : '自动测算'}）；基期 ${scenario.base?.period || '—'}；简化 FCFF ${scenario.base?.fcffYi ?? '—'} 亿元。`)
          for (const s of scenario.scenarios || []) lines.push(`- ${s.name}：${s.ok ? `隐含股价 ${s.impliedPrice ?? '—'} 元，相对当前市值 ${s.upsidePct ?? '—'}%` : `无效（${s.error || ''}）`}`)
          if (scenario.warnings?.length) lines.push(`- 警告：${scenario.warnings.join('；')}`)
          lines.push('- 完整假设、基期与敏感性表见基本面模块或 report.json 的 valuation_scenario。')
        } else lines.push(`- 未生成：${scenario.error || '数据不足'}`)
      }
      lines.push(
        '',
        '## 关键指标',
        `- 投资建议：${decision.action || '未提取到'}`,
        `- 目标价：${typeof decision.target_price === 'number' ? `${decision.target_price} 元` : '未形成可靠目标价'}`,
        `- 置信度：${conf}`,
        `- 风险等级：${report.risk_level || '未提取到'}（risk_score：${typeof decision.risk_score === 'number' ? decision.risk_score : '未提取到'}）`,
        `- 摘要：${report.summary || '（未生成）'}`,
        '',
        '## 关键要点',
        ...(report.key_points?.length ? report.key_points.map((p) => `- ${p}`) : ['- （无）']),
        '',
        '## 12 个展示模块（JSON 保留 13 个原始键，风控模块同文合并）',
        ...DISPLAY_MODULES.map((m, i) => `${i + 1}. ${m.key}｜${m.title}｜${String(report.reports?.[m.key] || '').length} 字符`),
        '',
        `## 数据缺口（${report.data_gaps?.length || 0} 项）`,
        ...(report.data_gaps || []).slice(0, 12).map((g) => `- ${g}`),
        '',
        `需要阅读某个模块时调用 stock_research_get_report({ runId: "${args.runId}", module: "<key>" })。`,
      )
      return { text: lines.join('\n') }
    },
  })

}
