# dsh-tradingagents-a（A股单股研究）

GitHub 仓库：https://github.com/trading-a/dsh-tradingagents-a

一个 DeepSeek Harness（DSH）原生 A 股单股研究插件。技术包名与 DSH 插件条目名为 `dsh-tradingagents-a`，中文名为 **A股单股研究**（界面标题与侧栏入口均显示此名称）。它以同花顺当前数据为主，并可在新建分析时选择是否使用 Wind MCP 补充数据，在 DSH 内运行 TradingAgents-A 风格的多角色研究流程，并生成 12 个展示模块（JSON 保留 13 个原始模块键）的研究报告。Host 端只用 JavaScript + Node 内置模块，不依赖 Python、MongoDB、Redis 或 TradingAgents-A 的 Python 运行时。

> 本项目只用于研究与技术演示，不构成投资建议。目标价/评级仅在数据与假设支持时给出；数据缺失会明确标注。

## 项目血缘与上游

本插件属于 [TauricResearch/TradingAgents](https://github.com/tauricresearch/tradingagents) 多智能体金融研究理念的下游衍生实现，血缘链为：

```text
TauricResearch/TradingAgents（上游，Apache-2.0，Tauric Research）
  └─ TradingAgents-A（本工作区，沿用多角色投研流程与提示词基线）
       └─ dsh-tradingagents-a（本插件，DSH 原生 JavaScript 独立实现）
```

TauricResearch/TradingAgents 是 Tauric Research 开源的 Agentic Finance Research 项目（Apache-2.0，论文 arXiv:2412.20138），让大模型智能体协作完成公司基本面、财报与估值、宏观、量化、风险与情景分析等研究；上游当前形态包含研究主代理、Equity Research / Macro Strategy / Quant Research / Risk Analysis 等角色与可复用 skills，只做研究、不直接下单。具体以上游官方仓库为准。

本插件**不是** Tauric Research 官方版本，也不代表其认可或背书；角色提示词基线提取自本工作区的 TradingAgents-A（`prompt_registry.py`，Apache-2.0，基线提交 `b03da1cb41f275bd3d9b67fecc7f47c1bccfc231`），插件代码为 MIT。完整的血缘、边界与引用见 [docs/LINEAGE.md](docs/LINEAGE.md)，也可以在插件内「使用教程」→「项目血缘与上游」查看。

## 功能概览

- **多角色研究流程**：市场技术、基本面、新闻、市场情绪四名分析师；多空研究辩论、研究经理、交易员；激进/保守/中性风险辩论、风控经理；结构化决策提取。
- **五档研究深度**：快速 / 基础 / 标准 / 深度 / 全面，控制辩论轮次、财报窗口和记忆开关。
- **快慢双模型 + 思考等级**：基于 DSH 模型目录，可分别选择快速模型与深度模型，并在模型声明支持时选择思考等级（如 low / medium / high）。
- **同花顺行业与同业（P0）**：`index catalog --tag industry`（881 级行业指数）+ 成分股缓存，识别主要行业与同行业公司；用 `valuation snapshot` 批量计算 PE/PB/PS/PCF 的中位数、四分位、有效样本数和本公司分位。
- **近 12 个月现金股息率（近似，P0）**：汇总过去 365 天除权日每股现金分红，再除以当前价；标注税前、事件口径、当前价近似。
- **Wind 补充数据（P1，可选但推荐；界面可勾选是否使用）**：
  - Wind 估值历史趋势：PE/PB/PS/PCF/EV/股息率的 3 年、5 年分位与区间；
  - Wind 实时总市值、最新价、PE、PB、股息率；
  - Wind 机构一致预期：一致评级、机构家数、一致目标价、未来财年预测和最新评级明细（作为第三方参考，**不是**本报告模型目标价）。
  - 新建分析表单中可取消勾选「使用 Wind MCP 补充数据」：本次仅使用同花顺数据，不会调用 Wind MCP；相关项会按用户选择关闭列入结构化数据缺口。
- **市场关注度代理（P1）**：同花顺热股榜 Top100、近 30 天个股热榜排名走势、最近 3 个交易日龙虎榜匹配。它们只代表市场关注度/交易热度，**不能替代社交平台情绪**。
- **情景估值（P2）**：可选的用户假设面板；基准/保守/乐观三情景 + WACC × 永续增长率 3×3 敏感性表。支持直接填写 WACC，或填写 ERP 后自动用 Wind 10 年期国债收益率、Blume 调整 Beta、税后债务成本与市值权重测算 WACC。
- **结构化数据缺口**：每项缺口包含来源分类、影响模块、影响程度、状态和建议；页面、JSON 与 Markdown 导出一致展示。
- **本地持久化与多入口**：DSH 左侧「A股单股研究」工作台 + 5 个 Agent 工具；运行记录保存在 `~/.dsh/stock-research/runs/<runId>/`，支持取消与 Markdown 导出。
- **内置薄技能 `/stock-research`**：随插件自动注册，无需额外安装；可在输入框打 `/` 从菜单选择，或直接输入 `/stock-research 600519 快速`，同时保留自然语言直接调用。

## 快速开始

1. **升级 DSH**：要求 DSH `^0.3.0-rc.4`（当前在 `0.3.0-rc.4` 验证）。
2. **安装同花顺数据前置插件**：在 DSH 中安装并启用 `@hithink-tech/dsh-finance`（界面名称通常为「同花顺金融数据」），连接同花顺账号并确认已连接。插件会复用该插件自带的 `@hithink-tech/hithink-finance-cli`。
3. **（可选但推荐）配置 Wind MCP**：需要你自己的 Wind 数据权限/MCP token，并把 MCP 服务器名配置为 `wind-tools`。不配置时，基础分析、行业同业、股息率仍可使用；Wind 估值历史、总市值和一致预期会显示为数据缺口。新建分析表单提供「使用 Wind MCP 补充数据（可选）」复选框，可按次选择启用或关闭。
4. **安装本插件（任选一种）**：
   - **通过仓库地址安装**：在 DSH 打开 **插件** → **添加插件**，输入 `https://github.com/trading-a/dsh-tradingagents-a.git`，点击 **安装**。
   - **克隆到本地后安装**：先执行 `git clone https://github.com/trading-a/dsh-tradingagents-a.git`，再在 DSH 打开 **插件** → **添加插件**，选择克隆得到的 `dsh-tradingagents-a` 目录并安装。
5. 在 DSH 左侧打开 **A股单股研究**，输入 A 股代码/名称，选择深度、分析师、模型与思考等级，并按需勾选或取消「使用 Wind MCP 补充数据（可选）」；需要 DCF 时展开「情景估值（可选，需填写您的假设）」，填写假设或点击「填入示例参数」（关闭 Wind 时自动 WACC 不可用，请直接填写 WACC）。点击 **开始分析**。也可以在对话中直接说「用个股研究分析 600519，快速深度」，或输入 `/stock-research 600519 快速`。
6. 分析在后台运行，可关闭页面后回来查看；完成后查看 12 个模块、关键指标、Wind 补充数据、情景估值结果与结构化数据缺口；可复制当前模块或下载 Markdown。
7. 首次使用可点击页面右上角 **「使用教程」**：插件内弹窗直接展示本 README 与 `docs/` 中的安装、使用和数据口径文档，无需离开 DSH 或打开外部文件。

更详细的安装步骤（含 Wind MCP 配置示例）见 [docs/INSTALL.md](docs/INSTALL.md)，完整使用教程见 [docs/USER_GUIDE.md](docs/USER_GUIDE.md)。

## 对话中调用

- **直接对话**：`用个股研究分析贵州茅台（600519），快速深度。`
- **显式技能**：`/stock-research 600519 快速`。输入 `/` 后可在菜单看到 `stock-research`；该技能由插件安装/重载时自动注册，不需要单独安装。
- 技能是薄指令层：它告诉模型如何调用 `stock_research_*` 工具，本身不直接执行分析；`/stock-research` 后追加的内容会作为同一条用户消息发给模型。

## 前置条件与数据来源

官方入口：

- [同花顺金融数据官网](https://fuyao.aicubes.cn/)
- [Wind 金融数据 MCP 官网 / FAQ](https://market.windalice.com/#/faq)

| 组件 | 是否必需 | 用途 | 备注 |
| --- | --- | --- | --- |
| DSH `^0.3.0-rc.4` | 必需 | Host 插件、Client 页面、Agent 工具 | 插件通过 `dsh` bundle patch 安装 |
| `@hithink-tech/dsh-finance` + 同花顺账号 | 必需 | 行情、日线、估值快照、财报、指标、新闻、公告、行业指数、公司行动、热榜/龙虎榜 | 需在同花顺插件内连接账号 |
| Wind MCP（serverName `wind-tools`） | 可选但推荐 | 历史估值分位、总市值、一致预期、10 年期国债收益率、沪深 300 指数历史 | 需要 Wind 授权；插件不附带 Wind token |
| DSH 已配置的 LLM provider/model | 必需 | 多角色分析、辩论与决策提取 | 使用 DSH 模型设置；插件不保存模型 API Key |

插件不会内置任何凭据。Wind MCP 在 DSH profile 中配置 token；同花顺账号由同花顺插件管理。请勿在 issue、截图或提交中包含 token、cookie 或账号信息。

## 口径与限制

- **仅 A 股、仅当前时点**：不提供历史日期回放、回测或 PDF 导出。P1 的历史估值分位仅用于解读当前估值，不是历史时点分析。
- **Wind 与同花顺的估值口径可能不同**：例如同一日 600519 在同花顺的 `pb_mrq` 与 Wind 的 `PB(LF/MRQ)` 可能不同。Wind 历史分位必须和 Wind 自己的当前值对应阅读；报告中来源分别标注，不静默混用。
- **生命周期/数据缺口**：社交平台真实讨论、KOL 观点、散户—机构情绪分歧当前未接入；DCF 参数是显式假设；用户不填情景假设时不生成 DCF；Wind 权限不足或 MCP 不可用时对应项标为缺口并说明。用户在新建分析表单取消勾选「使用 Wind MCP 补充数据」后，本次不会调用 Wind MCP，相关项会标注为「未启用 Wind MCP（用户选择）」，可随时重新勾选后再运行。
- **DCF 是机械测算**：简化 FCFF 与 WACC 自动测算均存在口径限制，结果对假设高度敏感，不构成目标价或预测。请阅读报告中的假设、警告与敏感性表。
- **Wind 利率指标**：当前连接账号对部分中债 10 年期指标无权限；插件默认使用有权限的 `M1000037`（中国:银行间国债到期收益率:10年）。如需其他口径，请按 [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) 调整。
- **行业分类**：采用同花顺 881 级行业指数口径，不等同于申万/中信/GICS；同业比较目前以估值倍数为主。

## 隐私与数据流

- 同花顺数据通过本机同花顺 CLI 获取；仅当勾选「使用 Wind MCP 补充数据」时，Wind 补充数据才通过 DSH 的 Wind MCP 工具获取。
- 数据包与运行记录只保存在本机 `~/.dsh/stock-research/`，不自动上传或跨设备同步。
- 选定的行情、财务、新闻/公告摘要、行业/同业、Wind 补充摘录会进入模型提示词，并发送给你在 DSH 中选择的模型 provider。
- 插件不保存模型 API Key，也不自行读取或打印 DSH 凭据；Wind MCP 调用通过 DSH 工具注册表完成。

## 文档

- [安装与前置条件（含 Wind MCP）](docs/INSTALL.md)
- [使用教程与示例](docs/USER_GUIDE.md)
- [数据来源、指标口径与缺口](docs/DATA_SOURCES.md)
- [架构与开发说明](docs/ARCHITECTURE.md)
- [项目血缘与上游 TradingAgents](docs/LINEAGE.md)
- [贡献指南](CONTRIBUTING.md)
- [安全策略](SECURITY.md)
- [更新日志](CHANGELOG.md)

## 开发与测试

```powershell
node --test test/core.test.mjs
node scripts/smoke-data.mjs 快速 600519
```

`smoke-data.mjs` 只做数据层验证（不调用 LLM）；Wind MCP 的调用只能在 DSH 插件运行时验证，Node 单测覆盖归一化、WACC/DCF 计算和缺口结构。

## 许可证与致谢

- 本插件代码采用 [MIT](LICENSE) 许可。
- 角色提示词基线提取自 TradingAgents-A 的 `tradingagents/agents/prompt_registry.py`（Apache-2.0，提交 `b03da1cb41f275bd3d9b67fecc7f47c1bccfc231`）；原始基线保存在 `src/original-prompts.json`。详见 [NOTICE](NOTICE)。
- 数据来源：同花顺金融数据 CLI、Wind MCP（如启用）。数据使用须遵守各自服务条款。

---

插件入口：Host `index.js`（工具与 `/dsh-tradingagents-a/api` 路由）、Client `client.js`（`main` + `sidebar.panellist` 槽位）。
