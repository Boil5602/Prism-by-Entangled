//
//  ViewController.swift
//  PRISM by Entangled
//
//  Created on 12/21/26.
//

import Cocoa
import SafariServices
import StoreKit
import WebKit

let extensionBundleIdentifier = "world.entangled.prism.extension.Extension"

class ViewController: NSViewController, WKNavigationDelegate, WKScriptMessageHandler {

    @IBOutlet var webView: WKWebView!

    override func viewDidLoad() {
        super.viewDidLoad()

        self.webView.navigationDelegate = self

        self.webView.configuration.userContentController.add(self, name: "controller")

        self.webView.loadFileURL(Bundle.main.url(forResource: "Main", withExtension: "html")!, allowingReadAccessTo: Bundle.main.resourceURL!)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        askForRating()
        SFSafariExtensionManager.getStateOfSafariExtension(withIdentifier: extensionBundleIdentifier) { (state, error) in
            guard let state = state, error == nil else {
                // Insert code to inform the user that something went wrong.
                return
            }

            DispatchQueue.main.async {
                if #available(macOS 13, *) {
                    webView.evaluateJavaScript("show(\(state.isEnabled), true)")
                } else {
                    webView.evaluateJavaScript("show(\(state.isEnabled), false)")
                }
            }
        }
    }

    // Apple's own request for a rating (2026-12-27). Asked when the app is opened a week or more after its first opening, and once
    // for a version; Apple decides whether its sheet shows, three times a year at most, and never in a TestFlight build. Nothing
    // leaves the device: the two values are kept in the app's own settings.
    private func askForRating() {
        let kept = UserDefaults.standard, now = Date().timeIntervalSince1970
        let first = kept.double(forKey: "firstOpenAt")
        if first == 0 { kept.set(now, forKey: "firstOpenAt"); return }
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        if now - first < 7 * 86400 || kept.string(forKey: "ratingAskedIn") == version { return }
        Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            guard let me = self, me.view.window != nil else { return }
            kept.set(version, forKey: "ratingAskedIn")
            AppStore.requestReview(in: me)
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if (message.body as! String != "open-preferences") {
            return;
        }

        SFSafariApplication.showPreferencesForExtension(withIdentifier: extensionBundleIdentifier) { error in
            DispatchQueue.main.async {
                NSApplication.shared.terminate(nil)
            }
        }
    }

}
