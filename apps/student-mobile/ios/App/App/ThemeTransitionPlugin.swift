import Capacitor
import UIKit
import WebKit

class FlameLinkViewController: CAPBridgeViewController {
    private var navigationObservations: [NSKeyValueObservation] = []
    private var navigationGestures: [UIGestureRecognizer] = []
    private let chrome = MobileChromePlugin()

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(ThemeTransitionPlugin())
        guard let webView else { return }
        let container = UIView(frame: webView.frame)
        container.backgroundColor = .systemBackground
        view = container
        webView.frame = container.bounds
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        container.addSubview(webView)
        chrome.install(in: container)
        bridge?.registerPluginInstance(chrome)
        // The WebKit setting also controls history snapshot recording. Leave it
        // enabled, and gate only the recognizers it installs using public UIKit APIs.
        let existing = Set(allGestureRecognizers(in: webView).map(ObjectIdentifier.init))
        webView.allowsBackForwardNavigationGestures = true
        navigationGestures = allGestureRecognizers(in: webView).filter { !existing.contains(ObjectIdentifier($0)) }
        navigationObservations = [
            webView.observe(\.url, options: [.initial, .new]) { [weak self] view, _ in
                self?.updateNavigationGestures(view)
            },
            webView.observe(\.canGoBack, options: [.new]) { [weak self] view, _ in
                self?.updateNavigationGestures(view)
            }
        ]
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        chrome.layout(in: view)
    }

    private func allGestureRecognizers(in view: UIView) -> [UIGestureRecognizer] {
        (view.gestureRecognizers ?? []) + view.subviews.flatMap { allGestureRecognizers(in: $0) }
    }

    private func updateNavigationGestures(_ view: WKWebView) {
        let route = URLComponents(string: view.url?.fragment ?? "")
        let isCourse = route?.path == "/my-attendance" &&
            route?.queryItems?.contains(where: { $0.name == "course" && !($0.value ?? "").isEmpty }) == true
        // Tab roots are not a navigation stack, even if WebKit retains older entries.
        let returnsToList = view.backForwardList.backItem?.url.fragment == "/my-attendance"
        for gesture in navigationGestures {
            gesture.isEnabled = isCourse && view.canGoBack && returnsToList
        }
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
                    host.insertSubview(snapshot, aboveSubview: webView)
                    overlay = snapshot
                }
                updateTheme()
            }
        }
    }
}

@objc(MobileChromePlugin)
public class MobileChromePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MobileChromePlugin"
    public let jsName = "MobileChrome"
    public let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "setState", returnType: CAPPluginReturnPromise)]
    private let header = UIVisualEffectView(effect: UIBlurEffect(style: .systemMaterial))
    private let tabs = UIVisualEffectView(effect: UIBlurEffect(style: .systemMaterial))
    private let title = UIButton(type: .custom)
    private var buttons: [UIButton] = []
    private let paths = ["/dashboard", "/my-attendance", "/settings"]
    private var top: CGFloat = 0
    private var bottom: CGFloat = 0
    private var lastDark: Bool?

    func install(in container: UIView) {
        for bar in [header, tabs] {
            bar.isHidden = true
            container.addSubview(bar)
        }
        title.setTitle(" FlameLink", for: .normal)
        if let image = UIImage(named: "FlameLogo") {
            let renderer = UIGraphicsImageRenderer(size: CGSize(width: 24, height: 24))
            title.setImage(renderer.image { _ in image.draw(in: CGRect(x: 0, y: 0, width: 24, height: 24)) }.withRenderingMode(.alwaysOriginal), for: .normal)
        }
        title.titleLabel?.font = .systemFont(ofSize: 20, weight: .semibold)
        title.setTitleColor(.label, for: .normal)
        title.accessibilityLabel = "FlameLink home"
        title.addTarget(self, action: #selector(homePressed), for: .touchUpInside)
        header.contentView.addSubview(title)
        let names = ["Home", "My Attendance", "Settings"]
        let icons = ["house", "calendar", "gearshape"]
        for index in paths.indices {
            let button = UIButton(type: .custom)
            button.tag = index
            button.accessibilityLabel = names[index]
            button.addTarget(self, action: #selector(tabPressed(_:)), for: .touchUpInside)
            let image = UIImageView(image: UIImage(systemName: icons[index]))
            image.contentMode = .scaleAspectFit
            image.tag = 10
            let label = UILabel()
            label.text = names[index]
            label.font = .systemFont(ofSize: 11, weight: .medium)
            label.textAlignment = .center
            label.tag = 11
            for child in [image, label] { child.isUserInteractionEnabled = false; button.addSubview(child) }
            buttons.append(button)
            tabs.contentView.addSubview(button)
        }
    }

    func layout(in container: UIView) {
        let newTop = container.safeAreaInsets.top + 52
        // Keep a gesture buffer without leaving the entire safe inset as an
        // empty strip below the tab labels when the home indicator fades.
        let gestureBuffer = container.safeAreaInsets.bottom > 0
            ? max(12, container.safeAreaInsets.bottom - 12)
            : 6
        let newBottom = gestureBuffer + 58
        header.frame = CGRect(x: 0, y: 0, width: container.bounds.width, height: newTop)
        tabs.frame = CGRect(x: 0, y: container.bounds.height - newBottom, width: container.bounds.width, height: newBottom)
        title.frame = CGRect(x: 0, y: container.safeAreaInsets.top, width: container.bounds.width, height: 52)
        let width = container.bounds.width / 3
        for (index, button) in buttons.enumerated() {
            button.frame = CGRect(x: CGFloat(index) * width, y: 6, width: width, height: 52)
            button.viewWithTag(10)?.frame = CGRect(x: (width - 24) / 2, y: 3, width: 24, height: 24)
            button.viewWithTag(11)?.frame = CGRect(x: 0, y: 30, width: width, height: 17)
        }
        if top != newTop || bottom != newBottom {
            top = newTop; bottom = newBottom
            notifyListeners("insets", data: ["top": top, "bottom": bottom])
        }
    }

    @objc func setState(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { call.reject("Navigation unavailable"); return }
            let visible = call.getBool("visible") ?? false
            self.header.isHidden = !visible
            self.tabs.isHidden = !visible
            let blocked = call.getBool("blocked") ?? false
            for bar in [self.header, self.tabs] {
                bar.isUserInteractionEnabled = !blocked
                bar.accessibilityElementsHidden = blocked
                bar.alpha = blocked ? 0.5 : 1
            }
            let dark = call.getBool("dark") ?? false
            if self.lastDark != dark {
                let animate = self.lastDark != nil && !UIAccessibility.isReduceMotionEnabled
                for bar in [self.header, self.tabs] {
                    UIView.transition(with: bar, duration: animate ? 0.3 : 0, options: [.transitionCrossDissolve, .allowUserInteraction]) {
                        bar.overrideUserInterfaceStyle = dark ? .dark : .light
                    }
                }
                self.lastDark = dark
            }
            let route = call.getString("route")?.components(separatedBy: "?").first
            for (index, button) in self.buttons.enumerated() {
                let selected = self.paths[index] == route
                button.accessibilityTraits = selected ? [.button, .selected] : [.button]
                let color: UIColor = selected ? .systemBlue : .secondaryLabel
                button.viewWithTag(10)?.tintColor = color
                (button.viewWithTag(11) as? UILabel)?.textColor = color
            }
            call.resolve(["top": self.top, "bottom": self.bottom])
        }
    }

    @objc private func tabPressed(_ sender: UIButton) {
        notifyListeners("navigate", data: ["path": paths[sender.tag]])
    }
    @objc private func homePressed() {
        notifyListeners("navigate", data: ["path": "/dashboard"])
    }
}
