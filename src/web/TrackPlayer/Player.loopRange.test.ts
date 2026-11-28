/** @vitest-environment happy-dom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LoopRange } from '../../features/loopRange'
import type { Track } from '../../types'
import cases from '../../../spec/loop-range-cases.json'
import '../__tests__/lifecycleHarness'
import { Player } from './Player'

class TestPlayer extends Player {
  async setup(): Promise<void> {
    await this.setupPlayer({})
    const element = this.requireElement()
    Object.defineProperties(element, {
      currentTime: { value: 0, writable: true, configurable: true },
      duration: { value: 30, configurable: true },
      buffered: { value: { length: 0 }, configurable: true }
    })
    element.play = () => {
      element.dispatchEvent(new Event('playing'))
      return Promise.resolve()
    }
    element.pause = () => element.dispatchEvent(new Event('pause'))
    this.current = { src: 'https://example.com/track.mp3' } as Track
  }

  advance(seconds: number, event = 'timeupdate'): void {
    for (let elapsed = 0; elapsed < seconds - 0.00001; elapsed += 0.01) {
      if (this.playWhenReady) this.requireElement().currentTime += 0.01
      this.requireElement().dispatchEvent(new Event(event))
      vi.advanceTimersByTime(10)
    }
  }

  advanceWithoutEvents(seconds: number): void {
    this.advance(seconds, 'unobserved')
  }
}

describe('Loop Range shared conformance', () => {
  let player: TestPlayer
  let changes: number

  beforeEach(async () => {
    vi.useFakeTimers()
    ;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false
    player = new TestPlayer()
    await player.setup()
    changes = 0
    player.onLoopRangeChanged = () => changes++
  })

  afterEach(() => {
    player.clearLoopRange()
    document.body.replaceChildren()
    vi.useRealTimers()
  })

  it('turns the loop between media position events', () => {
    player.setLoopRange({ start: 1, end: 2 })
    player.seekTo(1.95)
    player.play()

    player.advanceWithoutEvents(0.1)

    expect(player.getProgress().position).toBeLessThan(1.1)
  })

  for (const scenario of cases.cases) {
    it(scenario.name, () => {
      for (const step of scenario.steps) {
        const action = step as {
          action: string
          range?: LoopRange
          position?: number
          seconds?: number
          expect?: Record<string, unknown>
        }
        let cleared: boolean | undefined
        switch (action.action) {
          case 'set':
            player.setLoopRange(action.range!)
            break
          case 'clear':
            cleared = player.clearLoopRange()
            break
          case 'seek':
            player.seekTo(action.position!)
            break
          case 'play':
            player.play()
            break
          case 'advance':
            player.advance(action.seconds!)
            break
          default:
            throw new Error(`Unknown Loop Range action: ${action.action}`)
        }
        for (const [key, value] of Object.entries(action.expect ?? {})) {
          switch (key) {
            case 'range':
              expect(player.getLoopRange()).toEqual(value ?? undefined)
              break
            case 'position':
              expect(
                Math.abs(player.getProgress().position - Number(value))
              ).toBeLessThanOrEqual(0.25)
              break
            case 'changes':
              expect(changes).toBe(value)
              break
            case 'cleared':
              expect(cleared).toBe(value)
              break
            default:
              throw new Error(`Unknown Loop Range expectation: ${key}`)
          }
        }
      }
    })
  }
})
