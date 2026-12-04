import './apiWeb' // precisa vir antes das telas: instala window.api
import React from 'react'
import ReactDOM from 'react-dom/client'
import '@app/index.css'
import WebShell from './WebShell'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <WebShell />
  </React.StrictMode>
)
