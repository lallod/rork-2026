import Observation

@MainActor
@Observable
final class AppModel {
    let theme = KDThemeManager()
    let localization = KDLocalization()
    let auth = AuthModel()
}
