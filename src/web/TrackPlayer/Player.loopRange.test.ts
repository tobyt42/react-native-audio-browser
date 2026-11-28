/** @vitest-environment happy-dom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LoopRange } from '../../features/loopRange'
import type { Track } from '../../types'
import cases from '../../../spec/loop-range-cases.json'
import '../__tests__/lifecycleHarness'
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
    this.current = { src: 'https://example.com/track.mp3' } as Track
  }

  configureTrack(
    track?: { live?: boolean } | null,
    durationKnown = true
  ): void {
    Object.defineProperty(this.requireElement(), 'duration', {
      value: durationKnown ? 30 : NaN,
      configurable: true
    })
    this.current =
      track === null ? undefined : ({ ...this.current, ...track } as Track)
  }

  prepare(): void {
    Object.defineProperty(this.requireElement(), 'duration', {
      value: 30,
      configurable: true
    })
    this.requireElement().dispatchEvent(new Event('durationchange'))
  }

  advance(seconds: number, event = 'timeupdate'): void {
    for (let elapsed = 0; elapsed < seconds - 0.00001; elapsed += 0.01) {
      if (this.playWhenReady)
        this.requireElement().currentTime = Math.min(
          this.requireElement().duration,
          this.requireElement().currentTime + 0.01
        )
      this.requireElement().dispatchEvent(new Event(event))
      vi.advanceTimersByTime(10)
      if (this.requireElement().currentTime >= this.requireElement().duration)
        this.requireElement().dispatchEvent(new Event('ended'))
    }
  }

  advanceWithoutEvents(seconds: number): void {
    this.advance(seconds, 'unobserved')
  }
}

describe('Loop Range shared conformance', () => {
  let player: TestPlayer
  let changes: number
  let remoteSeek: (details: { seekTime: number }) => void

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.stubGlobal('MediaMetadata', class {})
    vi.stubGlobal('navigator', {
      onLine: true,
      mediaSession: {
        setActionHandler: (action: string, handler: typeof remoteSeek) => {
          if (action === 'seekto') remoteSeek = handler
        },
        setPositionState: () => {}
      }
    })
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
    vi.unstubAllGlobals()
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
      const setup = scenario as {
        track?: { live?: boolean } | null
        durationKnown?: boolean
      }
      player.configureTrack(setup.track, setup.durationKnown)
      for (const step of scenario.steps) {
        const action = step as {
          action: string
          range?: LoopRange
          position?: number
          offset?: number
          seconds?: number
          expect?: Record<string, unknown>
        }
        let cleared: boolean | undefined
        let error: unknown
        try {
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
            case 'seekBy':
              player.seekBy(action.offset!)
              break
            case 'remoteSeek':
              remoteSeek({ seekTime: action.position! })
              break
            case 'play':
              player.play()
              break
            case 'advanceToLoop': {
              let previous = player.getProgress().position
              let looped = false
              for (
                let elapsed = 0;
                elapsed < action.seconds!;
                elapsed += 0.01
              ) {
                player.advance(0.01)
                const position = player.getProgress().position
                if (position < previous - 0.001) {
                  looped = true
                  break
                }
                previous = position
              }
              expect(looped).toBe(true)
              break
            }
            case 'prepare':
              player.prepare()
              break
            case 'advance':
              player.advance(action.seconds!)
              break
            default:
              throw new Error(`Unknown Loop Range action: ${action.action}`)
          }
        } catch (caught) {
          error = caught
        }
        if (!action.expect?.error) expect(error).toBeUndefined()
        for (const [key, value] of Object.entries(action.expect ?? {})) {
          switch (key) {
            case 'error':
              expect(error).toBeInstanceOf(Error)
              expect((error as Error).message).toContain(value)
              break
            case 'range':
              expect(player.getLoopRange()).toEqual(value ?? undefined)
              break
            case 'positionAtLeast':
              expect(player.getProgress().position).toBeGreaterThanOrEqual(
                Number(value)
              )
              break
            case 'positionAtMost':
              expect(player.getProgress().position).toBeLessThanOrEqual(
                Number(value)
              )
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
