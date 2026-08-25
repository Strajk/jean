import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test/test-utils'
import { FollowUps } from './FollowUps'

describe('FollowUps', () => {
  it('renders a trailing parenthesized why without the parentheses, subtler than the action', () => {
    render(
      <FollowUps
        items={[
          'Do the recommended trio (smallest change, covers the reported bug)',
          'Deploy to staging',
        ]}
        sessionId="session-1"
      />
    )

    const withReason = screen.getByRole('button', {
      name: /Do the recommended trio/,
    })
    expect(withReason).toHaveTextContent(
      'Do the recommended trio smallest change, covers the reported bug'
    )
    expect(withReason).not.toHaveTextContent('(')
    expect(withReason).not.toHaveTextContent(')')

    const reason = screen.getByText(
      'smallest change, covers the reported bug'
    )
    expect(reason.tagName).toBe('SPAN')
    expect(reason.className).toContain('text-[13px]')
    expect(reason.className).toContain('text-muted-foreground/70')

    expect(
      screen.getByRole('button', { name: 'Deploy to staging' })
    ).toBeVisible()
  })

  it('plain click and Opt/Alt+click send the action without the parenthesized why', () => {
    const events: CustomEvent[] = []
    const handler = (e: Event) => events.push(e as CustomEvent)
    window.addEventListener('chat:prefill-input', handler)
    try {
      render(
        <FollowUps
          items={[
            'Do the recommended trio (smallest change, covers the reported bug)',
          ]}
          sessionId="session-1"
        />
      )
      const chip = screen.getByRole('button', { name: /Do the recommended trio/ })
      chip.click()
      chip.dispatchEvent(
        new MouseEvent('click', { bubbles: true, altKey: true })
      )
    } finally {
      window.removeEventListener('chat:prefill-input', handler)
    }

    expect(events).toHaveLength(2)
    expect(events[0]?.detail).toEqual({
      text: 'Do the recommended trio',
      sessionId: 'session-1',
      send: true,
    })
    expect(events[1]?.detail).toEqual({
      text: 'Do the recommended trio',
      sessionId: 'session-1',
      send: false,
    })
  })
})
