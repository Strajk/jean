import { describe, expect, it } from 'vitest'
import {
  collapseShareTools,
  collectTouchedFiles,
  fileLabel,
  formatShareExpiry,
  formatShareRelativeTime,
  groupShareTurns,
  parseSharePermalinkHash,
  partitionShareFiles,
  partitionShareTools,
  SHARE_FILES_LIMIT,
  sharePermalinkId,
  sharePermalinkUrl,
} from './share-transcript-view'

describe('share transcript view helpers', () => {
  it('formats relative timestamps', () => {
    const now = 1_700_000_000_000
    expect(formatShareRelativeTime(now - 10_000, now)).toBe('just now')
    expect(formatShareRelativeTime(now - 5 * 60_000, now)).toBe('5m ago')
    expect(formatShareRelativeTime(now - 3 * 60 * 60_000, now)).toBe('3h ago')
  })

  it('formats expiry', () => {
    const now = 1_700_000_000
    expect(formatShareExpiry(now + 2 * 60 * 60, now * 1000)).toBe(
      'expires in 2h'
    )
    expect(formatShareExpiry(null)).toBe('until Jean quits')
  })

  it('collapses long tool lists', () => {
    const tools = Array.from({ length: 20 }, (_, i) => ({ name: `T${i}` }))
    expect(partitionShareTools(tools, false).hidden).toBe(14)
    expect(partitionShareTools(tools, true).hidden).toBe(0)
    expect(partitionShareTools(tools.slice(0, 3), false).hidden).toBe(0)
  })

  it('groups a user prompt with following assistant work', () => {
    const turns = groupShareTurns([
      { id: 'u1', type: 'user', text: 'hi', timestamp: 1 },
      {
        id: 'a1',
        type: 'assistant',
        text: 'ok',
        timestamp: 2,
        tools: [{ name: 'Read', target: 'src/foo.ts' }],
      },
      { id: 'u2', type: 'user', text: 'next', timestamp: 3 },
    ])
    expect(turns).toHaveLength(2)
    expect(turns.at(0)?.user?.id).toBe('u1')
    expect(turns.at(0)?.assistants).toHaveLength(1)
    expect(turns.at(1)?.user?.id).toBe('u2')
  })

  it('collects unique file-like tool targets', () => {
    const files = collectTouchedFiles([
      { name: 'Read', target: 'src/foo.ts' },
      { name: 'Edit', target: 'src/foo.ts' },
      { name: 'Grep', target: 'bar in jean-core/src' },
      { name: 'WebFetch', target: 'docs.example.com' },
      { name: 'Bash', target: 'rg hello' },
    ])
    expect(files).toEqual(['src/foo.ts', 'jean-core/src'])
    expect(fileLabel('…/coollabsio--jean/src/foo.ts')).toBe('foo.ts')
  })

  it('rejects shell snippets and dedupes files by basename', () => {
    const files = collectTouchedFiles([
      { name: 'Read', target: 'strajk/.mcporter/mcporter.json' },
      { name: 'Read', target: 'home/.mcporter/mcporter.json' },
      {
        name: 'Bash',
        target: 'set -a; source "$HOME/.secrets"; set +a',
      },
      {
        name: 'Bash',
        target: '# Skyscanner autosuggest for PRG and Mallorca / PMI',
      },
      {
        name: 'Bash',
        target: '# Kiwi MCP: tools/list then we\'ll call search-flight',
      },
      {
        name: 'Bash',
        target: 'export PATH="$HOME/.local/bin:$PATH"',
      },
      {
        name: 'Bash',
        target:
          'mcporter list apify --schema --json 2>/dev/null | python3 -c \'',
      },
      { name: 'Read', target: '/tmp/apify-call-sky.json' },
      { name: 'Read', target: 'dev/strajk/setup-private' },
    ])
    expect(files).toEqual([
      'strajk/.mcporter/mcporter.json',
      '/tmp/apify-call-sky.json',
      'dev/strajk/setup-private',
    ])
  })

  it('caps a long files list', () => {
    const files = Array.from(
      { length: SHARE_FILES_LIMIT + 3 },
      (_, i) => `src/f${i}.ts`
    )
    expect(partitionShareFiles(files).hidden).toBe(3)
    expect(partitionShareFiles(files.slice(0, 2)).hidden).toBe(0)
  })

  it('collapses empty tool chips by name', () => {
    expect(
      collapseShareTools([
        { name: 'WebSearch', target: ':' },
        { name: 'WebSearch', target: ' ' },
        { name: 'WebSearch' },
        { name: 'Read', target: 'src/foo.ts' },
        { name: 'Read', target: 'src/foo.ts' },
        { name: 'WebSearch', target: 'flight mcp' },
      ])
    ).toEqual([
      { name: 'WebSearch', target: undefined, count: 3 },
      { name: 'Read', target: 'src/foo.ts', count: 2 },
      { name: 'WebSearch', target: 'flight mcp', count: 1 },
    ])
  })

  it('builds and parses message permalink hashes', () => {
    const id = '0abc-def'
    expect(sharePermalinkId(id)).toBe('m-0abc-def')
    expect(parseSharePermalinkHash('#m-0abc-def')).toBe(id)
    expect(parseSharePermalinkHash('m-0abc-def')).toBe(id)
    expect(parseSharePermalinkHash('#')).toBeNull()
    expect(parseSharePermalinkHash('#other')).toBeNull()
    expect(
      sharePermalinkUrl(id, {
        origin: 'https://share.strajk.me',
        pathname: '/share/tok/',
      })
    ).toBe('https://share.strajk.me/share/tok#m-0abc-def')
  })
})
