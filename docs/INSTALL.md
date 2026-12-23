# 安装与前置条件

本文说明如何在一台新机器上安装并启用 **dsh-tradingagents-a**，包括必须的同花顺前置插件，以及可选的 Wind MCP。

## 1. 环境要求

### 官方入口

- [同花顺金融数据官网](https://fuyao.aicubes.cn/)
- [Wind 金融数据 MCP 官网 / FAQ](https://market.windalice.com/#/faq)

以下下载、安装、账号连接与 Wind MCP 权限说明请以上述官网的最新文档为准。

| 组件 | 版本/要求 | 说明 |
| --- | --- | --- |
| DeepSeek Harness（DSH） | `^0.3.0-rc.4` | 插件声明 `engines.dsh`；当前在 `0.3.0-rc.4` 验证 |
| Node.js（仅开发/测试） | `>= 22.13.0` | DSH 运行时自带 Node；终端手动跑测试时需要 |
| 同花顺金融数据插件 | `@hithink-tech/dsh-finance` | DSH 插件，界面名称通常为「同花顺金融数据」 |
| 同花顺账号 | 已连接 | 行情、财报、新闻、行业指数等均需登录 |
| Wind MCP（可选） | 有授权的 Wind 账号与 MCP token | 用于历史估值分位、总市值、一致预期、无风险利率、Beta |
| DSH 模型 provider | 至少一个已配置模型 | 用于多角色分析；模型 API Key 由 DSH 管理 |

> 本插件不包含、也不会读取或打印任何 token 明文；所有凭据均由 DSH 或同花顺插件管理。

## 2. 安装同花顺前置插件

1. 在 DSH 的插件/连接器页面安装并启用「同花顺金融数据」（包名 `@hithink-tech/dsh-finance`）。
2. 打开该插件，完成同花顺账号连接；确认状态为“已连接”。
3. 该插件会自带 `@hithink-tech/hithink-finance-cli`。本插件通过 DSH profile 的依赖解析复用这份 CLI，不需要另装 Python 包，也不需要启动 Python 后端。

检查方法：在 DSH 左侧能看到「同花顺金融数据」，进入后又显示已连接。若没有连接，本插件发起分析时会提示先连接同花顺账号。

## 3. 配置 Wind MCP（可选但推荐）

Wind 补充数据通过 DSH 的 MCP 工具调用，不是直接调 Wind 的 HTTP API。当前已验证的 DSH 工具名称是：

- `mcp__wind-tools__market_call_tool`（插件内部调用它来访问下列数据接口）
- 底层数据接口：`stock_get_company_valuation`、`stock_get_realtime_analysis`、`stock_get_company_earnings_estimate`、`securities_get_trend`、`economic_get_indicator_series`

### 3.1 需要什么

1. 你已有 Wind 数据/MCP 服务权限，并获得 MCP token（由 Wind 提供，本仓库不附带）。
2. MCP 服务器名应配置为 **`wind-tools`**。本插件默认按 `mcp__wind-tools__market_call_tool` 查找 DSH 工具；如果改名，需要同步修改 `src/wind.js` 中的默认工具名。
3. 账号需要有估值趋势、盈利预测、实时行情、指数日线，以及至少一个 10 年期国债收益率指标的权限。当前已验证：
   - `stock_get_company_valuation`：PE/PB/PS/PCF/EV/股息率与 3/5 年分位、可比公司；
   - `stock_get_realtime_analysis`：总市值、最新价、换手率等；
   - `stock_get_company_earnings_estimate`：机构一致评级、目标价、预测；
   - `securities_get_trend`：指数/股票日线；
   - EDB `M1000037`（中国:银行间国债到期收益率:10年）。
   - EDB `S0059749`、`M1000166`、`M1001110` 在当前账号受限，插件不依赖它们。

### 3.2 在 DSH 中配置

在 DSH 的 **插件/连接器 → MCP 服务器** 中新增一个 Streamable HTTP MCP 服务器，或者把类似下面的条目加入你的 DSH profile 配置（字段名和凭据引用方式以你使用的 DSH 版本文档为准）：

```yaml
- id: mcp-server-wind-tools
  name: "@deepseek-ai/dsh-mcp-manager/server"
  config:
    serverName: wind-tools
    transport: streamable-http
    url: https://mcp.windalice.com/vserver_wind_tools/mcp/
    headers:
      Accept: application/json, text/event-stream
      Authorization: Bearer ${credential:MCP_WIND_TOOLS_TOKEN}
```

说明：

- 上面的 URL 为当前已验证的 Wind MCP 地址，服务方可能调整；请以你的 Wind 开通信息为准。
- 不要把 token 写进本文档或提交到 git。`${credential:MCP_WIND_TOOLS_TOKEN}` 是 DSH 的凭据引用；在 DSH 设置中填入 token。
- 修改 profile 后按 DSH 提示重载/重启。用 DSH 的 MCP 连接器页面可以查看连接状态并试调用。
- 如果 DSH 不识别该服务器名，左侧对话里不会出现 Wind 工具名；插件会把 Wind 补充项标为数据缺口，不会失败中断其他分析。

### 3.3 权限与限流

- 当前 Wind 账号存在每秒请求频率限制。插件在 `src/wind.js` 中串行调用 Wind，并对限流错误自动退避重试（约 0.9 秒最小间隔，最多 3 次）。
- 如果某个账号的权限缺失，插件会把对应的 Wind 项写成结构化缺口并继续其他数据；不会编造历史分位、总市值或一致预期。
- Wind 一致预期只作为第三方参考展示，不能替代本报告模型自己的判断，也不是插件计算出的目标价。

### 3.4 没有 Wind MCP 时

插件仍可运行：同花顺行业/同业、财报、日线、新闻/公告、近 12 个月现金股息率、市场关注度代理和 AI 多角色分析仍然可用。历史估值分位、总市值、机构一致预期会显示为缺口；DCF 可由用户直接填写 WACC 使用，但自动 WACC 需要 Wind 利率与指数数据。

即使已配置 Wind MCP，新建分析表单也提供「使用 Wind MCP 补充数据（可选）」复选框。取消勾选后，本次分析不会调用 Wind MCP，相关项会标注为「未启用 Wind MCP（用户选择）」；之后可重新勾选再运行。详见 [DATA_SOURCES.md](DATA_SOURCES.md)。

## 4. 安装本插件

任选以下一种方式。仅需正常使用插件时，推荐方式 A；需要保留本地仓库、修改源码或自行管理代码目录时，选择方式 B。

### 方式 A：通过仓库地址安装（推荐）

1. 在 DSH 中打开 **插件** → **添加插件**。
2. 输入仓库地址 `https://github.com/trading-a/dsh-tradingagents-a.git`，点击 **安装**。
3. 等待安装完成；如界面提示确认或重载，按提示操作。左侧出现 **A股单股研究** 即安装成功。

### 方式 B：克隆到本地后安装

1. 在终端中进入一个长期保留的目录，执行：

   ```powershell
   git clone https://github.com/trading-a/dsh-tradingagents-a.git
   ```

2. 在 DSH 中打开 **插件** → **添加插件**，选择刚克隆的 `dsh-tradingagents-a` 目录，点击 **安装**。
3. 等待安装完成；如界面提示确认或重载，按提示操作。左侧出现 **A股单股研究** 即安装成功。

> 本地目录安装会引用克隆得到的目录，安装后请勿删除或移动它；如果移动了目录，请从新路径重新安装。不要手动修改 DSH profile 的 `package.json` 或 `cordis.patch.yml`。

安装后若左侧暂时看不到 **A股单股研究**，先重新打开 DSH，或按插件页提示重载。安装结果仍以 DSH 插件页显示的启用状态为准。

## 5. 验证安装

- DSH 左侧出现 **A股单股研究**，打开后能看到新建分析表单和模型选择。
- 在 DSH 对话里能看到 `stock_research_start` 等 5 个工具。
- 在对话输入框打 `/`，技能菜单中应出现 `stock-research`；输入 `/stock-research 600519 快速` 可显式调用。该技能随插件自动注册，无需额外安装。
- 发起一个最短测试：`symbol=600519`、`researchDepth=快速`，分析师保留默认四项。
- 新建分析表单中可见「使用 Wind MCP 补充数据（可选）」复选框。
- 数据阶段完成后，报告页面「数据来源」会显示“同花顺金融数据 + Wind MCP 补充”（若勾选且 Wind 可用）、“同花顺金融数据（已按选择关闭 Wind MCP）”或“同花顺金融数据（Wind MCP 不可用）”，并列出相应数据缺口。

## 6. 常见问题

| 现象 | 可能原因 | 处理 |
| --- | --- | --- |
| 提示同花顺账号尚未连接 | 同花顺插件未登录或过期 | 打开「同花顺金融数据」重新连接 |
| 所有 Wind 项都是缺口 | 表单中取消了「使用 Wind MCP 补充数据」；或未配置 Wind MCP、serverName 不是 `wind-tools`、token 无效/过期 | 先检查表单是否勾选；再检查连接器页面与 DSH 工具列表；让 Agent 试调 `mkt` 相关工具 |
| 一致预期失败提示 QPS 超限 | Wind 套餐每秒调用次数有限 | 插件已自动串行重试；仍失败时稍后重跑或升级套餐 |
| DCF 未生成 | 没有填写假设、WACC ≤ 永续增长率、基期 FCFF 非正、Wind/数据不足 | 查看报告缺口的 detail 与警告；先填写手动 WACC 8–10% 与增长率测试 |
| 自动 WACC 太低 | 原始 Beta 较低/为负，Blume 调整后仍低；无风险利率也可能较低 | 这是 CAPM 机械结果，查看警告；建议直接填写 WACC，或调整 ERP |
| Markdown 下载有空缺 | 报告未完成或模块未启用 | 检查任务状态；未启用分析师会有“未启用”说明 |

更多使用说明见 [USER_GUIDE.md](USER_GUIDE.md)，数据口径见 [DATA_SOURCES.md](DATA_SOURCES.md)。
