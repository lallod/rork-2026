import SwiftUI

/// Bolk 1 ships the signed-in shell with honest empty states; each area's
/// real content arrives in its own batch (feed/dating/chat/alerts).
struct FeedTabView: View {
    var body: some View {
        EmptyStateView(
            icon: "house.fill",
            titleKey: "Feed",
            bodyKey: "Your community feed will appear here. Posts, likes and comments arrive with the next delivery."
        )
    }
}

struct DatingTabView: View {
    var body: some View {
        EmptyStateView(
            icon: "heart.fill",
            titleKey: "Dating",
            bodyKey: "Swipe to meet Kurdish singles nearby. Profiles and filters arrive with the swipe delivery."
        )
    }
}

struct ChatTabView: View {
    var body: some View {
        EmptyStateView(
            icon: "message.fill",
            titleKey: "Chat",
            bodyKey: "Your conversations will appear here once messaging is delivered."
        )
    }
}

struct AlertsTabView: View {
    var body: some View {
        EmptyStateView(
            icon: "bell.fill",
            titleKey: "Alerts",
            bodyKey: "Notifications about likes, matches and events will appear here."
        )
    }
}
