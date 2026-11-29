import Foundation
import NitroModules
import os.log

private let logger = Logger(subsystem: "com.audiobrowser", category: "MediaIntentPlayback")

/// Plays a Siri play-media intent through the single voice play funnel (ADR 0002): resume, or
/// search, queue and play, then ask for Now Playing.
enum MediaIntentPlayback {
  /// Siri gives the handle phase 10 s from its connection, and the app's launch counts against it
  /// (WWDC20, "Empower your intents").
  static let budget: Duration = .seconds(8)

  /// Callable before React Native has booted: waits, until `deadline`, for the player and a
  /// configured browser. Each action looks the player up again through `livePlayer(of:)`, so the
  /// intent fails once a reload has replaced the bridge or the deadline has cancelled it. Returns
  /// whether playback was requested; true does not mean audio has started, and a failed cold
  /// resume still returns true.
  @MainActor
  static func play(criteria: MediaIntentCriteria, deadline: ContinuousClock.Instant) async -> Bool {
    guard let (browser, player) = await playerAndConfiguredBrowser.wait(timeout: ContinuousClock.now.duration(to: deadline)) else {
      logger.error("browser/player not ready within budget")
      return false
    }
    // Ask JS for the current account before touching warm or persisted playback.
    // Track.id survives persistence and local-file resolution; the source URL
    // alone cannot identify the account that queued a downloaded recording.
    if criteria.isResume {
      let currentID = player.currentTrack?.id
      let session = player.currentTrack == nil ? player.persistedSession() : nil
      guard let ownerID = currentID ?? session?.track.id,
            await browser.browseGate.decide(NativeGateRequest(
              reason: .browse,
              path: "/__choir_siri_resume__/" + ownerID,
              search: nil,
            )) == nil,
            let player = livePlayer(of: browser) else { return false }
      if currentID != nil {
        guard player.currentTrack?.id == currentID else { return false }
        player.play()
      } else {
        guard player.currentTrack == nil, let session else { return false }
        player.resume(session, queue: nil)
      }
      browser.showNowPlayingRequestedEmitter.emit(())
      return true
    }

    // The search API still text-searches `q` only; the structured fields are forward-compatible,
    // as on Android.
    let params = SearchParams(
      mode: criteria.searchMode.flatMap { SearchMode(fromString: $0) },
      query: criteria.query,
      genre: criteria.genre,
      artist: criteria.artist,
      album: criteria.album,
      title: criteria.title,
      playlist: criteria.playlist,
      reference: criteria.reference == .my ? .my : .unknown,
    )
    guard await browser.browseGate.decide(
      NativeGateRequest(reason: .search, path: nil, search: params),
      report: { browser.onGate($0) },
    ) == nil else {
      logger.info("search refused — gated")
      return false
    }
    do {
      guard let tracks = try await browser.browserManager.searchPlayable(params), !tracks.isEmpty else { return false }
      // Cached browser results can outlive the account that produced them.
      // Authorize the recording owners again before replacing current playback.
      for track in tracks {
        guard let ownerID = track.id,
              await browser.browseGate.decide(NativeGateRequest(
                reason: .browse,
                path: "/__choir_siri_resume__/" + ownerID,
                search: nil,
              )) == nil else { return false }
      }
      guard let player = livePlayer(of: browser) else { return false }
      try player.setQueue(tracks, initialIndex: 0, playWhenReady: true)
      browser.showNowPlayingRequestedEmitter.emit(())
      return true
    } catch is CancellationError {
      return false
    } catch {
      logger.error("search failed: \(error.localizedDescription)")
      return false
    }
  }

  /// `browser`'s player while `browser` is still the live bridge, as a replaced bridge keeps its
  /// destroyed player, and while the intent is not cancelled: once `withDeadline` has answered
  /// Siri, nothing plays.
  @MainActor
  private static func livePlayer(of browser: HybridAudioBrowser) -> Player? {
    guard !Task.isCancelled, HybridAudioBrowser.shared === browser else { return nil }
    return browser.player
  }
}
