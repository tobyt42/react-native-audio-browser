@testable import AudioBrowserTestable
import Testing

@Suite("Recording session timeline protection")
struct RecordingSessionTests {
  @Test @MainActor
  func linkedCaptureKeepsGuideAndTimeline() throws {
    let engine = MockPlayerEngine()
    let player = makePlayer(engine: engine)
    defer { player.recordingSession.set(active: false, linked: false) }
    let guide = Track(id: "guide", src: "https://example.com/guide.m4a")
    let other = Track(id: "other", src: "https://example.com/other.m4a")
    try player.setQueue([guide, other])
    player.recordingSession.set(active: true, linked: true)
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
    player.recordingSession.set(active: false, linked: false)
    try player.skipTo(1)
    #expect(player.currentTrack?.id == "other")
  }

  @Test @MainActor
  func guideEndStopsCaptureBeforeQueueAdvanceOrRepeat() throws {
    let engine = MockPlayerEngine()
    let player = makePlayer(engine: engine)
    defer { player.recordingSession.set(active: false, linked: false) }
    try player.setQueue([Track(id: "guide", src: "https://example.com/a"), Track(id: "next", src: "https://example.com/b")])
    player.repeatMode = .track
    player.setPlayWhenReady(true)
    player.recordingSession.set(active: true, linked: true)
    engine.onEvent?(.itemPrepared(likelyToKeepUp: true))
    engine.onEvent?(.audioDidStart)
    engine.currentTime = 120
    engine.onEvent?(.playedToEnd(120))
    #expect(player.currentTrack?.id == "guide")
    #expect(player.playWhenReady == false)
    #expect(player.state == .ended)
  }
}
