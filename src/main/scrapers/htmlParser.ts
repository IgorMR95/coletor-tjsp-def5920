// Substitui o DOMParser do browser. No Node usamos linkedom, que oferece
// uma API DOM compatível (querySelector, getElementById, closest, textContent...).
import { parseHTML } from 'linkedom'

export type Doc = ReturnType<typeof parseHTML>['document']

export function parseDoc(html: string): Doc {
  const { document } = parseHTML(html)
  return document
}
