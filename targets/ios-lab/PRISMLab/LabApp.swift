// PRISM Lab: the PRISM remote as an app (docs/features/ios-remote.md, 2026-12-28). It shows the phone page that PRISM on the
// PC serves on the home network (docs/features/phone.md) in a web view of its own: pair by the QR code, the keyboard, Music,
// Video, and Private Listening that plays on with the app put away. The page is the PC's; the app adds nothing to it and
// sends nothing anywhere but to that PC.
import SwiftUI
import AVFoundation

@main
struct LabApp: App {
    init() {
        // Sound from the page is the PC's sound for earbuds, not an effect: it is not silenced by the ring switch. The session
        // is not made active here, so another app's music plays on until the person presses Listen.
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
    }
    var body: some Scene {
        WindowGroup { Root().preferredColorScheme(.dark) }
    }
}

// The one PC this phone is paired with: the address in the QR code, its token with it, kept on the phone.
final class Pairing: ObservableObject {
    private static let key = "remote.address"
    @Published var address: URL?

    init() {
        // -remote.address <address> on the command line pairs a simulator, which has no camera
        address = UserDefaults.standard.string(forKey: Pairing.key).flatMap(Pairing.accept)
    }

    func set(_ u: URL?) {
        address = u
        if let u { UserDefaults.standard.set(u.absoluteString, forKey: Pairing.key) } else { UserDefaults.standard.removeObject(forKey: Pairing.key) }
    }

    // Only PRISM's own phone page is taken: an http address whose path is /remote.
    static func accept(_ text: String) -> URL? {
        guard let u = URL(string: text.trimmingCharacters(in: .whitespacesAndNewlines)),
              let s = u.scheme?.lowercased(), s == "http" || s == "https",
              let h = u.host, !h.isEmpty, u.path == "/remote" || u.path.hasPrefix("/remote/") else { return nil }
        return u
    }
}

struct Root: View {
    @StateObject private var pairing = Pairing()
    var body: some View {
        if let u = pairing.address {
            RemoteScreen(address: u, pairing: pairing).id(u)
        } else {
            PairScreen(pairing: pairing)
        }
    }
}

struct PairScreen: View {
    @ObservedObject var pairing: Pairing
    @State private var scanning = false
    @State private var typed = ""
    @State private var wrong = false

    var body: some View {
        VStack(spacing: 22) {
            Spacer()
            Image(systemName: "qrcode.viewfinder").font(.system(size: 64)).foregroundStyle(.tint)
            Text("Pair with PRISM").font(.title.bold())
            Text("On the PC, open the PRISM menu and choose Pair a phone. Then scan the code on the screen.")
                .multilineTextAlignment(.center).foregroundStyle(.secondary).padding(.horizontal, 28)
            if Scanner.available {
                Button { scanning = true } label: { Text("Scan the code").frame(maxWidth: .infinity).padding(.vertical, 6) }
                    .buttonStyle(.borderedProminent).padding(.horizontal, 28)
            }
            VStack(alignment: .leading, spacing: 8) {
                Text("Or type the address under the code").font(.footnote).foregroundStyle(.secondary)
                HStack {
                    TextField("http://192.168.1.20:8471/remote?token=", text: $typed)
                        .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL).textFieldStyle(.roundedBorder)
                    Button("Pair") { take(typed) }.disabled(typed.isEmpty)
                }
                if wrong { Text("That is not a PRISM pairing address.").font(.footnote).foregroundStyle(.orange) }
            }.padding(.horizontal, 28)
            Spacer()
        }
        .sheet(isPresented: $scanning) {
            Scanner { text in if Pairing.accept(text) != nil { scanning = false; take(text) } }
                .ignoresSafeArea()
                .overlay(alignment: .bottom) { Button("Cancel") { scanning = false }.buttonStyle(.borderedProminent).padding(.bottom, 30) }
        }
    }

    private func take(_ text: String) {
        if let u = Pairing.accept(text) { wrong = false; pairing.set(u) } else { wrong = true }
    }
}
