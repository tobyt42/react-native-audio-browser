@testable import AudioBrowserTestable
import Foundation
import Testing

/// The Player owns the Channel Mode: what it reports, what it emits, and what keeps it.
@Suite("Player - channel mode")
struct PlayerChannelModeTests {
  @MainActor
  private func makeSubject(engine: MockPlayerEngine = MockPlayerEngine()) -> (Player, MockPlayerCallbacks) {
    let player = makePlayer(engine: engine)
    let callbacks = MockPlayerCallbacks()
    player.callbacks = callbacks
    return (player, callbacks)
  }

  private let a = Track(id: "a", src: "https://example.com/a.mp3", title: "A")
  private let b = Track(id: "b", src: "https://example.com/b.mp3", title: "B")

  @Test @MainActor
  func storesAndReportsAnIntermediateMix() throws {
    let (player, callbacks) = makeSubject()

    try player.setChannelMix(0.3)

    #expect(player.channelMix == 0.3)
    #expect(player.channelMode == nil)
    #expect(callbacks.channelModeChanges.count == 1)
    #expect(callbacks.channelModeChanges.first?.mix == 0.3)
    #expect(callbacks.channelModeChanges.first?.mode == nil)
  }

  @Test @MainActor
  func clampsAndSnapsBeforeReportingOrEmitting() throws {
    let (player, callbacks) = makeSubject()
    for mix in [-Double.infinity, -2, 0.0009, 0.4991, 0.5009, 0.9991, 2, Double.infinity] {
      try player.setChannelMix(mix)
    }

    #expect(player.channelMix == 1)
    #expect(callbacks.channelModeChanges.map(\.mix) == [0, 0.5, 1])
    #expect(callbacks.channelModeChanges.map(\.mode) == [.left, .stereo, .right])
  }

  @Test @MainActor
  func snapsAtTheInclusiveToleranceBoundary() throws {
    let (player, callbacks) = makeSubject()
    for mix in [0.001, 0.499, 0.501, 0.999] {
      try player.setChannelMix(mix)
    }

    #expect(callbacks.channelModeChanges.map(\.mix) == [0, 0.5, 1])
  }

  @Test @MainActor
  func rejectsNaNWithoutChangingTheSelection() throws {
    let (player, callbacks) = makeSubject()
    try player.setChannelMix(0.3)

    #expect(throws: (any Error).self) { try player.setChannelMix(.nan) }

    #expect(player.channelMix == 0.3)
    #expect(callbacks.channelModeChanges.map(\.mix) == [0.3])
  }

  @Test @MainActor
  func bothSettersShareOneValueAndOnlyEmitChanges() throws {
    let (player, callbacks) = makeSubject()
    try player.setChannelMix(0.3)
    try player.setChannelMix(0.3)
    player.channelMode = .left
    try player.setChannelMix(0.0001)
    player.channelMode = .stereo

    #expect(player.channelMix == 0.5)
    #expect(callbacks.channelModeChanges.map(\.mix) == [0.3, 0, 0.5])
    #expect(callbacks.channelModeChanges.map(\.mode) == [nil, .left, .stereo])
  }

  @Test @MainActor
  func keepsAnIntermediateMixAcrossTrackQueueStopResetAndRestore() throws {
    let (player, callbacks) = makeSubject()
    try player.setChannelMix(0.3)
    try player.setQueue([a, b])
    player.next()
    try player.setQueue([b])
    player.stop()
    player.clear()
    let snapshot = PersistedPlaybackState(
      track: JsonTrack(from: a), positionMs: nil, repeatMode: "off", shuffleEnabled: false, playbackSpeed: 1,
    )
    player.resume(snapshot, queue: nil)

    #expect(player.channelMix == 0.3)
    #expect(player.channelMode == nil)
    #expect(callbacks.channelModeChanges.map(\.mix) == [0.3])
  }

  @Test @MainActor
  func aPreSetupMixIsAppliedWithoutAnEventOrSavingAcrossLaunches() throws {
    let engine = MockPlayerEngine()
    let callbacks = MockPlayerCallbacks()
    let player = Player(engine: engine, callbacks: callbacks, channelMix: 0.8)
    try player.setQueue([a])

    #expect(player.channelMix == 0.8)
    #expect(player.channelMode == nil)
    #expect(engine.loadChannelModes == [.right])
    #expect(callbacks.channelModeChanges.isEmpty)
    #expect(makePlayer().channelMix == 0.5)
  }

  @Test @MainActor
  func intermediateChangesKeepPlaybackPositionAndUseTheNearestNamedPoint() throws {
    let engine = MockPlayerEngine()
    let (player, _) = makeSubject(engine: engine)
    try player.setQueue([a])
    let loads = engine.resolveAndLoadCalls
    let seeks = engine.seekCalls
    let rebuilds = engine.recreateCount
    for mix in [0.25, 0.3, 0.75, 0.8] {
      try player.setChannelMix(mix)
    }

    #expect(engine.channelModeCalls == [.stereo, .left, .stereo, .right, .right])
    #expect(engine.resolveAndLoadCalls == loads)
    #expect(engine.seekCalls == seeks)
    #expect(engine.recreateCount == rebuilds)
  }

  @Test @MainActor
  func startsInStereo() {
    let (player, _) = makeSubject()
    #expect(player.channelMode == .stereo)
  }

  @Test @MainActor
  func reportsAndEmitsEachModeItIsSetTo() {
    let (player, callbacks) = makeSubject()

    player.channelMode = .left
    #expect(player.channelMode == .left)
    player.channelMode = .right
    player.channelMode = .stereo

    #expect(callbacks.channelModeChanges.map(\.mode) == [.left, .right, .stereo])
  }

  @Test @MainActor
  func doesNotEmitWhenTheModeDoesNotChange() {
    let (player, callbacks) = makeSubject()

    player.channelMode = .stereo
    player.channelMode = .left
    player.channelMode = .left

    #expect(callbacks.channelModeChanges.map(\.mode) == [.left])
  }

  @Test @MainActor
  func keepsTheModeThroughTrackAndQueueChangesStopAndReset() throws {
    let (player, callbacks) = makeSubject()
    player.channelMode = .right

    try player.setQueue([a, b])
    player.next()
    try player.setQueue([b])
    player.stop()
    player.clear()

    #expect(player.channelMode == .right)
    #expect(callbacks.channelModeChanges.map(\.mode) == [.right])
  }

  @Test @MainActor
  func restoreLeavesTheModeAlone() throws {
    let (player, callbacks) = makeSubject()
    player.channelMode = .left
    let snapshot = PersistedPlaybackState(
      track: JsonTrack(from: a), positionMs: nil, repeatMode: "off", shuffleEnabled: false, playbackSpeed: 1,
    )

    // 1.0.1 restores a persisted session through a cold resume.
    player.resume(snapshot, queue: nil)

    #expect(player.channelMode == .left)
    #expect(callbacks.channelModeChanges.map(\.mode) == [.left])
  }

  @Test @MainActor
  func handsEachChangeToTheEngine() {
    let engine = MockPlayerEngine()
    let (player, _) = makeSubject(engine: engine)

    player.channelMode = .left
    player.channelMode = .left
    player.channelMode = .right

    // The first is the starting mode, handed over at init.
    #expect(engine.channelModeCalls == [.stereo, .left, .right])
  }

  @Test @MainActor
  func changingSelectionDuringPlaybackDoesNotSeekReloadOrRecreate() throws {
    let engine = MockPlayerEngine()
    let player = makePlayer(engine: engine, channelMode: .left)
    try player.setQueue([a])
    let loads = engine.resolveAndLoadCalls
    let seeks = engine.seekCalls
    let rebuilds = engine.recreateCount

    player.channelMode = .right
    player.channelMode = .stereo
    player.channelMode = .left

    #expect(player.channelMode == .left)
    #expect(engine.resolveAndLoadCalls == loads)
    #expect(engine.seekCalls == seeks)
    #expect(engine.recreateCount == rebuilds)
  }

  @Test @MainActor
  func aPlayerMadeWithAModeHandsItToTheEngineWithoutAnEvent() throws {
    let engine = MockPlayerEngine()
    let player = makePlayer(engine: engine, channelMode: .right)
    let callbacks = MockPlayerCallbacks()
    player.callbacks = callbacks

    try player.setQueue([a])

    #expect(player.channelMode == .right)
    #expect(engine.loadChannelModes == [.right])
    #expect(callbacks.channelModeChanges.isEmpty)
  }

  @Test @MainActor
  func everyLoadPlaysTheCurrentMode() throws {
    let engine = MockPlayerEngine()
    let (player, _) = makeSubject(engine: engine)
    player.channelMode = .left

    try player.setQueue([a, b])
    player.next()
    player.channelMode = .right
    // A new AVPlayer, as after a media-services reset: its item still loads with the mode.
    player.mediaServicesWereReset()

    #expect(engine.recreateCount == 1)
    #expect(engine.resolveAndLoadCalls == [a.src, b.src, b.src])
    #expect(engine.loadChannelModes == [.left, .left, .right])
  }

  /// The bridge's destroy clears the Player before it releases the engine. The tap rides the item,
  /// so dropping the item leaves no tap attached; the next load builds a fresh one.
  @Test @MainActor
  func clearingAsDestroyDoesLeavesNoItemAndSoNoTap() throws {
    let engine = MockPlayerEngine()
    let (player, _) = makeSubject(engine: engine)
    player.channelMode = .left
    try player.setQueue([a])
    engine.hasItem = true

    player.clear()

    #expect(!engine.hasItem)
    try player.setQueue([b])
    #expect(engine.resolveAndLoadCalls == [a.src, b.src])
    #expect(engine.loadChannelModes == [.left, .left])
  }
}
