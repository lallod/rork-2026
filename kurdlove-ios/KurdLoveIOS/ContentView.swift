import SwiftUI

struct ContentView: View {
    @Environment(AppModel.self) private var app
    @Environment(KDLocalization.self) private var l10n
    @Environment(\.colorScheme) private var systemScheme

    var body: some View {
        let theme = app.theme.resolved(scheme: systemScheme)
        Group {
            switch app.auth.flowState {
            case .unconfigured: UnconfiguredView()
            case .restoring: LaunchView()
            case .signedOut: AuthView()
            case .signedIn: MainTabView()
            }
        }
        .environment(\.kdTheme, theme)
        .preferredColorScheme(app.theme.preferredScheme)
        .environment(\.layoutDirection, l10n.direction)
    }
}

struct LaunchView: View {
    @Environment(\.kdTheme) private var theme
    var body: some View {
        VStack(spacing: 16) {
            KurdishFlagEmblem(size: 72)
            ProgressView()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(theme.background)
    }
}

/// Same state as the Expo app when the Supabase configuration is absent.
struct UnconfiguredView: View {
    @Environment(\.kdTheme) private var theme
    @Environment(KDLocalization.self) private var l10n

    var body: some View {
        VStack(spacing: 18) {
            KurdishFlagEmblem(size: 72)
            Text("KurdLove")
                .font(l10n.font(30, .black))
                .foregroundStyle(theme.foreground)
            Text("KurdLove is not connected to its database in this build. Sign-in and the community need the Supabase configuration for this project.")
                .font(l10n.font(14))
                .foregroundStyle(theme.mutedForeground)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 36)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(theme.background)
    }
}
