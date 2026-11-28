import AVFoundation
import MediaToolbox
import os

/// The Channel Mode the engine's taps play. The engine writes it on the main actor; each tap reads
/// it on the audio thread, so a change reaches the current item at its next render (ADR 0016).
final class ChannelModeSwitch: @unchecked Sendable {
  private let lock = OSAllocatedUnfairLock(initialState: ChannelModeTap.Code.stereo)

  var mode: ChannelMode {
    get {
      switch lock.withLock({ $0 }) {
      case ChannelModeTap.Code.left: .left
      case ChannelModeTap.Code.right: .right
      default: .stereo
      }
    }
    set {
      let code = switch newValue {
      case .stereo: ChannelModeTap.Code.stereo
      case .left: ChannelModeTap.Code.left
      case .right: ChannelModeTap.Code.right
      }
      lock.withLock { $0 = code }
    }
  }

  /// For the audio thread: never blocks. Nil while the main actor holds the lock.
  fileprivate func readIfAvailable() -> Int32? {
    lock.withLockIfAvailable { $0 }
  }
}

/// An `MTAudioProcessingTap` that plays the mode its `ChannelModeSwitch` holds. It decides nothing:
/// it carries out the mode on the first two channels of Float32 non-interleaved audio, and passes
/// any other format through unchanged.
enum ChannelModeTap {
  enum Code {
    static let stereo: Int32 = 0
    static let left: Int32 = 1
    static let right: Int32 = 2
  }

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
  /// `lastMode` and `canProcess`, and AVFoundation calls them one at a time.
  private final class Context {
    let modeSwitch: ChannelModeSwitch
    /// The mode last read, played while the main actor holds the switch's lock.
    var lastMode = Code.stereo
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
        if let mode = context.modeSwitch.readIfAvailable() { context.lastMode = mode }
        ChannelModeTap.apply(
          context.lastMode,
          to: UnsafeMutableAudioBufferListPointer(bufferListInOut),
          frames: Int(numberFramesOut.pointee),
        )
      },
    )
    var tap: MTAudioProcessingTap?
    guard MTAudioProcessingTapCreate(
      kCFAllocatorDefault, &callbacks, kMTAudioProcessingTapCreationFlag_PostEffects, &tap,
    ) == noErr else { return nil }
    return tap
  }

  /// Plays `mode` in place on Float32 non-interleaved buffers, one channel each: `left` copies the
  /// first channel over the second, `right` the second over the first, and both silence any further
  /// channel, so only the first two are heard. `stereo` and a single buffer are left unchanged.
  /// Real-time safe: no allocation, no lock.
  static func apply(_ mode: Int32, to buffers: UnsafeMutableAudioBufferListPointer, frames: Int) {
    guard mode != Code.stereo, buffers.count >= 2,
          let left = buffers[0].mData?.assumingMemoryBound(to: Float.self),
          let right = buffers[1].mData?.assumingMemoryBound(to: Float.self)
    else { return }
    let floatSize = MemoryLayout<Float>.size
    let count = min(frames, Int(buffers[0].mDataByteSize) / floatSize, Int(buffers[1].mDataByteSize) / floatSize)
    if mode == Code.left {
      right.update(from: left, count: count)
    } else {
      left.update(from: right, count: count)
    }
    for index in 2 ..< buffers.count {
      guard let data = buffers[index].mData else { continue }
      memset(data, 0, Int(buffers[index].mDataByteSize))
    }
  }
}
