@testable import AudioBrowserTestable
import AVFoundation
import Testing

/// What a listener hears through the audio mix an item gets: a real multichannel file rendered by
/// AVFoundation through the Channel Mode tap.
@Suite("ChannelModeTap - audio mix", .timeLimit(.minutes(1)))
struct ChannelModeTapAudioMixTests {
  /// Each channel of the quad source holds its own constant level.
  private let levels: [Float] = [0.1, 0.2, 0.3, 0.4]

  @Test
  func stereoPassesEveryChannelOfAMultichannelSource() async throws {
    #expect(try await render(0.5) == levels)
  }

  @Test
  func leftPlaysTheSourcesRealFirstChannel() async throws {
    #expect(try await render(0) == [0.1, 0.1, 0, 0])
  }

  @Test
  func rightPlaysTheSourcesRealSecondChannel() async throws {
    #expect(try await render(1) == [0.2, 0.2, 0, 0])
  }

  @Test(arguments: [ChannelMode.left, .right])
  func disabledProcessingLeavesSelectedChannelsUnchanged(mode: ChannelMode) async throws {
    #expect(try await render(ChannelMix.position(mode), audioProcessing: false) == levels)
  }

  @Test
  func aFractionalMixReachesThePreparedItemsTap() async throws {
    #expect(try await render(0.25) == [0.125, 0.125, 0, 0])
  }

  @Test
  func eachMixGetsAFreshTap() async throws {
    let (_, track) = try await quadTrack()
    let modeSwitch = ChannelModeSwitch()

    let first = try #require(ChannelModeTap.audioMix(for: track, modeSwitch: modeSwitch))
    let second = try #require(ChannelModeTap.audioMix(for: track, modeSwitch: modeSwitch))

    let firstTap = try #require(first.inputParameters.first?.audioTapProcessor)
    let secondTap = try #require(second.inputParameters.first?.audioTapProcessor)
    #expect(firstTap !== secondTap)
  }

  // MARK: - Support

  /// Renders the quad source through a mix playing the selected Mix, returning each output channel's level
  /// at the first frame.
  @MainActor
  private func render(_ mix: Double, audioProcessing: Bool = true) async throws -> [Float] {
    let (asset, loadedTrack) = try await quadTrack()
    let loader = MediaLoader(audioProcessing: audioProcessing) { src, _ in
      MediaResolvedUrl(url: src, headers: nil, userAgent: nil)
    }
    loader.setChannelMix(mix)
    var prepared: AVPlayerItem?
    loader.onEvent = { event in
      if case let .prepared(item, _) = event { prepared = item }
    }
    loader.resolveAndLoad(src: asset.url.absoluteString)
    await loader.mediaResolverTask?.value
    let pending = loader.playableLoadTask
    try await withinTimeLimit { await pending?.value }
    let item = try #require(prepared)
    // Use the actual prepared mix, rather than constructing a tap independently of loading.
    nonisolated(unsafe) let mix = item.audioMix
    defer { loader.cancelAll() }
    // Only the reader's queue touches the track from here on.
    nonisolated(unsafe) let track = loadedTrack
    return try await Self.offThePool { try Self.firstFrameLevels(asset: asset, track: track, mix: mix) }
  }

  /// `copyNextSampleBuffer()` blocks until AVFoundation renders the frame. Run on a task, it holds
  /// one of the cooperative pool's threads, of which a CI runner has as few as it has cores, so it
  /// runs on its own queue instead.
  private static func offThePool<T: Sendable>(_ work: @escaping @Sendable () throws -> T) async throws -> T {
    try await withCheckedThrowingContinuation { continuation in
      DispatchQueue(label: "ChannelModeTapAudioMixTests.reader").async {
        continuation.resume(with: Result { try work() })
      }
    }
  }

  private struct RenderFailed: Error, CustomStringConvertible {
    let description: String
  }

  private static func firstFrameLevels(asset: AVURLAsset, track: AVAssetTrack, mix: AVAudioMix?) throws -> [Float] {
    let reader = try AVAssetReader(asset: asset)
    let output = AVAssetReaderAudioMixOutput(audioTracks: [track], audioSettings: readerSettings)
    output.audioMix = mix
    reader.add(output)
    defer { reader.cancelReading() }
    guard reader.startReading() else {
      throw RenderFailed(description: "the reader did not start: \(String(describing: reader.error))")
    }
    guard let sample = output.copyNextSampleBuffer() else {
      throw RenderFailed(description: "no sample rendered: \(String(describing: reader.error))")
    }

    var blockBuffer: CMBlockBuffer?
    var sizeNeeded = 0
    CMSampleBufferGetAudioBufferListWithRetainedBlockBuffer(
      sample, bufferListSizeNeededOut: &sizeNeeded, bufferListOut: nil, bufferListSize: 0,
      blockBufferAllocator: nil, blockBufferMemoryAllocator: nil, flags: 0, blockBufferOut: nil,
    )
    let list = UnsafeMutableRawPointer.allocate(byteCount: sizeNeeded, alignment: 16)
      .assumingMemoryBound(to: AudioBufferList.self)
    defer { list.deallocate() }
    let status = CMSampleBufferGetAudioBufferListWithRetainedBlockBuffer(
      sample, bufferListSizeNeededOut: nil, bufferListOut: list, bufferListSize: sizeNeeded,
      blockBufferAllocator: nil, blockBufferMemoryAllocator: nil,
      flags: kCMSampleBufferFlag_AudioBufferList_Assure16ByteAlignment, blockBufferOut: &blockBuffer,
    )
    guard status == noErr else { throw RenderFailed(description: "no audio buffer list: \(status)") }
    return UnsafeMutableAudioBufferListPointer(list).map { buffer in
      buffer.mData!.assumingMemoryBound(to: Float.self)[0]
    }
  }

  private static let quadLayout = AVAudioChannelLayout(layoutTag: kAudioChannelLayoutTag_Quadraphonic)!

  private static var readerSettings: [String: Any] {
    [
      AVFormatIDKey: kAudioFormatLinearPCM,
      AVSampleRateKey: 44100,
      AVNumberOfChannelsKey: 4,
      AVLinearPCMBitDepthKey: 32,
      AVLinearPCMIsFloatKey: true,
      AVLinearPCMIsNonInterleaved: true,
      AVLinearPCMIsBigEndianKey: false,
      AVChannelLayoutKey: Data(
        bytes: quadLayout.layout, count: MemoryLayout<AudioChannelLayout>.size,
      ),
    ]
  }

  /// A one-second quad CAF file whose channels hold `levels`, and its audio track. The asset is
  /// returned too: a track holds its asset weakly.
  private func quadTrack() async throws -> (AVURLAsset, AVAssetTrack) {
    let format = AVAudioFormat(standardFormatWithSampleRate: 44100, channelLayout: Self.quadLayout)
    let url = FileManager.default.temporaryDirectory
      .appendingPathComponent("channel-mode-quad-\(UUID().uuidString).caf")
    let frames: AVAudioFrameCount = 44100
    let buffer = try #require(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames))
    buffer.frameLength = frames
    let channels = try #require(buffer.floatChannelData)
    for (channel, level) in levels.enumerated() {
      channels[channel].update(repeating: level, count: Int(frames))
    }
    do {
      let file = try AVAudioFile(
        forWriting: url, settings: format.settings, commonFormat: .pcmFormatFloat32, interleaved: false,
      )
      try file.write(from: buffer)
    }
    let asset = AVURLAsset(url: url)
    return try (asset, #require(try await asset.loadTracks(withMediaType: .audio).first))
  }
}
