@testable import AudioBrowserTestable
import AVFoundation
import Testing

/// What the tap does to Float32 non-interleaved audio, one buffer per channel, at each Mix.
@Suite("ChannelModeTap - apply")
struct ChannelModeTapTests {
  /// Applies the Mix to each channel and returns its samples.
  private func apply(_ mix: Double, to channels: [[Float]], from previousMix: Double? = nil) -> [[Float]] {
    let list = AudioBufferList.allocate(maximumBuffers: channels.count)
    defer {
      for buffer in list {
        buffer.mData?.deallocate()
      }
      free(list.unsafeMutablePointer)
    }
    for (index, samples) in channels.enumerated() {
      let data = UnsafeMutablePointer<Float>.allocate(capacity: samples.count)
      data.initialize(from: samples, count: samples.count)
      list[index] = AudioBuffer(
        mNumberChannels: 1, mDataByteSize: UInt32(samples.count * MemoryLayout<Float>.size), mData: data,
      )
    }
    ChannelModeTap.apply(mix, from: previousMix, to: list, frames: channels[0].count)
    return list.map { buffer in
      let data = buffer.mData!.assumingMemoryBound(to: Float.self)
      return Array(UnsafeBufferPointer(start: data, count: Int(buffer.mDataByteSize) / MemoryLayout<Float>.size))
    }
  }

  private let stereo: [[Float]] = [[0.1, 0.3], [-0.2, -0.4]]

  @Test
  func aFractionalMixCrossfadesBothSidesIntoBothEars() {
    #expect(apply(0.25, to: [[1, -1], [-1, 1]]) == [[0.5, -0.5], [0.5, -0.5]])
  }

  @Test
  func aChangeRampsAcrossOneBufferAndReachesItsNewMix() {
    let source: [[Float]] = [[1, 1, 1, 1], [-1, -1, -1, -1]]
    #expect(apply(0.75, to: source, from: 0.25) == [[0.25, 0, -0.25, -0.5], [0.25, 0, -0.25, -0.5]])
    #expect(apply(0.75, to: source, from: 0.75) == [[-0.5, -0.5, -0.5, -0.5], [-0.5, -0.5, -0.5, -0.5]])
  }

  @Test
  func enteringOrLeavingTheCentreSwitchesAtOnce() {
    #expect(apply(0.5, to: stereo, from: 0) == stereo)
    #expect(apply(0, to: stereo, from: 0.5) == [[0.1, 0.3], [0.1, 0.3]])
  }

  @Test
  func correlatedFullScaleAudioDoesNotGainOrClip() {
    #expect(apply(0.3, to: [[1, -1], [1, -1]]) == [[1, -1], [1, -1]])
  }

  @Test
  func aSingleFrameReachesTheNewMix() {
    #expect(apply(0.75, to: [[1], [-1]], from: 0.25) == [[-0.5], [-0.5]])
  }

  @Test
  func stereoPlaysTheSourceUnchanged() {
    #expect(apply(0.5, to: stereo) == stereo)
  }

  @Test
  func leftAndRightPlayTheChosenChannelInBoth() {
    #expect(apply(0, to: stereo) == [[0.1, 0.3], [0.1, 0.3]])
    #expect(apply(1, to: stereo) == [[-0.2, -0.4], [-0.2, -0.4]])
  }

  @Test
  func aSourceWithMoreThanTwoChannelsPlaysOnlyTheChosenOneOfItsFirstTwo() {
    let quad: [[Float]] = [[1, 5], [2, 6], [3, 7], [4, 8]]

    #expect(apply(1, to: quad) == [[2, 6], [2, 6], [0, 0], [0, 0]])
    #expect(apply(0.25, to: quad) == [[1.25, 5.25], [1.25, 5.25], [0, 0], [0, 0]])
    #expect(apply(0.5, to: quad) == quad)
  }

  @Test
  func aMonoSourcePlaysUnchanged() {
    for mix in [0.0, 0.3, 0.5, 0.75, 1.0] {
      #expect(apply(mix, to: [[0.5, 0.25]]) == [[0.5, 0.25]])
    }
  }
}
