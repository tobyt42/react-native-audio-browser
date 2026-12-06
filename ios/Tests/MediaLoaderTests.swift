import AVFoundation
import Testing

@testable import AudioBrowserTestable

// MARK: - Test Spy

@MainActor
private final class MediaLoaderSpy {
  var preparedItems: [AVPlayerItem] = []
  var unplayableCount = 0
  var retryableErrors: [Error] = []
  var playbackErrors: [TrackPlayerError.PlaybackError] = []

  func record(_ event: MediaLoader.Event) {
    switch event {
    case let .prepared(item, _): preparedItems.append(item)
    case .unplayable: unplayableCount += 1
    case let .failed(error): retryableErrors.append(error)
    case let .invalidSource(url): playbackErrors.append(.invalidSourceUrl(url))
    case .commonMetadata, .chapterMetadata, .timedMetadata: break
    }
  }
}

/// Returns once the resolved URL is handed to the asset load, not once the asset has loaded.
@MainActor
private func load(_ loader: MediaLoader, _ src: String) async {
  loader.resolveAndLoad(src: src)
  await loader.mediaResolverTask?.value
}

@MainActor
private func makeLoader(
  resolveUrl: @escaping (String, Track?) async -> MediaResolvedUrl = { src, _ in
    MediaResolvedUrl(url: src, headers: nil, userAgent: nil)
  },
) -> (MediaLoader, MediaLoaderSpy) {
  let loader = MediaLoader(resolveUrl: resolveUrl)
  let spy = MediaLoaderSpy()
  loader.onEvent = { spy.record($0) }
  return (loader, spy)
}

// MARK: - Initial State

@Suite("initial state")
@MainActor
struct MediaLoaderInitialStateTests {
  @Test func assetIsNil() {
    let (loader, _) = makeLoader()
    #expect(loader.asset == nil)
  }

  @Test func bufferDurationIsZero() {
    let (loader, _) = makeLoader()
    #expect(loader.bufferDuration == 0)
  }
}

// MARK: - resolveAndLoad

@Suite("resolveAndLoad")
@MainActor
struct ResolveAndLoadTests {
  @Test func invalidUrl_callsDelegateWithError() async {
    let (loader, spy) = makeLoader()
    await load(loader, "")
    #expect(spy.playbackErrors.count == 1)
    if case let .invalidSourceUrl(url) = spy.playbackErrors.first {
      #expect(url == "")
    } else {
      Issue.record("expected .invalidSourceUrl, got \(String(describing: spy.playbackErrors.first))")
    }
  }

  @Test func validHttpUrl_createsAsset() async {
    let (loader, _) = makeLoader()
    await load(loader, "https://example.com/audio.mp3")
    #expect(loader.asset != nil)
    #expect(loader.asset?.url.absoluteString == "https://example.com/audio.mp3")
  }

  @Test func fileUrl_convertsCorrectly() async {
    let (loader, _) = makeLoader()
    await load(loader, "file:///tmp/audio.mp3")
    #expect(loader.asset != nil)
    #expect(loader.asset?.url.isFileURL == true)
    #expect(loader.asset?.url.path == "/tmp/audio.mp3")
  }

  @Test func withResolver_callsResolver() async {
    var resolverCalled = false
    let (loader, _) = makeLoader { src, _ in
      resolverCalled = true
      return MediaResolvedUrl(url: src, headers: nil, userAgent: nil)
    }
    loader.resolveAndLoad(src: "https://example.com/audio.mp3")

    await loader.mediaResolverTask?.value

    #expect(resolverCalled == true)
  }

  @Test func withResolver_returningInvalidUrl_callsErrorDelegate() async {
    let (loader, spy) = makeLoader { _, _ in
      MediaResolvedUrl(url: "", headers: nil, userAgent: nil)
    }
    loader.resolveAndLoad(src: "https://example.com/audio.mp3")

    await loader.mediaResolverTask?.value

    #expect(spy.playbackErrors.count == 1)
    if case let .invalidSourceUrl(url) = spy.playbackErrors.first {
      #expect(url == "")
    } else {
      Issue.record("expected .invalidSourceUrl")
    }
  }

  @Test func cancelsPreviousResolverTask() async {
    var callCount = 0
    let (loader, _) = makeLoader { src, _ in
      callCount += 1
      try? await Task.sleep(for: .milliseconds(100))
      return MediaResolvedUrl(url: src, headers: nil, userAgent: nil)
    }

    loader.resolveAndLoad(src: "https://example.com/first.mp3")
    loader.resolveAndLoad(src: "https://example.com/second.mp3")

    await loader.mediaResolverTask?.value

    // Both calls run before either task starts, so the first is cancelled before its resolver.
    #expect(callCount == 1)
    #expect(loader.asset?.url.absoluteString == "https://example.com/second.mp3")
  }
}

// MARK: - cancelAll

@Suite("cancelAll")
@MainActor
struct CancelAllTests {
  @Test func preventsDelegateCallbacksAfterResolveAndLoad() async {
    let (loader, spy) = makeLoader { src, _ in
      try? await Task.sleep(for: .milliseconds(50))
      return MediaResolvedUrl(url: src, headers: nil, userAgent: nil)
    }
    loader.resolveAndLoad(src: "https://example.com/audio.mp3")
    // cancelAll() drops the handle, so take it first to await where the callback would fire.
    let resolve = loader.mediaResolverTask
    loader.cancelAll()
    await resolve?.value

    #expect(spy.preparedItems.isEmpty)
    #expect(spy.playbackErrors.isEmpty)
  }
}

// MARK: - clearAsset

@Suite("clearAsset")
@MainActor
struct ClearAssetTests {
  @Test func nilsOutAsset() async {
    let (loader, _) = makeLoader()
    await load(loader, "https://example.com/audio.mp3")
    #expect(loader.asset != nil)
    loader.clearAsset()
    #expect(loader.asset == nil)
  }

  @Test func noopWhenAssetIsNil() {
    let (loader, _) = makeLoader()
    loader.clearAsset()
    #expect(loader.asset == nil)
  }
}

// MARK: - Async loading

@Suite("async loading")
@MainActor
struct AsyncLoadingTests {
  @Test(arguments: [
    ([false, true] as [Bool?], [false, true]),
    ([true, false] as [Bool?], [true, false]),
    ([true, nil] as [Bool?], [true, false]),
  ])
  func reconstructedLoadersUseOnlyTheNewProcessingConfiguration(
    configurations: [Bool?], expectedMixes: [Bool],
  ) async throws {
    let url = try makeSilentAudioFile()
    defer { try? FileManager.default.removeItem(at: url) }
    var outgoing: MediaLoader?
    var preparedItems: [AVPlayerItem] = []
    var discoveries = 0
    for configuration in configurations {
      outgoing?.cancelAll()
      outgoing?.clearAsset()
      let loader = MediaLoader(audioProcessing: configuration ?? false, loadAudioTrack: { asset in
        discoveries += 1
        return try await asset.loadTracks(withMediaType: .audio).first
      }) { src, _ in
        MediaResolvedUrl(url: src, headers: nil, userAgent: nil)
      }
      // Player hands its retained selection to each replacement engine before loading.
      loader.setChannelMix(0)
      loader.onEvent = { event in
        if case let .prepared(item, _) = event { preparedItems.append(item) }
      }
      await load(loader, url.absoluteString)
      let pending = loader.playableLoadTask
      try await withinTimeLimit { await pending?.value }
      outgoing = loader
    }
    #expect(preparedItems.map { $0.audioMix != nil } == expectedMixes)
    #expect(discoveries == 1)
    outgoing?.cancelAll()
    outgoing?.clearAsset()
  }

  @Test
  func optedInItemsKeepIndependentTapsThroughSelectionChanges() async throws {
    let url = try makeSilentAudioFile()
    defer { try? FileManager.default.removeItem(at: url) }
    let loader = MediaLoader(audioProcessing: true) { src, _ in
      MediaResolvedUrl(url: src, headers: nil, userAgent: nil)
    }
    let spy = MediaLoaderSpy()
    loader.onEvent = { spy.record($0) }
    for mode: ChannelMode in [.stereo, .left] {
      loader.setChannelMix(ChannelMix.position(mode))
      await load(loader, url.absoluteString)
      let pending = loader.playableLoadTask
      try await withinTimeLimit { await pending?.value }
    }
    #expect(spy.preparedItems.count == 2)
    let first = try #require(spy.preparedItems.first?.audioMix?.inputParameters.first?.audioTapProcessor)
    let second = try #require(spy.preparedItems.last?.audioMix?.inputParameters.first?.audioTapProcessor)
    #expect(first !== second)
    loader.setChannelMix(0.5)
    #expect(spy.preparedItems.first?.audioMix?.inputParameters.first?.audioTapProcessor === first)
    loader.cancelAll()
  }

  @Test(arguments: [false, true])
  func lateAudioTrackDiscoveryCannotPrepareACancelledOrReplacedItem(replace: Bool) async throws {
    let first = try makeSilentAudioFile()
    let second = try makeSilentAudioFile()
    defer {
      try? FileManager.default.removeItem(at: first)
      try? FileManager.default.removeItem(at: second)
    }
    var heldDiscovery: CheckedContinuation<Void, Never>?
    let loader = MediaLoader(audioProcessing: true, loadAudioTrack: { asset in
      let track = try await asset.loadTracks(withMediaType: .audio).first
      if asset.url == first {
        await withCheckedContinuation { heldDiscovery = $0 }
      }
      return track
    }) { src, _ in
      MediaResolvedUrl(url: src, headers: nil, userAgent: nil)
    }
    let spy = MediaLoaderSpy()
    loader.onEvent = { spy.record($0) }
    await load(loader, first.absoluteString)
    let deadline = ContinuousClock.now + .seconds(5)
    while heldDiscovery == nil, ContinuousClock.now < deadline {
      try await Task.sleep(for: .milliseconds(10))
    }
    let discovery = try #require(heldDiscovery)
    let oldLoad = loader.playableLoadTask
    if replace {
      await load(loader, second.absoluteString)
      let newLoad = loader.playableLoadTask
      try await withinTimeLimit { await newLoad?.value }
    } else {
      // The outgoing Player's setup teardown cancels loads and drops its asset.
      loader.cancelAll()
      loader.clearAsset()
    }
    discovery.resume()
    try await withinTimeLimit { await oldLoad?.value }
    #expect(spy.preparedItems.count == (replace ? 1 : 0))
    if replace {
      #expect((spy.preparedItems.first?.asset as? AVURLAsset)?.url == second)
    }
    loader.cancelAll()
  }

  @Test
  func omittedProcessingPreparesWithoutDiscoveringAudioTracks() async throws {
    let url = try makeSilentAudioFile()
    defer { try? FileManager.default.removeItem(at: url) }
    let loader = MediaLoader(loadAudioTrack: { _ in
      Issue.record("ordinary playback must not discover Channel Mode audio tracks")
      return nil
    }) { src, _ in
      MediaResolvedUrl(url: src, headers: nil, userAgent: nil)
    }
    let spy = MediaLoaderSpy()
    loader.onEvent = { event in
      spy.record(event)
      if case let .prepared(_, track) = event { #expect(track == nil) }
    }
    loader.resolveAndLoad(src: url.absoluteString)
    let deadline = ContinuousClock.now + .seconds(5)
    while spy.preparedItems.isEmpty, ContinuousClock.now < deadline {
      try await Task.sleep(for: .milliseconds(10))
    }
    #expect(spy.preparedItems.count == 1)
    loader.cancelAll()
  }

  @Test(arguments: [false, true])
  func audioTrackDiscoveryRequiresProcessingOptIn(enabled: Bool) async throws {
    let url = try makeSilentAudioFile()
    defer { try? FileManager.default.removeItem(at: url) }
    var discoveries = 0
    let loader = MediaLoader(audioProcessing: enabled, loadAudioTrack: { asset in
      discoveries += 1
      return try await asset.loadTracks(withMediaType: .audio).first
    }) { src, _ in
      MediaResolvedUrl(url: src, headers: nil, userAgent: nil)
    }
    var prepared = false
    var audioTrack: AVAssetTrack?
    loader.onEvent = { event in
      if case let .prepared(item, track) = event {
        prepared = true
        audioTrack = track
        #expect((item.audioMix != nil) == enabled)
      }
    }
    loader.resolveAndLoad(src: url.absoluteString)
    let deadline = ContinuousClock.now + .seconds(5)
    while !prepared, ContinuousClock.now < deadline {
      try await Task.sleep(for: .milliseconds(10))
    }
    #expect(prepared)
    #expect(discoveries == (enabled ? 1 : 0))
    #expect((audioTrack != nil) == enabled)
    loader.cancelAll()
  }

  @Test func nonExistentLocalFile_eventuallyCallsRetryableError() async {
    let (loader, spy) = makeLoader()
    await load(loader, "file:///nonexistent/path.mp3")

    for _ in 0 ..< 50 {
      if !spy.retryableErrors.isEmpty || !spy.playbackErrors.isEmpty || !spy.preparedItems.isEmpty {
        break
      }
      try? await Task.sleep(for: .milliseconds(100))
    }

    let hasError = !spy.retryableErrors.isEmpty || spy.unplayableCount > 0
    #expect(hasError, "expected a retryable error or unplayable callback for non-existent file")
  }

  @Test(arguments: [(0.0, 0.0, 1.0), (500, 0.5, 0.5), (5000, 5, 1)])
  func aShortStartBufferIsOneSecond_orTheConfiguredOneWhenShorter(
    configuredMs: Double, expected: Double, expectedShort: Double,
  ) async throws {
    let url = try makeSilentAudioFile()
    defer { try? FileManager.default.removeItem(at: url) }
    var buffers: [Double] = []
    for shortStartBuffer in [false, true] {
      let (loader, spy) = makeLoader()
      loader.bufferDuration = configuredMs
      loader.resolveAndLoad(src: url.absoluteString, shortStartBuffer: shortStartBuffer)
      let deadline = ContinuousClock.now + .seconds(5)
      while spy.preparedItems.isEmpty, ContinuousClock.now < deadline {
        try await Task.sleep(for: .milliseconds(10))
      }
      let item = try #require(spy.preparedItems.first)
      buffers.append(item.preferredForwardBufferDuration)
    }
    #expect(buffers == [expected, expectedShort])
  }
}
