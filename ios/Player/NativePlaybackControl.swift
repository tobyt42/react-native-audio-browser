import Foundation

#if canImport(NitroModules)
  import NitroModules
#endif

/// The playback guarantees requested by a native host for the lifetime of an operation.
struct PlaybackRestrictions: Equatable {
  var timelineLocked = false
  var holdAtItemEnd = false
  var localOutputOnly = false
}

enum NativePlaybackActivity: String {
  case playing, paused, ended
}

/// One coherent read from the current engine, including its local gain on external routes.
struct NativePlaybackSnapshot {
  let positionSeconds: Double
  let speed: Double
  let playing: Bool
  let trackID: String
  let state: PlaybackState
  let volume: Double
  let localOutput: Bool
}

/// Read-only timing and conditional gain are independent of playback restrictions.
@MainActor
struct NativePlaybackAccess {
  let snapshot: () -> NativePlaybackSnapshot?
  let applyVolume: (_ trackID: String, _ volume: Double, _ expectedVolume: Double?) -> Bool
}

/// Owned by one Player. A terminal event is delivered once per restriction lifetime.
@MainActor
final class NativePlaybackControl {
  private(set) var restrictions = PlaybackRestrictions()
  var access: NativePlaybackAccess?
  var onChange: ((PlaybackRestrictions, PlaybackRestrictions) -> Void)?
  var onActivity: ((NativePlaybackActivity) -> Void)?
  private var lastActivity: NativePlaybackActivity?

  var restricted: Bool { restrictions.timelineLocked || restrictions.holdAtItemEnd || restrictions.localOutputOnly }
  var ended: Bool { lastActivity == .ended }

  func restrict(_ value: PlaybackRestrictions) {
    guard restrictions != value else { return }
    let previous = restrictions
    restrictions = value
    lastActivity = nil
    onChange?(previous, value)
  }

  func publish(_ activity: NativePlaybackActivity) {
    guard restricted, !ended, lastActivity != activity else { return }
    lastActivity = activity
    onActivity?(activity)
  }

  func outputChanged(local: Bool) {
    if !local, restrictions.localOutputOnly { publish(.ended) }
  }

  func detach() {
    publish(.ended)
    onActivity = nil
    restrict(PlaybackRestrictions())
  }
}
