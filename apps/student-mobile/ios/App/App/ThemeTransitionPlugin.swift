import Capacitor
import UIKit
import WebKit

class FlameLinkViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(ThemeTransitionPlugin())
    }
}

@objc(ThemeTransitionPlugin)
public class ThemeTransitionPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ThemeTransitionPlugin"
    public let jsName = "ThemeTransition"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "crossfade", returnType: CAPPluginReturnPromise)
    ]

    @objc func crossfade(_ call: CAPPluginCall) {
        guard let dark = call.getBool("dark") else {
            call.reject("A theme is required.")
            return
        }
        DispatchQueue.main.async { [weak self] in
            guard let webView = self?.bridge?.webView, let host = webView.superview else {
                call.reject("Theme view is unavailable.")
                return
            }

            var overlay: UIImageView?
            // Control Center makes the scene inactive, but it is still onscreen.
            func isVisible() -> Bool {
                guard let state = webView.window?.windowScene?.activationState else { return false }
                return state == .foregroundActive || state == .foregroundInactive
            }
            var completed = false
            var timeout: DispatchWorkItem?
            func finish() {
                guard !completed else { return }
                completed = true
                timeout?.cancel()
                timeout = nil
                overlay?.removeFromSuperview()
                call.resolve()
            }

            // A suspended WebView must never leave a stale snapshot on screen.
            let deadline = DispatchWorkItem { finish() }
            timeout = deadline
            DispatchQueue.main.asyncAfter(deadline: .now() + 2, execute: deadline)

            func updateTheme() {
                guard !completed else { return }
                webView.callAsyncJavaScript("""
                    document.documentElement.classList.toggle('dark', dark);
                    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
                    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                    return true;
                    """, arguments: ["dark": dark], in: nil, in: .page) { result in
                    guard !completed else { return }
                    if case .failure(let error) = result {
                        NSLog("ThemeTransition: theme update failed: %@", error.localizedDescription)
                    }
                    // A result-conversion error does not mean the DOM update failed.
                    // Still fade the snapshot rather than abruptly removing it.
                    guard let snapshot = overlay,
                          !UIAccessibility.isReduceMotionEnabled,
                          isVisible() else {
                        finish()
                        return
                    }
                    UIView.animate(withDuration: 0.3, delay: 0, options: [.curveEaseInOut, .allowUserInteraction]) {
                        snapshot.alpha = 0
                    } completion: { _ in finish() }
                }
            }

            guard !UIAccessibility.isReduceMotionEnabled,
                  isVisible() else {
                updateTheme()
                return
            }
            let configuration = WKSnapshotConfiguration()
            configuration.afterScreenUpdates = false
            webView.takeSnapshot(with: configuration) { image, error in
                guard !completed else { return }
                if let error {
                    NSLog("ThemeTransition: snapshot failed: %@", error.localizedDescription)
                }
                if let image {
                    let snapshot = UIImageView(image: image)
                    snapshot.frame = webView.convert(webView.bounds, to: host)
                    snapshot.autoresizingMask = [.flexibleWidth, .flexibleHeight]
                    snapshot.isUserInteractionEnabled = false
                    snapshot.isAccessibilityElement = false
                    host.addSubview(snapshot)
                    overlay = snapshot
                }
                updateTheme()
            }
        }
    }
}
