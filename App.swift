import SwiftUI
import UIKit
import WebKit

@main
struct DartApp: App {
    var body: some Scene {
        WindowGroup {
            ZStack {
                Color(red: 23 / 255, green: 24 / 255, blue: 27 / 255).ignoresSafeArea()
                WebScreen().ignoresSafeArea(.keyboard)
            }
            .preferredColorScheme(.dark)
            .onAppear { UIApplication.shared.isIdleTimerDisabled = true }
        }
    }
}

struct WebScreen: UIViewRepresentable {
    func makeCoordinator() -> Bridge { Bridge() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.setURLSchemeHandler(BundleFiles(), forURLScheme: "dart")
        config.userContentController.add(context.coordinator, name: "dart")
        let view = WKWebView(frame: .zero, configuration: config)
        view.uiDelegate = context.coordinator
        view.navigationDelegate = context.coordinator
        view.isOpaque = false
        view.backgroundColor = .clear
        view.scrollView.bounces = false
        view.scrollView.contentInsetAdjustmentBehavior = .never
        context.coordinator.attach(view)
        return view
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

/// Liefert die Dateien der Oberfläche aus dem App-Paket. Kein Internet nötig.
final class BundleFiles: NSObject, WKURLSchemeHandler {
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let name = url.path == "/" || url.path.isEmpty ? "index.html" : url.lastPathComponent
        let file = Bundle.main.bundleURL.appendingPathComponent("Web").appendingPathComponent(name)
        guard let data = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "woff2": "font/woff2"]
        let headers = [
            "Content-Type": types[file.pathExtension] ?? "text/plain; charset=utf-8",
            "Content-Length": String(data.count),
        ]
        guard let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) else { return }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

/// Verbindet die Oberfläche mit Bluetooth und Kamera.
final class Bridge: NSObject, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    private weak var view: WKWebView?
    private let link = BluetoothLink()

    func attach(_ view: WKWebView) {
        self.view = view
        link.onStatus = { [weak self] status in self?.call("status", status) }
        link.onMessage = { [weak self] text in self?.call("recv", text) }
        load()
    }

    private func load() {
        if let url = URL(string: "dart://localhost/index.html") {
            view?.load(URLRequest(url: url))
        }
    }

    private func call(_ kind: String, _ text: String) {
        guard let data = try? JSONEncoder().encode([kind, text]),
              let json = String(data: data, encoding: .utf8) else { return }
        view?.evaluateJavaScript("window.__native&&window.__native(...\(json));0", completionHandler: nil)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else { return }
        let value = body["value"] as? String ?? ""
        switch cmd {
        case "role": link.start(role: value)
        case "send": link.send(value)
        default: break
        }
    }

    // Die Abfrage von iOS bleibt; nur die zweite, doppelte Abfrage der Webansicht entfällt.
    @objc(webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler:)
    func webView(_ webView: WKWebView,
                 requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType,
                 decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void) {
        decisionHandler(type == .camera ? .grant : .deny)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { load() }
}
