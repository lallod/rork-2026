import SwiftUI
import Observation

// Ported 1:1 from the Expo app's `constants/colors.ts`.
struct KDTheme: Equatable {
    let background: Color
    let foreground: Color
    let card: Color
    let secondary: Color
    let primary: Color
    let accent: Color
    let mutedForeground: Color
    let border: Color
    let destructive: Color
    let success: Color
    let warning: Color
    let info: Color
    let ring: Color
    let glass: Color
    let glassBorder: Color
    let cardAlt: Color
    let cardBorder: Color
    let overlay: Color
    let textSecondary: Color
    let tabInactive: Color
    let onlineGreen: Color
    let superlike: Color
    let nope: Color
    let like: Color
    let gold: Color
    let premiumPurple: Color
    let glassLight: Color
    let glassMedium: Color
    let shadowColor: Color
    let isDark: Bool
    let primaryButtonText: Color

    static let kurdlove = KDTheme(
        background: Color(css: "#F5F7F4"),
        foreground: Color(css: "#202720"),
        card: Color(css: "#FFFFFF"),
        secondary: Color(css: "#F0F4F0"),
        primary: Color(css: "#205C40"),
        accent: Color(css: "#A93132"),
        mutedForeground: Color(css: "#5F6962"),
        border: Color(css: "#DCE3DD"),
        destructive: Color(css: "#B42318"),
        success: Color(css: "#217354"),
        warning: Color(css: "#9A6700"),
        info: Color(css: "#2F7E9E"),
        ring: Color(css: "#205C40"),
        glass: Color(css: "rgba(245,247,244,0.94)"),
        glassBorder: Color(css: "rgba(32,92,64,0.12)"),
        cardAlt: Color(css: "rgba(255,255,255,0.96)"),
        cardBorder: Color(css: "rgba(32,92,64,0.12)"),
        overlay: Color(css: "rgba(16,23,19,0.88)"),
        textSecondary: Color(css: "#455048"),
        tabInactive: Color(css: "#68736B"),
        onlineGreen: Color(css: "#2F9D75"),
        superlike: Color(css: "#9A6700"),
        nope: Color(css: "#68736B"),
        like: Color(css: "#A93132"),
        gold: Color(css: "#B77900"),
        premiumPurple: Color(css: "#B77900"),
        glassLight: Color(css: "rgba(32,92,64,0.05)"),
        glassMedium: Color(css: "rgba(32,92,64,0.09)"),
        shadowColor: Color(css: "rgba(23,34,27,0.14)"),
        isDark: false,
        primaryButtonText: Color(css: "#FFFFFF")
    )

    static let midnight = KDTheme(
        background: Color(css: "#101713"),
        foreground: Color(css: "#F5F7F2"),
        card: Color(css: "#18211B"),
        secondary: Color(css: "#202C24"),
        primary: Color(css: "#66B486"),
        accent: Color(css: "#F06A62"),
        mutedForeground: Color(css: "#B4BDB6"),
        border: Color(css: "#34453A"),
        destructive: Color(css: "#FF7A70"),
        success: Color(css: "#66B486"),
        warning: Color(css: "#F2CF62"),
        info: Color(css: "#75B5D5"),
        ring: Color(css: "#83CAA0"),
        glass: Color(css: "rgba(16,23,19,0.84)"),
        glassBorder: Color(css: "rgba(255,255,255,0.06)"),
        cardAlt: Color(css: "rgba(32,44,36,0.92)"),
        cardBorder: Color(css: "rgba(131,202,160,0.14)"),
        overlay: Color(css: "rgba(7,12,9,0.9)"),
        textSecondary: Color(css: "#D8DFD8"),
        tabInactive: Color(css: "#AAB5AC"),
        onlineGreen: Color(css: "#66B486"),
        superlike: Color(css: "#F2CF62"),
        nope: Color(css: "#AAB5AC"),
        like: Color(css: "#F06A62"),
        gold: Color(css: "#F2CF62"),
        premiumPurple: Color(css: "#F2CF62"),
        glassLight: Color(css: "rgba(255,255,255,0.04)"),
        glassMedium: Color(css: "rgba(255,255,255,0.08)"),
        shadowColor: Color(css: "rgba(0,0,0,0.32)"),
        isDark: true,
        primaryButtonText: Color(css: "#101713")
    )
}

extension Color {
    /// Accepts the Expo app's CSS color strings: `#RRGGBB` and `rgba(r,g,b,a)`.
    init(css: String) {
        let string = css.trimmingCharacters(in: .whitespaces)
        if string.hasPrefix("#"), let hex = UInt32(String(string.dropFirst()), radix: 16) {
            if string.count == 7 {
                self = Color(
                    red: Double((hex >> 16) & 0xFF) / 255,
                    green: Double((hex >> 8) & 0xFF) / 255,
                    blue: Double(hex & 0xFF) / 255
                )
                return
            }
            if string.count == 9 {
                self = Color(
                    red: Double((hex >> 24) & 0xFF) / 255,
                    green: Double((hex >> 16) & 0xFF) / 255,
                    blue: Double((hex >> 8) & 0xFF) / 255,
                    opacity: Double(hex & 0xFF) / 255
                )
                return
            }
        }
        if string.hasPrefix("rgba("), string.hasSuffix(")") {
            let inner = string.dropFirst(5).dropLast().split(separator: ",").compactMap { Double($0.trimmingCharacters(in: .whitespaces)) }
            if inner.count == 4 {
                self = Color(red: inner[0] / 255, green: inner[1] / 255, blue: inner[2] / 255, opacity: inner[3])
                return
            }
        }
        self = .gray
    }
}

@MainActor
@Observable
final class KDThemeManager {
    enum Appearance: String, CaseIterable, Identifiable {
        case system, light, dark
        var id: String { rawValue }
        var labelKey: String {
            switch self {
            case .system: return "Follow system"
            case .light: return "Light"
            case .dark: return "Dark"
            }
        }
    }

    @Published var appearance: Appearance

    init() {
        let stored = UserDefaults.standard.string(forKey: "kd.theme.appearance")
        appearance = stored.flatMap(Appearance.init(rawValue:)) ?? .system
    }

    func set(_ newAppearance: Appearance) {
        appearance = newAppearance
        UserDefaults.standard.set(newAppearance.rawValue, forKey: "kd.theme.appearance")
    }

    func resolved(scheme: ColorScheme) -> KDTheme {
        switch appearance {
        case .light: return .kurdlove
        case .dark: return .midnight
        case .system: return scheme == .dark ? .midnight : .kurdlove
        }
    }

    var preferredScheme: ColorScheme? {
        switch appearance {
        case .light: return .light
        case .dark: return .dark
        case .system: return nil
        }
    }
}

private struct KDThemeEnvironmentKey: EnvironmentKey {
    static let defaultValue: KDTheme = .kurdlove
}

extension EnvironmentValues {
    var kdTheme: KDTheme {
        get { self[KDThemeEnvironmentKey.self] }
        set { self[KDThemeEnvironmentKey.self] = newValue }
    }
}
