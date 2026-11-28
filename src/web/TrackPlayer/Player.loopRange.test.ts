/** @vitest-environment happy-dom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LoopRange } from '../../features/loopRange'
import type { Track } from '../../types'
import cases from '../../../spec/loop-range-cases.json'
import { FakeShakaPlayer } from '../__tests__/lifecycleHarness'
import { NativeAudioBrowser } from '../NativeAudioBrowser'

class TestPlayer extends NativeAudioBrowser {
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
    this.load(this.track('a'))
    await this.completeLoad()
  }

  track(id: string): Track {
    return { id, title: id, src: `https://example.com/${id}.mp3` }
  }

  async completeLoad(): Promise<void> {
    for (let i = 0; i < 20; i++) await Promise.resolve()
    const shaka = this.requirePlayer() as unknown as FakeShakaPlayer
    shaka.emit('loaded')
    shaka.finishLoad()
    for (let i = 0; i < 20; i++) await Promise.resolve()
  }

  advance(seconds: number, event = 'timeupdate'): void {
    for (let elapsed = 0; elapsed < seconds - 0.00001; elapsed += 0.01) {
      if (this.playWhenReady) this.requireElement().currentTime += 0.01
      this.requireElement().dispatchEvent(new Event(event))
      vi.advanceTimersByTime(10)
    }
  }

  endTrack(): void {
    this.requireElement().dispatchEvent(new Event('ended'))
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
    if (
      'platforms' in scenario &&
      scenario.platforms &&
      !scenario.platforms.includes('web')
    )
      continue
    it(scenario.name, async () => {
      for (const step of scenario.steps) {
        const action = step as {
          action: string
          range?: LoopRange
          position?: number
          seconds?: number
          tracks?: string[]
          index?: number
          trackId?: string
          expect?: Record<string, unknown>
        }
        let cleared: boolean | undefined
        switch (action.action) {
          case 'queue':
            player.setQueue(
              action.tracks!.map((id) => player.track(id)),
              action.index ?? 0
            )
            break
          case 'next':
            player.skipToNext()
            break
          case 'previous':
            player.skipToPrevious()
            break
          case 'skip':
            player.skip(action.index!)
            break
          case 'loadTrack':
            player.load(player.track(action.trackId!))
            break
          case 'endTrack':
            player.endTrack()
            break
          case 'favorite':
            player.setActiveTrackFavorited(true)
            break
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
        if (
          [
            'queue',
            'next',
            'previous',
            'skip',
            'loadTrack',
            'endTrack'
          ].includes(action.action)
        )
          await player.completeLoad()
        for (const [key, value] of Object.entries(action.expect ?? {})) {
          switch (key) {
            case 'activeTrack':
              expect(player.getActiveTrack()?.id).toBe(value ?? undefined)
              break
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
