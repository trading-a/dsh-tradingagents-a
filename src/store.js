// Durable per-run storage under <DSH_HOME>/stock-research/runs/<runId>.
// All writes are temp-file + rename.  Mutations to one run are serialized so
// concurrent HTTP/tool reads never observe a partially updated run.json.

import { randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { SCHEMA_VERSION } from './common.js'

export function defaultDataDir() {
  const home = process.env.DSH_HOME && process.env.DSH_HOME.trim()
    ? resolve(process.env.DSH_HOME.trim())
    : join(homedir(), '.dsh')
  return join(home, 'stock-research')
}

function validateRunId(runId) {
  if (typeof runId !== 'string' || !/^[a-zA-Z0-9_-]{6,80}$/.test(runId)) throw new Error('无效的 runId')
}

function atomicWrite(filePath, data) {
  return (async () => {
    await fs.mkdir(dirname(filePath), { recursive: true })
    const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`
    await fs.writeFile(tmp, data, 'utf8')
    try {
      await fs.rename(tmp, filePath)
    } catch (error) {
      // Windows may reject rename-over-existing while another reader is open.
      try {
        await fs.rm(filePath, { force: true })
        await fs.rename(tmp, filePath)
      } catch (secondError) {
        await fs.rm(tmp, { force: true }).catch(() => {})
        throw secondError
      }
    }
  })()
}

export class ResearchStore {
  constructor({ baseDir } = {}) {
    this.baseDir = resolve(baseDir || defaultDataDir())
    this.runsDir = join(this.baseDir, 'runs')
    this.runs = new Map()
    this.writeChains = new Map()
  }

  runDir(runId) {
    validateRunId(runId)
    return join(this.runsDir, runId)
  }

  reportPath(runId) {
    return join(this.runDir(runId), 'report.json')
  }

  dataDir(runId) {
    return join(this.runDir(runId), 'data')
  }

  newRunId() {
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
    return `sr_${stamp}_${randomBytes(4).toString('hex')}`
  }

  async init() {
    await fs.mkdir(this.runsDir, { recursive: true })
    let entries = []
    try {
      entries = await fs.readdir(this.runsDir, { withFileTypes: true })
    } catch {
      entries = []
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || !/^[a-zA-Z0-9_-]{6,80}$/.test(entry.name)) continue
      try {
        const raw = await fs.readFile(join(this.runsDir, entry.name, 'run.json'), 'utf8')
        const run = JSON.parse(raw)
        if (!run || run.runId !== entry.name) continue
        run.schemaVersion = run.schemaVersion || SCHEMA_VERSION
        if (run.status === 'running' || run.status === 'queued') {
          run.status = 'interrupted'
          run.interruptedAt = Date.now()
          run.completedAt = run.completedAt || run.interruptedAt
          run.error = 'DSH 重启或插件重载导致任务中断；已完成阶段已保存，可重新发起分析。'
          run.currentStage = run.currentStage || '已中断'
          for (const stage of run.stages || []) {
            if (stage.status === 'running') stage.status = 'interrupted'
          }
          await atomicWrite(join(this.runsDir, entry.name, 'run.json'), JSON.stringify(run, null, 2))
        }
        this.runs.set(run.runId, run)
      } catch (error) {
        console.warn(`[dsh-tradingagents-a] 跳过无法读取的运行 ${entry.name}:`, String(error?.message || error).slice(0, 200))
      }
    }
  }

  async createRun(run) {
    validateRunId(run.runId)
    run.schemaVersion = SCHEMA_VERSION
    this.runs.set(run.runId, run)
    await fs.mkdir(this.dataDir(run.runId), { recursive: true })
    await atomicWrite(join(this.runDir(run.runId), 'run.json'), JSON.stringify(run, null, 2))
    return run
  }

  getRun(runId) {
    validateRunId(runId)
    return this.runs.get(runId)
  }

  async loadRun(runId) {
    validateRunId(runId)
    const existing = this.runs.get(runId)
    if (existing) return existing
    try {
      const raw = await fs.readFile(join(this.runDir(runId), 'run.json'), 'utf8')
      const run = JSON.parse(raw)
      this.runs.set(runId, run)
      return run
    } catch {
      return undefined
    }
  }

  listRuns() {
    return [...this.runs.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
  }

  /**
   * Serialize a mutation for one run.  `mutator` may mutate the run object
   * and/or return a patch object.  Resolves with the persisted run.
   */
  async updateRun(runId, mutator) {
    validateRunId(runId)
    const previous = this.writeChains.get(runId) || Promise.resolve()
    const next = previous.catch(() => {}).then(async () => {
      let run = this.runs.get(runId)
      if (!run) {
        const raw = await fs.readFile(join(this.runDir(runId), 'run.json'), 'utf8')
        run = JSON.parse(raw)
        this.runs.set(runId, run)
      }
      const patch = mutator(run)
      if (patch && typeof patch === 'object' && patch !== run) Object.assign(run, patch)
      await atomicWrite(join(this.runDir(runId), 'run.json'), JSON.stringify(run, null, 2))
      return run
    })
    this.writeChains.set(runId, next.catch(() => {}))
    return next
  }

  async saveArtifact(runId, relativePath, content) {
    validateRunId(runId)
    const root = this.runDir(runId)
    const target = resolve(root, relativePath)
    if (target !== root && !target.startsWith(root + sep)) throw new Error('非法的运行产物路径')
    await atomicWrite(target, typeof content === 'string' ? content : JSON.stringify(content, null, 2))
    return target
  }

  async readReport(runId) {
    validateRunId(runId)
    try {
      return JSON.parse(await fs.readFile(this.reportPath(runId), 'utf8'))
    } catch {
      return undefined
    }
  }

  async reportExists(runId) {
    try {
      await fs.access(this.reportPath(runId))
      return true
    } catch {
      return false
    }
  }
}
