// Same-origin JSON routes under /dsh-tradingagents-a/api.  The browser half uses
// these routes; DSH agent tools call the same engine directly.

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DISPLAY_MODULES, ROUTE_PREFIX } from './common.js'

const GUIDE_SECTIONS = [
  { key: 'quickstart', title: '快速开始', file: '../README.md' },
  { key: 'install', title: '安装与前置条件', file: '../docs/INSTALL.md' },
  { key: 'usage', title: '使用教程', file: '../docs/USER_GUIDE.md' },
  { key: 'data', title: '数据口径与限制', file: '../docs/DATA_SOURCES.md' },
  { key: 'lineage', title: '项目血缘与上游', file: '../docs/LINEAGE.md' },
]

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}
const ok = (res, value, status = 200) => sendJson(res, status, { ok: true, value })
const fail = (res, status, code, message) => sendJson(res, status, { ok: false, error: { code, message } })

function errorStatus(error) {
  if (Number.isInteger(error?.status)) return error.status
  const msg = String(error?.message || '')
  if (msg.includes('不存在') || error?.code === 'ENOENT') return 404
  if (/请输入|未配置|未知|至少|必须|无效|非法/.test(msg)) return 400
  return 500
}

async function readJsonBody(req, limitBytes = 1024 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limitBytes) {
      const error = new Error('请求体过大')
      error.status = 413
      throw error
    }
    chunks.push(chunk)
  }
  if (size === 0) return {}
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (!text) return {}
  try {
    const value = JSON.parse(text)
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      const error = new Error('请求体必须是 JSON 对象')
      error.status = 400
      throw error
    }
    return value
  } catch (error) {
    if (error.status) throw error
    const bad = new Error('请求体不是有效 JSON')
    bad.status = 400
    throw bad
  }
}

export function registerRoutes(ctx, engine) {
  const webServer = ctx.webServer || ctx.get('webServer')
  if (!webServer || typeof webServer.register !== 'function') return () => {}
  const prefix = `${ROUTE_PREFIX}/api`
  const handler = async (req, res) => {
    try {
      if (engine.ready) await engine.ready
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const path = url.pathname
      if (!path.startsWith(prefix)) {
        res.writeHead(404)
        res.end()
        return
      }
      const method = req.method || 'GET'

      if (method === 'GET' && path === `${prefix}/bootstrap`) {
        return ok(res, await engine.bootstrap())
      }
      if (method === 'GET' && path === `${prefix}/auth/status`) {
        return ok(res, await engine.authStatus({ refresh: url.searchParams.get('refresh') === '1' }))
      }
      if (method === 'GET' && path === `${prefix}/guide`) {
        const sections = await Promise.all(GUIDE_SECTIONS.map(async (section) => {
          try {
            const content = await readFile(fileURLToPath(new URL(section.file, import.meta.url)), 'utf8')
            return { key: section.key, title: section.title, content }
          } catch (error) {
            return { key: section.key, title: section.title, content: '', error: `读取教程文件失败：${String(error?.message || error).slice(0, 200)}` }
          }
        }))
        return ok(res, { sections })
      }
      if (method === 'GET' && path === `${prefix}/runs`) {
        return ok(res, {
          runs: engine.listRuns({
            status: url.searchParams.get('status') || undefined,
            symbol: url.searchParams.get('symbol') || undefined,
          }),
        })
      }
      if (method === 'POST' && path === `${prefix}/runs`) {
        const body = await readJsonBody(req)
        const run = await engine.startAnalysis(body)
        return ok(res, { run }, 201)
      }
      const m = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/runs/([A-Za-z0-9_-]{6,80})(?:/(cancel|markdown|data))?$`).exec(path)
      if (m) {
        const runId = m[1]
        const action = m[2] || ''
        if (method === 'GET' && !action) {
          const detail = await engine.getRunDetail(runId)
          if (!detail) return fail(res, 404, 'not_found', '分析任务不存在')
          return ok(res, { ...detail, modules: DISPLAY_MODULES })
        }
        if (method === 'POST' && action === 'cancel') {
          return ok(res, { run: await engine.cancel(runId) })
        }
        if (method === 'GET' && action === 'data') {
          try {
            const raw = await readFile(join(engine.store.dataDir(runId), 'data-pack.json'), 'utf8')
            res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
            res.end(raw)
            return
          } catch {
            return fail(res, 404, 'data_not_found', '原始数据包不存在或已被清理')
          }
        }
        if (method === 'GET' && action === 'markdown') {
          const md = await engine.reportMarkdown(runId)
          if (!md) return fail(res, 404, 'report_not_found', '报告尚未生成或不存在')
          const run = engine.store.getRun(runId)
          const filename = `${(run?.ticker || runId).replace(/[^A-Za-z0-9_-]/g, '')}-${run?.capturedAt ? new Date(run.capturedAt).toISOString().slice(0, 10) : 'report'}-research.md`
          res.writeHead(200, {
            'content-type': 'text/markdown; charset=utf-8',
            'content-disposition': `attachment; filename="${filename}"`,
            'cache-control': 'no-store',
          })
          res.end(md)
          return
        }
        return fail(res, 405, 'method_not_allowed', '不支持该请求方法')
      }
      return fail(res, 404, 'not_found', '路由不存在')
    } catch (error) {
      const status = errorStatus(error)
      if (status >= 500) console.warn('[dsh-tradingagents-a] API error:', String(error?.message || error).slice(0, 500))
      try {
        fail(res, status, error?.code || 'error', String(error?.message || error).slice(0, 1000))
      } catch {
        try { res.destroy() } catch { /* ignored */ }
      }
    }
  }
  const dispose = webServer.register({ kind: 'prefix', path: ROUTE_PREFIX, handler })
  return typeof dispose === 'function' ? dispose : () => {}
}
