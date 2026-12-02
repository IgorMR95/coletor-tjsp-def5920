import React, { useCallback, useEffect, useRef, useState } from 'react'
import { X, Building2, User, Loader2, Maximize2, ExternalLink, ChevronDown, ChevronRight } from 'lucide-react'

// Grafo de rede societária force-directed (estilo rede-cnpj): nós arrastáveis, física viva,
// nós compartilhados deduplicados (evidencia sócios em comum / ciclos de holding). Expansão lazy:
//   empresa / sócio-PJ  → sócios (sobe a cadeia)      sócio-PF → empresas do sócio
// Qualquer nó pode virar a página de perfil (onOpenNode).

type Tipo = 'empresa' | 'socioPF' | 'socioPJ'
interface GNode {
  id: number
  tipo: Tipo
  label: string
  cnpjBasico?: string // empresa e sócio-PJ
  nome?: string // sócio (PF/PJ)
  qualificacao?: string
  bornFrom: number | null // nó que o criou (para recolher)
  expanded: boolean
  loading: boolean
  x: number
  y: number
  vx: number
  vy: number
  fx?: number // fixado (durante arraste)
  fy?: number
}
interface Edge { a: number; b: number }

const COL: Record<Tipo, { fill: string; stroke: string; text: string }> = {
  empresa: { fill: '#e8f0fe', stroke: '#1f5ae0', text: '#1e3a8a' },
  socioPJ: { fill: '#e7f6f3', stroke: '#0d9488', text: '#0f766e' },
  socioPF: { fill: '#fef3e2', stroke: '#d97706', text: '#7c4a03' }
}
const norm = (s: string): string => (s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()
const keyOf = (tipo: Tipo, cnpjBasico?: string, nome?: string): string =>
  tipo === 'socioPF' ? 's:' + norm(nome || '') : 'e:' + (cnpjBasico || norm(nome || ''))

export type GrafoRoot = { tipo: 'empresa' | 'socio'; label: string; cnpjBasico?: string; nome?: string }
export type NoAberto = { tipo: 'empresa' | 'socio'; label: string; cnpjBasico?: string; nome?: string }

export const GrafoRede: React.FC<{ root: GrafoRoot; onClose: () => void; onOpenNode?: (n: NoAberto) => void }> = ({ root, onClose, onOpenNode }) => {
  const idRef = useRef(1)
  const nodesRef = useRef<GNode[]>([])
  const edgesRef = useRef<Edge[]>([])
  const keyMap = useRef<Map<string, number>>(new Map())
  const svgRef = useRef<SVGSVGElement | null>(null)
  const runningRef = useRef(false)
  const alphaRef = useRef(0)
  const rafRef = useRef(0)
  const [, force] = useState(0)
  const rerender = useCallback((): void => force((t) => t + 1), [])
  const [sel, setSel] = useState<number | null>(null)
  const [view, setView] = useState({ scale: 1, tx: 0, ty: 0 })
  const viewRef = useRef(view)
  viewRef.current = view

  // ---- inicializa a raiz uma vez ----
  useEffect(() => {
    const rootTipo: Tipo = root.tipo === 'empresa' ? 'empresa' : 'socioPF'
    const n: GNode = {
      id: 0,
      tipo: rootTipo,
      label: root.label,
      cnpjBasico: root.cnpjBasico,
      nome: root.nome || (rootTipo === 'socioPF' ? root.label : undefined),
      bornFrom: null,
      expanded: false,
      loading: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0
    }
    nodesRef.current = [n]
    edgesRef.current = []
    keyMap.current = new Map([[keyOf(n.tipo, n.cnpjBasico, n.nome), 0]])
    // centraliza a view
    const r = svgRef.current?.getBoundingClientRect()
    setView({ scale: 1, tx: (r?.width || 900) / 2, ty: (r?.height || 600) / 2 })
    setSel(0)
    // expande a raiz automaticamente
    setTimeout(() => toggle(0), 60)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- simulação de forças com RESFRIAMENTO (alpha): assenta e PARA sozinha ----
  const stepFisica = useCallback((): number => {
    const ns = nodesRef.current
    const es = edgesRef.current
    const N = ns.length
    const al = alphaRef.current
    if (!N) return 0
    const FX = new Float64Array(N)
    const FY = new Float64Array(N)
    const KREP = 46000 // repulsão (mais espaço entre nós)
    const GRAV = 0.02
    const L = 190 // comprimento natural das arestas
    const KS = 0.05
    // repulsão O(N²) (com teto p/ estabilidade quando muito próximos)
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        let dx = ns[i].x - ns[j].x
        let dy = ns[i].y - ns[j].y
        let d2 = dx * dx + dy * dy
        if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1 }
        const d = Math.sqrt(d2)
        const f = Math.min(KREP / d2, 80)
        const fx = (dx / d) * f
        const fy = (dy / d) * f
        FX[i] += fx; FY[i] += fy; FX[j] -= fx; FY[j] -= fy
      }
      FX[i] += -ns[i].x * GRAV
      FY[i] += -ns[i].y * GRAV
    }
    const pos = new Map<number, number>()
    for (let i = 0; i < N; i++) pos.set(ns[i].id, i)
    for (const e of es) {
      const ia = pos.get(e.a)
      const ib = pos.get(e.b)
      if (ia == null || ib == null) continue
      const dx = ns[ib].x - ns[ia].x
      const dy = ns[ib].y - ns[ia].y
      const d = Math.sqrt(dx * dx + dy * dy) || 1
      const diff = (d - L) * KS
      const ux = dx / d
      const uy = dy / d
      FX[ia] += ux * diff; FY[ia] += uy * diff
      FX[ib] -= ux * diff; FY[ib] -= uy * diff
    }
    let maxsp = 0
    for (let i = 0; i < N; i++) {
      const a = ns[i]
      if (a.fx != null) { a.x = a.fx; a.y = a.fy as number; a.vx = 0; a.vy = 0; continue }
      a.vx = (a.vx + FX[i] * al) * 0.55
      a.vy = (a.vy + FY[i] * al) * 0.55
      const sp = Math.hypot(a.vx, a.vy)
      if (sp > 30) { a.vx = (a.vx / sp) * 30; a.vy = (a.vy / sp) * 30 }
      a.x += a.vx
      a.y += a.vy
      if (sp > maxsp) maxsp = sp
    }
    return maxsp
  }, [])

  const loop = useCallback((): void => {
    if (!runningRef.current) return
    alphaRef.current *= 0.94
    const maxsp = stepFisica()
    rerender()
    if (alphaRef.current < 0.012 || (alphaRef.current < 0.05 && maxsp < 0.4)) { runningRef.current = false; return }
    rafRef.current = requestAnimationFrame(loop)
  }, [stepFisica, rerender])

  const reheat = useCallback((): void => {
    alphaRef.current = Math.max(alphaRef.current, 0.9)
    if (!runningRef.current) { runningRef.current = true; rafRef.current = requestAnimationFrame(loop) }
  }, [loop])

  useEffect(() => () => { runningRef.current = false; cancelAnimationFrame(rafRef.current) }, [])

  const byId = (id: number): GNode | undefined => nodesRef.current.find((n) => n.id === id)

  function hasEdge(a: number, b: number): boolean {
    return edgesRef.current.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a))
  }

  async function toggle(id: number): Promise<void> {
    const node = byId(id)
    if (!node) return
    if (node.expanded) { collapse(id); return }
    node.loading = true
    rerender()
    try {
      let novos: { tipo: Tipo; label: string; cnpjBasico?: string; nome?: string; qualificacao?: string }[] = []
      if ((node.tipo === 'empresa' || node.tipo === 'socioPJ') && node.cnpjBasico) {
        const r = await window.api.raioxSociosDaEmpresa(node.cnpjBasico)
        novos = (r.itens || []).map((v) => {
          const pj = v.tipoSocio === '1' && v.cnpjBasico
          return { tipo: (pj ? 'socioPJ' : 'socioPF') as Tipo, label: v.razaoSocial, cnpjBasico: pj ? v.cnpjBasico : undefined, nome: v.razaoSocial, qualificacao: v.qualificacao }
        })
      } else if (node.nome) {
        const r = await window.api.raioxSocioEmpresas(node.nome)
        novos = (r.itens || []).map((v) => ({ tipo: 'empresa' as Tipo, label: v.razaoSocial, cnpjBasico: v.cnpjBasico, qualificacao: v.qualificacao }))
      }
      const kids = novos.slice(0, 60)
      const full = node.id === 0
      const base = Math.atan2(node.y, node.x) || 0
      const spread = full ? Math.PI * 2 : Math.PI * 1.4
      kids.forEach((c, k) => {
        const t = kids.length <= 1 ? (full ? 0 : 0.5) : k / (kids.length - (full ? 0 : 1))
        const ang = full ? base + spread * t : base - spread / 2 + spread * t
        const r = 185
        adicionar(node, c, { x: node.x + Math.cos(ang) * r, y: node.y + Math.sin(ang) * r })
      })
      node.expanded = true
    } catch {
      /* silencioso */
    } finally {
      node.loading = false
      rerender()
      reheat()
    }
  }

  function adicionar(parent: GNode, spec: { tipo: Tipo; label: string; cnpjBasico?: string; nome?: string; qualificacao?: string }, pos?: { x: number; y: number }): void {
    const k = keyOf(spec.tipo, spec.cnpjBasico, spec.nome)
    const existing = keyMap.current.get(k)
    if (existing != null) {
      if (existing !== parent.id && !hasEdge(parent.id, existing)) edgesRef.current.push({ a: parent.id, b: existing })
      return
    }
    if (nodesRef.current.length >= 220) return
    const ang = Math.random() * Math.PI * 2
    const id = idRef.current++
    nodesRef.current.push({
      id,
      tipo: spec.tipo,
      label: spec.label,
      cnpjBasico: spec.cnpjBasico,
      nome: spec.nome || (spec.tipo !== 'empresa' ? spec.label : undefined),
      qualificacao: spec.qualificacao,
      bornFrom: parent.id,
      expanded: false,
      loading: false,
      x: pos ? pos.x : parent.x + Math.cos(ang) * 90,
      y: pos ? pos.y : parent.y + Math.sin(ang) * 90,
      vx: 0,
      vy: 0
    })
    keyMap.current.set(k, id)
    edgesRef.current.push({ a: parent.id, b: id })
  }

  function collapse(id: number): void {
    // remove a subárvore criada por este nó (bornFrom encadeado)
    const remover = new Set<number>()
    const fila = [id]
    while (fila.length) {
      const p = fila.shift() as number
      for (const n of nodesRef.current) if (n.bornFrom === p && !remover.has(n.id)) { remover.add(n.id); fila.push(n.id) }
    }
    if (remover.size) {
      nodesRef.current = nodesRef.current.filter((n) => !remover.has(n.id))
      edgesRef.current = edgesRef.current.filter((e) => !remover.has(e.a) && !remover.has(e.b))
      for (const [k, v] of [...keyMap.current.entries()]) if (remover.has(v)) keyMap.current.delete(k)
    }
    const node = byId(id)
    if (node) node.expanded = false
    if (sel != null && remover.has(sel)) setSel(id)
    rerender()
    reheat()
  }

  // ---- interação: arraste de nó, seleção, pan e zoom ----
  const drag = useRef<{ id: number; moved: boolean } | null>(null)
  const pan = useRef<{ sx: number; sy: number; tx: number; ty: number } | null>(null)

  const toWorld = (clientX: number, clientY: number): { x: number; y: number } => {
    const r = svgRef.current!.getBoundingClientRect()
    const v = viewRef.current
    return { x: (clientX - r.left - v.tx) / v.scale, y: (clientY - r.top - v.ty) / v.scale }
  }

  function onNodeDown(e: React.PointerEvent, id: number): void {
    e.stopPropagation()
    drag.current = { id, moved: false }
    const n = byId(id)
    if (n) { const w = toWorld(e.clientX, e.clientY); n.fx = w.x; n.fy = w.y }
  }
  function onBgDown(e: React.PointerEvent): void {
    pan.current = { sx: e.clientX, sy: e.clientY, tx: view.tx, ty: view.ty }
  }
  useEffect(() => {
    const move = (e: PointerEvent): void => {
      if (drag.current) {
        const n = byId(drag.current.id)
        if (n) { const w = toWorld(e.clientX, e.clientY); n.fx = w.x; n.fy = w.y; drag.current.moved = true; reheat() }
      } else if (pan.current) {
        setView((v) => ({ ...v, tx: pan.current!.tx + (e.clientX - pan.current!.sx), ty: pan.current!.ty + (e.clientY - pan.current!.sy) }))
      }
    }
    const up = (): void => {
      if (drag.current) {
        const id = drag.current.id
        const n = byId(id)
        if (n) { n.fx = undefined; n.fy = undefined }
        if (!drag.current.moved) {
          // clique: seleciona e, se ainda não abriu, expande na hora (drill infinito)
          setSel(id)
          if (n && !n.expanded && !n.loading) toggle(id)
        }
        drag.current = null
      }
      pan.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function onWheel(e: React.WheelEvent): void {
    const r = svgRef.current!.getBoundingClientRect()
    const mx = e.clientX - r.left
    const my = e.clientY - r.top
    setView((v) => {
      const f = e.deltaY < 0 ? 1.12 : 1 / 1.12
      const scale = Math.min(3, Math.max(0.2, v.scale * f))
      // zoom em torno do cursor
      const tx = mx - ((mx - v.tx) * scale) / v.scale
      const ty = my - ((my - v.ty) * scale) / v.scale
      return { scale, tx, ty }
    })
  }

  function recentrar(): void {
    const ns = nodesRef.current
    if (!ns.length) return
    const xs = ns.map((n) => n.x), ys = ns.map((n) => n.y)
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2
    const r = svgRef.current?.getBoundingClientRect()
    setView({ scale: 1, tx: (r?.width || 900) / 2 - cx, ty: (r?.height || 600) / 2 - cy })
  }

  const selNode = sel != null ? byId(sel) : undefined
  const nodes = nodesRef.current
  const edges = edgesRef.current

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white">
      {/* barra superior */}
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-2.5">
        <div className="min-w-0 text-sm font-bold text-slate-800">Rede societária — <span className="font-normal text-slate-500">{root.label}</span></div>
        <div className="flex items-center gap-4">
          <div className="hidden items-center gap-3 text-[11px] text-slate-500 md:flex">
            <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-full border" style={{ background: COL.empresa.fill, borderColor: COL.empresa.stroke }} /> empresa</span>
            <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-full border" style={{ background: COL.socioPF.fill, borderColor: COL.socioPF.stroke }} /> pessoa</span>
            <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-full border" style={{ background: COL.socioPJ.fill, borderColor: COL.socioPJ.stroke }} /> sócio PJ</span>
          </div>
          <button onClick={recentrar} className="flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"><Maximize2 size={12} /> centralizar</button>
          <button onClick={onClose} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
        </div>
      </div>

      {/* painel do nó selecionado */}
      {selNode && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2">
          <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: COL[selNode.tipo].text }}>
            {selNode.tipo === 'socioPF' ? <User size={14} /> : <Building2 size={14} />}
            {selNode.label}
          </span>
          {selNode.qualificacao && <span className="text-[11px] text-slate-400">· {selNode.qualificacao}</span>}
          <div className="ml-auto flex items-center gap-2">
            <button
              onClick={() => toggle(selNode.id)}
              disabled={selNode.loading}
              className="inline-flex items-center gap-1 rounded-md border border-brand-600 bg-brand-50 px-2.5 py-1 text-[11.5px] font-bold text-brand-700 hover:bg-brand-600 hover:text-white disabled:opacity-50"
            >
              {selNode.loading ? <Loader2 size={12} className="animate-spin" /> : selNode.expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              {selNode.expanded ? 'Recolher' : 'Expandir'}
            </button>
            {onOpenNode && (
              <button
                onClick={() =>
                  onOpenNode(
                    selNode.tipo === 'socioPF'
                      ? { tipo: 'socio', label: selNode.label, nome: selNode.nome }
                      : { tipo: 'empresa', label: selNode.label, cnpjBasico: selNode.cnpjBasico }
                  )
                }
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-[11.5px] font-bold text-slate-600 hover:bg-slate-100"
              >
                <ExternalLink size={12} /> Abrir perfil
              </button>
            )}
          </div>
        </div>
      )}

      {/* canvas */}
      <div className="relative flex-1 overflow-hidden bg-slate-50">
        <svg
          ref={svgRef}
          className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
          onPointerDown={onBgDown}
          onWheel={onWheel}
        >
          <g transform={`translate(${view.tx},${view.ty}) scale(${view.scale})`}>
            {edges.map((e, i) => {
              const A = byId(e.a), B = byId(e.b)
              if (!A || !B) return null
              return <line key={i} x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke="#cbd5e1" strokeWidth={1.3} />
            })}
            {nodes.map((n) => {
              const c = COL[n.tipo]
              const root0 = n.id === 0
              const rad = root0 ? 15 : n.tipo === 'socioPF' ? 9 : 11
              const short = n.label.length > 30 ? n.label.slice(0, 29) + '…' : n.label
              const isSel = n.id === sel
              return (
                <g key={n.id} className="cursor-pointer" onPointerDown={(e) => onNodeDown(e, n.id)}>
                  <circle cx={n.x} cy={n.y} r={rad} fill={c.fill} stroke={isSel ? '#0f172a' : c.stroke} strokeWidth={isSel ? 3.5 : root0 ? 3 : 2} />
                  {n.tipo === 'socioPF' ? <User x={n.x - 6} y={n.y - 6} width={12} height={12} color={c.stroke} /> : <Building2 x={n.x - 6} y={n.y - 6} width={12} height={12} color={c.stroke} />}
                  {n.loading && <circle cx={n.x + rad + 4} cy={n.y - rad - 2} r={4} fill="none" stroke={c.stroke} strokeWidth={1.5} strokeDasharray="3 3" />}
                  {!n.expanded && !n.loading && n.id !== 0 && <text x={n.x} y={n.y + 3.5} textAnchor="middle" fontSize={13} fontWeight={700} fill={c.stroke}>+</text>}
                  <text x={n.x} y={n.y + rad + 12} textAnchor="middle" fontSize={11} fontWeight={root0 || isSel ? 700 : 600} fill={c.text}>{short}</text>
                </g>
              )
            })}
          </g>
        </svg>
        <div className="pointer-events-none absolute bottom-2 left-3 text-[11px] text-slate-400">
          Clique num nó para abrir os vínculos dele (segue infinitamente) · arraste para mover · role p/ zoom · "Recolher" no topo
        </div>
      </div>

      <div className="shrink-0 border-t border-slate-200 px-4 py-1.5 text-[11px] text-slate-400">
        Fonte: base aberta da Receita (via BigQuery). Sócios casam por nome; sócio-PJ sobe a cadeia pelo CNPJ. Um nó repetido é unificado (evidencia sócios em comum).
      </div>
    </div>
  )
}

export default GrafoRede
