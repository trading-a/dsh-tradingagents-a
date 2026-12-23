// Hithink industry indices and peer valuation summarization.
//
// The CLI exposes `index catalog --tag industry` and `index constituents`.
// The 881-prefixed catalog is the broad industry layer (90 indices in the
// verified 0.2.11 contract).  We cache it for a day, build a stock → industry
// reverse map, and select the smallest containing membership as the primary
// industry for peer comparison.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { runCli } from './hithink.js'
import { defaultDataDir } from './store.js'

const CACHE_VERSION = 1
const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000
const INDUSTRY_CACHE_FILE = 'industry-cache.json'

export const PEER_METRICS = [
  { key: 'pe_ttm', label: 'PE(TTM)' },
  { key: 'pe_mrq', label: 'PE(MRQ)' },
  { key: 'pb_mrq', label: 'PB(MRQ)' },
  { key: 'ps_ttm', label: 'PS(TTM)' },
  { key: 'pcf_ttm', label: 'PCF(TTM)' },
]

function errText(error) {
  return String(error?.message || error || '未知错误').slice(0, 400)
}

function round(value, digits = 4) {
  return typeof value === 'number' && Number.isFinite(value) ? Number(value.toFixed(digits)) : null
}

function cachePath(cacheDir) {
  return join(cacheDir || defaultDataDir(), INDUSTRY_CACHE_FILE)
}

async function readCache(cacheDir) {
  try {
    const raw = await readFile(cachePath(cacheDir), 'utf8')
    const parsed = JSON.parse(raw)
    if (parsed && parsed.version === CACHE_VERSION && Array.isArray(parsed.indices) && Number.isFinite(parsed.fetchedAt)) {
      return parsed
    }
  } catch {
    // Missing/corrupt cache is treated as absent.
  }
  return undefined
}

async function writeCache(cacheDir, value) {
  const file = cachePath(cacheDir)
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tmp, JSON.stringify(value), 'utf8')
  try {
    await rename(tmp, file)
  } catch {
    // Another process may be replacing the cache concurrently on Windows.
    await writeFile(file, JSON.stringify(value), 'utf8')
  }
}

/**
 * Load a fresh daily cache, or rebuild it from `index catalog --tag industry`
 * plus `index constituents`.  When rebuilding fails but an older cache exists,
 * the stale cache is returned and marked `stale: true`.
 */
export async function getIndustryUniverse({
  signal,
  cacheDir,
  refresh = false,
  now = Date.now(),
  maxAgeMs = DEFAULT_MAX_AGE_MS,
} = {}) {
  const cached = await readCache(cacheDir)
  if (!refresh && cached && now - cached.fetchedAt < maxAgeMs) {
    return { ...cached, cacheHit: true, stale: false }
  }
  try {
    const catalogEnv = await runCli(['index', 'catalog', '--tag', 'industry'], { signal, timeoutMs: 60_000 })
    const allItems = (catalogEnv.data?.item || []).filter((x) => x && typeof x.thscode === 'string' && typeof x.name === 'string')
    if (allItems.length === 0) throw new Error('同花顺行业指数目录为空')
    // 881 indices are the broad industry layer (e.g. 881273 白酒).  If a new
    // catalog no longer uses that prefix, use the full catalog as a fallback.
    const primary = allItems.filter((x) => /^881\d{3}\.TI$/.test(x.thscode))
    const targets = primary.length > 0 ? primary : allItems.filter((x) => /^\d{6}\.TI$/.test(x.thscode))
    const results = await Promise.allSettled(
      targets.map((item) => runCli(['index', 'constituents', '--thscode', item.thscode], { signal, timeoutMs: 60_000 })),
    )
    if (signal?.aborted) {
      const error = new Error('任务已取消')
      error.name = 'AbortError'
      throw error
    }
    const indices = []
    const failed = []
    for (let i = 0; i < targets.length; i++) {
      const item = targets[i]
      const result = results[i]
      if (result.status === 'fulfilled') {
        const members = (result.value.data?.item || [])
          .filter((m) => m && /^\d{6}\.(SH|SZ|BJ)$/.test(String(m.thscode || '')))
          .map((m) => ({
            thscode: m.thscode,
            ticker: m.ticker || String(m.thscode).slice(0, 6),
            name: typeof m.name === 'string' ? m.name : String(m.ticker || ''),
          }))
        indices.push({ code: item.thscode, name: item.name, members })
      } else {
        failed.push({ code: item.thscode, name: item.name, error: errText(result.reason) })
      }
    }
    if (indices.length === 0) throw new Error('未能取得任何同花顺行业指数成分')
    const value = {
      version: CACHE_VERSION,
      fetchedAt: now,
      source: '同花顺行业指数（index catalog --tag industry / index constituents，881 级）',
      catalogTotal: allItems.length,
      indices,
      failed,
    }
    try {
      await writeCache(cacheDir, value)
    } catch (error) {
      console.warn('[dsh-tradingagents-a] industry cache write failed:', errText(error))
    }
    console.info(`[dsh-tradingagents-a] industry cache built: ${indices.length}/${targets.length} indices, ${failed.length} failed`)
    return { ...value, cacheHit: false, stale: false }
  } catch (error) {
    if (signal?.aborted) throw error
    if (cached) {
      console.warn('[dsh-tradingagents-a] industry refresh failed, using stale cache:', errText(error))
      return { ...cached, cacheHit: true, stale: true, refreshError: errText(error) }
    }
    throw new Error(`同花顺行业指数/成分获取失败：${errText(error)}`)
  }
}

/**
 * Pick the most specific 881-level industry containing `thscode`.
 * Companies can appear in multiple indices (e.g. 白酒 and 饮料制造); the
 * smallest membership is the primary one, the others are kept as alternatives.
 */
export function selectIndustry(universe, thscode) {
  const candidates = []
  for (const index of universe?.indices || []) {
    const members = Array.isArray(index.members) ? index.members : []
    if (members.some((m) => m.thscode === thscode)) {
      candidates.push({ code: index.code, name: index.name, size: members.length, members })
    }
  }
  if (candidates.length === 0) return undefined
  candidates.sort((a, b) => a.size - b.size || String(a.code).localeCompare(String(b.code)))
  const primary = candidates[0]
  return {
    ok: true,
    code: primary.code,
    name: primary.name,
    memberCount: primary.size,
    members: primary.members,
    alternatives: candidates.slice(1).map((x) => ({ code: x.code, name: x.name, size: x.size })),
    fetchedAt: universe.fetchedAt,
    stale: universe.stale === true,
    failedIndexCount: (universe.failed || []).length,
    catalogTotal: universe.catalogTotal || 0,
  }
}

function quantile(sorted, p) {
  if (!sorted.length) return null
  const pos = (sorted.length - 1) * p
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  if (lo === hi) return sorted[lo]
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

/**
 * Summarize batch valuation snapshots for peers.  Multiples <= 0 are kept in
 * the returned company list but excluded from multiple statistics (negative
 * PE/PB/PS/PCF are not meaningful as "cheap" readings).
 */
export function summarizePeerValuations(peerItems, currentItem) {
  const items = (peerItems || []).filter(Boolean).map((x) => ({
    thscode: x.thscode || null,
    ticker: x.ticker || null,
    name: x.name || x.ticker || x.thscode || '',
    pe_ttm: x.pe_ttm ?? null,
    pe_mrq: x.pe_mrq ?? null,
    pb_mrq: x.pb_mrq ?? null,
    ps_ttm: x.ps_ttm ?? null,
    pcf_ttm: x.pcf_ttm ?? null,
  }))
  const stats = {}
  for (const metric of PEER_METRICS) {
    const values = items
      .map((x) => x[metric.key])
      .filter((v) => typeof v === 'number' && Number.isFinite(v) && v > 0)
    const sorted = [...values].sort((a, b) => a - b)
    const currentRaw = currentItem?.[metric.key]
    const current = typeof currentRaw === 'number' && Number.isFinite(currentRaw) && currentRaw > 0 ? currentRaw : null
    let percentile = null
    if (current !== null && sorted.length > 0) {
      percentile = round((sorted.filter((v) => v <= current).length / sorted.length) * 100, 1)
    }
    stats[metric.key] = {
      label: metric.label,
      current: round(current),
      count: sorted.length,
      median: round(quantile(sorted, 0.5)),
      p25: round(quantile(sorted, 0.25)),
      p75: round(quantile(sorted, 0.75)),
      min: round(sorted[0] ?? null),
      max: round(sorted[sorted.length - 1] ?? null),
      percentile,
    }
  }
  return { items, stats }
}
