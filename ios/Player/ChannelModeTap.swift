import AVFoundation
import MediaToolbox
import os

/// The Channel Mix the engine's taps play. The engine writes it on the main actor; each tap reads
/// it on the audio thread, so a change reaches the current item at its next render (ADR 0016).
final class ChannelModeSwitch: @unchecked Sendable {
  private let lock = OSAllocatedUnfairLock(initialState: 0.5)

  var mix: Double {
    get { lock.withLock { $0 } }
    set { lock.withLock { $0 = newValue } }
  }

  /// For the audio thread: never blocks. Nil while the main actor holds the lock.
  fileprivate func readIfAvailable() -> Double? {
    lock.withLockIfAvailable { $0 }
  }
}

/// An `MTAudioProcessingTap` that plays the Mix its `ChannelModeSwitch` holds. It decides nothing:
/// it carries out the Mix on the first two channels of Float32 non-interleaved audio, and passes
/// any other format through unchanged.
enum ChannelModeTap {
  /// An audio mix whose tap plays `modeSwitch` on `track`. Each item needs its own: a tap cannot be
  /// shared between items. Nil when the tap cannot be created.
  static func audioMix(for track: AVAssetTrack, modeSwitch: ChannelModeSwitch) -> AVAudioMix? {
    guard let tap = makeTap(modeSwitch) else { return nil }
    let parameters = AVMutableAudioMixInputParameters(track: track)
    parameters.audioTapProcessor = tap
    let mix = AVMutableAudioMix()
    mix.inputParameters = [parameters]
    return mix
  }

  /// One tap's state, reached through the tap's storage. Only the tap's own callbacks touch
  /// `lastMix` and `canProcess`, and AVFoundation calls them one at a time.
  private final class Context {
    let modeSwitch: ChannelModeSwitch
    /// The Mix last rendered, played while the main actor holds the switch's lock.
    var lastMix = 0.5
    var canProcess = false

    init(_ modeSwitch: ChannelModeSwitch) {
      self.modeSwitch = modeSwitch
    }
  }

  private static func makeTap(_ modeSwitch: ChannelModeSwitch) -> MTAudioProcessingTap? {
    var callbacks = MTAudioProcessingTapCallbacks(
      version: kMTAudioProcessingTapCallbacksVersion_0,
      clientInfo: UnsafeMutableRawPointer(Unmanaged.passRetained(Context(modeSwitch)).toOpaque()),
      init: { _, clientInfo, tapStorageOut in tapStorageOut.pointee = clientInfo },
      finalize: { tap in
        Unmanaged<Context>.fromOpaque(MTAudioProcessingTapGetStorage(tap)).release()
      },
      prepare: { tap, _, format in
        let context = Unmanaged<Context>.fromOpaque(MTAudioProcessingTapGetStorage(tap)).takeUnretainedValue()
        let description = format.pointee
        context.canProcess = description.mFormatID == kAudioFormatLinearPCM
          && description.mFormatFlags & kAudioFormatFlagIsFloat != 0
          && description.mFormatFlags & kAudioFormatFlagIsNonInterleaved != 0
          && description.mBitsPerChannel == 32
          && description.mChannelsPerFrame >= 2
      },
      unprepare: { tap in
        Unmanaged<Context>.fromOpaque(MTAudioProcessingTapGetStorage(tap)).takeUnretainedValue().canProcess = false
      },
      process: { tap, numberFrames, _, bufferListInOut, numberFramesOut, flagsOut in
        guard MTAudioProcessingTapGetSourceAudio(
          tap, numberFrames, bufferListInOut, flagsOut, nil, numberFramesOut,
        ) == noErr else { return }
        let context = Unmanaged<Context>.fromOpaque(MTAudioProcessingTapGetStorage(tap)).takeUnretainedValue()
        guard context.canProcess else { return }
        let mix = context.modeSwitch.readIfAvailable() ?? context.lastMix
        ChannelModeTap.apply(
          mix, from: context.lastMix,
          to: UnsafeMutableAudioBufferListPointer(bufferListInOut),
          frames: Int(numberFramesOut.pointee),
        )
        if numberFramesOut.pointee > 0 { context.lastMix = mix }
      },
    )
    var tap: MTAudioProcessingTap?
    guard MTAudioProcessingTapCreate(
      kCFAllocatorDefault, &callbacks, kMTAudioProcessingTapCreationFlag_PostEffects, &tap,
    ) == noErr else { return nil }
    return tap
  }

  /// Plays the Mix in place on Float32 non-interleaved buffers, one channel each.
  /// The centre and a single buffer pass through; other positions crossfade the first two
  /// channels into both ears and silence any further channel. A change ramps across this buffer,
  /// reaching the target on its last frame; entering or leaving the centre switches immediately.
  /// No allocation or locking.
  static func apply(
    _ mix: Double, from previousMix: Double? = nil,
    to buffers: UnsafeMutableAudioBufferListPointer, frames: Int,
  ) {
    guard mix != 0.5, buffers.count >= 2,
          let left = buffers[0].mData?.assumingMemoryBound(to: Float.self),
          let right = buffers[1].mData?.assumingMemoryBound(to: Float.self)
    else { return }
    let floatSize = MemoryLayout<Float>.size
    let count = min(frames, Int(buffers[0].mDataByteSize) / floatSize, Int(buffers[1].mDataByteSize) / floatSize)
    let start = previousMix ?? mix
    let ramp = start != 0.5 && start != mix
    for frame in 0 ..< max(0, count) {
      let position = ramp && frame + 1 < count ? start + (mix - start) * Double(frame + 1) / Double(count) : mix
      let sample: Float = if position == 0 {
        left[frame]
      } else if position == 1 {
        right[frame]
      } else {
        Float((1 - position) * Double(left[frame]) + position * Double(right[frame]))
      }
      left[frame] = sample
      right[frame] = sample
    }
    for index in 2 ..< buffers.count {
      guard let data = buffers[index].mData else { continue }
      memset(data, 0, Int(buffers[index].mDataByteSize))
    }
  }
}
