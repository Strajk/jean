import { describe, expect, it } from 'vitest'
import { parsePublicShareToken } from './public-share-path'

describe('parsePublicShareToken', () => {
  it('reads a share token from the public path', () => {
    expect(parsePublicShareToken('/share/abcdefghijklmnop')).toBe(
      'abcdefghijklmnop'
    )
  })

  it('rejects jean app routes and short junk', () => {
    expect(parsePublicShareToken('/')).toBeNull()
    expect(parsePublicShareToken('/share/short')).toBeNull()
    expect(parsePublicShareToken('/share/../etc/passwd')).toBeNull()
  })
})
