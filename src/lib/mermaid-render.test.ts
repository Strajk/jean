import { describe, expect, it } from 'vitest'
import {
  parseSvgSize,
  renderDiagram,
  summarizeRenderError,
} from './mermaid-render'

describe('mermaid-render', () => {
  describe('renderDiagram', () => {
    // The types beautiful-mermaid implements. Keeping this list explicit means a
    // future version that silently stops handling one of them shows up as a test
    // failure rather than an unexplained switch to the heavier engine.
    const BEAUTIFUL_TYPES: [string, string][] = [
      ['flowchart', 'flowchart TD\n  A[Start] --> B{Ok?}\n  B -->|yes| C[Done]'],
      ['graph shorthand', 'graph LR\n  A --> B --> C'],
      ['stateDiagram-v2', 'stateDiagram-v2\n  [*] --> a\n  a --> [*]'],
      ['sequenceDiagram', 'sequenceDiagram\n  A->>B: hi\n  B-->>A: yo'],
      ['classDiagram', 'classDiagram\n  class Foo {\n    +bar()\n  }\n  Foo --> Baz'],
      ['erDiagram', 'erDiagram\n  A ||--o{ B : has'],
    ]

    it.each(BEAUTIFUL_TYPES)(
      'renders %s with beautiful-mermaid',
      async (_name, source) => {
        const result = await renderDiagram(source, 'test-id')

        expect(result.engine).toBe('beautiful-mermaid')
        // CSS-variable colors are the reason this engine is preferred: they let a
        // theme switch apply through the cascade with no re-render.
        expect(result.themeAgnostic).toBe(true)
        expect(result.svg).toContain('var(--')
        expect(result.svg).toMatch(/<(rect|path|circle|polygon|text)\b/)
      }
    )

    it('strips the remote font import so diagrams make no network request', async () => {
      const result = await renderDiagram('flowchart TD\n  A --> B', 'test-id')

      expect(result.svg).not.toContain('fonts.googleapis.com')
      expect(result.svg).not.toContain('@import')
    })

    it('keeps inline flowchart canvas padding tight', async () => {
      const result = await renderDiagram('flowchart TD\n  A --> B', 'test-id')
      const size = parseSvgSize(result.svg)

      expect(size).not.toBeNull()
      // beautiful-mermaid's default canvas padding is 40px; we pass 8 so a
      // two-node TD flowchart stays compact between chat paragraphs.
      expect(size!.height).toBeLessThan(160)
      expect(size!.width).toBeLessThan(120)
    })

    it('routes a type beautiful-mermaid cannot render to the mermaid fallback', async () => {
      // gantt/pie/gitGraph/mindmap/journey and friends are rejected by
      // beautiful-mermaid with `Invalid mermaid header`, so they must fall through
      // to upstream mermaid rather than showing source.
      const result = await renderDiagram('pie title X\n  "a" : 1', 'test-id')

      expect(result.engine).toBe('mermaid')
      // mermaid bakes concrete colors in, so its output is theme-specific and has
      // to be cached per theme.
      expect(result.themeAgnostic).toBe(false)
      expect(result.svg).toContain('aria-roledescription="pie"')
    })

    it('surfaces an error when neither engine can render the source', async () => {
      await expect(
        renderDiagram('gantt\n  totally ::: not valid @@@', 'test-id')
      ).rejects.toThrow()
    })
  })

  describe('summarizeRenderError', () => {
    it('drops the grammar token list from mermaid parse errors', () => {
      const raw = [
        'Parse error on line 2:',
        '...t TD  A[Start --> B{{{ oops',
        '----------------------^',
        "Expecting 'SQE', 'DOUBLECIRCLEEND', 'PE', got 'DIAMOND_START'",
      ].join('\n')

      const summary = summarizeRenderError(new Error(raw))

      expect(summary).toContain('Parse error on line 2:')
      expect(summary).toContain('^')
      expect(summary).not.toContain('DOUBLECIRCLEEND')
    })

    it('caps very long messages', () => {
      const summary = summarizeRenderError(new Error('x'.repeat(600)))

      expect(summary.length).toBeLessThanOrEqual(301)
      expect(summary.endsWith('…')).toBe(true)
    })

    it('handles non-Error throws', () => {
      expect(summarizeRenderError('plain string')).toBe('plain string')
    })
  })

  describe('parseSvgSize', () => {
    it('prefers the viewBox, which is the untransformed size', () => {
      expect(
        parseSvgSize('<svg viewBox="0 0 297.38 421.1" width="100" height="200">')
      ).toEqual({ width: 297.38, height: 421.1 })
    })

    it('falls back to width/height attributes', () => {
      expect(parseSvgSize('<svg width="320" height="240">')).toEqual({
        width: 320,
        height: 240,
      })
    })

    it('returns null when there is nothing to measure', () => {
      expect(parseSvgSize('<svg>')).toBeNull()
    })
  })
})
