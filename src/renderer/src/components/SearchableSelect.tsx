import React, { useEffect, useMemo, useRef, useState } from 'react'

export interface Item {
  value: string
  label: string
}

interface Props {
  items: Item[]
  value: string
  onChange: (v: string) => void
  placeholder?: string
  disabled?: boolean
}

// Dropdown com busca e LISTA ROLÁVEL (mostra todas as opções filtradas, com barra de
// rolagem) — substitui o <datalist> nativo, que limitava e escondia opções.
const MAX_RENDER = 600

const SearchableSelect: React.FC<Props> = ({ items, value, onChange, placeholder, disabled }) => {
  const labelByValue = useMemo(() => new Map(items.map((i) => [i.value, i.label])), [items])
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  // Mantém o texto do input em sincronia com o valor externo quando fechado.
  useEffect(() => {
    if (!open) setText(value ? labelByValue.get(value) ?? '' : '')
  }, [value, labelByValue, open])

  // Fecha ao clicar fora.
  useEffect(() => {
    const onDoc = (e: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const filtered = useMemo(() => {
    const t = text.trim().toLowerCase()
    if (!t) return items
    const terms = t.split(/\s+/)
    return items.filter((i) => {
      const l = i.label.toLowerCase()
      return terms.every((x) => l.includes(x))
    })
  }, [text, items])

  const shown = filtered.slice(0, MAX_RENDER)

  // Rola o item destacado para dentro da vista.
  useEffect(() => {
    if (!open || !listRef.current) return
    const el = listRef.current.children[hi] as HTMLElement | undefined
    el?.scrollIntoView({ block: 'nearest' })
  }, [hi, open])

  const pick = (v: string): void => {
    onChange(v)
    setOpen(false)
  }

  return (
    <div ref={rootRef} className="relative">
      <input
        className="w-full p-2 bg-white border border-slate-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-brand-500 disabled:opacity-50 disabled:bg-slate-50"
        value={text}
        disabled={disabled}
        placeholder={placeholder}
        onFocus={() => {
          setOpen(true)
          setHi(0)
        }}
        onChange={(e) => {
          setText(e.target.value)
          setOpen(true)
          setHi(0)
          if (e.target.value === '') onChange('')
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setOpen(true)
            setHi((h) => Math.min(h + 1, shown.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setHi((h) => Math.max(h - 1, 0))
          } else if (e.key === 'Enter') {
            if (open && shown[hi]) {
              e.preventDefault()
              pick(shown[hi].value)
            }
          } else if (e.key === 'Escape') {
            setOpen(false)
          }
        }}
      />
      {open && (
        <div className="absolute z-30 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
          {shown.length > 0 ? (
            <ul ref={listRef} className="max-h-64 overflow-y-auto text-sm">
              {shown.map((i, idx) => (
                <li
                  key={i.value}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    pick(i.value)
                  }}
                  onMouseEnter={() => setHi(idx)}
                  className={`px-3 py-1.5 cursor-pointer ${
                    idx === hi ? 'bg-brand-100' : 'hover:bg-slate-100'
                  } ${i.value === value ? 'font-semibold text-brand-700' : ''}`}
                >
                  {i.label}
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-3 py-2 text-xs text-slate-400">Nenhuma opção encontrada</div>
          )}
          {filtered.length > MAX_RENDER && (
            <div className="px-3 py-1.5 text-[11px] text-slate-400 border-t border-slate-100 bg-slate-50">
              mostrando {MAX_RENDER} de {filtered.length} — refine a busca para ver mais
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default SearchableSelect
