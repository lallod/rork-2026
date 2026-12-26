import SwiftUI

/// Bolk 1 profile tab: real account, appearance and language controls.
/// Saved items, events and the service profile arrive with later batches.
struct ProfileTabView: View {
    @Environment(AuthModel.self) private var auth
    @Environment(KDThemeManager.self) private var themeManager
    @Environment(KDLocalization.self) private var l10n
    @Environment(\.kdTheme) private var theme

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                accountCard
                appearanceCard
                languageCard
                signOutButton
            }
            .padding(16)
            .padding(.bottom, 24)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(theme.background)
    }

    private var accountCard: some View {
        KDCard {
            VStack(spacing: 10) {
                KurdishFlagEmblem(size: 48)
                Text(auth.accountEmail ?? l10n.t("Signed in"))
                    .font(l10n.font(16, .bold))
                    .foregroundStyle(theme.foreground)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text(l10n.t("Gold membership arrives with the membership delivery."))
                    .font(l10n.font(12))
                    .foregroundStyle(theme.mutedForeground)
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity)
        }
    }

    private var appearanceCard: some View {
        KDCard {
            VStack(alignment: .leading, spacing: 12) {
                Text(l10n.t("Appearance"))
                    .font(l10n.font(15, .bold))
                    .foregroundStyle(theme.foreground)
                Picker(l10n.t("Appearance"), selection: Binding(
                    get: { themeManager.appearance },
                    set: { themeManager.set($0) }
                )) {
                    ForEach(KDThemeManager.Appearance.allCases) { appearance in
                        Text(l10n.t(appearance.labelKey)).tag(appearance)
                    }
                }
                .pickerStyle(.segmented)
            }
        }
    }

    private var languageCard: some View {
        KDCard {
            VStack(alignment: .leading, spacing: 12) {
                Text(l10n.t("Language"))
                    .font(l10n.font(15, .bold))
                    .foregroundStyle(theme.foreground)
                Picker(l10n.t("Language"), selection: Binding(
                    get: { l10n.language },
                    set: { l10n.set($0) }
                )) {
                    ForEach(KDLanguage.allCases) { language in
                        Text(language.displayName).tag(language)
                    }
                }
                .pickerStyle(.segmented)
            }
        }
    }

    private var signOutButton: some View {
        Button {
            Task { await auth.attempt { try await auth.signOut() } }
        } label: {
            Text(l10n.t("Sign out"))
                .font(l10n.font(15, .bold))
                .foregroundStyle(theme.destructive)
                .frame(maxWidth: .infinity, minHeight: 48)
                .background(theme.card)
                .overlay(RoundedRectangle(cornerRadius: 14).stroke(theme.border, lineWidth: 1))
                .clipShape(RoundedRectangle(cornerRadius: 14))
        }
        .buttonStyle(.plain)
    }
}
