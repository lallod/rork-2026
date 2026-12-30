import Foundation
import Observation
import Supabase

enum AuthFlowState {
    case unconfigured
    case restoring
    case signedOut
    case signedIn
}

enum AuthModelError: Error {
    case notConfigured
}

struct AuthStatusMessage: Equatable {
    let text: String
    let isError: Bool
}

/// Port of the Expo app's Supabase auth model: the same project, the same
/// accounts, native Supabase Auth (email/password plus Google/Apple OAuth).
@MainActor
@Observable
final class AuthModel {
    private(set) var flowState: AuthFlowState = .restoring
    private(set) var session: Session?
    private(set) var accountEmail: String?
    private(set) var isBusy = false
    var statusMessage: AuthStatusMessage?
    private var client: SupabaseClient?
    private var listening = false

    var isConfigured: Bool { client != nil }
    var socialSignInAvailable: Bool { client != nil && AppConstants.oauthRedirectURL != nil }

    init() {
        configure()
    }

    private func configure() {
        guard let urlString = AppConstants.supabaseURLString,
              let anonKey = AppConstants.supabaseAnonKey,
              let url = URL(string: urlString) else {
        flowState = .unconfigured
            return
        }
        let client = SupabaseClient(supabaseURL: url, supabaseKey: anonKey)
        self.client = client
        flowState = .restoring
        Task { await listen(client) }
    }

    private func listen(_ client: SupabaseClient) async {
        guard !listening else { return }
        listening = true
        for await (_, session) in client.auth.authStateChanges {
            apply(session)
        }
    }

    private func apply(_ session: Session?) {
        self.session = session
        accountEmail = session?.user.email
        flowState = session == nil ? .signedOut : .signedIn
    }

    func setStatus(_ text: String, isError: Bool = false) {
        statusMessage = AuthStatusMessage(text: text, isError: isError)
    }

    func setPendingEmailConfirmation(_ email: String) {
        setStatus("Check your inbox to confirm \(email), then sign in.")
    }

    /// Runs an auth operation with busy state and friendly error reporting.
    func attempt(_ operation: () async throws -> Void) async {
        guard !isBusy else { return }
        isBusy = true
        statusMessage = nil
        defer { isBusy = false }
        do {
            try await operation()
        } catch AuthModelError.notConfigured {
            setStatus("Sign-in is unavailable: this build has no database configuration.", isError: true)
        } catch {
            setStatus(error.localizedDescription, isError: true)
        }
    }

    private func requireClient() throws -> SupabaseClient {
        guard let client else { throw AuthModelError.notConfigured }
        return client
    }

    /// Returns true when the session was created immediately (email confirmation off).
    @discardableResult
    func signUp(email: String, password: String, displayName: String, gender: String, birthDate: String) async throws -> Bool {
        let response = try await requireClient().auth.signUp(
            email: email,
            password: password,
            data: [
                "display_name": .string(displayName),
                "gender": .string(gender),
                "birth_date": .string(birthDate),
            ]
        )
        if let session = response.session {
            apply(session)
            return true
        }
        return false
    }

    func signIn(email: String, password: String) async throws {
        let session = try await requireClient().auth.signIn(email: email, password: password)
        apply(session)
    }

    func resetPassword(email: String) async throws {
        try await requireClient().auth.resetPasswordForEmail(email, redirectTo: AppConstants.passwordResetRedirectURL)
    }

    func signInWithGoogle() async throws {
        _ = try await requireClient().auth.signInWithOAuth(provider: .google, redirectTo: AppConstants.oauthRedirectURL)
    }

    func signInWithApple(idToken: String, nonce: String) async throws {
        let credentials = OpenIDConnectCredentials(provider: .apple, idToken: idToken, nonce: nonce)
        let session = try await requireClient().auth.signInWithIdToken(credentials: credentials)
        apply(session)
    }

    func signOut() async throws {
        try await requireClient().auth.signOut()
        apply(nil)
    }
}
