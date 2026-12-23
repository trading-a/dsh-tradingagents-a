# 贡献指南

欢迎提交 issue 与 pull request。参与贡献即表示你同意以 MIT 许可发布你的代码贡献。

## 开发前

1. 阅读 [README.md](README.md)、[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) 与 [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md)。
2. 不要在 issue、代码、测试夹具或日志中放入真实 token、cookie、账号、报告中的个人信息或未公开数据。
3. 数据/提示词来源变化时请同步更新文档与版本号。

## 本地验证

```powershell
node --test test/core.test.mjs
node scripts/smoke-data.mjs 快速 600519
```

- 改动涉及 DSH Client 时，还要在真实 DSH 中重载/重新安装并验证页面；
- 改动涉及 Wind 时，需要用有权限的测试账号验证若干股票，且确认失败会退化为缺口而不是让整个任务失败；
- 不要把真实 Wind token 或 profile 的私有配置写进测试文件。

## PR 检查清单

- [ ] 新功能有单测（纯函数优先），失败路径有测试或明确说明；
- [ ] 变更不影响无 Wind 环境的基本运行；
- [ ] 输出中明确标注来源与口径，不编造数据或目标价；
- [ ] 更新 README/docs/CHANGELOG；
- [ ] 不包含凭据、个人数据或生成的大型报告数据文件。

## 提交信息

建议使用简洁的动词开头，例如 `feat: add Wind valuation trend section`、`fix: handle Wind QPS retry`。
