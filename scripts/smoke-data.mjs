// Live data-only smoke test (no DSH model calls):
//   node plugins/dsh-tradingagents-a/scripts/smoke-data.mjs 快速 600519
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectResearchData } from '../src/data.js'
import { dataFacts } from '../src/format.js'

const depth = process.argv[2] || '快速'
const query = process.argv[3] || '600519'
const startedAt = Date.now()
const data = await collectResearchData({
  query,
  depth,
  analysts: ['market', 'fundamentals', 'news', 'social'],
  capturedAt: startedAt,
  signal: AbortSignal.timeout(300_000),
})
const out = join(tmpdir(), `dsr-data-smoke-${Date.now()}.json`)
await writeFile(out, JSON.stringify(data, null, 2), 'utf8')
console.log(JSON.stringify({
  out,
  elapsedMs: Date.now() - startedAt,
  facts: dataFacts(data),
  valuations: data.valuation.item,
  indicatorLatest: {
    date: data.indicators?.last,
    ma: data.indicators?.ma, macd: data.indicators?.macd, rsi: data.indicators?.rsi, boll: data.indicators?.boll,
  },
  statements: Object.fromEntries(Object.entries(data.statements).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([kind, entry]) => [kind, { ok: entry.ok, count: entry.records?.length, error: entry.error }]))])),
  indicatorPeriods: data.indicatorSeries.map((x) => ({ report: x.report, ok: Boolean(x.indicators) })),
  news: { count: data.news.items.length, pages: data.news.pages, truncated: data.news.truncated, error: data.news.error },
  notices: { count: data.notices.items.length, pages: data.notices.pages, truncated: data.notices.truncated, details: Object.keys(data.notices.details || {}).length, error: data.notices.error },
}, null, 2))
