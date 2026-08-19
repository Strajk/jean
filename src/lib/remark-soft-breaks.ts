/**
 * remark plugin: turn leftover single newlines inside phrasing into <br>.
 *
 * CommonMark collapses `foo\nbar` to one paragraph. Chat user prompts almost
 * always mean those as hard line breaks, the way the old pre-wrap renderer did.
 * Fenced / inline code stay untouched because those mdast nodes have `value`,
 * not phrasing children.
 */

import type { MdastNode } from './remark-fix-interrupted-lists'

function replaceSoftBreaks(node: MdastNode): void {
  const children = node.children
  if (!children) return

  const next: MdastNode[] = []
  for (const child of children) {
    if (
      child.type === 'text' &&
      typeof child.value === 'string' &&
      /[\r\n]/.test(child.value)
    ) {
      const parts = child.value.split(/\r\n|\n|\r/)
      parts.forEach((part, i) => {
        if (i > 0) next.push({ type: 'break' })
        if (part !== '') next.push({ type: 'text', value: part })
      })
    } else {
      replaceSoftBreaks(child)
      next.push(child)
    }
  }
  node.children = next
}

export function remarkSoftBreaks() {
  return (tree: MdastNode) => {
    replaceSoftBreaks(tree)
  }
}
