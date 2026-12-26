import SwiftUI

enum MainTab: String, CaseIterable, Identifiable {
    case feed, dating, chat, alerts, profile
    var id: String { rawValue }

    var icon: String {
        switch self {
        case .feed: return "house.fill"
        case .dating: return "heart.fill"
        case .chat: return "message.fill"
        case .alerts: return "bell.fill"
        case .profile: return "person.fill"
        }
    }

    var labelKey: String {
        switch self {
        case .feed: return "Feed"
        case .dating: return "Dating"
        case .chat: return "Chat"
        case .alerts: return "Alerts"
        case .profile: return "Profile"
        }
    }
}

struct MainTabView: View {
    @Environment(KDThemeManager.self) private var themeManager
    @Environment(\.colorScheme) private var systemScheme
    @State private var tab: MainTab = .feed

    var body: some View {
        VStack(spacing: 0) {
            content
            KDTabBar(active: tab) { tab = $0 }
        }
        .background(theme.background.ignoresSafeArea())
        .environment(\.layoutDirection, .leftToRight)
    }

    private var theme: KDTheme { themeManager.resolved(scheme: systemScheme) }

    @ViewBuilder
    private var content: some View {
        switch tab {
        case .feed: FeedTabView()
        case .dating: DatingTabView()
        case .chat: ChatTabView()
        case .alerts: AlertsTabView()
        case .profile: ProfileTabView()
        }
    }
}

/// The floating bottom nav, ported from AppBottomNav.tsx.
struct KDTabBar: View {
    @Environment(KDThemeManager.self) private var themeManager
    @Environment(KDLocalization.self) private var l10n
    @Environment(\.colorScheme) private var systemScheme
    let active: MainTab
    let onSelect: (MainTab) -> Void

    var body: some View {
        let theme = themeManager.resolved(scheme: systemScheme)
        HStack(spacing: 0) {
            ForEach(MainTab.allCases) { item in
                Button {
                    onSelect(item)
                } label: {
                    VStack(spacing: 3) {
                        ZStack {
                            Circle()
                                .fill(active == item ? theme.glassMedium : .clear)
                                .frame(width: 34, height: 34)
                            Image(systemName: item.icon)
                                .font(.system(size: 17, weight: .semibold))
                                .foregroundStyle(active == item ? theme.primary : theme.tabInactive)
                        }
                        Text(l10n.t(item.labelKey)).font(l10n.font(10, active == item ? .bold : .medium))
                            .foregroundStyle(active == item ? theme.primary : theme.tabInactive)
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(item.labelKey)
                .accessibilityAddTraits(active == item ? [.isSelected] : [])
            }
        }
        .padding(.vertical, 6)
        .background(.ultraThinMaterial)
        .overlay(alignment: .top) { Rectangle().fill(theme.glassBorder).frame(height: 1) }
    }
}
