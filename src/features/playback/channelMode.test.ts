/** @vitest-environment happy-dom */

import { renderHook, act, cleanup } from '@testing-library/react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { ChannelMode, ChannelModeChangedEvent } from './channelMode'

const native = vi.hoisted(() => ({
  getChannelMode: vi.fn<() => ChannelMode | undefined>(() => 'stereo'),
  getChannelMix: vi.fn(() => 0.5),
  setChannelMix: vi.fn<(mix: number) => void>(),
  setChannelMode: vi.fn<(mode: ChannelMode) => void>(),
  // The single callback slot `NativeUpdatedValue` claims at module load.
  onChannelModeChanged: undefined as
    | ((event: ChannelModeChangedEvent) => void)
    | undefined
}))

vi.mock('../../native', () => ({ nativeBrowser: native }))

const {
  getChannelMode,
  setChannelMode,
  onChannelModeChanged,
  useChannelMode,
  getChannelMix,
  setChannelMix,
  useChannelMix
} = await import('./channelMode')

/** Push a change the way native would. */
const fire = (
  mode: ChannelMode | undefined,
  mix = mode === 'left' ? 0 : mode === 'right' ? 1 : 0.5
) => act(() => native.onChannelModeChanged?.({ mode, mix }))

beforeEach(() => {
  native.getChannelMode.mockReset().mockReturnValue('stereo')
  native.setChannelMode.mockReset()
  native.getChannelMix.mockReset().mockReturnValue(0.5)
  native.setChannelMix.mockReset()
})
afterEach(cleanup)

describe('setChannelMode', () => {
  it('hands the mode to native', () => {
    setChannelMode('left')
    expect(native.setChannelMode).toHaveBeenCalledWith('left')
  })
})

describe('getChannelMode', () => {
  it('returns what native reports', () => {
    native.getChannelMode.mockReturnValue('right')
    expect(getChannelMode()).toBe('right')
  })
})

describe('onChannelModeChanged', () => {
  it('passes each change to listeners as { mode, mix }', () => {
    const seen: ChannelModeChangedEvent[] = []
    const unsubscribe = onChannelModeChanged.addListener((e) => seen.push(e))
    fire('left')
    fire('stereo')
    unsubscribe()
    fire('right')
    expect(seen).toEqual([
      { mode: 'left', mix: 0 },
      { mode: 'stereo', mix: 0.5 }
    ])
  })
})

describe('useChannelMode', () => {
  it('reads the current mode', () => {
    native.getChannelMode.mockReturnValue('left')
    const { result } = renderHook(() => useChannelMode())
    expect(result.current).toBe('left')
  })

  it('follows changes', () => {
    const { result } = renderHook(() => useChannelMode())
    expect(result.current).toBe('stereo')
    fire('right')
    expect(result.current).toBe('right')
    fire('stereo')
    expect(result.current).toBe('stereo')
  })

  // The getter ran during render and saw 'stereo'; the change to 'left'
  // landed before the effect subscribed.
  it('re-reads a change that landed between the render read and the effect', () => {
    native.getChannelMode.mockImplementationOnce(() => {
      native.getChannelMode.mockReturnValue('left')
      native.onChannelModeChanged?.({ mode: 'left', mix: 0 })
      return 'stereo'
    })
    const { result } = renderHook(() => useChannelMode())
    expect(result.current).toBe('left')
  })

  it('stops following after unmount', () => {
    const { result, unmount } = renderHook(() => useChannelMode())
    unmount()
    fire('left')
    expect(result.current).toBe('stereo')
  })
})

describe('Channel Mix wrapper and hooks', () => {
  it('passes the Mix to native and reads the stored value', () => {
    setChannelMix(0.3)
    expect(native.setChannelMix).toHaveBeenCalledWith(0.3)
    native.getChannelMix.mockReturnValue(0.3)
    expect(getChannelMix()).toBe(0.3)
  })
  it('follows fractional Mix changes alongside the derived mode', () => {
    const { result } = renderHook(() => ({
      mix: useChannelMix(),
      mode: useChannelMode()
    }))
    expect(result.current).toEqual({ mix: 0.5, mode: 'stereo' })
    fire(undefined, 0.3)
    expect(result.current).toEqual({ mix: 0.3, mode: undefined })
    fire('right', 1)
    expect(result.current).toEqual({ mix: 1, mode: 'right' })
  })
  it('re-reads a Mix change between render and subscription', () => {
    native.getChannelMix.mockImplementationOnce(() => {
      native.getChannelMix.mockReturnValue(0.3)
      native.onChannelModeChanged?.({ mode: undefined, mix: 0.3 })
      return 0.5
    })
    const { result } = renderHook(() => useChannelMix())
    expect(result.current).toBe(0.3)
  })
  it('stops following Mix changes after unmount', () => {
    const { result, unmount } = renderHook(() => useChannelMix())
    unmount()
    fire(undefined, 0.3)
    expect(result.current).toBe(0.5)
  })
})
