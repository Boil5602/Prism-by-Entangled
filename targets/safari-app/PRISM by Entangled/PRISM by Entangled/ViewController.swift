//
//  ViewController.swift
//  PRISM by Entangled
//
//  Created on 11/21/26.
//

import StoreKit
import UIKit
import WebKit

class ViewController: UIViewController, WKNavigationDelegate, WKScriptMessageHandler {

    @IBOutlet var webView: WKWebView!

    override func viewDidLoad() {
        super.viewDidLoad()

        self.webView.navigationDelegate = self
        self.webView.scrollView.isScrollEnabled = false

        self.webView.configuration.userContentController.add(self, name: "controller")

        self.webView.loadFileURL(Bundle.main.url(forResource: "Main", withExtension: "html")!, allowingReadAccessTo: Bundle.main.resourceURL!)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        askForRating()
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
            guard let scene = self?.view.window?.windowScene, scene.activationState == .foregroundActive else { return }
            kept.set(version, forKey: "ratingAskedIn")
            if #available(iOS 16.0, *) { AppStore.requestReview(in: scene) } else { SKStoreReviewController.requestReview(in: scene) }
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        // Override point for customization.
    }

}
