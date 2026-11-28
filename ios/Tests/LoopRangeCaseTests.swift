@testable import AudioBrowserTestable
import Foundation
import Testing

private struct LoopRangeCase: Decodable {
  let name: String
  let platforms: [String]?
  let steps: [LoopRangeStep]
}

private struct LoopRangeStep: Decodable {
  enum Action: String, Decodable { case set, clear, seek, seekBy, remoteSeek, play, advance, advanceToLoop }
  struct Range: Decodable {
    let start: Double
    let end: Double
    var value: LoopRange { LoopRange(start: start, end: end) }
  }

  struct Expected: Decodable {
    let range: Range?
    let checksRange: Bool
    let position: Double?
    let positionAtLeast: Double?
    let positionAtMost: Double?
    let changes: Int?
    let cleared: Bool?

    enum CodingKeys: String, CodingKey { case range, position, positionAtLeast, positionAtMost, changes, cleared }

    init(from decoder: Decoder) throws {
      try rejectUnknownKeys(decoder, allowed: ["range", "position", "positionAtLeast", "positionAtMost", "changes", "cleared"])
      let c = try decoder.container(keyedBy: CodingKeys.self)
      checksRange = c.contains(.range)
      range = try c.decodeIfPresent(Range.self, forKey: .range)
      position = try c.decodeIfPresent(Double.self, forKey: .position)
      positionAtLeast = try c.decodeIfPresent(Double.self, forKey: .positionAtLeast)
      positionAtMost = try c.decodeIfPresent(Double.self, forKey: .positionAtMost)
      changes = try c.decodeIfPresent(Int.self, forKey: .changes)
      cleared = try c.decodeIfPresent(Bool.self, forKey: .cleared)
    }
  }

  let action: Action
  let range: Range?
  let position: Double?
  let offset: Double?
  let seconds: Double?
  let expect: Expected?

  enum CodingKeys: String, CodingKey { case action, range, position, offset, seconds, expect }

  init(from decoder: Decoder) throws {
    try rejectUnknownKeys(decoder, allowed: ["action", "range", "position", "offset", "seconds", "expect"])
    let c = try decoder.container(keyedBy: CodingKeys.self)
    action = try c.decode(Action.self, forKey: .action)
    range = try c.decodeIfPresent(Range.self, forKey: .range)
    position = try c.decodeIfPresent(Double.self, forKey: .position)
    offset = try c.decodeIfPresent(Double.self, forKey: .offset)
    seconds = try c.decodeIfPresent(Double.self, forKey: .seconds)
    expect = try c.decodeIfPresent(Expected.self, forKey: .expect)
  }
}

private struct LoopRangeKey: CodingKey {
  let stringValue: String
  let intValue: Int? = nil
  init(stringValue: String) { self.stringValue = stringValue }
  init?(intValue _: Int) { nil }
}

private func rejectUnknownKeys(_ decoder: Decoder, allowed: Set<String>) throws {
  let c = try decoder.container(keyedBy: LoopRangeKey.self)
  for key in c.allKeys where !allowed.contains(key.stringValue) {
    throw DecodingError.dataCorruptedError(forKey: key, in: c, debugDescription: "Unknown Loop Range case field")
  }
}

private func loopRangeCases() throws -> [LoopRangeCase] {
  struct File: Decodable { let cases: [LoopRangeCase] }
  let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent()
  let data = try Data(contentsOf: root.appendingPathComponent("spec/loop-range-cases.json"))
  return try JSONDecoder().decode(File.self, from: data).cases.filter {
    $0.platforms == nil || $0.platforms!.contains("ios")
  }
}

@Suite("Player - Loop Range conformance")
@MainActor
struct LoopRangeCaseTests {
  @Test func sharedPlayerCases() throws {
    for testCase in try loopRangeCases() {
      let engine = MockPlayerEngine()
      engine.onSeek = { [weak engine] in engine?.currentTime = $0 }
      let player = makePlayer(engine: engine)
      let callbacks = MockPlayerCallbacks()
      player.callbacks = callbacks
      try player.setQueue([Track(id: "a", src: "https://example.com/a.mp3")], playWhenReady: false)
      engine.duration = 30
      engine.emit(.itemPrepared(likelyToKeepUp: true))
      for step in testCase.steps {
        var cleared: Bool?
        switch step.action {
        case .set: try player.setLoopRange(#require(step.range).value)
        case .clear: cleared = player.clearLoopRange()
        case .seek: try player.seek(to: #require(step.position))
        case .seekBy: try player.seek(by: #require(step.offset))
        case .remoteSeek:
          // HybridAudioBrowser.remoteSeek uses this same Player entry point.
          try player.seek(to: #require(step.position))
        case .play:
          player.play()
          player.transition(.avPlayerPlaying)
        case .advance, .advanceToLoop:
          var remaining = try #require(step.seconds)
          var crossings = 0
          while remaining > 0, player.playWhenReady {
            if let boundary = engine.playbackBoundary,
               boundary.seconds > engine.currentTime,
               boundary.seconds <= engine.currentTime + remaining
            {
              remaining -= boundary.seconds - engine.currentTime
              engine.currentTime = boundary.seconds
              engine.reachPlaybackBoundary()
              crossings += 1
              try #require(crossings < 1000, "Boundary must make progress")
              if step.action == .advanceToLoop { break }
            } else {
              engine.currentTime += remaining
              remaining = 0
            }
          }
          if step.action == .advanceToLoop { #expect(crossings > 0) }
        }
        guard let expected = step.expect else { continue }
        let context = Comment(rawValue: testCase.name)
        if expected.checksRange {
          #expect(player.loopRange?.start == expected.range?.start, context)
          #expect(player.loopRange?.end == expected.range?.end, context)
        }
        if let position = expected.position { #expect(abs(player.currentTime - position) <= 0.25, context) }
        if let position = expected.positionAtLeast { #expect(player.currentTime >= position, context) }
        if let position = expected.positionAtMost { #expect(player.currentTime <= position, context) }
        if let changes = expected.changes { #expect(callbacks.loopRangeChanges.count == changes, context) }
        if let value = expected.cleared { #expect(cleared == value, context) }
      }
    }
  }

  @Test func boundariesFromReplacedAndClearedRangesDoNotSeek() throws {
    let engine = MockPlayerEngine()
    let player = makePlayer(engine: engine)
    try player.setQueue([Track(id: "a", src: "https://example.com/a.mp3")], playWhenReady: true)
    engine.emit(.itemPrepared(likelyToKeepUp: true))
    player.setLoopRange(LoopRange(start: 1, end: 2))
    let oldBoundary = try #require(engine.playbackBoundary).identifier
    player.setLoopRange(LoopRange(start: 3, end: 4))
    engine.emit(.playbackBoundaryReached(oldBoundary))
    #expect(engine.seekCalls.isEmpty)
    let replacementBoundary = try #require(engine.playbackBoundary).identifier
    player.clearLoopRange()
    engine.emit(.playbackBoundaryReached(replacementBoundary))
    #expect(engine.seekCalls.isEmpty)
    #expect(player.loopRange == nil)
  }

  @Test func seekingOutsideIgnoresOldBoundaryWhileTheSeekIsInFlight() throws {
    let engine = MockPlayerEngine()
    let player = makePlayer(engine: engine)
    try player.setQueue([Track(id: "a", src: "https://example.com/a.mp3")], playWhenReady: true)
    engine.emit(.itemPrepared(likelyToKeepUp: true))
    engine.currentTime = 1.5
    player.setLoopRange(LoopRange(start: 1, end: 2))
    let oldBoundary = try #require(engine.playbackBoundary).identifier
    engine.seekResult = nil

    player.seek(to: 3)
    engine.emit(.playbackBoundaryReached(oldBoundary))

    #expect(engine.seekCalls == [3])
    #expect(player.loopRange?.start == 1)
    #expect(player.loopRange?.end == 2)
    engine.currentTime = 3
    engine.completeOldestSeek(true)
    engine.emit(.playbackBoundaryReached(oldBoundary))
    #expect(engine.seekCalls == [3])

    player.seek(to: 1.5)
    engine.currentTime = 1.5
    engine.completeOldestSeek(true)
    engine.currentTime = 2
    engine.reachPlaybackBoundary()
    #expect(engine.seekCalls == [3, 1.5, 1])
  }
}
