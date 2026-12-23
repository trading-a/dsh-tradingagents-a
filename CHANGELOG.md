# 更新日志

## 1.4.1 — 2026-12-23

- 更换插件图标：侧栏图标改为「三根上升 K 线 + 星芒」；`icon.svg` 使用蓝绿渐变蜡烛与金色星芒，更贴合 A 股单股研究主题。
- 同步更新 `client.js` 的 `PanelIcon` 与插件 `icon.svg`。

## 1.4.0 — 2026-12-23

- 插件内置薄技能 `stock-research`：安装或重载插件时通过 `ctx.skills.register()` 自动注册，无需额外安装。
- 用户可在输入框用 `/` 菜单或 `/stock-research <代码或名称> [深度] [其他要求]` 显式调用；直接对话同样可用。
- 技能内容只描述 `stock_research_*` 工作流、`useWind` 约定、情景估值与数据缺口要求，不复制完整教程。
- 新增技能单元测试，README / USER_GUIDE / INSTALL / ARCHITECTURE 补充技能调用说明。

## 1.3.0 — 2026-12-23

- 新建分析表单新增「使用 Wind MCP 补充数据（可选）」复选框（默认勾选）；取消后本次分析不调用 Wind MCP，仅使用同花顺数据。
- `stock_research_start` 新增 `useWind` 参数（默认 `true`）；`run.json`、`request.json`、报告 `meta` 与 `meta.dataFacts.wind` 记录本次选择与跳过原因。
- 关闭 Wind 时，估值历史分位、总市值、机构一致预期以「未启用 Wind MCP（用户选择）」结构化缺口展示；自动 WACC 不可用，界面与接口提示直接填写 WACC（%）。
- 报告「数据来源」区分「同花顺 + Wind 补充」「已按选择关闭 Wind MCP」「Wind MCP 不可用」；手工 WACC 情景估值在无总市值时仍可计算企业价值与股权价值，并提示无法换算隐含股价。
- 同步更新 README、USER_GUIDE、INSTALL、DATA_SOURCES、ARCHITECTURE 与单元测试（16 项）。

## 1.2.2 — 2026-12-23

- 明确项目中文名为 **A股单股研究**：DSH 中文标题、侧栏入口、页面标题与中文文档导航统一使用该名称。
- 技术包名、DSH 插件条目、Client 模块 ID、API 路由与 GitHub 仓库仍为 `dsh-tradingagents-a`；英文标题为 `A-Share Single-Stock Research`。
- 更新 README、USER_GUIDE、INSTALL、LINEAGE、locale 与包版本。

## 1.2.1 — 2026-12-23

- 新增 [docs/LINEAGE.md](docs/LINEAGE.md)：说明项目血缘（TauricResearch/TradingAgents → TradingAgents-A → dsh-tradingagents-a）、上游 TradingAgents 项目介绍、与上游的边界及引用。
- README、USER_GUIDE、ARCHITECTURE、NOTICE 同步补充血缘与上游许可/非官方声明。
- 插件内置「使用教程」新增第五个标签页「项目血缘与上游」，内容由 `GET /dsh-tradingagents-a/api/guide` 读取随包文档。

## 1.2.0 — 2026-12-23

- 插件与 npm 包名统一更名为 `dsh-tradingagents-a`，与 GitHub 仓库 `trading-a/dsh-tradingagents-a` 对齐。
- 同步更新 DSH 显示标题、侧栏入口、页面标题、Client 模块 ID、API 路由 `/dsh-tradingagents-a/api`、cordis patch id、文档与示例路径。
- 包的 `homepage`、`repository`、`bugs` 指向 GitHub 仓库。

## 1.1.2 — 2026-12-23

- 教程与 README 增加前置官网入口：同花顺金融数据（https://fuyao.aicubes.cn/）与 Wind 金融数据 MCP（https://market.windalice.com/#/faq）。
- 教程弹窗标题区常驻显示两个前置官网链接；Markdown 渲染支持安全的 https 链接点击。

## 1.1.1 — 2026-12-23

- 插件界面右上角新增「使用教程」入口：弹窗内分「快速开始 / 安装与前置条件 / 使用教程 / 数据口径与限制」四个标签，直接读取随插件分发的 `README.md` 与 `docs/` 文档（`GET /dsh-tradingagents-a/api/guide`）。
- 新增教程路由与 15 项单元测试（含教程路由内容校验）。

## 1.1.0 — 2026-12-23

### P1

- 新增 Wind MCP 可选补充数据：估值历史分位（3/5 年）、总市值、机构一致预期、10 年期国债收益率与沪深 300 历史。
- Wind 调用串行化并支持 QPS 限流自动重试。
- 新增同花顺热股榜、近 30 天热榜排名走势、最近 3 个交易日龙虎榜市场关注度代理。
- 数据缺口可按 Wind 可用性动态变化；基础分析不受 Wind 缺失影响。

### P2

- 新增可选情景估值：直接填写 WACC，或填写 ERP 自动测算 WACC（Wind 无风险利率 + Blume 调整 Beta + 税后债务成本 + 市值权重）。
- 基准/保守/乐观三情景 + WACC × 永续增长率 3×3 敏感性。
- 顶部情景估值卡片、Markdown/JSON `valuation_scenario`、工具参数 `valuationAssumptions`。
- 自动 WACC 低位/高位与无效情景警告。

### 文档与开源准备

- 新增安装指南、使用教程、数据口径、架构、贡献指南、安全策略、许可证与 NOTICE。

## 1.0.0 — 2026-12-23

- 初始版本：12 个展示模块、四名分析师、多空/风险辩论、快速/深度双模型、思考等级选择、同花顺数据、行业/同业与股息率（P0）、结构化数据缺口、本地存储与 5 个 Agent 工具。
