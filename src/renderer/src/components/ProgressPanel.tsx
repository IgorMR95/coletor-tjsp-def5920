import React, { useEffect, useRef } from 'react'
import { Loader2 } from 'lucide-react'
import type { ProgressEvent } from '@shared/types'

interface Props {
  progress: ProgressEvent | null
  log: ProgressEvent[]
}

const levelColor: Record<string, string> = {
  info: 'text-slate-500',
  warn: 'text-amber-600',
  error: 'text-red-600',
  success: 'text-emerald-600'
}

const ProgressPanel: React.FC<Props> = ({ progress, log }) => {
  const pct = progress?.percentage ?? 0
  const logEndRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [log])
  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
        <div className="flex items-center gap-2 mb-3">
          <Loader2 className="animate-spin text-brand-600" size={18} />
          <span className="text-sm font-bold text-slate-800">{progress?.message || 'Processando...'}</span>
          <span className="ml-auto text-xs font-bold text-brand-700">{pct}%</span>
        </div>
        <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-brand-600 transition-all duration-300"
            style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
          />
        </div>
        {progress?.total ? (
          <p className="text-[11px] text-slate-400 mt-2">
            {progress.current}/{progress.total}
          </p>
        ) : null}
      </div>

      <div className="flex-1 bg-slate-900 rounded-xl p-4 overflow-auto font-mono text-[11px] leading-relaxed">
        {log.map((l, i) => (
          <div key={i} className={levelColor[l.level || 'info'] || 'text-slate-400'}>
            <span className="text-slate-600">[{l.stage}]</span> {l.message}
          </div>
        ))}
        <div ref={logEndRef} />
      </div>
    </div>
  )
}

export default ProgressPanel
