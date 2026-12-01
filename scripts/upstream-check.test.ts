import { describe, expect, it } from 'vitest'
import { newestUnmergedTag, tagNames } from './upstream-check'

describe('upstream-check', () => {
  it('finds nothing when upstream has no tags', () => {
    expect(newestUnmergedTag([], ['v1.0.1'])).toBeUndefined()
  })

  it('finds nothing when the newest upstream tag is already merged', () => {
    expect(
      newestUnmergedTag(['v1.0.0', 'v1.0.1'], ['v1.0.0', 'v1.0.1'])
    ).toBeUndefined()
  })

  it('returns the newest of several unmerged tags, by version not by order', () => {
    expect(
      newestUnmergedTag(
        ['v1.0.1', 'v1.2.0', 'v1.10.0', 'v1.9.3', 'v1.0.0'],
        ['v1.0.0', 'v1.0.1']
      )
    ).toBe('v1.10.0')
  })

  it('ignores pre-release tags', () => {
    expect(
      newestUnmergedTag(
        ['v1.0.0-next.28', 'v1.0.1', 'v1.1.0-next.3', 'v1.1.0-rc.1'],
        ['v1.0.1']
      )
    ).toBeUndefined()
    expect(newestUnmergedTag(['v1.1.0-next.3', 'v1.0.2'], ['v1.0.1'])).toBe(
      'v1.0.2'
    )
  })

  it("ignores the fork's own tobyt-v tags", () => {
    expect(
      newestUnmergedTag(['v1.0.1', 'tobyt-v1.1.0', 'tobyt-v2.0.0'], ['v1.0.1'])
    ).toBeUndefined()
  })

  it('does not report an old tag left behind a newer merged one', () => {
    expect(
      newestUnmergedTag(['v0.9.0', 'v1.0.0', 'v1.0.1'], ['v1.0.1'])
    ).toBeUndefined()
  })
})

describe('tag lists', () => {
  it('reads one tag per line, dropping blanks and ls-remote prefixes', () => {
    expect(
      tagNames(
        'abc123\trefs/tags/v1.0.0\ndef456\trefs/tags/v1.0.1\n\n  v1.0.2  \n'
      )
    ).toEqual(['v1.0.0', 'v1.0.1', 'v1.0.2'])
  })
})
