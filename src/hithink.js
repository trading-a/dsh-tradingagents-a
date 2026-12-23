// Thin adapter around the same hithink-finance CLI that the installed
// @hithink-tech/dsh-finance bundle ships.  No credential is read or copied:
// the CLI keeps its own auth state and the host process merely spawns it.

import { spawn } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'

const CLI_PACKAGE = '@hithink-tech/hithink-finance-cli'
const MAX_STDOUT_BYTES = 32 * 1024 * 1024
const DEFAULT_TIMEOUT_MS = 90_000

export class CliError extends Error {
  constructor(code, message, requestId) {
    super(message)
    this.name = 'CliError'
    this.code = code
    if (requestId) this.requestId = requestId
  }
}

export function isAbortError(error) {
  return error?.name === 'AbortError' || /aborted/i.test(String(error?.code || '')) || /aborted/i.test(String(error?.message || ''))
}

function abortError() {
  const error = new Error('任务已取消')
  error.name = 'AbortError'
  return error
}

class Semaphore {
  constructor(limit) {
    this.limit = limit
    this.active = 0
    this.waiters = []
  }
  acquire(signal) {
    if (signal?.aborted) return Promise.reject(abortError())
    if (this.active < this.limit) {
      this.active += 1
      return Promise.resolve(() => this.release())
    }
    return new Promise((resolveAcquire, reject) => {
      const waiter = { resolve: resolveAcquire, reject, signal }
      if (signal) {
        signal.addEventListener('abort', () => {
          const idx = this.waiters.indexOf(waiter)
          if (idx !== -1) {
            this.waiters.splice(idx, 1)
            reject(abortError())
          }
        }, { once: true })
      }
      this.waiters.push(waiter)
    })
  }
  release() {
    const next = this.waiters.shift()
    if (next) {
      if (next.signal?.aborted) {
        next.reject(abortError())
        this.release()
        return
      }
      next.resolve(() => this.release())
      return
    }
    this.active -= 1
  }
}

const cliSlots = new Semaphore(6)
let cachedCli
let authCache

function candidateProfileAnchors() {
  const anchors = []
  if (process.env.DSH_PROFILE_DIR) anchors.push(process.env.DSH_PROFILE_DIR)
  if (process.env.DSH_HOME) anchors.push(join(process.env.DSH_HOME, 'profiles', process.env.DSH_PROFILE || 'desktop'))
  anchors.push(join(homedir(), '.dsh', 'profiles', process.env.DSH_PROFILE || 'desktop'))
  anchors.push(join(homedir(), '.dsh', 'profiles', 'desktop'))
  return [...new Set(anchors.filter(Boolean))]
}

export function resolveCli() {
  if (cachedCli) return cachedCli
  for (const anchor of candidateProfileAnchors()) {
    try {
      const req = createRequire(join(anchor, 'package.json'))
      const manifestPath = req.resolve(`${CLI_PACKAGE}/package.json`)
      const directory = dirname(realpathSync(manifestPath))
      const metadata = JSON.parse(readFileSync(manifestPath, 'utf8'))
      const bin = typeof metadata.bin === 'string' ? metadata.bin : metadata.bin?.['hithink-finance']
      if (typeof bin !== 'string' || bin.length === 0 || isAbsolute(bin)) continue
      const entry = realpathSync(resolve(directory, bin))
      if (!existsSync(entry)) continue
      cachedCli = { entry, directory, version: metadata.version || 'unknown' }
      return cachedCli
    } catch {
      // Try the next profile anchor.
    }
  }
  const envEntry = process.env.DSH_HITHINK_FINANCE_ENTRY
  if (envEntry && existsSync(envEntry)) {
    const entry = realpathSync(envEntry)
    const directory = dirname(dirname(entry))
    cachedCli = { entry, directory, version: 'unknown' }
    return cachedCli
  }
  throw new CliError('FINANCE_CLI_UNAVAILABLE', '找不到同花顺金融数据 CLI。请确认已安装同花顺金融数据插件，并重新启动 DSH。')
}

export function resetCliDiscovery() {
  cachedCli = undefined
  authCache = undefined
}

function parseEnvelope(text) {
  const trimmed = String(text || '').trim()
  if (!trimmed) return null
  try {
    const parsed = JSON.parse(trimmed)
    if (parsed && typeof parsed === 'object' && typeof parsed.ok === 'boolean') return parsed
  } catch {
    // Some builds can print a diagnostic line before the JSON envelope.
  }
  const first = trimmed.indexOf('{')
  const last = trimmed.lastIndexOf('}')
  if (first >= 0 && last > first) {
    try {
      const parsed = JSON.parse(trimmed.slice(first, last + 1))
      if (parsed && typeof parsed === 'object' && typeof parsed.ok === 'boolean') return parsed
    } catch {
      // Not an envelope.
    }
  }
  return null
}

function safeCliError(envelope) {
  const error = envelope?.error
  const code = typeof error?.code === 'string' ? error.code.slice(0, 100) : 'FINANCE_CLI_ERROR'
  const message = typeof error?.message === 'string' && error.message.trim()
    ? error.message.trim().slice(0, 600)
    : `同花顺金融数据命令执行失败（${code}）`
  const requestId = error?.request_id || envelope?.meta?.request_id || undefined
  return new CliError(code, message, requestId)
}

/**
 * Run one CLI command and return its JSON envelope.  stdout is parsed only;
 * stderr is never logged raw because it may contain diagnostic context.
 */
export async function runCli(argv, { signal, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (signal?.aborted) throw abortError()
  const cli = resolveCli()
  const release = await cliSlots.acquire(signal)
  try {
    if (signal?.aborted) throw abortError()
    const env = {
      ...process.env,
      HITHINK_FINANCE_NO_UPDATE_CHECK: '1',
      HITHINK_FINANCE_NO_WORKER: '1',
      ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
    }
    delete env.NODE_OPTIONS
    delete env.NODE_PATH
    delete env.HITHINK_FINANCE_FUYAO_BASE_URL
    return await new Promise((resolveRun, reject) => {
      let settled = false
      let stdoutBytes = 0
      let stderrBytes = 0
      const stdout = []
      const stderr = []
      let timer
      let child
      const finish = (fn, value) => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        if (sigCleanup) sigCleanup()
        fn(value)
      }
      const sigCleanup = signal
        ? (() => {
            const handler = () => {
              try { child?.kill('SIGTERM') } catch { /* already gone */ }
              finish(reject, abortError())
            }
            signal.addEventListener('abort', handler, { once: true })
            return () => signal.removeEventListener('abort', handler)
          })()
        : null
      timer = setTimeout(() => {
        try { child?.kill('SIGTERM') } catch { /* ignore */ }
        finish(reject, new CliError('FINANCE_TIMEOUT', `同花顺金融数据命令超时（${Math.round(timeoutMs / 1000)} 秒）`))
      }, timeoutMs)
      timer.unref?.()
      try {
        child = spawn(process.execPath, [cli.entry, ...argv, '--format', 'json', '--no-input'], {
          env,
          shell: false,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      } catch {
        finish(reject, new CliError('FINANCE_CLI_START_FAILED', '无法启动同花顺金融数据 CLI'))
        return
      }
      child.stdout.on('data', (chunk) => {
        stdoutBytes += chunk.length
        if (stdoutBytes > MAX_STDOUT_BYTES) {
          try { child.kill('SIGTERM') } catch { /* ignore */ }
          finish(reject, new CliError('FINANCE_OUTPUT_TOO_LARGE', '同花顺金融数据返回内容超过本插件处理上限'))
          return
        }
        stdout.push(chunk)
      })
      child.stderr.on('data', (chunk) => {
        stderrBytes += chunk.length
        if (stderrBytes <= 2 * 1024 * 1024) stderr.push(chunk)
      })
      child.on('error', () => {
        finish(reject, new CliError('FINANCE_CLI_START_FAILED', '无法启动同花顺金融数据 CLI'))
      })
      child.on('close', (code) => {
        if (settled) return
        const stdoutText = Buffer.concat(stdout).toString('utf8')
        const stderrText = Buffer.concat(stderr).toString('utf8')
        const out = parseEnvelope(stdoutText)
        const err = parseEnvelope(stderrText)
        if (out?.ok === true && code === 0) {
          finish(resolveRun, out)
          return
        }
        const failure = err?.ok === false ? err : out?.ok === false ? out : null
        if (failure) finish(reject, safeCliError(failure))
        else finish(reject, new CliError('FINANCE_INVALID_RESPONSE', `同花顺金融数据 CLI 返回了不完整响应（退出码 ${code ?? 'unknown'}）`))
      })
    })
  } finally {
    release()
  }
}

function firstGroup(data) {
  const groups = data?.item
  if (!Array.isArray(groups)) return []
  if (groups.length === 0) return []
  if (Array.isArray(groups[0]?.item)) return groups[0].item
  // Some single-symbol endpoints return the record list directly.
  return groups
}

export class HithinkClient {
  async authStatus({ signal, refresh = false } = {}) {
    const now = Date.now()
    if (!refresh && authCache && now - authCache.at < 30_000) return authCache.value
    try {
      const env = await runCli(['auth', 'status'], { signal, timeoutMs: 30_000 })
      const value = {
        connected: env.data?.connected === true,
        activeMethod: env.data?.active_method || null,
        checkedAt: new Date().toISOString(),
      }
      authCache = { at: now, value }
      return value
    } catch (error) {
      const value = {
        connected: false,
        activeMethod: null,
        checkedAt: new Date().toISOString(),
        error: error?.message || '无法检查同花顺连接状态',
      }
      authCache = { at: now, value }
      return value
    }
  }

  async searchSymbol(query, { signal } = {}) {
    const q = String(query || '').trim()
    if (!q) throw new CliError('INVALID_SYMBOL', '请输入 A 股代码或名称')
    const env = await runCli(['symbol', 'search', '--q', q, '--asset-type', 'a-share', '--limit', '20'], { signal, timeoutMs: 45_000 })
    const items = (env.data?.item || []).filter((x) => x && x.asset_type === 'a-share' && /^\d{6}\.(SH|SZ|BJ)$/.test(String(x.thscode || '')))
    if (items.length === 0) throw new CliError('SYMBOL_NOT_FOUND', `没有找到匹配的 A 股：${q}`)
    const s = q.toUpperCase()
    const digits = q.replace(/\D/g, '')
    const score = (x) => {
      let n = 0
      if (x.thscode === s || x.ticker === q) n += 100
      if (x.ticker === digits) n += 50
      if (x.name === q) n += 40
      if (typeof x.name === 'string' && x.name.includes(q)) n += 10
      if (typeof x.ticker === 'string' && x.ticker.startsWith(digits)) n += 5
      return n
    }
    items.sort((a, b) => score(b) - score(a))
    const item = items[0]
    return {
      thscode: item.thscode,
      ticker: item.ticker,
      name: item.name || item.ticker,
      exchange: item.exchange || item.thscode.split('.')[1],
      candidates: items.slice(0, 5).map((x) => ({ thscode: x.thscode, ticker: x.ticker, name: x.name })),
    }
  }

  async marketSnapshot(thscode, { signal } = {}) {
    const env = await runCli(['market', 'snapshot', '--thscodes', thscode], { signal })
    return { timestamp: env.data?.timestamp ?? null, item: env.data?.item?.[0] || null, meta: env.meta || {} }
  }

  async valuationSnapshot(thscode, { signal } = {}) {
    const batch = await this.valuationSnapshots([thscode], { signal })
    return { timestamp: batch.timestamp, item: batch.items[0] || null, meta: batch.meta }
  }

  async valuationSnapshots(thscodes, { signal } = {}) {
    const codes = [...new Set((thscodes || []).filter((x) => typeof x === 'string' && x.length > 0))]
    if (codes.length === 0) return { timestamp: null, items: [], meta: {} }
    if (codes.length > 100) throw new CliError('INVALID_INPUT', '同花顺估值快照一次最多接受 100 个代码')
    const env = await runCli(['valuation', 'snapshot', '--thscodes', codes.join(',')], { signal })
    return {
      timestamp: env.data?.timestamp ?? null,
      items: Array.isArray(env.data?.item) ? env.data.item : [],
      meta: env.meta || {},
    }
  }

  async corporateActions(thscode, { signal } = {}) {
    const env = await runCli(['market', 'corporate-actions', '--thscode', thscode], { signal, timeoutMs: 60_000 })
    return {
      thscode: env.data?.thscode || thscode,
      ticker: env.data?.ticker || null,
      items: Array.isArray(env.data?.item) ? env.data.item : [],
      meta: env.meta || {},
    }
  }

  async hotStock({ limit = 100, period = 'day' } = {}, { signal } = {}) {
    const env = await runCli(['special', 'hot-stock', '--limit', String(limit), '--period', period], { signal, timeoutMs: 60_000 })
    return { timestamp: env.data?.timestamp ?? null, items: Array.isArray(env.data?.item) ? env.data.item : [], meta: env.meta || {} }
  }

  async hotStockTrend(thscode, startDate, endDate, { signal } = {}) {
    const env = await runCli(['special', 'hot-stock-trend', '--thscode', thscode, '--start-date', startDate, '--end-date', endDate], { signal, timeoutMs: 60_000 })
    return { timestamp: env.data?.timestamp ?? null, items: Array.isArray(env.data?.item) ? env.data.item : [], meta: env.meta || {} }
  }

  async dragonTiger(date, { signal } = {}) {
    const args = ['special', 'dragon-tiger', '--board-type', 'all']
    if (date) args.push('--date', date)
    const env = await runCli(args, { signal, timeoutMs: 60_000 })
    return { data: env.data || {}, meta: env.meta || {} }
  }

  async marketHistory(thscode, startMs, endMs, { signal } = {}) {
    const env = await runCli([
      'market', 'history', '--thscode', thscode,
      '--start-ms', String(Math.trunc(startMs)), '--end-ms', String(Math.trunc(endMs)),
      '--adjust', 'forward',
    ], { signal, timeoutMs: 90_000 })
    const bars = Array.isArray(env.data?.item) ? env.data.item : []
    return { timestamp: env.data?.timestamp ?? null, bars, meta: env.meta || {} }
  }

  async statement(kind, thscode, period, limit, { signal } = {}) {
    const commandKind = { income: 'income-batch', balance: 'balance-sheet-batch', cash: 'cash-flow-batch' }[kind]
    if (!commandKind) throw new Error(`unknown statement kind: ${kind}`)
    const env = await runCli([
      'financials', commandKind, '--thscodes', thscode, '--period', period, '--limit', String(limit),
    ], { signal, timeoutMs: 90_000 })
    return { records: firstGroup(env.data), timestamp: env.data?.item?.[0]?.timestamp ?? null, meta: env.meta || {} }
  }

  async financialIndicators(thscode, report, { signal } = {}) {
    const env = await runCli(['financials', 'indicators', '--thscode', thscode, '--report', report], { signal, timeoutMs: 60_000 })
    return { report, data: env.data || null, meta: env.meta || {} }
  }

  async newsTimelinePage(thscode, offset, { signal } = {}) {
    const env = await runCli([
      'news', 'stock-timeline-list', '--thscode', thscode, '--offset', String(offset), '--size', '100',
    ], { signal, timeoutMs: 60_000 })
    return { data: env.data || {}, meta: env.meta || {} }
  }

  async noticePage(thscode, ctime, { signal } = {}) {
    const env = await runCli([
      'news', 'notice-list', '--thscode', thscode, '--ctime', String(ctime), '--limit', '100', '--classify', 'all',
    ], { signal, timeoutMs: 60_000 })
    return { data: env.data || {}, meta: env.meta || {} }
  }

  async noticeDetail(seq, { signal } = {}) {
    const env = await runCli(['news', 'notice-detail', '--seq', String(seq)], { signal, timeoutMs: 60_000 })
    return env.data || null
  }
}

export function cliVersion() {
  try {
    return resolveCli().version
  } catch {
    return 'unknown'
  }
}
