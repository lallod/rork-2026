import SwiftUI

struct KDPrimaryButton: View {
    @Environment(\.kdTheme) private var theme
    @Environment(KDLocalization.self) private var l10n
    let titleKey: String
    var isLoading = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if isLoading {
                    ProgressView().controlSize(.small)
                        .tint(theme.primaryButtonText)
                }
                Text(l10n.t(titleKey))
                    .font(l10n.font(16, .bold))
            }
            .foregroundStyle(theme.primaryButtonText)
            .frame(maxWidth: .infinity, minHeight: 50)
            .background(theme.primary)
            .clipShape(RoundedRectangle(cornerRadius: 14))
        }
        .buttonStyle(.plain)
        .opacity(isLoading ? 0.7 : 1)
        .accessibilityAddTraits(.isButton)
    }
}

struct KDField: View {
    @Environment(\.kdTheme) private var theme
    @Environment(KDLocalization.self) private var l10n
    let placeholderKey: String
    @Binding var text: String
    var isSecure = false
    var keyboard: UIKeyboardType = .default

    var body: some View {
        Group {
            if isSecure {
                SecureField(l10n.t(placeholderKey), text: $text)
            } else {
                TextField(l10n.t(placeholderKey), text: $text)
                    .keyboardType(keyboard)
            }
        }
        .font(l10n.font(15))
        .foregroundStyle(theme.foreground)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .padding(.horizontal, 14)
        .frame(minHeight: 48)
        .background(theme.card)
        .overlay(
            RoundedRectangle(cornerRadius: 12)
                .stroke(theme.border, lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: 12))
    }
}

struct EmptyStateView: View {
    @Environment(\.kdTheme) private var theme
    @Environment(KDLocalization.self) private var l10n
    let icon: String
    let titleKey: String
    let bodyKey: String

    var body: some View {
        VStack(spacing: 14) {
            ZStack {
                Circle().fill(theme.glassMedium).frame(width: 76, height: 76)
                Image(systemName: icon)
                    .font(.system(size: 30, weight: .semibold))
                    .foregroundStyle(theme.primary)
            }
            Text(l10n.t(titleKey))
                .font(l10n.font(22, .bold))
                .foregroundStyle(theme.foreground)
            Text(l10n.t(bodyKey))
                .font(l10n.font(14))
                .foregroundStyle(theme.mutedForeground)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 40)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(theme.background)
        .environment(\.layoutDirection, l10n.direction)
    }
}

/// The Kurdish flag emblem drawn with shapes (red / white / green bands and the golden sun).
struct KurdishFlagEmblem: View {
    var size: CGFloat = 56

    var body: some View {
        VStack(spacing: 0) {
            Color(css: "#D6473F")
            ZStack {
                Color.white
                SunShape()
                    .fill(Color(css: "#F2C84B"))
                    .frame(width: size * 0.42, height: size * 0.42)
            }
            Color(css: "#2F7D57")
        }
        .frame(width: size, height: size * 2 / 3)
        .clipShape(RoundedRectangle(cornerRadius: size * 0.12))
        .overlay(
            RoundedRectangle(cornerRadius: size * 0.12)
                .stroke(Color(css: "rgba(23,34,27,0.14)"), lineWidth: 1)
        )
        .accessibilityLabel("Kurdish flag")
    }

    private struct SunShape: Shape {
        func path(in rect: CGRect) -> Path {
            var path = Path()
            let center = CGPoint(x: rect.midX, y: rect.midY)
            let outer = min(rect.width, rect.height) / 2
            let inner = outer * 0.45
            let count = 21
            for i in 0..<(count * 2) {
                let angle = Double(i) * .pi / Double(count) - .pi / 2
                let radius = i.isMultiple(of: 2) ? outer : inner
                let point = CGPoint(x: center.x + cos(angle) * radius, y: center.y + sin(angle) * radius)
                if i == 0 { path.move(to: point) } else { path.addLine(to: point) }
            }
            path.closeSubpath()
            return path
        }
    }
}

struct KDCard<Content: View>: View {
    @Environment(\.kdTheme) private var theme
    @ViewBuilder let content: () -> Content

    var body: some View {
        content()
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(theme.card)
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(theme.cardBorder, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 16))
            .shadow(color: theme.shadowColor.opacity(0.5), radius: 8, y: 2)
    }
}
