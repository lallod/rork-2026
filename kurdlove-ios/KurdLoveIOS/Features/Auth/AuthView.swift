import SwiftUI
import AuthenticationServices
import CryptoKit

/// Port of the Expo app's auth screen: register (identity, birthday, secure),
/// login, password recovery, and Apple/Google sign-in when configured.
struct AuthView: View {
    @Environment(AuthModel.self) private var auth
    @Environment(\.kdTheme) private var theme
    @Environment(KDLocalization.self) private var l10n

    enum Mode: String { case login, register }
    @State private var mode: Mode = .register
    @State private var showRecovery = false

    var body: some View {
        ScrollView {
            VStack(spacing: 20) {
                header
                sceneIntro
                modeSwitch
                if showRecovery {
                    RecoveryForm()
                } else if mode == .login {
                    LoginForm(onForgotPassword: { showRecovery = true })
                } else {
                    RegisterFlow()
                }
                if auth.socialSignInAvailable && !showRecovery {
                    socialRow
                }
                modeToggle
            }
            .padding(.horizontal, 22)
            .padding(.top, 48)
            .padding(.bottom, 36)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(theme.background)
        .environment(\.layoutDirection, l10n.direction)
    }

    private var header: some View {
        VStack(spacing: 10) {
            KurdishFlagEmblem(size: 64)
            (Text("Kurd").font(l10n.font(32, .black)) + Text("Love").font(l10n.font(32, .black)).italic().foregroundStyle(theme.accent))
                .foregroundStyle(theme.foreground)
        }
        .frame(maxWidth: .infinity)
    }

    private var sceneIntro: some View {
        VStack(spacing: 6) {
            Text(l10n.t(showRecovery
                ? "Reset your password."
                : mode == .login ? "Welcome back to KurdLove." : "Your Kurdish story starts here."))
                .font(l10n.font(20, .bold))
                .foregroundStyle(theme.foreground)
                .multilineTextAlignment(.center)
            Text(l10n.t(showRecovery
                ? "Enter your email and we will send a reset link."
                : mode == .login ? "Return to your matches, community, services, and messages." : "Choose a verified sign-in option or continue securely with email."))
                .font(l10n.font(13))
                .foregroundStyle(theme.mutedForeground)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
    }

    private var modeSwitch: some View {
        HStack(spacing: 0) {
            modeButton("Login", selected: mode == .login && !showRecovery) {
                mode = .login
                showRecovery = false
            }
            modeButton("Register", selected: mode == .register && !showRecovery) {
                mode = .register
                showRecovery = false
            }
        }
        .padding(4)
        .background(theme.card)
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(theme.border, lineWidth: 1))
        .clipShape(RoundedRectangle(cornerRadius: 10))
    }

    private func modeButton(_ titleKey: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(l10n.t(titleKey))
                .font(l10n.font(13, .black))
                .foregroundStyle(selected ? theme.primaryButtonText : theme.mutedForeground)
                .frame(maxWidth: .infinity, minHeight: 36)
                .background(selected ? theme.accent : .clear)
                .clipShape(RoundedRectangle(cornerRadius: 8))
        }
        .buttonStyle(.plain)
    }

    private var socialRow: some View {
        VStack(spacing: 10) {
            SignInWithAppleButton(.signIn) { request in
                request.requestedScopes = [.fullName, .email]
                request.nonce = AppleSignInCoordinator.prepareHashedNonce()
            } onCompletion: { result in
                AppleSignInCoordinator.handle(result: result) { idToken, nonce in
                    Task { await auth.attempt { try await auth.signInWithApple(idToken: idToken, nonce: nonce) } }
                }
            }
            .frame(minHeight: 48)
            .signInWithAppleButtonStyle(theme.isDark ? .white : .black)

            Button {
                Task { await auth.attempt { try await auth.signInWithGoogle() } }
            } label: {
                Text(l10n.t("Continue with Google"))
                    .font(l10n.font(15, .semibold))
                    .foregroundStyle(theme.foreground)
                    .frame(maxWidth: .infinity, minHeight: 48)
                    .background(theme.card)
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(theme.border, lineWidth: 1))
                    .clipShape(RoundedRectangle(cornerRadius: 14))
            }
            .buttonStyle(.plain)
        }
    }

    private var modeToggle: some View {
        Button {
            showRecovery = false
            mode = mode == .login ? .register : .login
        } label: {
            Text(l10n.t(mode == .login ? "New to KurdLove? Create an account" : "Already have an account? Sign in"))
                .font(l10n.font(13, .semibold))
                .foregroundStyle(theme.primary)
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Forms

struct LoginForm: View {
    @Environment(AuthModel.self) private var auth
    @Environment(\.kdTheme) private var theme
    @Environment(KDLocalization.self) private var l10n
    let onForgotPassword: () -> Void
    @State private var email = ""
    @State private var password = ""

    var body: some View {
        VStack(spacing: 12) {
            KDField(placeholderKey: "Email address", text: $email, keyboard: .emailAddress)
            KDField(placeholderKey: "Password", text: $password, isSecure: true)
            Button {
                onForgotPassword()
            } label: {
                Text(l10n.t("Forgot your password?"))
                    .font(l10n.font(13, .semibold))
                    .foregroundStyle(theme.info)
            }
            .buttonStyle(.plain)
            .frame(maxWidth: .infinity, alignment: .trailing)

            KDPrimaryButton(titleKey: "Sign in", isLoading: auth.isBusy) {
                Task { await auth.attempt { try await auth.signIn(email: email.trimmingCharacters(in: .whitespaces), password: password) } }
            }

            if let status = auth.statusMessage {
                AuthStatusText(status: status)
            }
        }
    }
}

struct RecoveryForm: View {
    @Environment(AuthModel.self) private var auth
    @Environment(\.kdTheme) private var theme
    @Environment(KDLocalization.self) private var l10n
    @State private var email = ""

    var body: some View {
        VStack(spacing: 12) {
            KDField(placeholderKey: "Email address", text: $email, keyboard: .emailAddress)
            KDPrimaryButton(titleKey: "Send reset link", isLoading: auth.isBusy) {
                Task { await auth.attempt { try await auth.resetPassword(email: email.trimmingCharacters(in: .whitespaces)) } }
            }
            if let status = auth.statusMessage {
                AuthStatusText(status: status)
            }
        }
    }
}

struct RegisterFlow: View {
    @Environment(AuthModel.self) private var auth
    @Environment(\.kdTheme) private var theme
    @Environment(KDLocalization.self) private var l10n

    @State private var step = 0
    @State private var displayName = ""
    @State private var gender = "female"
    @State private var birthDate = Date(timeIntervalSince1970: 0)
    @State private var email = ""
    @State private var password = ""
    @State private var confirmPassword = ""
    @State private var acceptedPolicies = false

    var body: some View {
        VStack(spacing: 14) {
            StepProgress(step: step)
            if step == 0 { identityStep } else if step == 1 { birthdayStep } else { secureStep }
        }
    }

    private var canContinueIdentity: Bool {
        displayName.trimmingCharacters(in: .whitespaces).count >= 2
    }

    private var identityStep: some View {
        VStack(spacing: 12) {
            sceneCopy("Let people meet the real you.", "Add your name and gender exactly as you want them shown.")
            KDField(placeholderKey: "How should we call you?", text: $displayName)
                .textInputAutocapitalization(.words)
            HStack(spacing: 10) {
                genderButton("Woman", value: "female")
                genderButton("Man", value: "male")
            }
            KDPrimaryButton(titleKey: "Continue", isLoading: false) {
                step = 1
            }
            .disabled(!canContinueIdentity)
            .opacity(canContinueIdentity ? 1 : 0.5)
        }
    }

    private func genderButton(_ titleKey: String, value: String) -> some View {
        Button {
            gender = value
        } label: {
            Text(l10n.t(titleKey))
                .font(l10n.font(14, gender == value ? .bold : .medium))
                .foregroundStyle(gender == value ? theme.primaryButtonText : theme.mutedForeground)
                .frame(maxWidth: .infinity, minHeight: 44)
                .background(gender == value ? theme.primary : theme.card)
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(theme.border, lineWidth: 1))
                .clipShape(RoundedRectangle(cornerRadius: 12))
        }
        .buttonStyle(.plain)
    }

    private var birthdayStep: some View {
        VStack(spacing: 12) {
            sceneCopy("Age filters need your full birthday.", "Your date stays private. The app only shows and filters by age.")
            DatePicker(l10n.t("Date of birth"), selection: $birthDate, displayedComponents: .date)
                .datePickerStyle(.graphical)
                .environment(\.locale, Locale(identifier: l10n.language == .sorani ? "ckb_IQ" : "en_US"))
            HStack(spacing: 10) {
                Button { step = 0 } label: {
                    Text(l10n.t("Back"))
                        .font(l10n.font(15, .semibold))
                        .foregroundStyle(theme.mutedForeground)
                        .frame(maxWidth: .infinity, minHeight: 50)
                        .background(theme.secondary)
                        .clipShape(RoundedRectangle(cornerRadius: 14))
                }
                .buttonStyle(.plain)
                Button { step = 2 } label: {
                    Text(l10n.t("Continue"))
                        .font(l10n.font(15, .bold))
                        .foregroundStyle(theme.primaryButtonText)
                        .frame(maxWidth: .infinity, minHeight: 50)
                        .background(theme.primary)
                        .clipShape(RoundedRectangle(cornerRadius: 14))
                }
                .buttonStyle(.plain)
            }
        }
    }

    private var secureStep: some View {
        VStack(spacing: 12) {
            sceneCopy("Create your account.", "Photos come next in the final profile step, so registration stays fast and focused.")
            KDField(placeholderKey: "Email address", text: $email, keyboard: .emailAddress)
            KDField(placeholderKey: "Minimum 12 characters", text: $password, isSecure: true)
            KDField(placeholderKey: "Repeat your new password", text: $confirmPassword, isSecure: true)

            Button {
                acceptedPolicies.toggle()
            } label: {
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: acceptedPolicies ? "checkmark.circle.fill" : "circle")
                        .font(.system(size: 20))
                        .foregroundStyle(acceptedPolicies ? theme.primary : theme.tabInactive)
                    Text(l10n.t("I confirm I am 18 or older and accept KurdLove's policies."))
                        .font(l10n.font(13))
                        .foregroundStyle(theme.textSecondary)
                        .multilineTextAlignment(.leading)
                }
            }
            .buttonStyle(.plain)

            KDPrimaryButton(titleKey: "Create account", isLoading: auth.isBusy) {
                Task {
                    await auth.attempt {
                        let created = try await auth.signUp(
                            email: email.trimmingCharacters(in: .whitespaces),
                            password: password,
                            displayName: displayName.trimmingCharacters(in: .whitespaces),
                            gender: gender,
                            birthDate: birthDate.formatted(.iso8601.year().month().day())
                        )
                        if !created {
                            auth.setPendingEmailConfirmation(email)
                        }
                    }
                }
            }
            .disabled(!canRegister)
            .opacity(canRegister ? 1 : 0.5)

            if let status = auth.statusMessage {
                AuthStatusText(status: status)
            }
        }
    }

    private var canRegister: Bool {
        !email.isEmpty
            && password.count >= 12
            && password == confirmPassword
            && acceptedPolicies
            && !auth.isBusy
    }

    private func sceneCopy(_ title: String, _ body: String) -> some View {
        VStack(spacing: 4) {
            Text(l10n.t(title)).font(l10n.font(16, .bold)).foregroundStyle(theme.foreground)
            Text(l10n.t(body)).font(l10n.font(12)).foregroundStyle(theme.mutedForeground).multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
    }

    private struct StepProgress: View {
        @Environment(\.kdTheme) private var theme
        let step: Int

        var body: some View {
            HStack(spacing: 8) {
                ForEach(0..<3) { index in
                    Capsule()
                        .fill(index <= step ? Color(css: "#F2C84B") : theme.border)
                        .frame(height: 4)
                }
            }
            .accessibilityHidden(true)
        }
    }
}

struct AuthStatusText: View {
    @Environment(\.kdTheme) private var theme
    let status: AuthStatusMessage

    var body: some View {
        Text(status.text)
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(status.isError ? theme.destructive : theme.success)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .accessibilityLabel(status.text)
    }
}

// MARK: - Apple sign-in plumbing

enum AppleSignInCoordinator {
    private static var rawNonce = ""

    static func prepareHashedNonce() -> String {
        let bytes = (0..<32).map { _ in UInt8.random(in: 0...255) }
        rawNonce = Data(bytes).base64EncodedString()
        return SHA256.hash(data: Data(bytes)).map { String(format: "%02x", $0) }.joined()
    }

    static func handle(result: Result<ASAuthorization, Error>, completion: @escaping (String, String) -> Void) {
        switch result {
        case .success(let authorization):
            guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
                  let tokenData = credential.identityToken,
                  let token = String(data: tokenData, encoding: .utf8) else { return }
            completion(token, rawNonce)
        case .failure:
            break
        }
    }
}
