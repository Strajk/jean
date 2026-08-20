import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@/test/test-utils'
import { KeyRecorder } from './KeyRecorder'

const environmentMocks = vi.hoisted(() => ({
  isNativeApp: true,
}))

const platformMocks = vi.hoisted(() => ({
  isClientMacOS: true,
}))

vi.mock('@/lib/environment', () => ({
  isNativeApp: () => environmentMocks.isNativeApp,
}))

vi.mock('@/lib/platform', async importOriginal => {
  const actual = await importOriginal()
  return {
    ...(actual as object),
    get isClientMacOS() {
      return platformMocks.isClientMacOS
    },
  }
})

function setPlatform(options: {
  isClientMacOS: boolean
  isNativeApp: boolean
}) {
  platformMocks.isClientMacOS = options.isClientMacOS
  environmentMocks.isNativeApp = options.isNativeApp
}

describe('KeyRecorder', () => {
  afterEach(() => {
    setPlatform({ isClientMacOS: true, isNativeApp: true })
  })

  it('records Control+letter as ctrl, not cmd, on macOS native', () => {
    setPlatform({ isClientMacOS: true, isNativeApp: true })
    const onChange = vi.fn()

    render(
      <KeyRecorder
        value="mod+l"
        defaultValue="mod+l"
        onChange={onChange}
        checkConflict={() => null}
      />
    )

    fireEvent.click(screen.getByRole('button'))
    expect(screen.getByRole('button')).toHaveTextContent('Press keys...')

    fireEvent.keyDown(document, {
      key: 'Control',
      code: 'ControlLeft',
      ctrlKey: true,
    })
    expect(screen.getByRole('button')).toHaveTextContent('⌃')
    expect(screen.getByRole('button')).not.toHaveTextContent('⌘')

    fireEvent.keyDown(document, {
      key: 'l',
      code: 'KeyL',
      ctrlKey: true,
    })
    expect(onChange).toHaveBeenCalledWith('ctrl+l')
  })

  it('still records Command+letter as mod on macOS native', () => {
    setPlatform({ isClientMacOS: true, isNativeApp: true })
    const onChange = vi.fn()

    render(
      <KeyRecorder
        value="mod+l"
        defaultValue="mod+l"
        onChange={onChange}
        checkConflict={() => null}
      />
    )

    fireEvent.click(screen.getByRole('button'))
    fireEvent.keyDown(document, {
      key: 'Meta',
      code: 'MetaLeft',
      metaKey: true,
    })
    expect(screen.getByRole('button')).toHaveTextContent('⌘')
    expect(screen.getByRole('button')).not.toHaveTextContent('⌃')

    fireEvent.keyDown(document, {
      key: 'l',
      code: 'KeyL',
      metaKey: true,
    })
    expect(onChange).toHaveBeenCalledWith('mod+l')
  })
})
