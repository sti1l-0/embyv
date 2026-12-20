import AVFoundation
import MediaPlayer
import SwiftRs
import Tauri
import UIKit

class ValueArgs: Decodable {
  let value: Float
}

class MobileMediaPlugin: Plugin {
  private var volumeView: MPVolumeView?

  private func ensureVolumeSlider() -> UISlider? {
    if volumeView == nil {
      let view = MPVolumeView(frame: CGRect(x: -2000, y: -2000, width: 1, height: 1))
      view.alpha = 0.01
      if let window = UIApplication.shared.connectedScenes
        .compactMap({ $0 as? UIWindowScene })
        .flatMap({ $0.windows })
        .first(where: { $0.isKeyWindow }) ?? UIApplication.shared.windows.first
      {
        window.addSubview(view)
      }
      volumeView = view
    }
    return volumeView?.subviews.first(where: { $0 is UISlider }) as? UISlider
  }

  @objc public func getBrightness(_ invoke: Invoke) {
    DispatchQueue.main.async {
      let current = Float(UIScreen.main.brightness)
      invoke.resolve(["value": current])
    }
  }

  @objc public func setBrightness(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(ValueArgs.self)
    let clamped = max(0.05, min(1.0, args.value))
    DispatchQueue.main.async {
      UIScreen.main.brightness = CGFloat(clamped)
      invoke.resolve(["value": clamped])
    }
  }

  @objc public func getVolume(_ invoke: Invoke) {
    DispatchQueue.main.async {
      let session = AVAudioSession.sharedInstance()
      try? session.setActive(true)
      invoke.resolve(["value": session.outputVolume])
    }
  }

  @objc public func setVolume(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(ValueArgs.self)
    let clamped = max(0.0, min(1.0, args.value))
    DispatchQueue.main.async {
      if let slider = self.ensureVolumeSlider() {
        slider.setValue(clamped, animated: false)
        slider.sendActions(for: .touchUpInside)
      }
      invoke.resolve(["value": clamped])
    }
  }
}

@_cdecl("init_plugin_mobile_media")
func initPlugin() -> Plugin {
  return MobileMediaPlugin()
}
