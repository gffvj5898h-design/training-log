import SwiftUI
import WebKit
import UIKit

@main
struct TrainingLogApp: App {
    var body: some Scene {
        WindowGroup {
            TrainingWebView()
        }
    }
}

struct TrainingWebView: UIViewRepresentable {
    func makeCoordinator() -> HealthBridge { HealthBridge() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.userContentController.add(context.coordinator, name: "trainingHealth")
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        context.coordinator.webView = view
        if let page = Bundle.main.url(forResource: "index", withExtension: "html") {
            view.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
        }
        return view
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    static func dismantleUIView(_ uiView: WKWebView, coordinator: HealthBridge) {
        uiView.uiDelegate = nil
        uiView.configuration.userContentController.removeScriptMessageHandler(forName: "trainingHealth")
        coordinator.stop()
    }
}
