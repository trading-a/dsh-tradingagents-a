window.__ModuleLoader__.load({
  id: 'dsh-tradingagents-a',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useCallback, useMemo } = React
    const API = '/dsh-tradingagents-a/api'
    const PANEL_ID = 'dsh-tradingagents-a'

    const STATUS = {
      queued: '排队中', running: '分析中', completed: '已完成', failed: '失败',
      cancelled: '已取消', interrupted: '已中断',
    }
    const STAGE_LABEL = { pending: '待运行', running: '进行中', completed: '完成', failed: '失败', cancelled: '已取消', interrupted: '已中断', skipped: '跳过' }

    const CSS = `
.dsr-root { height:100%; overflow:auto; box-sizing:border-box; color:var(--dsw-alias-label-primary,#1f2328); background:var(--dsw-alias-bg-base,#fff); }
.dsr-inner { max-width:1440px; margin:0 auto; padding:22px 24px 48px; }
.dsr-header { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; margin-bottom:16px; flex-wrap:wrap; }
.dsr-header h1 { margin:0 0 4px; font-size:22px; font-weight:650; letter-spacing:.01em; }
.dsr-sub { color:var(--dsw-alias-label-secondary,#6b7280); font-size:12.5px; line-height:1.6; max-width:820px; }
.dsr-header-actions { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
.dsr-layout { display:flex; gap:16px; align-items:flex-start; }
.dsr-side { flex:0 0 340px; max-width:340px; display:flex; flex-direction:column; gap:14px; min-width:0; }
.dsr-main { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:14px; }
.dsr-card { background:var(--dsw-alias-bg-layer-1,#f8fafc); border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22)); border-radius:12px; padding:14px 16px; box-sizing:border-box; min-width:0; }
.dsr-card h2 { margin:0 0 10px; font-size:14px; font-weight:600; display:flex; justify-content:space-between; align-items:center; }
.dsr-field { margin-bottom:10px; }
.dsr-field label { display:block; font-size:12px; color:var(--dsw-alias-label-secondary,#6b7280); margin-bottom:4px; }
.dsr-input,.dsr-select { width:100%; box-sizing:border-box; background:var(--dsw-alias-bg-base,#fff); color:var(--dsw-alias-label-primary,#1f2328); border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.32)); border-radius:8px; padding:7px 9px; font-size:13px; font-family:inherit; outline:none; }
.dsr-input:focus,.dsr-select:focus { border-color:var(--dsw-alias-brand-primary,#2f6fb7); box-shadow:0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary,#2f6fb7) 18%, transparent); }
.dsr-checks { display:grid; grid-template-columns:1fr 1fr; gap:6px 10px; }
.dsr-check { display:flex; gap:6px; align-items:flex-start; font-size:12px; cursor:pointer; line-height:1.45; }
.dsr-check input { margin-top:2px; accent-color:var(--dsw-alias-brand-primary,#2f6fb7); }
.dsr-check small { display:block; color:var(--dsw-alias-label-secondary,#6b7280); font-size:10.5px; }
.dsr-btn { border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.32)); background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08)); color:var(--dsw-alias-label-primary,#1f2328); border-radius:8px; padding:6px 11px; font-size:12.5px; cursor:pointer; font-family:inherit; line-height:1.4; }
.dsr-btn:hover { border-color:var(--dsw-alias-border-l1,rgba(127,127,127,.5)); }
.dsr-btn:disabled { opacity:.5; cursor:default; }
.dsr-btn-primary { background:var(--dsw-alias-brand-primary,#2f6fb7); border-color:var(--dsw-alias-brand-primary,#2f6fb7); color:#fff; font-weight:600; width:100%; padding:9px 12px; font-size:13px; }
.dsr-btn-danger { color:var(--dsw-alias-state-error-primary,#c33b3b); }
.dsr-btn-link { border:none; background:none; padding:2px 4px; color:var(--dsw-alias-brand-primary,#2f6fb7); }
.dsr-badge { display:inline-flex; align-items:center; gap:4px; font-size:11px; border-radius:999px; padding:2px 8px; border:1px solid transparent; white-space:nowrap; }
.dsr-badge.ok { color:var(--dsw-alias-state-success-primary,#1c7c54); background:color-mix(in srgb, var(--dsw-alias-state-success-primary,#1c7c54) 12%, transparent); }
.dsr-badge.warn { color:var(--dsw-alias-state-warn-primary,#9a6a12); background:color-mix(in srgb, var(--dsw-alias-state-warn-primary,#9a6a12) 14%, transparent); }
.dsr-badge.err { color:var(--dsw-alias-state-error-primary,#c33b3b); background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#c33b3b) 12%, transparent); }
.dsr-badge.idle { color:var(--dsw-alias-state-idle-primary,#6b7280); background:color-mix(in srgb, var(--dsw-alias-state-idle-primary,#6b7280) 12%, transparent); }
.dsr-runs { max-height:52vh; overflow:auto; }
.dsr-run { border:1px solid transparent; border-radius:9px; padding:8px 9px; cursor:pointer; margin-bottom:5px; background:color-mix(in srgb, currentColor 3%, transparent); }
.dsr-run:hover { border-color:var(--dsw-alias-border-l1,rgba(127,127,127,.3)); }
.dsr-run.active { border-color:var(--dsw-alias-brand-primary,#2f6fb7); background:color-mix(in srgb, var(--dsw-alias-brand-primary,#2f6fb7) 8%, transparent); }
.dsr-run-title { font-size:12.8px; font-weight:600; display:flex; justify-content:space-between; gap:6px; align-items:center; }
.dsr-run-meta { font-size:11px; color:var(--dsw-alias-label-secondary,#6b7280); margin-top:4px; line-height:1.5; }
.dsr-run-stage { font-size:11px; margin-top:4px; line-height:1.5; display:flex; justify-content:space-between; gap:6px; }
.dsr-note { font-size:11.5px; line-height:1.6; color:var(--dsw-alias-label-secondary,#6b7280); }
.dsr-banner { border-radius:10px; padding:9px 12px; font-size:12.5px; line-height:1.6; margin-bottom:12px; border:1px solid transparent; }
.dsr-banner.error { color:var(--dsw-alias-state-error-primary,#c33b3b); background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#c33b3b) 9%, transparent); border-color:color-mix(in srgb, var(--dsw-alias-state-error-primary,#c33b3b) 25%, transparent); }
.dsr-banner.warn { color:var(--dsw-alias-state-warn-primary,#8a5f10); background:color-mix(in srgb, var(--dsw-alias-state-warn-primary,#9a6a12) 9%, transparent); border-color:color-mix(in srgb, var(--dsw-alias-state-warn-primary,#9a6a12) 25%, transparent); }
.dsr-banner.info { color:var(--dsw-alias-label-secondary,#6b7280); background:color-mix(in srgb, currentColor 4%, transparent); border-color:var(--dsw-alias-border-l1,rgba(127,127,127,.22)); }
.dsr-report-head { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap; }
.dsr-report-head h2 { margin:0; font-size:18px; font-weight:650; }
.dsr-meta-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px 12px; margin-top:12px; }
.dsr-meta-item { min-width:0; }
.dsr-meta-item .k { font-size:10.5px; color:var(--dsw-alias-label-secondary,#6b7280); margin-bottom:2px; }
.dsr-meta-item .v { font-size:12px; line-height:1.5; overflow-wrap:anywhere; }
.dsr-metrics { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:8px; margin-top:10px; }
.dsr-metric { border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.2)); border-radius:9px; padding:9px 10px; background:color-mix(in srgb, currentColor 2.5%, transparent); min-width:0; }
.dsr-metric .k { font-size:10.5px; color:var(--dsw-alias-label-secondary,#6b7280); margin-bottom:3px; }
.dsr-metric .v { font-size:14px; font-weight:600; line-height:1.4; overflow-wrap:anywhere; }
.dsr-metric .sub { font-size:10.5px; color:var(--dsw-alias-label-secondary,#6b7280); margin-top:3px; line-height:1.45; overflow-wrap:anywhere; }
.dsr-progress { height:7px; border-radius:999px; background:color-mix(in srgb, currentColor 10%, transparent); overflow:hidden; margin:8px 0; }
.dsr-progress > i { display:block; height:100%; border-radius:999px; background:var(--dsw-alias-brand-primary,#2f6fb7); transition:width .25s ease; }
.dsr-stages { max-height:300px; overflow:auto; margin-top:8px; }
.dsr-stage { display:flex; align-items:flex-start; gap:8px; padding:5px 0; border-bottom:1px dashed var(--dsw-alias-border-l1,rgba(127,127,127,.18)); font-size:12px; line-height:1.5; }
.dsr-stage:last-child { border-bottom:none; }
.dsr-stage .dot { width:8px; height:8px; border-radius:50%; margin-top:4px; flex:0 0 8px; background:var(--dsw-alias-state-idle-primary,#8b95a1); }
.dsr-stage .dot.running { background:var(--dsw-alias-brand-primary,#2f6fb7); }
.dsr-stage .dot.completed { background:var(--dsw-alias-state-success-primary,#1c7c54); }
.dsr-stage .dot.failed { background:var(--dsw-alias-state-error-primary,#c33b3b); }
.dsr-stage .dot.cancelled,.dsr-stage .dot.interrupted { background:var(--dsw-alias-state-warn-primary,#9a6a12); }
.dsr-stage .st-main { flex:1; min-width:0; }
.dsr-stage .st-name { font-weight:500; }
.dsr-stage .st-detail { color:var(--dsw-alias-label-secondary,#6b7280); font-size:11px; overflow-wrap:anywhere; }
.dsr-tabs { display:flex; flex-wrap:wrap; gap:6px; margin:4px 0 10px; }
.dsr-tab { border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.25)); background:var(--dsw-alias-bg-layer-1,#f8fafc); color:var(--dsw-alias-label-primary,#1f2328); border-radius:7px; padding:5px 9px; font-size:12px; cursor:pointer; font-family:inherit; }
.dsr-tab.active { border-color:var(--dsw-alias-brand-primary,#2f6fb7); background:color-mix(in srgb, var(--dsw-alias-brand-primary,#2f6fb7) 12%, transparent); color:var(--dsw-alias-brand-primary,#2f6fb7); font-weight:600; }
.dsr-md { font-size:13px; line-height:1.72; overflow-wrap:anywhere; }
.dsr-md h1,.dsr-md h2,.dsr-md h3,.dsr-md h4 { margin:16px 0 8px; line-height:1.35; font-weight:650; }
.dsr-md h1 { font-size:18px; } .dsr-md h2 { font-size:16px; border-bottom:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22)); padding-bottom:5px; } .dsr-md h3 { font-size:14.5px; } .dsr-md h4 { font-size:13.5px; }
.dsr-md p { margin:7px 0; white-space:pre-wrap; }
.dsr-md ul,.dsr-md ol { margin:6px 0; padding-left:23px; } .dsr-md li { margin:3px 0; }
.dsr-md blockquote { margin:8px 0; padding:4px 10px; border-left:3px solid var(--dsw-alias-border-l2,rgba(127,127,127,.45)); color:var(--dsw-alias-label-secondary,#6b7280); }
.dsr-md pre { background:color-mix(in srgb, currentColor 5%, transparent); padding:10px 12px; border-radius:8px; overflow:auto; font-size:12px; line-height:1.55; }
.dsr-md code { background:color-mix(in srgb, currentColor 6%, transparent); padding:1px 4px; border-radius:4px; font-size:.92em; }
.dsr-md table { border-collapse:collapse; margin:10px 0; font-size:12px; width:100%; display:block; overflow-x:auto; }
.dsr-md th,.dsr-md td { border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.28)); padding:5px 7px; text-align:left; vertical-align:top; }
.dsr-md th { background:color-mix(in srgb, currentColor 5%, transparent); font-weight:600; }
.dsr-md hr { border:none; border-top:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.25)); margin:12px 0; }
.dsr-md a { color:var(--dsw-alias-brand-primary,#2f6fb7); }
.dsr-empty { text-align:center; padding:50px 20px; color:var(--dsw-alias-label-secondary,#6b7280); font-size:13px; line-height:1.8; }
.dsr-json { font-size:11.5px; line-height:1.55; overflow:auto; max-height:320px; background:color-mix(in srgb, currentColor 4%, transparent); padding:10px; border-radius:8px; margin:8px 0 0; }
.dsr-inline-row { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.dsr-spacer { flex:1; }
.dsr-small { font-size:11px; color:var(--dsw-alias-label-secondary,#6b7280); }
.dsr-modal-backdrop { position:fixed; inset:0; z-index:1000; background:rgba(15,23,42,.46); display:flex; align-items:center; justify-content:center; padding:24px; box-sizing:border-box; }
.dsr-modal { width:min(1020px,100%); height:min(88vh,900px); background:var(--dsw-alias-bg-base,#fff); color:var(--dsw-alias-label-primary,#1f2328); border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35)); border-radius:14px; box-shadow:0 20px 60px rgba(0,0,0,.28); display:flex; flex-direction:column; overflow:hidden; }
.dsr-modal-head { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; padding:14px 18px 10px; border-bottom:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22)); }
.dsr-modal-head h2 { margin:0 0 4px; font-size:17px; font-weight:650; }
.dsr-modal-tabs { display:flex; gap:6px; flex-wrap:wrap; padding:10px 18px 0; }
.dsr-modal-body { flex:1; overflow:auto; padding:14px 20px 24px; }
.dsr-modal-body .dsr-md { max-width:960px; }
@media (max-width:1100px){ .dsr-layout { flex-direction:column; } .dsr-side { max-width:none; flex-basis:auto; width:100%; } .dsr-metrics { grid-template-columns:repeat(3,minmax(0,1fr)); } .dsr-meta-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } }
@media (max-width:640px){ .dsr-inner { padding:14px; } .dsr-metrics { grid-template-columns:repeat(2,minmax(0,1fr)); } .dsr-checks { grid-template-columns:1fr; } }
`

    async function api(path, options) {
      let res
      try {
        res = await fetch(API + path, options)
      } catch (error) {
        throw new Error('无法连接本地 DSH 服务：' + String(error?.message || error))
      }
      let body
      try {
        body = await res.json()
      } catch {
        throw new Error(`服务返回了无法解析的响应（HTTP ${res.status}）`)
      }
      if (!body || body.ok !== true) throw new Error(body?.error?.message || `请求失败（HTTP ${res.status}）`)
      return body.value
    }

    function formatTime(ms) {
      if (!ms) return '—'
      try { return new Date(ms).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) } catch { return String(ms) }
    }
    function statusLabel(s) { return STATUS[s] || s || '未知' }
    function badgeClass(status) {
      if (status === 'completed') return 'ok'
      if (status === 'failed') return 'err'
      if (status === 'running' || status === 'queued') return 'warn'
      return 'idle'
    }
    function escHtml(s) {
      return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
    }
    function inlineMd(s) {
      let x = escHtml(s)
      const codes = []
      x = x.replace(/`([^`]+)`/g, (_m, code) => {
        codes.push(code)
        return `\u0000CODE${codes.length - 1}\u0000`
      })
      x = x.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
      x = x.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      x = x.replace(/\u0000CODE(\d+)\u0000/g, (_m, index) => `<code>${codes[Number(index)] || ''}</code>`)
      return x
    }
    function tableToHtml(rows) {
      const cells = rows.map((r) => r.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim()))
      const isSep = (row) => row.length > 0 && row.every((c) => /^:?-{2,}:?$/.test(c))
      const filtered = cells.filter((row) => !isSep(row))
      if (!filtered.length) return ''
      const head = filtered[0]
      const body = filtered.slice(1)
      let html = '<table><thead><tr>' + head.map((c) => `<th>${inlineMd(c)}</th>`).join('') + '</tr></thead>'
      if (body.length) html += '<tbody>' + body.map((row) => '<tr>' + head.map((_h, i) => `<td>${inlineMd(row[i] || '')}</td>`).join('') + '</tr>').join('') + '</tbody>'
      return html + '</table>'
    }
    function mdToHtml(md) {
      const lines = String(md || '').replace(/\r\n/g, '\n').split('\n')
      const out = []
      let i = 0
      let list = null
      let code = null
      let table = null
      const closeList = () => { if (list) { out.push(`</${list}>`); list = null } }
      const flushTable = () => { if (table) { out.push(tableToHtml(table)); table = null } }
      for (i = 0; i < lines.length; i++) {
        const line = lines[i]
        if (/^\s*```/.test(line)) {
          if (code !== null) { out.push(`<pre><code>${escHtml(code.join('\n'))}</code></pre>`); code = null } else { closeList(); flushTable(); code = [] }
          continue
        }
        if (code !== null) { code.push(line); continue }
        if (/^\s*\|.*\|\s*$/.test(line)) { closeList(); if (!table) table = []; table.push(line.trim()); continue }
        flushTable()
        if (/^#{1,6}\s+/.test(line)) {
          closeList()
          const m = /^(#{1,6})\s+(.*)$/.exec(line)
          const level = Math.min(4, m[1].length)
          out.push(`<h${level}>${inlineMd(m[2])}</h${level}>`)
          continue
        }
        const ul = /^\s*[-*+]\s+(.*)$/.exec(line)
        const ol = /^\s*\d+\.\s+(.*)$/.exec(line)
        if (ul || ol) {
          const type = ul ? 'ul' : 'ol'
          if (list !== type) { closeList(); out.push(`<${type}>`); list = type }
          out.push(`<li>${inlineMd((ul || ol)[1])}</li>`)
          continue
        }
        if (/^>\s?/.test(line)) { closeList(); out.push(`<blockquote>${inlineMd(line.replace(/^>\s?/, ''))}</blockquote>`); continue }
        if (/^\s*---+\s*$/.test(line)) { closeList(); out.push('<hr/>'); continue }
        if (!line.trim()) { closeList(); continue }
        closeList()
        out.push(`<p>${inlineMd(line)}</p>`)
      }
      if (code !== null) out.push(`<pre><code>${escHtml(code.join('\n'))}</code></pre>`)
      flushTable(); closeList()
      return out.join('')
    }
    function Markdown({ text }) {
      return h('div', { className: 'dsr-md', dangerouslySetInnerHTML: { __html: mdToHtml(text) } })
    }

    function modelOptions(catalog) {
      const out = []
      for (const group of catalog?.groups || []) {
        for (const model of group.models || []) {
          const reasoning = model.reasoning || {}
          const rawEfforts = Array.isArray(reasoning.efforts)
            ? reasoning.efforts
            : Array.isArray(model.reasoningEfforts) ? model.reasoningEfforts : []
          const efforts = rawEfforts.map((item) => {
            if (typeof item === 'string') return { id: item, name: item, description: '' }
            const id = String(item?.id ?? item?.value ?? '')
            return { id, name: String(item?.name || item?.label || id), description: String(item?.description || '') }
          }).filter((item) => item.id)
          const defaultEffort = (typeof reasoning.defaultEffort === 'string' && reasoning.defaultEffort)
            || (typeof reasoning.defaults?.reasoningEffort === 'string' && reasoning.defaults.reasoningEffort)
            || undefined
          out.push({
            key: `${group.id}::${model.id}`, provider: group.id, providerName: group.name || group.id,
            model: model.id, modelName: model.name || model.id, description: model.description || '',
            efforts, defaultEffort, reasoningEffort: defaultEffort,
          })
        }
      }
      return out
    }
    function selectionKey(sel) { return sel ? `${sel.provider}::${sel.model}` : '' }
    function normalizeSelectionEffort(sel, options, fallback) {
      if (!sel) return null
      const found = options.find((o) => o.provider === sel.provider && o.model === sel.model)
      if (!found) return sel
      const available = (found.efforts || []).map((e) => e.id)
      let effort = sel.reasoningEffort
      if (effort && available.length > 0 && !available.includes(effort)) effort = undefined
      if (!effort && fallback && fallback.provider === sel.provider && fallback.model === sel.model
        && fallback.reasoningEffort && (available.length === 0 || available.includes(fallback.reasoningEffort))) {
        effort = fallback.reasoningEffort
      }
      if (!effort) effort = found.defaultEffort || available[0] || undefined
      const next = { ...sel }
      if (effort) next.reasoningEffort = effort
      else delete next.reasoningEffort
      return next
    }
    function selectionFromKey(key, options, fallback, currentEffort) {
      const found = options.find((o) => o.key === key)
      if (!found) return fallback || null
      const sel = { provider: found.provider, model: found.model }
      const available = (found.efforts || []).map((e) => e.id)
      let effort
      if (currentEffort && available.includes(currentEffort)) effort = currentEffort
      else if (found.defaultEffort) effort = found.defaultEffort
      else if (available.length > 0) effort = available[0]
      else if (fallback && fallback.provider === found.provider && fallback.model === found.model) effort = fallback.reasoningEffort
      if (effort) sel.reasoningEffort = effort
      return sel
    }
    function modelLabel(sel) {
      if (!sel) return '未配置'
      return `${sel.provider}/${sel.model}${sel.reasoningEffort ? ` (${sel.reasoningEffort})` : ''}`
    }
    function percent(v) {
      return typeof v === 'number' && Number.isFinite(v) ? `${Math.round(v * 100)}%` : '未提取'
    }
    function moduleTitle(boot, key) {
      const m = (boot?.modules || []).find((x) => x.key === key)
      return m ? m.title : key
    }
    function gapDetailsOf(report) {
      if (Array.isArray(report?.data_gap_details) && report.data_gap_details.length > 0) return report.data_gap_details
      return (report?.data_gaps || []).map((g, i) => ({
        code: `legacy_${i}`, categoryLabel: '数据限制', title: '', detail: String(g),
        affectedModules: [], impact: '', status: '', action: '',
      }))
    }
    function impactLabel(impact) { return impact === 'high' ? '高' : impact === 'medium' ? '中' : impact === 'low' ? '低' : (impact || '—') }

    function RunList({ runs, selectedId, onSelect }) {
      if (!runs.length) return h('div', { className: 'dsr-note' }, '还没有分析记录。在左侧输入 A 股代码或名称开始一次研究。')
      return h('div', { className: 'dsr-runs' },
        runs.map((run) => h('div', {
          key: run.runId, className: 'dsr-run' + (run.runId === selectedId ? ' active' : ''),
          onClick: () => onSelect(run.runId), role: 'button', tabIndex: 0,
          onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') onSelect(run.runId) },
        },
          h('div', { className: 'dsr-run-title' },
            h('span', null, run.stockName ? `${run.stockName} · ${run.ticker || run.thscode || ''}` : (run.symbolQuery || '解析中')),
            h('span', { className: 'dsr-badge ' + badgeClass(run.status) }, statusLabel(run.status)),
          ),
          h('div', { className: 'dsr-run-meta' }, `${run.researchDepth} · ${formatTime(run.createdAt)} · ${run.incomplete ? '报告不完整' : (run.resultStatus || '')}`),
          (run.status === 'running' || run.status === 'queued')
            ? h('div', { className: 'dsr-run-stage' }, h('span', null, run.currentStage || '—'), h('span', null, `${run.progress || 0}%`))
            : null,
        )),
      )
    }

    function ModelSelect({ label, value, onChange, options, defaultSelection, disabled }) {
      const opts = [...options]
      const currentKey = selectionKey(value)
      if (currentKey && !opts.some((o) => o.key === currentKey) && value) {
        opts.unshift({
          key: currentKey, provider: value.provider, providerName: value.provider,
          model: value.model, modelName: value.model, reasoningEffort: value.reasoningEffort,
          efforts: [], defaultEffort: value.reasoningEffort,
        })
      }
      const selected = opts.find((o) => o.key === currentKey)
      const efforts = selected?.efforts || []
      const effortValue = value?.reasoningEffort || selected?.defaultEffort || efforts[0]?.id || ''
      const changeEffort = (effort) => {
        if (!value) return
        const next = { ...value }
        if (effort) next.reasoningEffort = effort
        else delete next.reasoningEffort
        onChange(next)
      }
      return h('div', { className: 'dsr-field' },
        h('label', null, label),
        h('select', {
          className: 'dsr-select', value: currentKey, disabled: disabled || opts.length === 0,
          'aria-label': label,
          onChange: (e) => onChange(selectionFromKey(e.target.value, opts, defaultSelection, value?.reasoningEffort)),
        },
          opts.length === 0 ? h('option', { value: '' }, '未找到可用模型') : null,
          opts.map((o) => h('option', { key: o.key, value: o.key }, `${o.providerName} / ${o.modelName}`)),
        ),
        efforts.length > 0 ? h('div', { className: 'dsr-field', style: { marginTop: 6, marginBottom: 0 } },
          h('label', { htmlFor: `dsr-effort-${label}` }, '思考等级'),
          h('select', {
            id: `dsr-effort-${label}`,
            className: 'dsr-select',
            'aria-label': `${label} 思考等级`,
            value: effortValue,
            disabled: disabled || !value,
            onChange: (e) => changeEffort(e.target.value),
          }, efforts.map((effort) => h('option', {
            key: effort.id, value: effort.id, title: effort.description || '',
          }, `${effort.name || effort.id}${effort.description ? ` — ${effort.description}` : ''}`))),
        ) : null,
      )
    }

    function AnalysisForm({ boot, onStart, submitting, error }) {
      const [symbol, setSymbol] = useState('')
      const [depth, setDepth] = useState(boot?.defaults?.depth || '标准')
      const [analysts, setAnalysts] = useState(boot?.defaults?.analysts || ['market', 'fundamentals', 'news', 'social'])
      const [useWind, setUseWind] = useState(true)
      const [quick, setQuick] = useState(boot?.defaultSelection || null)
      const [deep, setDeep] = useState(boot?.defaultSelection || null)
      const [validationError, setValidationError] = useState('')
      const [valuation, setValuation] = useState({
        waccPct: '', erpPct: '', stage1Years: '5', stage1GrowthPct: '', fadeYears: '5', terminalGrowthPct: '',
      })
      const options = useMemo(() => modelOptions(boot?.catalog), [boot])
      useEffect(() => {
        if (!boot) return
        setDepth(boot.defaults?.depth || '标准')
        setAnalysts(boot.defaults?.analysts || ['market', 'fundamentals', 'news', 'social'])
        const rawFallback = boot.defaultSelection || (options[0] ? selectionFromKey(options[0].key, options, null) : null)
        const fallback = normalizeSelectionEffort(rawFallback, options, boot.defaultSelection)
        setQuick(fallback); setDeep(fallback)
      }, [boot, options])
      const toggle = (key) => setAnalysts((prev) => prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key])
      const setVal = (key, value) => setValuation((prev) => ({ ...prev, [key]: value }))
      const fillExampleValuation = () => setValuation({
        waccPct: '8.5', erpPct: '', stage1Years: '5', stage1GrowthPct: '5', fadeYears: '5', terminalGrowthPct: '2',
      })
      const submit = async (e) => {
        if (e) e.preventDefault()
        if (!symbol.trim()) return
        setValidationError('')
        const active = ['waccPct', 'erpPct', 'stage1GrowthPct', 'terminalGrowthPct'].some((k) => String(valuation[k] || '').trim() !== '')
          || String(valuation.stage1Years || '').trim() !== '5' || String(valuation.fadeYears || '').trim() !== '5'
        if (active && !useWind && String(valuation.waccPct || '').trim() === '') {
          setValidationError('未启用 Wind MCP 时无法自动测算 WACC；请在情景估值中直接填写 WACC（%），或勾选「使用 Wind MCP 补充数据」。')
          return
        }
        let valuationAssumptions
        if (active) {
          valuationAssumptions = {}
          for (const key of ['waccPct', 'erpPct', 'stage1Years', 'stage1GrowthPct', 'fadeYears', 'terminalGrowthPct']) {
            const text = String(valuation[key] || '').trim()
            if (!text) continue
            const n = Number(text)
            if (!Number.isFinite(n)) { setValidationError('情景估值参数必须是数字'); return }
            valuationAssumptions[key] = n
          }
        }
        await onStart({
          symbol: symbol.trim(), researchDepth: depth, analysts, useWind, quickModel: quick, deepModel: deep,
          ...(valuationAssumptions ? { valuationAssumptions } : {}),
        })
      }
      const connected = boot?.auth?.connected
      const numField = (key, label, placeholder, step = 'any') => h('div', { className: 'dsr-field', style: { marginBottom: 0 } },
        h('label', { htmlFor: `dsr-val-${key}` }, label),
        h('input', {
          id: `dsr-val-${key}`, className: 'dsr-input', type: 'number', step,
          value: valuation[key], placeholder, disabled: submitting,
          onChange: (e) => setVal(key, e.target.value),
        }),
      )
      return h('section', { className: 'dsr-card' },
        h('h2', null, '新建分析'),
        boot && !connected ? h('div', { className: 'dsr-banner warn' }, '同花顺账号尚未连接。请先在左侧「同花顺金融数据」→ 账号/设置页连接，再发起分析。') : null,
        validationError ? h('div', { className: 'dsr-banner error' }, validationError) : null,
        error ? h('div', { className: 'dsr-banner error' }, error) : null,
        h('form', { onSubmit: submit },
          h('div', { className: 'dsr-field' },
            h('label', { htmlFor: 'dsr-symbol' }, 'A 股代码或名称'),
            h('input', {
              id: 'dsr-symbol', className: 'dsr-input', value: symbol, autoComplete: 'off',
              placeholder: '例如 600519、600519.SH、贵州茅台',
              onChange: (e) => setSymbol(e.target.value), disabled: submitting,
            }),
          ),
          h('div', { className: 'dsr-field' },
            h('label', { htmlFor: 'dsr-depth' }, '研究深度'),
            h('select', { id: 'dsr-depth', className: 'dsr-select', value: depth, onChange: (e) => setDepth(e.target.value), disabled: submitting },
              (boot?.depths || []).map((d) => h('option', { key: d.name, value: d.name }, `${d.name}${d.name === boot.defaults?.depth ? '（默认）' : ''}`)),
            ),
          ),
          h('div', { className: 'dsr-field' },
            h('label', null, '参与分析师'),
            h('div', { className: 'dsr-checks' },
              (boot?.analysts || []).map((a) => h('label', { key: a.key, className: 'dsr-check', title: a.description },
                h('input', { type: 'checkbox', checked: analysts.includes(a.key), onChange: () => toggle(a.key), disabled: submitting }),
                h('span', null, a.shortLabel || a.label, h('small', null, a.description)),
              )),
            ),
          ),
          h('div', { className: 'dsr-field' },
            h('label', { className: 'dsr-check', htmlFor: 'dsr-use-wind', title: 'Wind MCP 为可选数据源；关闭后本次分析不会调用 Wind MCP。' },
              h('input', { id: 'dsr-use-wind', type: 'checkbox', checked: useWind, onChange: () => setUseWind((v) => !v), disabled: submitting }),
              h('span', null, '使用 Wind MCP 补充数据（可选）',
                h('small', null, useWind
                  ? '补充估值历史分位、总市值、机构一致预期；自动 WACC 也依赖 Wind。'
                  : '本次仅使用同花顺数据，不调用 Wind MCP；相关项将列入数据缺口。')),
            ),
            boot?.wind && boot.wind.available === false
              ? h('div', { className: 'dsr-note', style: { marginTop: 4 } }, '未检测到 Wind MCP 工具（wind-tools）；仍可勾选，但取数失败时相关项会标记为数据缺口。')
              : null,
          ),
          h(ModelSelect, { label: '快速模型（分析师/辩论/交易员/提取）', value: quick, onChange: setQuick, options, defaultSelection: boot?.defaultSelection, disabled: submitting }),
          h(ModelSelect, { label: '深度模型（研究经理/风控经理）', value: deep, onChange: setDeep, options, defaultSelection: boot?.defaultSelection, disabled: submitting }),
          h('details', { className: 'dsr-field', style: { marginBottom: 10 } },
            h('summary', { style: { cursor: 'pointer', fontSize: 12.5, fontWeight: 600, marginBottom: 4 } }, '情景估值（可选，需填写您的假设）'),
            h('div', { className: 'dsr-note', style: { margin: '4px 0 8px', lineHeight: 1.6 } }, useWind
              ? '不填则不生成 DCF，也不影响普通分析。WACC 与 ERP 二选一：填 WACC 直接使用；WACC 留空时自动用 Wind 无风险利率、Beta 与税后债务成本测算，需填写 ERP。所有输入只作为显式假设，报告会与真实数据分开标注。'
              : '不填则不生成 DCF，也不影响普通分析。当前已关闭 Wind MCP 补充数据，无法自动测算 WACC；请在下方直接填写 WACC（%）。所有输入只作为显式假设，报告会与真实数据分开标注。'),
            h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 } },
              numField('waccPct', 'WACC（%）— 留空自动', '例如 8.5'),
              numField('erpPct', '股权风险溢价 ERP（%）', '例如 6'),
              numField('stage1Years', '高增长年数', '5', '1'),
              numField('stage1GrowthPct', '高增长增长率（%）', '例如 5'),
              numField('fadeYears', '线性过渡年数', '5', '0'),
              numField('terminalGrowthPct', '永续增长率（%）', '例如 2'),
            ),
            h('button', { type: 'button', className: 'dsr-btn dsr-btn-link', style: { marginTop: 6, paddingLeft: 0 }, disabled: submitting, onClick: fillExampleValuation }, '填入示例参数（可修改，不代表预测）'),
          ),
          h('div', { className: 'dsr-note', style: { margin: '6px 0 10px' } }, useWind
            ? '仅基于当前行情和当前数据；不提供历史日期回放。Wind 补充的估值历史分位/总市值/一致预期与同花顺行业、财报数据分别标注来源；社交平台等缺口会在报告中明确标注。'
            : '仅基于当前行情和当前数据；不提供历史日期回放。本次已关闭 Wind MCP 补充数据，仅使用同花顺数据；相关数据缺口会在报告中明确标注。'),
          h('button', { type: 'submit', className: 'dsr-btn dsr-btn-primary', disabled: submitting || !symbol.trim() || !connected || analysts.length === 0 },
            submitting ? '提交中…' : '开始分析'),
        ),
      )
    }

    function ProgressCard({ run, onCancel, cancelling }) {
      const active = run.status === 'queued' || run.status === 'running'
      const stages = run.stages || []
      return h('section', { className: 'dsr-card' },
        h('div', { className: 'dsr-report-head' },
          h('div', null,
            h('div', { className: 'dsr-inline-row' },
              h('h2', { style: { margin: 0 } }, run.stockName ? `${run.stockName}（${run.thscode || run.ticker}）` : (run.symbolQuery || '正在解析标的')),
              h('span', { className: 'dsr-badge ' + badgeClass(run.status) }, statusLabel(run.status)),
            ),
            h('div', { className: 'dsr-small', style: { marginTop: 5 } }, `${run.researchDepth} 深度 · ${run.analysts.join(' / ')} · ${run.useWind === false ? '不使用 Wind MCP' : '使用 Wind MCP'} · 创建于 ${formatTime(run.createdAt)}`),
          ),
          active ? h('button', { className: 'dsr-btn dsr-btn-danger', onClick: onCancel, disabled: cancelling }, cancelling ? '取消中…' : '取消分析') : null,
        ),
        h('div', { className: 'dsr-progress', role: 'progressbar', 'aria-valuenow': run.progress || 0, 'aria-valuemin': 0, 'aria-valuemax': 100 },
          h('i', { style: { width: `${Math.min(100, Math.max(0, run.progress || 0))}%` } })),
        h('div', { className: 'dsr-inline-row' },
          h('span', { style: { fontSize: '12.5px' } }, `当前阶段：${run.currentStage || '—'}`),
          h('span', { className: 'dsr-spacer' }),
          h('span', { className: 'dsr-small' }, `${run.completedUnits || 0} / ${run.totalUnits || '—'} 步 · tokens ${run.tokensUsed || 0}`),
        ),
        run.error ? h('div', { className: 'dsr-banner error', style: { marginTop: 10, marginBottom: 0 } }, run.error) : null,
        run.warnings?.length ? h('div', { className: 'dsr-banner warn', style: { marginTop: 10, marginBottom: 0 } }, run.warnings.join('；')) : null,
        stages.length ? h('div', { className: 'dsr-stages' }, stages.map((s, idx) => h('div', { key: `${s.key}-${idx}`, className: 'dsr-stage' },
          h('span', { className: 'dot ' + (s.status || '') }),
          h('div', { className: 'st-main' },
            h('div', { className: 'st-name' }, s.label || s.key),
            s.detail || s.error ? h('div', { className: 'st-detail' }, s.error ? `错误：${s.error}` : s.detail) : null,
          ),
          h('span', { className: 'dsr-small' }, STAGE_LABEL[s.status] || s.status || ''),
        ))) : null,
      )
    }

    function fmtNum(v, digits = 2) {
      return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : '—'
    }

    function ScenarioCard({ scenario }) {
      if (!scenario) return null
      if (!scenario.ok) {
        return h('section', { className: 'dsr-card' },
          h('h2', null, '情景估值（未生成）'),
          h('div', { className: 'dsr-banner warn', style: { marginBottom: 0 } }, scenario.error || '数据不足，未生成情景估值。'),
          scenario.base ? h('div', { className: 'dsr-note', style: { marginTop: 8 } }, `基期简化 FCFF：${fmtNum(scenario.base.fcffYi)} 亿元；${scenario.base.note || ''}`) : null,
        )
      }
      const w = scenario.wacc || {}
      const b = scenario.base || {}
      const m = scenario.market || {}
      return h('section', { className: 'dsr-card' },
        h('div', { className: 'dsr-inline-row', style: { marginBottom: 6 } },
          h('h2', { style: { margin: 0 } }, '情景估值（用户假设）'),
          h('span', { className: 'dsr-badge warn' }, '机械测算，不是预测或目标价'),
        ),
        h('div', { className: 'dsr-note', style: { lineHeight: 1.7, marginBottom: 8 } },
          `基准 WACC ${fmtNum(w.waccPct, 2)}%（${w.source === 'user' ? '用户填写' : '自动测算：无风险利率 + Beta × ERP，再加权税后债务成本'}）。` +
          `基期 ${b.period || '—'}；简化 FCFF ${fmtNum(b.fcffYi)} 亿元；净债务 ${fmtNum(b.netDebtYi)} 亿元；Wind 总市值 ${fmtNum(m.marketValueYi)} 亿元。` +
          ` 假设：高增长 ${scenario.assumptions?.stage1Years ?? '—'} 年/${fmtNum(scenario.assumptions?.stage1GrowthPct, 2)}%，过渡 ${scenario.assumptions?.fadeYears ?? '—'} 年，永续 ${fmtNum(scenario.assumptions?.terminalGrowthPct, 2)}%。`),
        scenario.warnings?.length ? h('div', { className: 'dsr-banner warn', style: { marginBottom: 8 } }, scenario.warnings.join('；')) : null,
        h('div', { style: { overflowX: 'auto' } },
          h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: 12, textAlign: 'right' } },
            h('thead', null, h('tr', null, ['情景', 'WACC', '高增长', '永续增长', '企业价值(亿元)', '股权价值(亿元)', '隐含股价(元)', '相对当前市值', '终值占比'].map((x) => h('th', { key: x, style: { padding: '4px 6px', whiteSpace: 'nowrap' } }, x)))),
            h('tbody', null, (scenario.scenarios || []).map((s) => h('tr', { key: s.name },
              h('td', { style: { padding: '4px 6px', fontWeight: s.name === '基准' ? 700 : 400 } }, s.name),
              s.ok ? [
                h('td', { key: 'w', style: { padding: '4px 6px' } }, `${fmtNum(s.waccPct, 2)}%`),
                h('td', { key: 'g', style: { padding: '4px 6px' } }, `${fmtNum(s.stage1GrowthPct, 2)}%`),
                h('td', { key: 't', style: { padding: '4px 6px' } }, `${fmtNum(s.terminalGrowthPct, 2)}%`),
                h('td', { key: 'ev', style: { padding: '4px 6px' } }, fmtNum(s.enterpriseValueYi)),
                h('td', { key: 'eq', style: { padding: '4px 6px' } }, fmtNum(s.equityValueYi)),
                h('td', { key: 'p', style: { padding: '4px 6px' } }, fmtNum(s.impliedPrice)),
                h('td', { key: 'u', style: { padding: '4px 6px' } }, s.upsidePct == null ? '—' : `${fmtNum(s.upsidePct)}%`),
                h('td', { key: 'tv', style: { padding: '4px 6px' } }, s.terminalValueSharePct == null ? '—' : `${fmtNum(s.terminalValueSharePct)}%`),
              ] : h('td', { colSpan: 8, style: { padding: '4px 6px', textAlign: 'left' } }, `无效：${s.error || ''}`),
            ))),
          ),
        ),
        h('div', { className: 'dsr-note', style: { marginTop: 8, lineHeight: 1.65 } },
          `敏感性（隐含股价，元，行=WACC，列=永续增长率）：${(scenario.sensitivity || []).map((row) => `WACC ${fmtNum(row.waccPct, 2)}% → ${(row.cells || []).map((c) => `${fmtNum(c.terminalGrowthPct, 2)}%: ${c.ok ? fmtNum(c.impliedPrice) : '无效'}`).join('，')}`).join('；')}。`),
        h('div', { className: 'dsr-banner warn', style: { marginTop: 8, marginBottom: 0 } }, scenario.disclaimer || '情景估值是用户假设下的机械敏感性测算，不是公司预测或可靠目标价。'),
      )
    }

    function ReportView({ run, report, boot, onCancel, cancelling }) {
      const [activeModule, setActiveModule] = useState(null)
      const modules = boot?.modules || []
      useEffect(() => {
        if (!report) { setActiveModule(null); return }
        setActiveModule((prev) => (prev && modules.some((m) => m.key === prev)) ? prev : (modules[0]?.key || null))
      }, [report?.runId, report?.analysis_id, modules.length])
      if (!report) return null
      const decision = report.decision || {}
      const conf = typeof report.confidence_score === 'number' ? `${Math.round(report.confidence_score * 100)}%` : '未提取'
      const complete = report.status === 'completed' && report.extraction?.complete !== false
      const gaps = gapDetailsOf(report)
      const dataFacts = report.meta?.dataFacts || {}
      const industryFact = dataFacts.industry
      const dividendFact = dataFacts.dividendYield
      const windFact = dataFacts.wind
      const attentionFact = dataFacts.attention
      const scenario = report.valuation_scenario
      const windMode = windFact?.attempted ? 'used'
        : windFact?.enabled === false ? 'disabled'
        : windFact?.enabled === true ? 'unavailable' : 'none'
      const windSourceLabel = windMode === 'used' ? '同花顺金融数据 + Wind MCP 补充'
        : windMode === 'disabled' ? '同花顺金融数据（已按选择关闭 Wind MCP）'
        : windMode === 'unavailable' ? '同花顺金融数据（Wind MCP 不可用）'
        : '同花顺金融数据（当前快照）'
      const active = modules.find((m) => m.key === activeModule) || modules[0]
      const modText = active ? (report.reports?.[active.key] || '（该模块暂无内容）') : ''
      const metaItems = [
        ['分析生成日期', report.analysis_date || '—'],
        ['数据冻结截止', report.captured_at_text || report.captured_at || '—'],
        ['最新交易日', report.latest_trading_day || '—'],
        ['研究深度', report.research_depth || '—'],
        ['参与分析师', (report.analysts || []).join('、') || '—'],
        ['模型', report.model_info || '—'],
        ['耗时 / tokens', `${report.execution_time ?? '—'} 秒 / ${report.tokens_used ?? '—'}`],
        ['数据来源', windSourceLabel],
        ...(industryFact ? [['行业归属', `${industryFact.name}（${industryFact.code}）· ${industryFact.peerCount ?? 0} 家同业样本`]] : []),
        ...(dividendFact ? [['近 12 个月现金股息率（近似）', typeof dividendFact.trailing12mPct === 'number' ? `${dividendFact.trailing12mPct.toFixed(2)}%` : '未计算']] : []),
        ...(windFact?.realtime?.marketValueYi != null ? [['总市值（Wind）', `${fmtNum(windFact.realtime.marketValueYi)} 亿元`]] : []),
        ...(windFact?.valuationOk ? [[
          'Wind 估值历史分位',
          `PE(TTM) 3年 ${fmtNum(windFact.trends?.pe?.percentile3y, 1)}% / 5年 ${fmtNum(windFact.trends?.pe?.percentile5y, 1)}%；PB 3年 ${fmtNum(windFact.trends?.pb?.percentile3y, 1)}% / 5年 ${fmtNum(windFact.trends?.pb?.percentile5y, 1)}%（Wind 自身口径）`,
        ]] : []),
        ...(windFact?.consensusOk ? [[
          'Wind 机构一致预期（第三方）',
          `${windFact.consensus.rating || '—'} · ${windFact.consensus.institutionCount ?? '—'} 家机构 · 一致目标价 ${fmtNum(windFact.consensus.consensusTargetPrice)} 元（非本报告目标价）`,
        ]] : []),
        ...(attentionFact?.hotStock?.ok ? [[
          '市场关注度代理（同花顺，非社交情绪）',
          attentionFact.hotStock.inTop100 ? `当日热股榜第 ${attentionFact.hotStock.rank} 位` : '当日热股榜未进入 Top100',
        ]] : []),
      ]
      return h(React.Fragment, null,
        h('section', { className: 'dsr-card' },
          h('div', { className: 'dsr-report-head' },
            h('div', null,
              h('div', { className: 'dsr-inline-row' },
                h('h2', null, `${report.stock_name || ''}（${report.stock_symbol || ''}）研究分析报告`),
                h('span', { className: 'dsr-badge ' + (complete ? 'ok' : 'warn') }, complete ? '报告完成' : '报告不完整'),
              ),
              h('div', { className: 'dsr-small', style: { marginTop: 5 } }, `runId ${report.runId || run.runId} · 仅当前时点分析 · 不构成投资建议`),
            ),
            h('div', { className: 'dsr-header-actions' },
              active ? h('button', { className: 'dsr-btn dsr-btn-link', onClick: () => navigator.clipboard?.writeText(modText || '').catch(() => {}) }, '复制当前模块') : null,
              h('button', { className: 'dsr-btn', onClick: () => window.open(`${API}/runs/${encodeURIComponent(run.runId)}/data`, '_blank', 'noopener') }, '原始数据包'),
              h('button', { className: 'dsr-btn', onClick: () => { const a = document.createElement('a'); a.href = `${API}/runs/${encodeURIComponent(run.runId)}/markdown`; a.download = ''; document.body.appendChild(a); a.click(); a.remove() } }, '下载 Markdown'),
            ),
          ),
          h('div', { className: 'dsr-banner warn', style: { marginTop: 12, marginBottom: 0 } }, '风险提示：本报告由大模型基于同花顺当前时点数据' + (windFact?.attempted ? '及 Wind MCP 补充数据' : '') + '生成，仅供研究参考，不构成投资建议。Wind 一致预期属于第三方预测，不是本报告模型目标价；情景估值是基于用户假设的机械测算。数据缺失处不应被视为事实。'),
          !complete ? h('div', { className: 'dsr-banner warn', style: { marginTop: 10, marginBottom: 0 } },
            '结构化决策提取不完整，以下结构化指标可能缺失，请以报告正文为准。'
            + (report.extraction?.errors?.length ? `（${report.extraction.errors.join('；')}）` : '')) : null,
          report.summary ? h('div', { style: { marginTop: 14 } },
            h('div', { className: 'dsr-note', style: { marginBottom: 4 } }, '执行摘要'),
            h(Markdown, { text: report.summary }),
          ) : h('div', { className: 'dsr-note', style: { marginTop: 14 } }, '执行摘要尚未生成（结构化决策提取不完整）。'),
          h('div', { className: 'dsr-metrics' },
            h('div', { className: 'dsr-metric' }, h('div', { className: 'k' }, '投资建议'), h('div', { className: 'v' }, decision.action || '未提取到')),
            h('div', { className: 'dsr-metric' }, h('div', { className: 'k' }, '目标价'), h('div', { className: 'v', style: { fontSize: 13 } }, typeof decision.target_price === 'number' ? `¥ ${decision.target_price}` : '未形成可靠目标价')),
            h('div', { className: 'dsr-metric' }, h('div', { className: 'k' }, '模型置信度'), h('div', { className: 'v' }, conf), h('div', { className: 'sub' }, '主观置信度，不是收益概率')),
            h('div', { className: 'dsr-metric' }, h('div', { className: 'k' }, '风险评估'), h('div', { className: 'v' }, report.risk_level || '未提取到'), h('div', { className: 'sub' }, typeof decision.risk_score === 'number' ? `risk_score ${decision.risk_score}` : 'risk_score 未提取')),
            h('div', { className: 'dsr-metric' }, h('div', { className: 'k' }, '报告完整度'), h('div', { className: 'v', style: { fontSize: 13 } }, complete ? '完整' : '不完整'), h('div', { className: 'sub' }, `${gaps.length} 项数据缺口`)),
          ),
          Array.isArray(report.key_points) && report.key_points.length ? h('div', { style: { marginTop: 12 } },
            h('div', { className: 'dsr-note', style: { marginBottom: 4 } }, '关键要点'),
            h('ul', { style: { margin: '4px 0 0', paddingLeft: 20, fontSize: 12.5, lineHeight: 1.65 } }, report.key_points.map((p, i) => h('li', { key: i }, p))),
          ) : null,
          h('div', { className: 'dsr-meta-grid' }, metaItems.map(([k, v]) => h('div', { key: k, className: 'dsr-meta-item' }, h('div', { className: 'k' }, k), h('div', { className: 'v' }, v)))),
        ),
        h(ScenarioCard, { scenario }),
        h('section', { className: 'dsr-card' },
          h('div', { className: 'dsr-inline-row', style: { marginBottom: 8 } },
            h('h2', { style: { margin: 0 } }, '研究报告模块'),
            h('span', { className: 'dsr-small' }, '页面展示 12 个去重模块 · JSON 保留 13 个原始键'),
          ),
          h('div', { className: 'dsr-tabs', role: 'tablist' },
            modules.map((m, i) => h('button', {
              key: m.key, role: 'tab', 'aria-selected': m.key === activeModule,
              className: 'dsr-tab' + (m.key === activeModule ? ' active' : ''),
              onClick: () => setActiveModule(m.key), title: m.actor,
            }, `${i + 1}. ${m.title}`)),
          ),
          active ? h('div', null,
            h('div', { className: 'dsr-small', style: { marginBottom: 8 } }, `${active.title} · ${active.actor} · ${String(modText).length} 字符`),
            h(Markdown, { text: modText }),
          ) : h('div', { className: 'dsr-note' }, '没有可展示的模块。'),
        ),
        h('section', { className: 'dsr-card' },
          h('details', null,
            h('summary', { style: { cursor: 'pointer', fontSize: 13, fontWeight: 600 } }, `数据缺口与限制（${gaps.length} 项）`),
            h('div', { style: { margin: '10px 0 0', display: 'flex', flexDirection: 'column', gap: 8 } },
              gaps.map((gap, i) => h('div', {
                key: gap.code || i,
                style: { border: '1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22))', borderRadius: 8, padding: '8px 10px' },
              },
                h('div', { className: 'dsr-inline-row', style: { justifyContent: 'space-between', gap: 6 } },
                  h('strong', { style: { fontSize: '12.5px' } }, gap.title || '数据限制'),
                  h('span', { className: 'dsr-badge idle', title: gap.code || '' }, gap.categoryLabel || gap.category || '数据限制'),
                ),
                h('div', { className: 'dsr-note', style: { marginTop: 4, fontSize: 12, lineHeight: 1.65 } }, gap.detail || ''),
                (gap.affectedModules?.length || gap.impact || gap.status) ? h('div', { className: 'dsr-small', style: { marginTop: 4, lineHeight: 1.6 } }, [
                  gap.affectedModules?.length ? `影响模块：${gap.affectedModules.map((k) => moduleTitle(boot, k)).join('、')}` : '',
                  gap.impact ? `影响程度：${impactLabel(gap.impact)}` : '',
                  gap.status ? `状态：${gap.status}` : '',
                ].filter(Boolean).join(' · ')) : null,
                gap.action ? h('div', { className: 'dsr-small', style: { marginTop: 2, lineHeight: 1.6 } }, `建议：${gap.action}`) : null,
              )),
            ),
            h('div', { className: 'dsr-note', style: { marginTop: 10 } }, '数据缺口按来源分类标注，不会用模型猜测填充；行业/同业与股息率已按同花顺可用数据补充或近似计算，具体口径见基本面报告。'),
          ),
        ),
        h('section', { className: 'dsr-card' },
          h('details', null,
            h('summary', { style: { cursor: 'pointer', fontSize: 13, fontWeight: 600 } }, '运行与溯源信息'),
            h('div', { className: 'dsr-note', style: { marginTop: 8 } }, `数据冻结截止：${report.captured_at_text || report.captured_at || '—'}；最新交易日：${report.latest_trading_day || '—'}。以下为本次运行的模型、用量、提示词版本与数据事实元信息。`),
            h('pre', { className: 'dsr-json' }, JSON.stringify({ meta: report.meta, extraction: report.extraction }, null, 2)),
          ),
        ),
      )
    }

    function GuideModal({ open, onClose }) {
      const [sections, setSections] = useState([])
      const [activeKey, setActiveKey] = useState('quickstart')
      const [loading, setLoading] = useState(false)
      const [error, setError] = useState('')
      useEffect(() => {
        if (!open) return
        let alive = true
        setLoading(true); setError('')
        api('/guide').then((res) => {
          if (!alive) return
          const list = Array.isArray(res.sections) ? res.sections : []
          setSections(list)
          setActiveKey((prev) => list.some((s) => s.key === prev) ? prev : (list[0]?.key || ''))
        }).catch((err) => { if (alive) setError(String(err?.message || err)) })
          .finally(() => { if (alive) setLoading(false) })
        return () => { alive = false }
      }, [open])
      useEffect(() => {
        if (!open) return
        const onKey = (e) => { if (e.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [open, onClose])
      if (!open) return null
      const active = sections.find((s) => s.key === activeKey) || sections[0]
      return h('div', {
        className: 'dsr-modal-backdrop', role: 'presentation',
        onMouseDown: (e) => { if (e.target === e.currentTarget) onClose() },
      },
        h('div', { className: 'dsr-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '使用教程' },
          h('div', { className: 'dsr-modal-head' },
            h('div', null,
              h('h2', null, '使用教程'),
              h('div', { className: 'dsr-note' }, '安装前置插件与 Wind MCP、界面使用、数据口径和限制、项目血缘与上游介绍；内容来自插件 docs。'),
              h('div', { className: 'dsr-note', style: { marginTop: 4 } },
                '前置官网：',
                h('a', { href: 'https://fuyao.aicubes.cn/', target: '_blank', rel: 'noopener noreferrer', style: { color: 'var(--dsw-alias-brand-primary,#2f6fb7)' } }, '同花顺金融数据'),
                ' · ',
                h('a', { href: 'https://market.windalice.com/#/faq', target: '_blank', rel: 'noopener noreferrer', style: { color: 'var(--dsw-alias-brand-primary,#2f6fb7)' } }, 'Wind 金融数据 MCP 官网 / FAQ'),
              ),
            ),
            h('button', { className: 'dsr-btn', onClick: onClose, 'aria-label': '关闭使用教程' }, '关闭'),
          ),
          h('div', { className: 'dsr-modal-tabs', role: 'tablist' },
            sections.map((section) => h('button', {
              key: section.key, role: 'tab', 'aria-selected': section.key === activeKey,
              className: 'dsr-tab' + (section.key === activeKey ? ' active' : ''),
              onClick: () => setActiveKey(section.key),
            }, section.title)),
          ),
          h('div', { className: 'dsr-modal-body' },
            loading ? h('div', { className: 'dsr-note' }, '正在读取教程…')
              : error ? h('div', { className: 'dsr-banner error' }, `教程加载失败：${error}`)
                : !active ? h('div', { className: 'dsr-note' }, '暂无教程内容。')
                  : active.error ? h('div', { className: 'dsr-banner error' }, active.error)
                    : h(Markdown, { text: active.content }),
          ),
        ),
      )
    }

    function StockResearchPage() {
      const [boot, setBoot] = useState(null)
      const [bootError, setBootError] = useState('')
      const [runs, setRuns] = useState([])
      const [selectedId, setSelectedId] = useState(null)
      const [detail, setDetail] = useState(null)
      const [detailError, setDetailError] = useState('')
      const [formError, setFormError] = useState('')
      const [submitting, setSubmitting] = useState(false)
      const [cancelling, setCancelling] = useState(false)
      const [guideOpen, setGuideOpen] = useState(false)
      const closeGuide = useCallback(() => setGuideOpen(false), [])
      const selectedRef = useRef(null)
      const detailReqRef = useRef(0)
      selectedRef.current = selectedId

      const loadDetail = useCallback(async (id) => {
        if (!id) { setDetail(null); return }
        const seq = ++detailReqRef.current
        try {
          const value = await api(`/runs/${encodeURIComponent(id)}`)
          if (seq === detailReqRef.current && selectedRef.current === id) {
            setDetail(value); setDetailError('')
          }
        } catch (error) {
          if (seq === detailReqRef.current && selectedRef.current === id) setDetailError(String(error?.message || error))
        }
      }, [])

      const refreshAll = useCallback(async (refreshAuth = false) => {
        try {
          setBootError('')
          if (refreshAuth || !boot) {
            const b = await api('/bootstrap')
            setBoot(b); setRuns(b.reports || [])
          } else {
            const r = await api('/runs')
            setRuns(r.runs || [])
          }
          const current = selectedRef.current
          if (current) await loadDetail(current)
        } catch (error) {
          setBootError(String(error?.message || error))
        }
      }, [boot, loadDetail])

      useEffect(() => {
        let alive = true
        api('/bootstrap').then((b) => {
          if (!alive) return
          setBoot(b); setRuns(b.reports || []); setBootError('')
          if (!selectedRef.current && b.reports?.length) {
            setSelectedId(b.reports[0].runId); selectedRef.current = b.reports[0].runId
          }
        }).catch((error) => { if (alive) setBootError(String(error?.message || error)) })
        return () => { alive = false }
      }, [])

      useEffect(() => {
        if (!selectedId) { setDetail(null); return }
        setDetail(null); detailReqRef.current += 1
        void loadDetail(selectedId)
      }, [selectedId, loadDetail])

      useEffect(() => {
        const timer = setInterval(async () => {
          try {
            const r = await api('/runs')
            setRuns(r.runs || [])
            if (selectedRef.current) await loadDetail(selectedRef.current)
          } catch {
            // Poll failures are non-fatal; the next tick retries.
          }
        }, 2500)
        return () => clearInterval(timer)
      }, [loadDetail])

      const onStart = useCallback(async (payload) => {
        if (submitting) return
        setSubmitting(true); setFormError('')
        try {
          const res = await api('/runs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
          const run = res.run
          setSelectedId(run.runId); selectedRef.current = run.runId
          setDetail({ run, report: null, modules: boot?.modules || [] })
          setRuns((prev) => [run, ...prev.filter((x) => x.runId !== run.runId)])
          await loadDetail(run.runId)
        } catch (error) {
          setFormError(String(error?.message || error))
        } finally {
          setSubmitting(false)
        }
      }, [submitting, boot, loadDetail])

      const onCancel = useCallback(async () => {
        const id = selectedRef.current
        if (!id || cancelling) return
        setCancelling(true)
        try {
          await api(`/runs/${encodeURIComponent(id)}/cancel`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
          await loadDetail(id)
          const r = await api('/runs'); setRuns(r.runs || [])
        } catch (error) {
          setDetailError(String(error?.message || error))
        } finally {
          setCancelling(false)
        }
      }, [cancelling, loadDetail])

      const selectedRun = detail?.run || runs.find((r) => r.runId === selectedId) || null
      const report = detail?.report || null
      const selectedReport = report || null
      const connected = boot?.auth?.connected
      return h('div', { className: 'dsr-root' },
        h('style', null, CSS),
        h('div', { className: 'dsr-inner' },
          h('div', { className: 'dsr-header' },
            h('div', null,
            h('h1', null, 'A股单股研究'),
              h('div', { className: 'dsr-sub' }, 'A 股单股多角色研究 · 四名分析师 · 多空辩论 · 研究经理 · 交易员 · 三轮风险辩论 · 风控经理 · 决策提取'),
            ),
            h('div', { className: 'dsr-header-actions' },
              boot ? h('span', { className: 'dsr-badge ' + (connected ? 'ok' : 'err'), title: boot.auth?.error || '' }, connected ? '同花顺已连接' : '同花顺未连接') : h('span', { className: 'dsr-badge idle' }, '连接检查中…'),
              h('button', { className: 'dsr-btn', onClick: () => setGuideOpen(true) }, '使用教程'),
              h('button', { className: 'dsr-btn', onClick: () => void refreshAll(true) }, '刷新'),
            ),
          ),
          bootError ? h('div', { className: 'dsr-banner error' }, `初始化失败：${bootError}`) : null,
          h('div', { className: 'dsr-layout' },
            h('aside', { className: 'dsr-side' },
              h(AnalysisForm, { boot, onStart, submitting, error: formError }),
              h('section', { className: 'dsr-card dsr-runs' },
                h('h2', null, '分析记录', h('span', { className: 'dsr-small' }, `${runs.length} 条`)),
                h(RunList, { runs, selectedId, onSelect: (id) => { setSelectedId(id); if (selectedRef.current === id) void loadDetail(id) } }),
              ),
              h('div', { className: 'dsr-note' }, '所有分析仅基于当前行情与当前数据；结果保存在本机 DSH 数据目录，不会自动上传或跨设备同步。'),
            ),
            h('main', { className: 'dsr-main' },
              detailError ? h('div', { className: 'dsr-banner error' }, `读取任务失败：${detailError}`) : null,
              !selectedRun ? h('div', { className: 'dsr-card dsr-empty' },
                h('div', null, '还没有选择分析任务'),
                h('div', { style: { marginTop: 8, fontSize: 12 } }, '在左侧输入 A 股代码或名称，选择研究深度和模型，然后开始分析。报告生成后可在这里查看 12 个模块、复制正文并下载 Markdown。'),
              ) : null,
              selectedRun && !selectedReport
                ? (selectedRun.status === 'running' || selectedRun.status === 'queued' || selectedRun.status === 'failed' || selectedRun.status === 'cancelled' || selectedRun.status === 'interrupted'
                  ? h(ProgressCard, { run: selectedRun, onCancel, cancelling })
                  : h(ProgressCard, { run: selectedRun, onCancel, cancelling }))
                : null,
              selectedRun && selectedReport
                ? h(ReportView, { run: selectedRun, report: selectedReport, boot, onCancel, cancelling })
                : null,
            ),
          ),
        ),
        h(GuideModal, { open: guideOpen, onClose: closeGuide }),
      )
    }

    function PanelIcon({ size = 16 }) {
      const s = typeof size === 'number' ? size : 16
      return h('svg', { width: s, height: s, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true, style: { display: 'block' } },
        h('path', { d: 'M3 16.8h14', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round', opacity: 0.28 }),
        h('path', { d: 'M5.3 10.6v5.2M9.5 8.2v6.2M13.7 5v6.4', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
        h('rect', { x: 4, y: 11.9, width: 2.6, height: 2.8, rx: 1, fill: 'currentColor' }),
        h('rect', { x: 8.2, y: 9.5, width: 2.6, height: 3.6, rx: 1, fill: 'currentColor' }),
        h('rect', { x: 12.4, y: 6.3, width: 2.6, height: 4.1, rx: 1, fill: 'currentColor' }),
        h('path', { d: 'M16.6 2.4c.3 1.6.8 2.1 2.4 2.4-1.6.3-2.1.8-2.4 2.4-.3-1.6-.8-2.1-2.4-2.4 1.6-.3 2.1-.8 2.4-2.4Z', fill: 'currentColor', opacity: 0.9 }),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, StockResearchPage))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 11, label: () => 'A股单股研究',
        }, PanelIcon))
      },
    }
  },
})
