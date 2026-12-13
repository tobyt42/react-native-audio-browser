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
  static let sessionNotification = Notification.Name("AudioBrowserRecordingSession")
  static let playbackNotification = Notification.Name("AudioBrowserRecordingPlayback")
  private(set) var active = false
  private(set) var linked = false
  var onChange: ((_ wasLinked: Bool) -> Void)?
  var snapshot: (() -> [String: Double])?
  private var lastPlayback: String?
  private nonisolated(unsafe) var observers: [NSObjectProtocol] = []

  override public init() {
    super.init()
    active = Self.current.active
    linked = Self.current.linked
    observers.append(NotificationCenter.default.addObserver(
      forName: Self.sessionNotification, object: nil, queue: .main,
    ) { [weak self] notification in
      let active = notification.userInfo?["active"] as? Bool ?? false
      let linked = notification.userInfo?["linked"] as? Bool ?? false
      MainActor.assumeIsolated {
        Self.activity.set(active)
        Self.current = (active, active && linked)
        self?.set(active: active, linked: linked)
      }
    })
    observers.append(NotificationCenter.default.addObserver(
      forName: Notification.Name("AudioBrowserRecordingSnapshot"), object: nil, queue: .main,
    ) { [weak self] notification in
      guard let values = notification.object as? NSMutableDictionary else { return }
      let response = CaptureSnapshotResponse(values: values)
      MainActor.assumeIsolated {
        guard let self, self.linked, let snapshot = self.snapshot else { return }
        response.values.addEntries(from: snapshot())
      }
    })
  }

  deinit {
    observers.forEach(NotificationCenter.default.removeObserver)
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
    guard linked, lastPlayback != "ended", lastPlayback != state else { return }
    lastPlayback = state
    NotificationCenter.default.post(name: Self.playbackNotification, object: nil, userInfo: ["state": state])
  }
}
