@testable import AudioBrowserTestable
import Foundation
import Testing

@Suite("Recording session timeline protection", .serialized)
struct RecordingSessionTests {
  @Test @MainActor
  func replacedPlayerCannotSupplySnapshotsOrGainCommands() throws {
    let center = NotificationCenter()
    let retired = makePlayer(engine: MockPlayerEngine(), recordingCenter: center)
    try retired.setQueue([Track(id: "retired", src: "https://example.com/old")])
    setSession(center, active: true, linked: true)
    let events = NativeCaptureEvents()
    let observer = center.addObserver(forName: RecordingSessionLease.playbackNotification, object: nil, queue: nil) {
      if let state = $0.userInfo?["state"] as? String { events.append(state) }
    }
    defer { center.removeObserver(observer); setSession(center, active: false, linked: false) }
    let current = makePlayer(engine: MockPlayerEngine(), recordingCenter: center)
    #expect(events.values == ["ended"])
    #expect(!retired.nativePlayback.restrictions.timelineLocked)
    #expect(!current.nativePlayback.restrictions.timelineLocked)
    #expect(RecordingSessionLease.bridge(for: center).sessionHeld)
    try current.setQueue([Track(id: "current", src: "https://example.com/new")])
    let values = NSMutableDictionary()
    center.post(name: RecordingSessionLease.playbackSnapshotNotification, object: values)
    #expect(values["nativeTrackID"] as? String == "current")
    let command: NSMutableDictionary = ["nativeTrackID": "retired", "volume": 0.2]
    center.post(name: RecordingSessionLease.playbackVolumeNotification, object: command)
    #expect(command["applied"] as? Bool == false)
  }

  @Test @MainActor
  func linkedCaptureKeepsGuideAndTimeline() throws {
    let center = NotificationCenter()
    let engine = MockPlayerEngine()
    let player = makePlayer(engine: engine, recordingCenter: center)
    defer { setSession(center, active: false, linked: false) }
    let guide = Track(id: "guide", src: "https://example.com/guide.m4a")
    let other = Track(id: "other", src: "https://example.com/other.m4a")
    try player.setQueue([guide, other])
    setSession(center, active: true, linked: true)
    try player.skipTo(1)
    player.seek(to: 30)
    player.seek(by: 10)
    player.next()
    player.previous()
    try player.setQueue([other])
    try player.load(other)
    try player.remove(0)
    player.clear()
    player.rate = 0.5
    player.repeatMode = .track
    try player.setLoopRange(LoopRange(start: 2, end: 4))
    #expect(player.currentTrack?.id == "guide")
    #expect(player.tracks.count == 2)
    #expect(player.rate == 1)
    #expect(player.repeatMode == .off)
    #expect(player.loopRange == nil)
    #expect(engine.currentTime == 0)
    player.channelMode = .left
    #expect(player.channelMode == .left)
    setSession(center, active: false, linked: false)
    try player.skipTo(1)
    #expect(player.currentTrack?.id == "other")
  }

  @Test @MainActor
  func captureFollowsBufferingAndOutputRecoveryWithoutIntentChange() throws {
    let center = NotificationCenter()
    let engine = MockPlayerEngine()
    let player = makePlayer(engine: engine, recordingCenter: center)
    defer { setSession(center, active: false, linked: false) }
    try player.setQueue([Track(id: "guide", src: "https://example.com/guide")])
    engine.hasItem = true
    engine.hasLoadedAsset = true
    engine.duration = 120
    engine.currentTime = 10
    player.setPlayWhenReady(true)
    engine.onEvent?(.itemPrepared(likelyToKeepUp: true))
    engine.onEvent?(.timeControlStatus(.playing, waitingForNoItem: false))
    setSession(center, active: true, linked: true)
    let events = NativeCaptureEvents()
    let observer = center.addObserver(forName: RecordingSessionLease.playbackNotification, object: nil, queue: nil) {
      if let state = $0.userInfo?["state"] as? String { events.append(state) }
    }
    defer { center.removeObserver(observer) }
    engine.onEvent?(.timeControlStatus(.waitingToPlayAtSpecifiedRate, waitingForNoItem: false))
    #expect(events.values.last == "paused")
    engine.onEvent?(.timeControlStatus(.playing, waitingForNoItem: false))
    #expect(events.values.last == "playing")
    engine.onEvent?(.timeControlStatus(.paused, waitingForNoItem: false))
    #expect(events.values.last == "paused")
    engine.onEvent?(.timeControlStatus(.playing, waitingForNoItem: false))
    #expect(events.values == ["paused", "playing", "paused", "playing"])
    #expect(player.playWhenReady)
  }

  @Test @MainActor
  func captureSnapshotReadsCurrentOutputBeforeQueuedObserverDelivery() throws {
    let center = NotificationCenter()
    let engine = MockPlayerEngine()
    let player = makePlayer(engine: engine, recordingCenter: center)
    try player.setQueue([Track(id: "guide", src: "https://example.com/guide")])
    engine.hasItem = true
    engine.hasLoadedAsset = true
    player.setPlayWhenReady(true)
    engine.emit(.itemPrepared(likelyToKeepUp: true))
    engine.emit(.timeControlStatus(.playing, waitingForNoItem: false))
    setSession(center, active: true, linked: true)
    defer { setSession(center, active: false, linked: false) }
    let values = NSMutableDictionary()
    center.post(name: Notification.Name("AudioBrowserRecordingSnapshot"), object: values)
    #expect(values["playing"] as? Double == 1)
    // Changing the audio-session category at recorder startup can stall the engine before the
    // queued KVO notification runs. The synchronous snapshot must use the current engine state.
    engine.isPlaying = false
    values.removeAllObjects()
    center.post(name: Notification.Name("AudioBrowserRecordingSnapshot"), object: values)
    #expect(values["playing"] as? Double == 0)
  }

  @Test @MainActor
  func queuedReleaseFollowsNativeCaptureNotifications() {
    let center = NotificationCenter()
    let lease = RecordingSessionLease.bridge(for: center)
    let releases = NativeCaptureEvents()
    let queue = DispatchQueue(label: "recording-session-release-test")
    let queued = DispatchSemaphore(value: 0)
    queue.async {
      queued.wait()
      lease.withoutHostSession { releases.append("released") }
    }
    center.post(name: RecordingSessionLease.sessionNotification, object: nil, userInfo: ["active": true, "linked": false])
    #expect(lease.sessionHeld)
    queued.signal()
    queue.sync {}
    #expect(releases.values.isEmpty)
    center.post(name: RecordingSessionLease.sessionNotification, object: nil, userInfo: ["active": false, "linked": false])
    #expect(!lease.sessionHeld)
    queue.sync { lease.withoutHostSession { releases.append("released") } }
    #expect(releases.values == ["released"])
  }

  @Test @MainActor
  func nativeSnapshotsExposeAChangedGuideAndConditionalGainWithoutTakingALease() throws {
    let center = NotificationCenter()
    let engine = MockPlayerEngine()
    let player = makePlayer(engine: engine, recordingCenter: center)
    try player.setQueue([Track(id: "expected", src: "https://example.com/a"), Track(id: "switched", src: "https://example.com/b")])
    func snapshot(_ name: Notification.Name) -> NSMutableDictionary {
      let values = NSMutableDictionary()
      center.post(name: name, object: values)
      return values
    }
    func volume(_ id: String, _ volume: Double, expected: Double? = nil) -> Bool {
      let values: NSMutableDictionary = ["nativeTrackID": id, "volume": volume]
      if let expected { values["expectedCurrentVolume"] = expected }
      center.post(name: RecordingSessionLease.playbackVolumeNotification, object: values)
      return values["applied"] as? Bool == true
    }
    let before = snapshot(RecordingSessionLease.playbackSnapshotNotification)
    #expect(before["nativeTrackID"] as? String == "expected")
    #expect(!player.nativePlayback.restrictions.timelineLocked)
    #expect(volume("expected", 0.4))
    #expect(abs(engine.volume - 0.4) < 0.000001)
    engine.volume = 0.7
    #expect(!volume("expected", 1, expected: 0.4))
    #expect(abs(engine.volume - 0.7) < 0.000001)
    try player.skipTo(1)
    #expect(!volume("expected", 1, expected: 0.7))
    #expect(volume("switched", 1, expected: 0.7))
    #expect(engine.volume == 1)
    setSession(center, active: true, linked: true)
    defer { setSession(center, active: false, linked: false) }
    let started = snapshot(Notification.Name("AudioBrowserRecordingSnapshot"))
    #expect(started["nativeTrackID"] as? String == "switched")
    #expect(started["nativeTrackID"] as? String != before["nativeTrackID"] as? String)
    let events = NativeCaptureEvents()
    let observer = center.addObserver(forName: RecordingSessionLease.playbackNotification, object: nil, queue: nil) {
      if let state = $0.userInfo?["state"] as? String { events.append(state) }
    }
    defer { center.removeObserver(observer) }
    engine.isAirPlayRoute = true
    engine.emit(.outputChanged)
    #expect(events.values == ["ended"])
    #expect(snapshot(Notification.Name("AudioBrowserRecordingSnapshot")).count == 0)
    #expect(snapshot(RecordingSessionLease.playbackSnapshotNotification)["localOutput"] as? Double == 0)
    engine.isAirPlayRoute = false
    player.handleOutputChanged()
    engine.onEvent?(.timeControlStatus(.playing, waitingForNoItem: false))
    #expect(events.values == ["ended"])
    #expect(snapshot(Notification.Name("AudioBrowserRecordingSnapshot")).count == 0)
  }

  @Test @MainActor
  func guideEndStopsCaptureBeforeQueueAdvanceOrRepeat() throws {
    let center = NotificationCenter()
    let engine = MockPlayerEngine()
    let player = makePlayer(engine: engine, recordingCenter: center)
    defer { setSession(center, active: false, linked: false) }
    try player.setQueue([Track(id: "guide", src: "https://example.com/a"), Track(id: "next", src: "https://example.com/b")])
    player.repeatMode = .track
    player.setPlayWhenReady(true)
    setSession(center, active: true, linked: true)
    engine.onEvent?(.itemPrepared(likelyToKeepUp: true))
    engine.onEvent?(.audioDidStart)
    engine.currentTime = 120
    engine.onEvent?(.playedToEnd(120))
    #expect(player.currentTrack?.id == "guide")
    #expect(player.playWhenReady == false)
    #expect(player.state == .ended)
  }
}

@MainActor private func setSession(_ center: NotificationCenter, active: Bool, linked: Bool) {
  center.post(name: RecordingSessionLease.sessionNotification, object: nil, userInfo: ["active": active, "linked": linked])
}

private final class NativeCaptureEvents: @unchecked Sendable {
  private let lock = NSLock()
  private var states: [String] = []
  var values: [String] { lock.lock(); defer { lock.unlock() }; return states }
  func append(_ state: String) { lock.lock(); defer { lock.unlock() }; states.append(state) }
}
