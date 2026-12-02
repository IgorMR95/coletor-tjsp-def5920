// Exportação no renderer: PNG e PDF do dashboard (via html-to-image + jsPDF),
// salvando em disco através do diálogo nativo do Electron.
import { toPng } from 'html-to-image'
import jsPDF from 'jspdf'

const pngOptions = (bg = '#ffffff'): Parameters<typeof toPng>[1] => ({
  backgroundColor: bg,
  pixelRatio: 2,
  fontEmbedCSS: '* { font-family: system-ui, -apple-system, Arial, sans-serif !important; }'
})

export async function exportElementPNG(el: HTMLElement, defaultName: string): Promise<void> {
  const dataUrl = await toPng(el, pngOptions())
  await window.api.saveBinary(defaultName, dataUrl)
}

export async function exportElementPDF(
  el: HTMLElement,
  defaultName: string,
  orientation: 'p' | 'l' = 'p'
): Promise<void> {
  const dataUrl = await toPng(el, pngOptions())
  const pdf = new jsPDF(orientation, 'mm', 'a4')
  const imgProps = pdf.getImageProperties(dataUrl)
  const pdfWidth = pdf.internal.pageSize.getWidth()
  const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width
  pdf.addImage(dataUrl, 'PNG', 0, 0, pdfWidth, pdfHeight)
  const base64 = pdf.output('datauristring')
  await window.api.saveBinary(defaultName, base64)
}
