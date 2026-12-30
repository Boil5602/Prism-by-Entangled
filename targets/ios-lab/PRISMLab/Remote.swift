// The phone page of the paired PC in a web view. The page does the work; the app gives it a place of its own on the phone:
// its own entry on the lock screen, sound that plays on with the app put away, and no browser bars.
import SwiftUI
import WebKit

// Run at the page's start. The page asks whether it is installed on the home screen and offers its install steps and a note
// about Safari when it is not; in the app both are beside the point, so the page is told it is installed. And the page's
// Forget this PC is passed on, so the app forgets the pairing too.
private let pageScript = """
(function () {
  if (window.__prismApp) return;
  window.__prismApp = true;
  try { Object.defineProperty(navigator, "standalone", { configurable: true, get: function () { return true; } }); } catch (e) {}
  try { localStorage.setItem("prism.safariNote", "dismissed"); } catch (e) {}
  // the PC's own word that this phone is not paired (its closed page says so): the app then offers the scanner
  window.addEventListener("DOMContentLoaded", function () {
    try { if (/not paired with PRISM/i.test(document.body.innerText || "")) window.webkit.messageHandlers.prism.postMessage({ unpaired: true }); } catch (e) {}
  });
  try {
    var f = window.fetch;
    window.fetch = function (input, init) {
      var p = f.apply(this, arguments);
      try {
        var url = String(input && input.url || input), m = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
        if (m === "DELETE" && /^\\/pairing(\\?|$)/.test(url.replace(location.origin, ""))) p.then(function () { window.webkit.messageHandlers.prism.postMessage({ forget: true }); }, function () {});
      } catch (e) {}
      return p;
    };
  } catch (e) {}
})();
"""

final class RemoteModel: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    let address: URL
    let web: WKWebView
    @Published var down: String?          // why the PC's page is not on screen, when it is not
    @Published var unpaired = false       // the PC says this phone is not paired with it
    var forget: () -> Void = {}

    init(address: URL) {
        self.address = address
        let cfg = WKWebViewConfiguration()
        cfg.allowsInlineMediaPlayback = true
        // The page fetches its listen stream again by itself when a connection drops; a browser holds that back until a tap.
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.userContentController.addUserScript(WKUserScript(source: pageScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: .zero, configuration: cfg)
        super.init()
        cfg.userContentController.add(Weak(self), name: "prism")
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isOpaque = false
        web.backgroundColor = .black
        web.scrollView.backgroundColor = .black
        web.scrollView.contentInsetAdjustmentBehavior = .never   // the page keeps clear of the cutout by itself (viewport-fit=cover)
        web.allowsLinkPreview = false
        web.isInspectable = true
        load()
    }

    func load() { down = nil; unpaired = false; web.load(URLRequest(url: address, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 12)) }

    private func ours(_ u: URL) -> Bool { u.host == address.host && u.port == address.port }

    // The PC's own pages stay here. Anything else (the support page, a title's page on its service, a service's app) is the
    // phone's to open, as it is for the page in a browser.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = action.request.url else { decisionHandler(.allow); return }
        let scheme = u.scheme?.lowercased() ?? ""
        if ["about", "blob", "data"].contains(scheme) || (["http", "https"].contains(scheme) && ours(u)) { decisionHandler(.allow); return }
        if action.targetFrame == nil || action.targetFrame?.isMainFrame == true { UIApplication.shared.open(u) }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = action.request.url { if ours(u) { webView.load(action.request) } else { UIApplication.shared.open(u) } }
        return nil
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { down = nil }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let e = error as NSError
        if e.code == NSURLErrorCancelled || e.code == 102 { return }
        down = e.localizedDescription
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { load() }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let d = message.body as? [String: Any] else { return }
        if d["forget"] as? Bool == true { DispatchQueue.main.async { self.forget() } }
        if d["unpaired"] as? Bool == true { DispatchQueue.main.async { self.unpaired = true } }
    }

    // The page's own questions (confirm, alert, prompt) are asked as the phone asks them.
    private func top() -> UIViewController? {
        var c = web.window?.rootViewController
        while let p = c?.presentedViewController { c = p }
        return c
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard let t = top() else { completionHandler(); return }
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        t.present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard let t = top() else { completionHandler(false); return }
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        t.present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        guard let t = top() else { completionHandler(nil); return }
        let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text) })
        t.present(a, animated: true)
    }
}

// The content controller keeps its handler alive; this keeps it from keeping the model alive too.
private final class Weak: NSObject, WKScriptMessageHandler {
    weak var to: RemoteModel?
    init(_ to: RemoteModel) { self.to = to }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) { to?.userContentController(c, didReceive: message) }
}

struct WebBox: UIViewRepresentable {
    let web: WKWebView
    func makeUIView(context: Context) -> WKWebView { web }
    func updateUIView(_ view: WKWebView, context: Context) {}
}

struct RemoteScreen: View {
    @StateObject private var model: RemoteModel
    @ObservedObject var pairing: Pairing
    @Environment(\.scenePhase) private var phase
    @State private var asking = false

    init(address: URL, pairing: Pairing) {
        _model = StateObject(wrappedValue: RemoteModel(address: address))
        self.pairing = pairing
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            WebBox(web: model.web).ignoresSafeArea()
            if let why = model.down {
                VStack(spacing: 18) {
                    Image(systemName: "wifi.exclamationmark").font(.system(size: 52)).foregroundStyle(.orange)
                    Text("PRISM on the PC did not answer").font(.title3.bold())
                    Text("The PC may be off or asleep, or this phone is not on the home network. (" + why + ")")
                        .font(.footnote).multilineTextAlignment(.center).foregroundStyle(.secondary).padding(.horizontal, 30)
                    Button { model.load() } label: { Text("Try again").frame(maxWidth: .infinity).padding(.vertical, 6) }
                        .buttonStyle(.borderedProminent).padding(.horizontal, 40)
                    Button("Pair a different PC") { asking = true }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.black)
            }
        }
        .overlay(alignment: .bottom) {
            if model.unpaired && model.down == nil {
                Button { pairing.set(nil) } label: { Text("Scan the code again").frame(maxWidth: .infinity).padding(.vertical, 6) }
                    .buttonStyle(.borderedProminent).padding(.horizontal, 40).padding(.bottom, 40)
            }
        }
        .onAppear { model.forget = { pairing.set(nil) } }
        // back at the front with the PC's page not on screen: ask again without a press
        .onChange(of: phase) { _, now in if now == .active, model.down != nil { model.load() } }
        .confirmationDialog("Forget this PC and pair again?", isPresented: $asking, titleVisibility: .visible) {
            Button("Forget this PC", role: .destructive) { pairing.set(nil) }
        }
    }
}
