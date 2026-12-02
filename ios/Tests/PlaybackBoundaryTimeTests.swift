@testable import AudioBrowserTestable
import CoreMedia
import Testing

@Suite("playbackBoundaryTime(seconds:)")
struct PlaybackBoundaryTimeTests {
  @Test func aTrackPositionBecomesANumericTime() throws {
    let time = try #require(playbackBoundaryTime(seconds: 30))
    #expect(time.isNumeric)
    #expect(time.seconds == 30)
  }

  // AVPlayer.addBoundaryTimeObserver raises an uncatchable
  // NSInvalidArgumentException for a time that is not numeric, so the engine
  // must register no observer for these.
  @Test(arguments: [1e300, Double.greatestFiniteMagnitude, Double.nan, Double.infinity, -Double.infinity])
  func aPositionNoNumericTimeCanHoldHasNoBoundary(seconds: Double) {
    #expect(playbackBoundaryTime(seconds: seconds) == nil)
  }
}
