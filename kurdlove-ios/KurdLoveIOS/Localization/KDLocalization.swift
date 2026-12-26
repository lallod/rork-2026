import SwiftUI
import Observation
import CoreText

enum KDLanguage: String, CaseIterable, Identifiable {
    case english = "en"
    case sorani = "ckb"

    var id: String { rawValue }
    var displayName: String { self == .english ? "English" : "کوردی" }
    var direction: LayoutDirection { self == .sorani ? .rightToLeft : .leftToRight }
    var usesRudaw: Bool { self == .sorani }
}

/// Port of the Expo app's i18n runtime: English source strings in code,
/// Sorani translated by whole-string lookup from the language pack.
@MainActor
@Observable
final class KDLocalization {
    @Published var language: KDLanguage

    private let sorani: [String: String]

    init() {
        sorani = KDLocalization.loadSoraniPack()
        let stored = UserDefaults.standard.string(forKey: "kd.language")
        language = stored.flatMap(KDLanguage.init(rawValue:)) ?? .english
    }

    func set(_ newLanguage: KDLanguage) {
        language = newLanguage
        UserDefaults.standard.set(newLanguage.rawValue, forKey: "kd.language")
    }

    var direction: LayoutDirection { language.direction }

    /// Translate an English source string for the active language.
    func t(_ key: String) -> String {
        guard language == .sorani else { return key }
        return sorani[key] ?? key
    }

    /// Font for the active language; Sorani uses the bundled Rudaw family.
    func font(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
        guard language.usesRudaw else { return .system(size: size, weight: weight) }
        let isBold = weight == .semibold || weight == .bold || weight == .heavy || weight == .black
        return .custom(isBold ? "Rudaw-Bold" : "Rudaw-Regular", size: size).weight(weight)
    }

    static func registerFonts() {
        for name in ["Rudaw-Regular", "Rudaw-Bold"] {
            guard let url = Bundle.main.url(forResource: name, withExtension: "ttf") else { continue }
            CTFontManagerRegisterFontURLs([url as CFURL] as CFArray, .process, true, nil)
        }
    }

    private static func loadSoraniPack() -> [String: String] {
        guard let url = Bundle.main.url(forResource: "SoraniPack", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let decoded = try? JSONDecoder().decode([String: String].self, from: data) else {
            return [:]
        }
        return decoded
    }
}
