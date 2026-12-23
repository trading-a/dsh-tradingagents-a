# 数据来源、口径与缺口

插件只做 **A 股单股、当前时点** 分析；不提供历史日期复盘、回测或 PDF。数据来源按角色与字段分别标注，不会把不同来源的估值口径静默混合。

## 1. 同花顺金融数据（主数据）

复用 `@hithink-tech/dsh-finance` 自带的 `@hithink-tech/hithink-finance-cli`，依赖 DSH profile 中的同花顺账号。主要命令：

| 用途 | CLI / 接口 |
| --- | --- |
| 标的识别 | `symbol search` |
| 当前行情快照 | `market snapshot` |
| 当前估值快照 | `valuation snapshot`（单只，或最多 100 只批量） |
| 近 365 天日线（前复权） | `market history --adjust forward` |
| 三表 | `financials income-batch` / `balance-sheet-batch` / `cash-flow-batch`（季度+年度） |
| 财务指标 | `financials indicators`（按 `fiscal_year-fiscal_period` 映射） |
| 新闻/公告 | `news stock-timeline-list`、`news notice-list`、`news notice-detail` |
| 行业归属与同业 | `index catalog --tag industry`（881 级）+ `index constituents` |
| 股息事件 | `market corporate-actions` |
| 市场关注度代理 | `special hot-stock`、`special hot-stock-trend`、`special dragon-tiger` |

### 1.1 行业与同业（P0）

- 881 级行业指数共 90 个（全目录 320 个，含 884 级）；缓存默认 24 小时，文件 `~/.dsh/stock-research/industry-cache.json`。
- 一只股票可能同时属于多个行业指数；选 **成员数最少** 的指数作为主要行业，其余记录为备选。
- 行业成员来源是当下同花顺行业指数成分，不是申万/中信/GICS；成分可能调整，缓存时间会记录。
- 同业估值：剔除自身与名称含 ST/退市的公司，最多取 60 家；对 PE(TTM)、PE(MRQ)、PB(MRQ)、PS(TTM)、PCF(TTM) 使用 **正值** 计算中位数、P25/P75、最小/最大值和本公司分位。
- 本公司分位定义：`同业中 <= 本公司当前值 的正值样本占比 × 100`（0%=同业最低，100%=最高）。
- 负值/空值保留在明细中，但不参与倍数统计（负 PE/PB/PS/PCF 不作“便宜”解读）。

### 1.2 近 12 个月现金股息率（P0，近似）

- 公式：过去 365 个自然日内、除权日 `ex_date_ms` 落在窗口内且不晚于数据冻结截止的 `dividend_per_share` 之和 ÷ 当前价 × 100%。
- 当前价优先用同花顺实时快照最新价，缺失时用最新交易日收盘价（前复权）。
- 口径：税前、按除权日事件汇总、用当前价近似；**不是**严格 TTM 会计口径，也不是承诺股息率。送股/资本公积转增数量会展示，但不转化为现金收益。
- 来源命令：`market corporate-actions`。

### 1.3 市场关注度代理（P1）

- 当日热股榜：`special hot-stock --limit 100 --period day`，若股票在 Top100 中则记录排名、热度、排名变化。
- 近 30 天排名走势：`special hot-stock-trend --thscode ... --start-date ... --end-date ...`，记录样本天数、最新/最好/最差/平均排名。
- 龙虎榜：`special dragon-tiger --board-type all --date <date>`，对最近 3 个交易日（从日线日期取）检查该股票是否出现，记录榜期、净买入、涨跌幅、原因等。
- **它们只是市场关注度/交易热度代理，不是社交情绪，不能用于推断“散户看多/看空”或“KOL 观点”。**

## 2. Wind MCP（P1/P2 补充，可选）

通过 DSH 的 `mcp__wind-tools__market_call_tool` 调用以下数据接口；插件使用 DSH 工具注册表执行调用，不直接读取或打印凭据。

新建分析表单的「使用 Wind MCP 补充数据（可选）」复选框（工具参数 `useWind`，默认 `true`）控制本次是否调用 Wind MCP：取消勾选后插件不会发起任何 Wind 请求，也不会把 Wind 接口列入 `data/provenance.json` 的 `endpoints`；报告与数据包中 `wind.enabled=false`、`wind.attempted=false`、`wind.skipReason="user_disabled"`，相关项以「未启用 Wind MCP（用户选择）」缺口展示。自动 WACC 依赖 Wind 利率、指数和总市值，关闭 Wind 时请直接填写 WACC（%）。

| 数据 | Wind 接口 | 用途 |
| --- | --- | --- |
| 估值当前与 3/5 年分位 | `stock_get_company_valuation` | PE/PB/PS/PCF/EV/股息率当前值、历史分位、区间、中位数、可比公司 |
| 实时行情 | `stock_get_realtime_analysis` | 总市值、最新价、换手率、PE/PB/股息率 |
| 机构一致预期 | `stock_get_company_earnings_estimate` | 一致评级、机构家数、一致目标价、机构预测明细与未来财年预测 |
| 沪深 300 日线 | `securities_get_trend` | 估算个股与沪深 300 的对数收益率 Beta |
| 10 年期国债收益率 | `economic_get_indicator_series`（`M1000037`） | 自动 WACC 的无风险利率 |

### 2.1 历史估值分位

- 字段来自 Wind 自身的 `自身估值趋势分析`：当前值、3 年/5 年分位、中位数、20%/80% 区间。
- Wind 的估值与同花顺 `valuation snapshot` 口径可能不同（例如 Wind PB 标注 LF/MRQ；同一日 600519 的 Wind PB 约 8.0，同花顺 `pb_mrq` 约 7.03；时点也不同）。
- **不要跨来源套用**：历史分位对应 Wind 自己的当前值。报告中 Wind 与同花顺估值分开呈现。
- 历史分位只是当前估值的参照，不是历史日期分析/回测。

### 2.2 总市值与一致预期

- 总市值取 Wind 实时 `marketvalue` 字段（例如 `19199.25亿` 解析为 `19199.25` 亿元）；同花顺快照/报表目前没有可靠总股本字段。
- 一致预期是第三方机构预测：显示一致评级、机构家数、一致目标价、当前价、上涨空间、未来财年预测和最新评级明细。**不是本报告模型目标价**。
- 当前账号在 2026-12-23 实测：Wind 请求有每秒频率限制，插件串行调用并退避重试；EDB `S0059749`、`M1000166`、`M1001110` 受限，`M1000037` 可用。

## 3. P2 情景估值口径

### 3.1 基期简化 FCFF

取最近年度利润表、资产负债表、现金流量表（按 `fiscal_year` 最大）：

```text
有效税率 = min(0.5, max(0, 所得税费用 / 利润总额))
简化 FCFF = 经营现金流净额 + 利息费用 × (1 − 有效税率) − 购建固定资产等支付的现金
净债务 = 总债务 − 现金
```

这是简化代理：未逐项调整租赁、资本化研发、营运资金变动、少数股东权益等。基期 FCFF ≤ 0 时标准 DCF 返回无效，不编造正值。

### 3.2 情景结构

- 高增长阶段：`stage1Years` 年，年增长 `stage1GrowthPct`；
- 过渡阶段：`fadeYears` 年，增长率从高增长线性过渡到永续增长 `terminalGrowthPct`；
- 永续期：终值 = 第 T 年 FCFF × (1 + gT) ÷ (WACC − gT)；
- 基准、保守、乐观三情景的机械设定：WACC ±1 个百分点、高增长 ±1 个百分点、永续增长 ±0.5 个百分点；若 WACC ≤ gT + 0.2 个百分点则情景无效；
- 3×3 敏感性：WACC 基准 ±1 个百分点 × 永续增长基准 ±0.5 个百分点，输出隐含股价；
- 隐含股价 = 当前价 × 股权价值 ÷ Wind 总市值；相对当前市值空间 = 股权价值 ÷ 总市值 − 1。若总市值缺失，则不显示隐含股价/空间。

### 3.3 WACC

- 若用户直接填写 `waccPct`，直接使用；
- 若留空且填写 `erpPct`，自动计算：
  - `Rf` = Wind EDB `M1000037` 最新值（%）；
  - `原始 Beta` = 个股与沪深 300 日对数收益率的协方差 ÷ 沪深 300 方差（使用过去约 365 天重叠交易日，至少 60+ 个样本）；
  - `使用 Beta` = `0.67 × 原始 Beta + 0.33 × 1`（Blume 调整）；
  - `Ke = Rf + Beta × ERP`；
  - `Kd = 利息费用 ÷ 总债务`（若利息费用缺失/为 0，回退 4% 并标注；等于 0 债务时自动 WACC 回退错误并要求手动填写）；
  - `WACC = E/(E+D) × Ke + D/(E+D) × Kd × (1 − 税率)`，E 使用 Wind 总市值、D 使用最近年度总债务。
- 自动 WACC 只是可复核的机械结果，不对 Beta、ERP 或债务成本的合理性作保证；报告会显示警告（如 WACC < 5% 或 > 20%）。
- **用户不填假设时不生成 DCF**；所有假设会回调到报告，可修改后重新分析。

## 4. 当前仍存在的缺口

| 缺口 | 当前处理 |
| --- | --- |
| 社交平台真实讨论、KOL 观点、散户—机构分歧 | 不编造；情绪分析师只用媒体/公告倾向 + 热榜/龙虎榜关注度代理；未来需授权数据源 |
| Wind MCP 不可用/无权限 | 历史估值分位、总市值、一致预期会显示为结构化缺口；同花顺基础分析继续 |
| 用户关闭 Wind MCP（`useWind=false`） | 不调用 Wind MCP；相关项显示为「未启用 Wind MCP（用户选择）」缺口；同花顺基础分析继续 |
| 个股季度/年度报表某些期失败 | 缺口列出对应报表与错误；插件对报表请求做一次重试 |
| 股息率/热榜/龙虎榜接口失败 | 对应项缺失并记录缺口；不阻断其他分析 |
| 行业分类为同花顺口径 | 报告中标注不是申万/中信/GICS；后续可接更标准分类 |
| DCF 假设 | 需要用户显式填写；自动 WACC 受 Wind 利率/Beta 权限与数据限制 |

## 5. 数据冻结与时间戳

- 每次运行开始时冻结 `capturedAt`；新闻/公告按冻结时点过滤；日线窗口为 `capturedAt - 365 天` 至 `capturedAt`。
- 同花顺快照时间戳、Wind `TradingTime`、行业缓存时间、Wind 估值快照时间和 DCF 计算时间分别记录在数据包/报告 `meta` 中。
- 页面元信息的「数据来源」会标明是否使用了 Wind MCP 补充数据，或本次是否由用户关闭；`data/data-pack.json` 与 `report.json` 的 `meta.dataFacts.wind` 保存 `enabled / attempted / skipReason` 供追溯。
