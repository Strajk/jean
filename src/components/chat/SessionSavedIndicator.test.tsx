import { render, screen } from '@/test/test-utils'
import { describe, expect, it } from 'vitest'
import { SessionSavedIndicator } from './SessionSavedIndicator'

describe('SessionSavedIndicator', () => {
  it('renders nothing when the session is not saved', () => {
    const { container } = render(<SessionSavedIndicator saved={false} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders a saved-for-later glyph when saved', () => {
    render(<SessionSavedIndicator saved />)
    expect(screen.getByLabelText('Saved for later')).toBeInTheDocument()
  })
})
