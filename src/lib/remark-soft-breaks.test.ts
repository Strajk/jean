import { describe, expect, it } from 'vitest'
import type { MdastNode } from './remark-fix-interrupted-lists'
import { remarkSoftBreaks } from './remark-soft-breaks'

function apply(tree: MdastNode): MdastNode {
  remarkSoftBreaks()(tree)
  return tree
}

describe('remarkSoftBreaks', () => {
  it('turns leftover newlines inside a paragraph into break nodes', () => {
    const tree: MdastNode = {
      type: 'root',
      children: [
        {
          type: 'paragraph',
          children: [{ type: 'text', value: 'please fix foo\nand also bar' }],
        },
      ],
    }

    apply(tree)

    expect(tree.children?.[0]?.children).toEqual([
      { type: 'text', value: 'please fix foo' },
      { type: 'break' },
      { type: 'text', value: 'and also bar' },
    ])
  })

  it('leaves fenced and inline code values alone', () => {
    const tree: MdastNode = {
      type: 'root',
      children: [
        { type: 'code', lang: 'ts', value: 'const a = 1\nconst b = 2' },
        {
          type: 'paragraph',
          children: [{ type: 'inlineCode', value: 'a\nb' }],
        },
      ],
    }

    apply(tree)

    expect(tree.children?.[0]).toMatchObject({
      type: 'code',
      value: 'const a = 1\nconst b = 2',
    })
    expect(tree.children?.[1]?.children).toEqual([
      { type: 'inlineCode', value: 'a\nb' },
    ])
  })
})
