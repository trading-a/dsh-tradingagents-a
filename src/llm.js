// DSH model-service adapter.  Calls go through ctx.llm.stream, so the plugin
// uses the provider/model credentials the user already configured in DSH.

export class ModelCallError extends Error {
  constructor(code, message, finishKind, usage) {
    super(message)
    this.name = 'ModelCallError'
    this.code = code
    this.finishKind = finishKind || null
    this.usage = usage || null
  }
}

export function isAbortLike(error, signal) {
  return Boolean(signal?.aborted) || error?.name === 'AbortError' || /aborted/i.test(String(error?.code || ''))
}

function mergeUsage(total, u) {
  const out = total || {}
  if (!u || typeof u !== 'object') return out
  for (const key of ['inputTokens', 'outputTokens', 'totalTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens']) {
    if (typeof u[key] === 'number' && Number.isFinite(u[key])) out[key] = (out[key] || 0) + u[key]
  }
  return out
}

/**
 * Stream one model call and collect only visible text.  The complete stream is
 * consumed so usage/finish chunks are observed; a non-stop finish never counts
 * as a completed step.
 */
export async function callModel(ctx, {
  provider,
  model,
  reasoningEffort,
  system,
  user,
  maxTokens = 32768,
  temperature,
  signal,
  timeoutMs = 300_000,
  purpose = 'stock_research',
}) {
  const llm = ctx.get('llm')
  if (!llm || typeof llm.stream !== 'function') {
    throw new ModelCallError('LLM_UNAVAILABLE', 'DSH 模型服务不可用，无法调用模型')
  }
  if (!provider || !model) throw new ModelCallError('MODEL_NOT_CONFIGURED', '未配置模型 provider/model')
  if (signal?.aborted) {
    const e = new Error('任务已取消')
    e.name = 'AbortError'
    throw e
  }
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
  let textDeltas = ''
  let blockText = ''
  let reasoning = ''
  let usage = null
  let finish = null
  try {
    const iterator = llm.stream({
      provider,
      model,
      ...(reasoningEffort ? { reasoningEffort } : {}),
      system,
      messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
      maxTokens,
      ...(temperature !== undefined ? { temperature } : {}),
      signal: combined,
    })
    for await (const chunk of iterator) {
      if (!chunk || typeof chunk !== 'object') continue
      if (chunk.type === 'text-delta') textDeltas += typeof chunk.text === 'string' ? chunk.text : ''
      else if (chunk.type === 'reasoning-delta') reasoning += typeof chunk.text === 'string' ? chunk.text : ''
      else if (chunk.type === 'block-end') {
        if (chunk.block?.type === 'text' && typeof chunk.block.text === 'string') blockText += chunk.block.text
      } else if (chunk.type === 'usage') {
        usage = mergeUsage(usage, chunk.usage)
      } else if (chunk.type === 'finish') {
        finish = chunk.reason ?? chunk
      }
    }
  } catch (error) {
    if (signal?.aborted) {
      const e = new Error('任务已取消')
      e.name = 'AbortError'
      throw e
    }
    if (timeoutSignal.aborted) throw new ModelCallError('MODEL_TIMEOUT', `模型调用超时（${Math.round(timeoutMs / 1000)} 秒）`, null, usage)
    throw new ModelCallError('MODEL_STREAM_ERROR', `模型调用失败：${String(error?.message || error).slice(0, 300)}`, null, usage)
  }
  const text = (blockText || textDeltas).trim()
  const kind = finish?.kind ?? finish?.reason?.kind ?? 'unknown'
  if (kind !== 'stop') {
    const failure = finish?.failure
    const detail = failure?.message ? `：${String(failure.message).slice(0, 300)}` : ''
    const code = failure?.code ? `MODEL_${failure.code}` : kind === 'max-tokens' ? 'MODEL_MAX_TOKENS' : kind === 'aborted' ? 'MODEL_ABORTED' : 'MODEL_FINISH_ERROR'
    throw new ModelCallError(code, `模型未正常完成（${kind}${detail}）`, kind, usage)
  }
  if (!text) throw new ModelCallError('MODEL_EMPTY', '模型返回了空文本', kind, usage)
  return { text, reasoning, usage: usage || {}, finish: kind, finishRaw: finish }
}

export function totalTokens(usage) {
  if (!usage) return 0
  if (typeof usage.totalTokens === 'number') return usage.totalTokens
  return (usage.inputTokens || 0) + (usage.outputTokens || 0)
}

export function addUsage(total, step) {
  const out = total || { inputTokens: 0, outputTokens: 0, totalTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 }
  if (!step) return out
  for (const key of Object.keys(out)) {
    if (typeof step[key] === 'number' && Number.isFinite(step[key])) out[key] += step[key]
  }
  if (!out.totalTokens) out.totalTokens = (out.inputTokens || 0) + (out.outputTokens || 0)
  return out
}
