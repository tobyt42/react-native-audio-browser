import Foundation

// Notification delivery and the host's read both run synchronously on the main queue.
private struct SnapshotResponse: @unchecked Sendable { let values: NSMutableDictionary }

/// The app-wide AVAudioSession must remain owned by the host while it uses input.
private final class HostAudioSessionHold: @unchecked Sendable {
  private let lock = NSLock()
  private var held = false

  func set(_ held: Bool) {
    lock.lock()
    defer { lock.unlock() }
    self.held = held
  }

  func withoutHold(_ action: () -> Void) {
    lock.lock()
    defer { lock.unlock() }
    if !held { action() }
  }
}

/// Compatibility adapter for the host recorder. Playback restrictions belong to the current
/// Player, whereas the audio-session hold belongs to the host and survives player replacement.
@MainActor
@objc(RNABRecordingSessionLease)
public final class RecordingSessionLease: NSObject {
  static let sessionNotification = Notification.Name("AudioBrowserRecordingSession")
  static let playbackSnapshotNotification = Notification.Name("AudioBrowserPlaybackSnapshot")
  static let playbackVolumeNotification = Notification.Name("AudioBrowserPlaybackVolume")
  static let playbackNotification = Notification.Name("AudioBrowserRecordingPlayback")

  static let shared = RecordingSessionLease(center: .default)
  private static let adapters = NSMapTable<NotificationCenter, RecordingSessionLease>.weakToWeakObjects()

  static func bridge(for center: NotificationCenter) -> RecordingSessionLease {
    if center === NotificationCenter.default { return shared }
    if let adapter = adapters.object(forKey: center) { return adapter }
    let adapter = RecordingSessionLease(center: center)
    adapters.setObject(adapter, forKey: center)
    return adapter
  }

  private nonisolated let hold = HostAudioSessionHold()
  private let center: NotificationCenter
  private weak var owner: NativePlaybackControl?
  private(set) var sessionHeld = false
  var timelineLocked: Bool { owner?.restrictions.timelineLocked == true }
  let holdChanged = Emitter<Void>()
  let restrictionsChanged = Emitter<Void>()
  private nonisolated(unsafe) var observers: [NSObjectProtocol] = []

  private init(center: NotificationCenter) {
    self.center = center
    super.init()
    observers.append(center.addObserver(forName: Self.sessionNotification, object: nil, queue: .main) { [weak self] notification in
      let active = notification.userInfo?["active"] as? Bool ?? false
      let linked = notification.userInfo?["linked"] as? Bool ?? false
      MainActor.assumeIsolated { self?.setSession(active: active, linked: linked) }
    })
    for (name, requireLease) in [(Notification.Name("AudioBrowserRecordingSnapshot"), true), (Self.playbackSnapshotNotification, false)] {
      observers.append(center.addObserver(forName: name, object: nil, queue: .main) { [weak self] notification in
        guard let values = notification.object as? NSMutableDictionary else { return }
        let response = SnapshotResponse(values: values)
        MainActor.assumeIsolated {
          guard let owner = self?.owner, let snapshot = owner.access?.snapshot() else { return }
          if requireLease, !owner.restrictions.timelineLocked || owner.ended || !snapshot.localOutput || snapshot.trackID.isEmpty { return }
          response.values.addEntries(from: snapshot.hostValues)
        }
      })
    }
    observers.append(center.addObserver(forName: Self.playbackVolumeNotification, object: nil, queue: .main) { [weak self] notification in
      guard let values = notification.object as? NSMutableDictionary else { return }
      let response = SnapshotResponse(values: values)
      let id = values["nativeTrackID"] as? String
      let volume = values["volume"] as? Double
      let expected = values["expectedCurrentVolume"] as? Double
      let validExpected = values["expectedCurrentVolume"] == nil || expected != nil
      MainActor.assumeIsolated {
        guard validExpected, let id, let volume, let access = self?.owner?.access else { response.values["applied"] = false; return }
        response.values["applied"] = access.applyVolume(id, volume, expected)
      }
    })
  }

  deinit {
    observers.forEach(center.removeObserver)
  }

  func attach(_ control: NativePlaybackControl) {
    let wasLocked = timelineLocked
    owner?.detach()
    owner = control
    control.onActivity = { [weak self] activity in
      self?.center.post(name: Self.playbackNotification, object: nil, userInfo: ["state": activity.rawValue])
    }
    if wasLocked { restrictionsChanged.emit(()) }
  }

  func detach(_ control: NativePlaybackControl) {
    guard owner === control else { return }
    let wasLocked = timelineLocked
    control.detach()
    owner = nil
    if wasLocked { restrictionsChanged.emit(()) }
  }

  /// Serialize a queued session release or activation with the host's acquisition.
  nonisolated func withoutHostSession(_ action: () -> Void) {
    hold.withoutHold(action)
  }

  private func setSession(active: Bool, linked: Bool) {
    let previousHold = sessionHeld
    let previousLock = timelineLocked
    hold.set(active)
    sessionHeld = active
    owner?.restrict(active && linked ? PlaybackRestrictions(timelineLocked: true, holdAtItemEnd: true, localOutputOnly: true) : PlaybackRestrictions())
    if previousHold != sessionHeld { holdChanged.emit(()) }
    if previousLock != timelineLocked { restrictionsChanged.emit(()) }
  }
}

private extension NativePlaybackSnapshot {
  var hostValues: [String: Any] {
    ["startPositionSeconds": positionSeconds, "playbackSpeed": speed, "playing": playing ? 1.0 : 0.0,
     "nativeTrackID": trackID, "state": state.stringValue, "volume": volume, "localOutput": localOutput ? 1.0 : 0.0,
     "positionClock": "player"]
  }
}
