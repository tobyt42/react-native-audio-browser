import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readUpstreamBase, upstreamBaseNote } from './upstreamBase'

describe('upstreamBaseNote', () => {
  it('names the Upstream Base and links the Patch Ledger as released', () => {
    expect(upstreamBaseNote('v1.0.1', 'tobyt-v1.1.0')).toBe(
      '**Upstream Base:** [v1.0.1](https://github.com/radio-garden/react-native-audio-browser/releases/tag/v1.0.1), plus the Fork Patches in the [Patch Ledger](https://github.com/tobyt42/react-native-audio-browser/blob/tobyt-v1.1.0/FORK.md#patch-ledger).'
    )
  })
})

describe('readUpstreamBase', () => {
  function repo() {
    const cwd = mkdtempSync(join(tmpdir(), 'upstream-base-'))
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
    git('init', '-q')
    git(
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'one'
    )
    return { cwd, git, head: git('rev-parse', 'HEAD') }
  }

  it('reads upstream tags fetched outside refs/tags, which git push --tags never sends', () => {
    const { cwd, git, head } = repo()
    git('update-ref', 'refs/upstream-tags/v1.0.1', head)
    git('update-ref', 'refs/upstream-tags/v1.1.0-next.1', head)
    expect(readUpstreamBase(head, cwd)).toBe('v1.0.1')
  })

  it('still reads upstream tags in refs/tags, as a local clone has them', () => {
    const { cwd, git, head } = repo()
    git('tag', 'v1.0.1')
    git('tag', 'tobyt-v1.1.0')
    expect(readUpstreamBase(head, cwd)).toBe('v1.0.1')
  })

  it('throws when no upstream stable tag is reachable', () => {
    const { cwd, head } = repo()
    expect(() => readUpstreamBase(head, cwd)).toThrow(
      /No upstream stable v\* tag/
    )
  })
})
