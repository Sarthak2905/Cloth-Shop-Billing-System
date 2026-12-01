// Shows the Admin area in Marathi without touching every page.
// It reads the English text on the screen, looks it up in marathi.js and swaps it.
// Numbers, rupee amounts, dates and times are kept exactly as they are.
import { MR, MR_PREFIXES } from './marathi'

const MONTHS = 'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec'
const TOKEN = new RegExp(
  `(\\d{1,2}\\s(?:${MONTHS})[a-z]*\\s\\d{4}|\\d{4}-\\d{2}-\\d{2}|₹\\s?-?[\\d,]+(?:\\.\\d+)?|-?\\d[\\d,]*(?:\\.\\d+)?(?::\\d{2})?(?:\\s?[ap]m)?%?)`,
  'gi',
)
const ATTRS = ['placeholder', 'aria-label', 'title']
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE'])

const lower = {}
for (const k of Object.keys(MR)) lower[k.toLowerCase()] = MR[k]

export const missing = new Set()

// Translate one piece of text. Returns the Marathi text, or null if we have no translation.
export function translateText(text) {
  const core = text.trim()
  if (!core || !/[A-Za-z]/.test(core)) return null
  const lead = text.slice(0, text.indexOf(core))
  const tail = text.slice(lead.length + core.length)

  let out = MR[core] ?? lower[core.toLowerCase()]
  if (out === undefined) {
    const values = []
    const shape = core.replace(TOKEN, (m) => {
      values.push(m)
      return '{}'
    })
    let hit =
      shape !== core ? (MR[shape] ?? lower[shape.toLowerCase()]) : undefined
    if (hit !== undefined) {
      let i = 0
      out = hit.replace(/\{\}/g, () => values[i++] ?? '')
    } else {
      for (const [prefix, fn] of MR_PREFIXES) {
        if (core.startsWith(prefix)) {
          out = fn(core.slice(prefix.length))
          break
        }
      }
    }
  }
  if (out === undefined) {
    missing.add(core)
    return null
  }
  return lead + out + tail
}

// Start translating everything inside `root`, and keep translating what React draws later.
// Returns a function that stops it. (Switching back to English is done by re-drawing the page.)
export function startTranslating(root) {
  if (!root) return () => {}
  const seen = new WeakMap() // text node -> text we wrote
  const seenAttr = new WeakMap() // element -> { attr: text we wrote }

  function doText(node) {
    const value = node.nodeValue
    if (seen.get(node) === value) return
    const out = translateText(value)
    if (out !== null && out !== value) {
      seen.set(node, out)
      node.nodeValue = out
    }
  }

  function doElement(el) {
    for (const a of ATTRS) {
      const v = el.getAttribute?.(a)
      if (!v) continue
      const mine = seenAttr.get(el)
      if (mine && mine[a] === v) continue
      const out = translateText(v)
      if (out !== null && out !== v) {
        seenAttr.set(el, { ...(mine || {}), [a]: out })
        el.setAttribute(a, out)
      }
    }
  }

  function walk(node) {
    if (node.nodeType === 3) {
      if (!SKIP.has(node.parentNode?.nodeName)) doText(node)
      return
    }
    if (node.nodeType !== 1 || SKIP.has(node.nodeName)) return
    doElement(node)
    for (let c = node.firstChild; c; c = c.nextSibling) walk(c)
  }

  walk(root)
  const observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') {
        if (!SKIP.has(m.target.parentNode?.nodeName)) doText(m.target)
      } else if (m.type === 'attributes') {
        doElement(m.target)
      } else {
        m.addedNodes.forEach(walk)
      }
    }
  })
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRS,
  })
  return () => observer.disconnect()
}
