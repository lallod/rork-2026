import SwiftUI

@main
struct KurdLoveIOSApp: App {
    @State private var app = AppModel()

    init() {
        KDLocalization.registerFonts()
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environment(app)
                .environment(app.theme)
                .environment(app.localization)
                .environment(app.auth)
        }
    }
}
