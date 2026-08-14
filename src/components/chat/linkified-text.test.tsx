import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test/test-utils'
import {
  findTextLinks,
  LinkifiedText,
  splitTrailingPunctuation,
} from './linkified-text'

describe('splitTrailingPunctuation', () => {
  it('keeps balanced parentheses inside a URL', () => {
    expect(
      splitTrailingPunctuation('https://en.wikipedia.org/wiki/Foo_(bar)')
    ).toEqual({
      url: 'https://en.wikipedia.org/wiki/Foo_(bar)',
      trailing: '',
    })
  })

  it('peels a wrapping closer and sentence punctuation', () => {
    expect(splitTrailingPunctuation('https://example.com).')).toEqual({
      url: 'https://example.com',
      trailing: ').',
    })
  })
})

describe('findTextLinks', () => {
  it('finds raw http(s) URLs', () => {
    expect(
      findTextLinks('See https://github.com/foo/bar and http://example.com')
    ).toEqual([
      {
        start: 4,
        end: 30,
        href: 'https://github.com/foo/bar',
        label: 'https://github.com/foo/bar',
      },
      {
        start: 35,
        end: 53,
        href: 'http://example.com',
        label: 'http://example.com',
      },
    ])
  })

  it('finds markdown links without double-linking the href', () => {
    expect(
      findTextLinks('Open [the PR](https://github.com/org/repo/pull/1)')
    ).toEqual([
      {
        start: 5,
        end: 49,
        href: 'https://github.com/org/repo/pull/1',
        label: 'the PR',
      },
    ])
  })

  it('rejects non-http schemes even when they look like markdown links', () => {
    expect(findTextLinks('[xss](javascript:alert(1))')).toEqual([])
  })
})

describe('LinkifiedText', () => {
  it('renders a clickable anchor for a raw URL and leaves surrounding text', () => {
    render(<LinkifiedText text="See https://example.com please" />)

    const link = screen.getByRole('link', { name: 'https://example.com' })
    expect(link).toHaveAttribute('href', 'https://example.com')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.getByText(/See/)).toBeVisible()
    expect(screen.getByText(/please/)).toBeVisible()
  })

  it('renders the markdown label instead of the raw href', () => {
    render(
      <LinkifiedText text="Open [the issue](https://github.com/org/repo/issues/2)" />
    )

    const link = screen.getByRole('link', { name: 'the issue' })
    expect(link).toHaveAttribute('href', 'https://github.com/org/repo/issues/2')
    expect(
      screen.queryByText('https://github.com/org/repo/issues/2')
    ).not.toBeInTheDocument()
  })
})
