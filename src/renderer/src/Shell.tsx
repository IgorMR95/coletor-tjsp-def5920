import React, { useState } from 'react'
import App from './App'
import { Launcher, type AppId } from './components/Launcher'
import { RaioXApp } from './raiox/RaioXApp'
import { TriagemApp } from './raiox/TriagemApp'
import { ArrowLeft } from 'lucide-react'

// Casca (launcher) que ENVOLVE o app atual sem editá-lo. Decide o que montar:
//  - menu inicial (Launcher) quando nada está aberto;
//  - o Coletor TJSP atual (<App/>, intocado) ou o Raio-X Patrimonial (novo) quando aberto.
// Uma barra fina no topo oferece o "← Menu" — assim o botão de voltar não precisa entrar no App.tsx.
export const Shell: React.FC = () => {
  const [aberto, setAberto] = useState<AppId | null>(null)

  if (!aberto) return <Launcher onAbrir={setAberto} />

  const titulo = aberto === 'coletor' ? 'Coletor TJSP' : aberto === 'triagem' ? 'Triagem de executados' : 'Raio-X Patrimonial'
  return (
    <div className="flex h-screen flex-col bg-slate-50">
      <div className="flex shrink-0 items-center gap-2 bg-slate-900 px-3 py-1.5 text-xs text-slate-300">
        <button
          onClick={() => setAberto(null)}
          className="inline-flex items-center gap-1 rounded px-2 py-1 font-semibold text-slate-200 transition hover:bg-slate-700"
        >
          <ArrowLeft size={14} /> Menu
        </button>
        <span className="text-slate-600">·</span>
        <span className="font-semibold">{titulo}</span>
      </div>
      <div className="min-h-0 flex-1">
        {aberto === 'coletor' ? <App /> : aberto === 'triagem' ? <TriagemApp /> : <RaioXApp />}
      </div>
    </div>
  )
}

export default Shell
