import Foundation

// Notification delivery and the host's read both run synchronously on the main queue.
private struct CaptureSnapshotResponse: @unchecked Sendable { let values: NSMutableDictionary }

private final class RecordingCaptureActivity: @unchecked Sendable {
  private let lock = NSLock()
  private var active = false

  func set(_ active: Bool) {
    lock.lock()
    defer { lock.unlock() }
    self.active = active
  }

  func withoutCapture(_ release: () -> Void) {
    lock.lock()
    defer { lock.unlock() }
    if !active { release() }
  }
}

/// Native capture ownership, independent of JavaScript timers and mounted screens.
@MainActor
@objc(RNABRecordingSessionLease)
public final class RecordingSessionLease: NSObject {
  private nonisolated static let activity = RecordingCaptureActivity()
  private static var current = (active: false, linked: false)
  private static let playbackOwners = NSMapTable<NotificationCenter, RecordingSessionLease>.weakToWeakObjects()
  static let sessionNotification = Notification.Name("AudioBrowserRecordingSession")
  static let playbackSnapshotNotification = Notification.Name("AudioBrowserPlaybackSnapshot")
  static let playbackVolumeNotification = Notification.Name("AudioBrowserPlaybackVolume")
  static let playbackNotification = Notification.Name("AudioBrowserRecordingPlayback")
  private(set) var active = false
  private(set) var linked = false
  var onChange: ((_ wasLinked: Bool) -> Void)?
  var snapshot: (() -> [String: Any])? {
    didSet {
      if snapshot != nil { Self.playbackOwners.setObject(self, forKey: center) }
    }
  }

  var applyVolume: ((_ nativeTrackID: String, _ volume: Double, _ expectedCurrentVolume: Double?) -> Bool)?
  private let center: NotificationCenter
  private var lastPlayback: String?
  private nonisolated(unsafe) var observers: [NSObjectProtocol] = []

  override public convenience init() {
    self.init(center: .default)
  }

  init(center: NotificationCenter) {
    self.center = center
    super.init()
    active = Self.current.active
    linked = Self.current.linked
    observers.append(center.addObserver(forName: Self.sessionNotification, object: nil, queue: .main) { [weak self] notification in
      let active = notification.userInfo?["active"] as? Bool ?? false
      let linked = notification.userInfo?["linked"] as? Bool ?? false
      MainActor.assumeIsolated {
        Self.activity.set(active)
        Self.current = (active, active && linked)
        self?.set(active: active, linked: linked)
      }
    })
    for (name, requireLease) in [(Notification.Name("AudioBrowserRecordingSnapshot"), true), (Self.playbackSnapshotNotification, false)] {
      observers.append(center.addObserver(forName: name, object: nil, queue: .main) { [weak self] notification in
        guard let values = notification.object as? NSMutableDictionary else { return }
        let response = CaptureSnapshotResponse(values: values)
        MainActor.assumeIsolated {
          guard let self, Self.playbackOwners.object(forKey: self.center) === self, !requireLease || self.linked, let snapshot = self.snapshot else { return }
          let values = snapshot()
          guard !requireLease || values["localOutput"] as? Double == 1 else { return }
          response.values.addEntries(from: values)
        }
      })
    }
    observers.append(center.addObserver(forName: Self.playbackVolumeNotification, object: nil, queue: .main) { [weak self] notification in
      guard let values = notification.object as? NSMutableDictionary else { return }
      let response = CaptureSnapshotResponse(values: values)
      let id = values["nativeTrackID"] as? String
      let volume = values["volume"] as? Double
      let expected = values["expectedCurrentVolume"] as? Double
      let validExpected = values["expectedCurrentVolume"] == nil || expected != nil
      MainActor.assumeIsolated {
        guard let self, Self.playbackOwners.object(forKey: self.center) === self, let applyVolume = self.applyVolume else { return }
        guard validExpected, let id, let volume else { response.values["applied"] = false; return }
        response.values["applied"] = applyVolume(id, volume, expected)
      }
    })
  }

  deinit {
    observers.forEach(center.removeObserver)
  }

  /// Serializes a queued session release with the host claiming capture, before it activates input.
  nonisolated static func withoutActiveCapture(_ release: () -> Void) {
    activity.withoutCapture(release)
  }

  func set(active: Bool, linked: Bool) {
    let linked = active && linked
    guard self.active != active || self.linked != linked else { return }
    let wasLinked = self.linked
    self.active = active
    self.linked = linked
    lastPlayback = nil
    onChange?(wasLinked)
  }

  func playback(_ state: String) {
    guard Self.playbackOwners.object(forKey: center) === self, linked, lastPlayback != "ended", lastPlayback != state else { return }
    lastPlayback = state
    center.post(name: Self.playbackNotification, object: nil, userInfo: ["state": state])
  }
}
