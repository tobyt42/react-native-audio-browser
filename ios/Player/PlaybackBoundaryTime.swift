import CoreMedia

/// The time to register a playback boundary observer at, or nil when no
/// numeric `CMTime` can hold `seconds`. `AVPlayer.addBoundaryTimeObserver`
/// raises an uncatchable `NSInvalidArgumentException` for a time that is not
/// numeric, so a nil result must register no observer.
func playbackBoundaryTime(seconds: Double) -> CMTime? {
  guard seconds.isFinite else { return nil }
  let time = CMTime(seconds: seconds, preferredTimescale: 1000)
  return time.isNumeric ? time : nil
}
