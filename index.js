// Host entry for the DSH native A-share single-stock research plugin.
// No @deepseek-ai runtime imports: everything is plain ESM + Node built-ins so
// the linked bundle cannot shadow base packages from npm mirrors.

import { PACKAGE_NAME } from './src/common.js'
import { ResearchEngine } from './src/engine.js'
import { registerRoutes } from './src/routes.js'
import { registerStockResearchSkill } from './src/skill.js'
import { registerTools } from './src/tools.js'

export const name = PACKAGE_NAME
export const inject = ['tools']

export function apply(ctx) {
  const engine = new ResearchEngine(ctx)
  engine.ready = engine.init().catch((error) => {
    console.error('[dsh-tradingagents-a] store init failed:', String(error?.message || error).slice(0, 300))
  })
  registerTools(ctx, engine)
  ctx.inject(['skills'], (skillCtx) => {
    skillCtx.effect(() => registerStockResearchSkill(skillCtx.skills), 'dsh-tradingagents-a: stock-research skill')
  })
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => registerRoutes(webCtx, engine), 'dsh-tradingagents-a: web routes')
  })
  ctx.effect(() => () => {
    void engine.dispose().catch(() => {})
  }, 'dsh-tradingagents-a: engine lifecycle')
  console.info(`[dsh-tradingagents-a] host plugin ready; data dir: ${engine.store.baseDir}`)
}
