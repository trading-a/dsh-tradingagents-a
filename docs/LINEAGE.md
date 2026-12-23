# 项目血缘与上游 TradingAgents

## 上游项目简介

[TauricResearch/TradingAgents](https://github.com/tauricresearch/tradingagents) 是 **Tauric Research** 开源的 Agentic Finance Research（智能体金融研究）项目，采用 Apache-2.0 许可，相关论文为 [TradingAgents: Multi-Agents LLM Financial Trading Framework](https://arxiv.org/abs/2412.20138)，官网为 [tauric.ai](https://tauric.ai/)。

上游项目通过大模型智能体分工协作完成金融研究：其当前 README 将其描述为研究主代理配合 **Equity Research、Macro Strategy、Quant Research、Risk Analysis** 等专业研究角色与可复用 skills，覆盖公司基本面、财报与估值、宏观、量化、风险、DCF/相对估值/情景分析等研究任务；它提供终端/CLI 形态、会话与 Markdown/PDF 导出，强调每个数字带来源。按上游说明，TradingAgents 只做研究与回答，不直接下单交易。

> 上游项目仍在演进；具体功能、安装方式与最新说明以 [官方仓库](https://github.com/tauricresearch/tradingagents) 为准。本插件不是上游官方发行版，也不代表 Tauric Research 的认可或背书。

## 血缘关系

```text
TauricResearch/TradingAgents（上游开源项目，Apache-2.0）
        │  多智能体金融研究理念、角色分工与分析理论
        ▼
TradingAgents-A（本工作区内的学习/研究实现，沿用多角色投研流程与提示词基线）
        │  prompt_registry.py 提示词基线、四分析师 + 多空/风险辩论流程
        ▼
dsh-tradingagents-a（本 DSH 原生插件；JavaScript 独立实现）
```

- **上游**：TauricResearch/TradingAgents 是理念、研究框架与提示词传统的最初来源；其完整历史论文与早期多智能体架构可参见官方仓库和 arXiv:2412.20138。
- **中间项目**：本插件所在的 `TradingAgents-A` 工作区基于 TauricResearch/TradingAgents 的理念，保留了经典的多角色投研流水线（四名分析师、多空辩论、研究经理、交易员、三方风险辩论、风控经理）。本插件的角色提示词基线提取自该工作区的 `tradingagents/agents/prompt_registry.py`，基线提交为 `b03da1cb41f275bd3d9b67fecc7f47c1bccfc231`，保存在 [`src/original-prompts.json`](../src/original-prompts.json)。
- **本插件**：`dsh-tradingagents-a` 是独立的新实现，把上述流程以纯 JavaScript 重写到 DeepSeek Harness（DSH），面向 **A 股单股、当前时点** 研究；在原始角色/辩论结构上增加了同花顺数据适配、Wind MCP 补充数据、行业/同业估值、结构化数据缺口、可编辑情景 DCF 与 DSH 界面/工具。它不是上游代码的逐行移植，也不包含上游当前 README 中的终端 CLI、agents/skills 子系统或完整产品。
- **中文名**：插件的中文显示名为 **A股单股研究**（DSH 侧栏与页面标题使用）；技术包名、插件条目与仓库名仍为 `dsh-tradingagents-a`。

## 与上游的关系边界

- **没有运行时依赖**：本插件不导入、不启动、不依赖 TauricResearch/TradingAgents 的 Python 包，也不依赖 TauricResearch 的云服务或 API Key；运行需要的是 DSH、同花顺金融数据插件，以及可选的 Wind MCP。
- **不是官方版本**：本插件是第三方衍生实现，未经 Tauric Research 审核、认可或赞助；上游项目名、论文和商标归其各自权利人所有。
- **分工不同**：上游是通用的多智能体金融研究平台；本插件聚焦 A 股单股当前时点投研，并显式标注数据缺口与假设，不输出无依据的目标价。
- **代码与提示词许可分开**：插件自有代码采用 MIT 许可；提取的提示词基线来自 Apache-2.0 的 TradingAgents-A/上游体系，署名与来源记录在 [NOTICE](../NOTICE)、[README](../README.md) 和报告 `meta.promptHashes` 中。提示词的适配改动在 [`src/prompts.js`](../src/prompts.js) 及报告元数据中记录。

## 引用与延伸阅读

- 上游仓库：<https://github.com/tauricresearch/tradingagents>
- 上游论文：<https://arxiv.org/abs/2412.20138>
- Tauric Research：<https://tauric.ai/>
- 本插件的提示词来源与适配：[NOTICE](../NOTICE)、[ARCHITECTURE.md](ARCHITECTURE.md)、[DATA_SOURCES.md](DATA_SOURCES.md)
