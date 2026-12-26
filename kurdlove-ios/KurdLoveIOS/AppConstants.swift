import Foundation

/// App-level constants that are not Rork-managed.
///
/// The Supabase connection is read from the values below. They are supplied as
/// project environment variables (`EXPO_PUBLIC_SUPABASE_URL`,
/// `EXPO_PUBLIC_SUPABASE_ANON_KEY`) and rewritten into `Config.swift` on every
/// build. Until the owner supplies them this app runs in the same "database
/// not configured" state as the Expo app.
enum AppConstants {
    /// Set from `EXPO_PUBLIC_SUPABASE_URL` once the owner supplies it.
    static let supabaseURLString: String? = nil
    /// Set from `EXPO_PUBLIC_SUPABASE_ANON_KEY` once the owner supplies it.
    static let supabaseAnonKey: String? = nil
    /// Where social OAuth should return in this app (Supabase must allow-list it).
    static let oauthRedirectString: String? = "kurdlove://auth-callback"
    /// Password recovery landing page (the Expo app's web flow).
    static let passwordResetRedirectString: String? = nil
}

extension AppConstants {
    static var oauthRedirectURL: URL? { oauthRedirectString.flatMap(URL.init(string:)) }
    static var passwordResetRedirectURL: URL? { passwordResetRedirectString.flatMap(URL.init(string:)) }
}
