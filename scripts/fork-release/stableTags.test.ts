import { describe, expect, it } from 'vitest'
import { newestStableTag } from './stableTags'

describe('newestStableTag', () => {
  it('finds nothing among no tags', () => {
    expect(newestStableTag([])).toBeUndefined()
  })

  it('picks the newest stable tag by version, not by name or order', () => {
    expect(newestStableTag(['v1.9.0', 'v1.10.0', 'v0.2.0'])).toBe('v1.10.0')
    expect(newestStableTag(['v2.0.0', 'v1.99.99'])).toBe('v2.0.0')
  })

  it('ignores upstream pre-release tags', () => {
    expect(newestStableTag(['v1.0.1', 'v1.1.0-next.3', 'v1.1.0-rc.1'])).toBe(
      'v1.0.1'
    )
  })

  it("ignores the fork's own release tags", () => {
    expect(newestStableTag(['tobyt-v1.1.0', 'v1.0.1'])).toBe('v1.0.1')
    expect(newestStableTag(['tobyt-v1.1.0'])).toBeUndefined()
  })
})
