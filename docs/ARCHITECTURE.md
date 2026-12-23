# 架构与开发说明

## 1. 目录

```text
dsh-tradingagents-a/
  index.js              Host 入口：注册工具、技能、路由、生命周期
  client.js             DSH Web Client：main + sidebar.panellist
  cordis.patch.yml      DSH bundle 插件行
  package.json          清单、engines、dsh bundle/client 声明
  src/
    common.js           常量、模块清单、Markdown 导出
    indicators.js       MA/MACD/RSI/BOLL 等指标（复刻 pandas 口径）
    hithink.js          同花顺 CLI 适配、并发控制、超时/输出上限
    industry.js         行业指数缓存、反向归属、同业估值统计
    wind.js             Wind MCP 通用工具调用适配、载荷归一化、Beta
    valuation.js        假设校验、简化 FCFF、WACC、三情景与敏感性
    data.js             当前数据冻结、行业同业、Wind、注意力、缺口
    format.js           各分析师数据包文本与 dataFacts
    prompts.js          版本化提示词、适配记录、哈希
    llm.js              DSH ctx.llm.stream 适配
    pipeline.js         显式状态机、重试、决策提取、报告落盘
    decision.js         决策 JSON 校验
    store.js            本地持久化、原子写、中断恢复
    engine.js           队列、取消、模型目录、bootstrap
    routes.js           /dsh-tradingagents-a/api 路由
    tools.js            5 个 DSH Agent 工具
    skill.js            内置薄技能 stock-research 的元数据与正文
  test/core.test.mjs    指标/提示词/存储/行业/Wind/DCF 单元测试
  scripts/              extract-prompts.py、smoke-data.mjs
  docs/                 安装、使用、数据口径、架构
```

## 2. 数据流

```text
UI / Agent tool / HTTP route
  → ResearchEngine (queue, maxConcurrent=2)
  → executePipeline (state machine)
  → collectResearchData
      ├─ HithinkClient: snapshot/history/statements/news/actions/industry/attention
      ├─ WindClient (optional): valuation/realtime/earnings/index/yield
      ├─ buildDividendYield
      ├─ selectIndustry + peer valuation statistics
      └─ computeScenarioModel (when user supplied assumptions)
  → save data-pack.json (frozen)
  → 4 analysts → bull/bear debate → research manager → trader
    → risky/safe/neutral risk debate → risk manager
    → structured decision extraction → report.json + report.md
  → public run/detail API → Client report page
```

## 3. Wind MCP 调用

- `src/wind.js` 的 `WindClient` 通过 `ctx.tools.execute` 调用 DSH 工具 `mcp__wind-tools__market_call_tool`，参数为 `{ toolName, arguments: JSON.stringify(args) }`。
- 默认工具名 `mcp__wind-tools__market_call_tool`；插件会尝试从当前 scope 的 `ctx.tools.getAll` 找到以 `wind-tools__market_call_tool` 结尾的名字。
- 新建分析表单的「使用 Wind MCP 补充数据（可选）」复选框与 `stock_research_start` 的 `useWind` 参数（默认 `true`）会写入 `run.json` / `request.json`；`useWind=false` 时 `collectResearchData` 不创建任何 Wind 请求，`wind.enabled=false`、`attempted=false`、`skipReason="user_disabled"`，相关缺口标注为「未启用 Wind MCP（用户选择）」。`/api/bootstrap` 返回 `wind.available` 供界面提示检测结果。
- 工具路径（`stock_research_start`）会把 `exec.agent` 传给 `executePipeline`，Wind 调用在发起会话的 agent 上下文中执行。Web UI 触发的运行没有 agent 上下文时，调用走 unscoped root；若 DSH 版本或授权不允许，Wind 失败会被记录为数据缺口而不是中断分析。
- 所有 Wind 调用默认串行，最小间隔 900ms；识别到 QPS/每秒/频率/429/rate-limit 类错误会自动等待并重试最多 3 次。Wind 返回文本兼容 `content[].text`、`value`、`value` JSON 等形状。
- 当前账号 `M1000037` 可用；`S0059749`、`M1000166`、`M1001110` 被账号侧剔除。不要在代码中假定所有 EDB 指标都有权限。

## 3.1 内置技能

- `index.js` 通过 `ctx.inject(['skills'], ...)` 可选注入 DSH skill 服务，并在 `effect` 中调用 `ctx.skills.register(STOCK_RESEARCH_SKILL)`；插件卸载或重载时注册随之释放。
- 技能名 `stock-research`，`invocation` 同时允许用户 `/` 调用与模型自动加载；技能正文只描述 `stock_research_*` 工作流与 `useWind` / 情景估值约定。
- 由于是运行时注册，技能随插件安装自动生效，不需要把 `SKILL.md` 复制到 `~/.dsh/skills`；若用户目录存在同名项目/用户技能，则按 DSH 的优先级规则覆盖运行时技能。

## 4. 扩展点

### 4.1 增加一个分析师

1. 在 `common.js` 的 `ANALYST_KEYS` / `ANALYST_DEFS`、`DISPLAY_MODULES` 增加 key 与顺序；
2. `format.js` 增加该角色的数据包文本；
3. `prompts.js` 增加提示词/适配变量；
4. `pipeline.js` 的分析师循环和模块提取会按 `ANALYST_KEYS` 运行；
5. `client.js` 自动读取 `/api/bootstrap` 的 analysts/modules，无需修改布局；
6. 增加单测、更新 README/DATA_SOURCES。

### 4.2 增加一个 Wind 数据接口

1. 在 `WindClient` 增加方法，使用 `this.invoke('<toolName>', args)`；
2. 在 `data.js` 的 `windTask` 阶段并发请求，并在 `wind` 对象中归一化；
3. 在 `format.js` 输出可阅读文本，在 `dataFacts` 存摘要；
4. 在 `buildGapDetails` 更新缺口（只在该数据缺失时出现）；
5. 更新 docs/DATA_SOURCES.md 和测试。

### 4.3 修改提示词

- 项目血缘：多智能体投研理念源自 [TauricResearch/TradingAgents](https://github.com/tauricresearch/tradingagents)（Apache-2.0，Tauric Research）；本工作区 TradingAgents-A 沿用其多角色流程与提示词体系；本插件是独立的 DSH 原生 JavaScript 实现，并非 Tauric Research 官方版本。详见 [LINEAGE.md](LINEAGE.md)。
- 原始基线：`src/original-prompts.json`（来自 TradingAgents-A 的 `prompt_registry.py`，Apache-2.0，基线提交 `b03da1cb41f275bd3d9b67fecc7f47c1bccfc231`）。
- 适配：`src/prompts.js`；修改后 `promptPackHashes()` 会反映在报告 `meta.promptHashes`。
- 不要绕过 `decision.js` 的校验；目标价无可靠依据时应为 `null`，不能使用固定涨幅。

## 5. 持久化与恢复

- `ResearchStore` 位于 `~/.dsh/stock-research/runs/<runId>/`，采用临时文件+rename 原子写；
- 启动时扫描遗留 `queued/running` 并标 `interrupted`；
- `request.json` 保存输入（含 `useWind` 与 `valuationAssumptions`）；`report.json` 保存 `valuation_scenario`、`data_gap_details`、`meta.dataFacts`（含 Wind 的 `enabled/attempted/skipReason` 与注意力摘要）；
- 行业缓存按 24 小时复用；过期且刷新失败时使用旧缓存并在报告中记 `industry_cache_stale` 缺口。

## 6. 测试与本地开发

```powershell
node --test test/core.test.mjs
node scripts/smoke-data.mjs 快速 600519
```

- 单测不调用 Wind MCP，只覆盖 `src/wind.js` 的归一化/Beta 纯函数和 `src/valuation.js` 的 DCF/WACC 纯函数；
- Wind MCP 集成只能在 DSH 运行时内验证（`stock_research_start` 或 UI）；
- 修改代码后，若使用 DSH `plugin_manager` 安装的链接，需要让插件重新组合/重载（`set_plugin` enabled true）才会加载 Host 端最新模块；Client 变更是否自动刷新取决于 DSH Client HMR。

## 7. 已知边界

- Host 端不引入 `@deepseek-ai/*` 运行时包，只依赖 DSH 提供的 `ctx` 服务与 Node 内置模块；
- Wind 与同花顺的估值口径不同，不能跨来源套用分位；
- 行业同业的数据覆盖限于同花顺 881 级行业与当前快照；
- P2 DCF 是简化模型，不包含完整三表预测、营运资金、租赁、摊薄、多重估值或税务细项；
- 社交平台真实情绪不在当前范围。
