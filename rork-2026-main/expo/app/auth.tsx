import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";

import FontAwesome from "@expo/vector-icons/FontAwesome";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as Linking from "expo-linking";
import { LinearGradient } from "expo-linear-gradient";
import * as WebBrowser from "expo-web-browser";
import { ArrowLeft, ArrowRight, Check, Lock, Mail, Sun, UserPlus } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import { KurdLoveBrand } from "@/constants/brand";
import BirthdaySelector from "@/components/BirthdaySelector";
import PublicDocumentLinks from "@/components/PublicDocumentLinks";
import RegistrationDraftCleanup from "@/components/RegistrationDraftCleanup";
import type { ThemeColors } from "@/constants/colors";
import { finishAppleWebOAuth, finishGoogleWebOAuth, loginLiveUser, loginWithApple, loginWithGoogle, registerLiveUser, startAppleWebOAuth, type LiveAuthSession } from "@/lib/api/auth";
import { fetchLiveCurrentUser } from "@/lib/api/profiles";
import { queryKeys } from "@/lib/api/queryKeys";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { createAuthRegistrationDraftSession } from "@/lib/onboarding/registrationDraft";
import { showAppAlert } from "@/lib/ui/alerts";
import { birthDateFromAge, calculateAgeFromBirthDate, isValidBirthDate } from "@/lib/profile/birthday";
import { DISPLAY_NAME_LOCK_NOTICE, DISPLAY_NAME_MODERATION_NOTICE, DISPLAY_NAME_MODERATION_NOTICE_KU } from "@/lib/profile/displayNamePolicy";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { captureSupabaseAccount } from "@/lib/supabase/accountScope";
import { completeSupabasePasswordRecovery, isSupabasePasswordRecoveryAdmin, requestSupabasePasswordReset, signOutSupabase, updateSupabasePassword } from "@/lib/supabase/auth";
import { AUTH_PASSWORD_REQUIREMENT, isAcceptableNewPassword } from "@/lib/auth/passwordPolicy";
import { requestNativeGoogleCredential, type GoogleCredential } from "@/lib/auth/googleNativeSignIn";
import { startGoogleWebOAuth } from "@/lib/auth/googleWebOAuth";
import { CURRENT_LEGAL_POLICIES, CURRENT_LEGAL_POLICY_VERSION } from "@/lib/legal/policies";

WebBrowser.maybeCompleteAuthSession();

type AuthMode = "login" | "register";
type RecoveryStep = "request" | "update" | "complete" | null;
type ProfileGender = "female" | "male" | "non-binary";

const GENDER_OPTIONS: { label: string; value: ProfileGender }[] = [
  { label: "Woman", value: "female" },
  { label: "Man", value: "male" },
];
const AUTH_NON_ERROR_STATUSES = new Set([
  "Verifying your secure password link...",
  "Secure link verified. Choose a new password.",
  "Completing Apple sign-in...",
  "Check your email, confirm the secure link, then sign in here to finish registration.",
  "Account created. Complete your profile next.",
  "Signed in",
  "If this email is registered, a secure password link is on its way.",
]);
const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() ?? "";
const GOOGLE_IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim() ?? "";
const GOOGLE_ANDROID_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID?.trim() ?? "";
// OAuth client IDs are platform-specific; never borrow another platform's ID.
const GOOGLE_CLIENT_ID = Platform.select({
  web: GOOGLE_WEB_CLIENT_ID,
  ios: GOOGLE_IOS_CLIENT_ID,
  android: GOOGLE_ANDROID_CLIENT_ID,
}) || undefined;
const IS_GOOGLE_NATIVE_ENABLED = process.env.EXPO_PUBLIC_GOOGLE_NATIVE_SIGN_IN_ENABLED === "true";
const IS_GOOGLE_AUTH_CONFIGURED = Boolean(GOOGLE_CLIENT_ID && (
  (Platform.OS === "web" && isSupabaseAuthEnabled()) || (Platform.OS !== "web" && GOOGLE_WEB_CLIENT_ID && IS_GOOGLE_NATIVE_ENABLED
    && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient)
));
const IS_APPLE_AUTH_ENABLED = process.env.EXPO_PUBLIC_APPLE_SIGN_IN_ENABLED === "true";
const HAS_SOCIAL_SIGN_IN = IS_GOOGLE_AUTH_CONFIGURED || ((Platform.OS === "ios" || Platform.OS === "web") && IS_APPLE_AUTH_ENABLED);
const REGISTER_STEPS = [
  { label: "Start", title: "Your Kurdish story starts here.", body: HAS_SOCIAL_SIGN_IN ? "Choose a verified sign-in option or continue securely with email." : "Create your account securely with email.", image: require("@/assets/images/welcome-kurdish-hero.png") },
  { label: "Identity", title: "Let people meet the real you.", body: "Add your name and gender exactly as you want them shown.", image: require("@/assets/images/welcome-user-love-mountain.png") },
  { label: "Birthday", title: "Age filters need your full birthday.", body: "Your date stays private. The app only shows and filters by age.", image: require("@/assets/images/welcome-user-food-love.png") },
  { label: "Secure", title: "Create your account.", body: "Photos come next in the final profile step, so registration stays fast and focused.", image: require("@/assets/images/welcome-community-card.png") },
] as const;
const LOGIN_SCENE = { label: "Login", title: "Welcome back to KurdLove.", body: "Return to your matches, community, services, and messages.", image: require("@/assets/images/welcome-kurdish-bg-edge.png") };

export default function AuthScreen() {
  const reducedMotion = useReducedMotion();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const AUTH_MUTED = colors.mutedForeground;
  const AUTH_CREAM = colors.primaryButtonText;
  const AUTH_BUTTON_GRADIENT = [colors.primary, colors.primary] as const;
  const AUTH_BUTTON_DISABLED = [colors.border, colors.border] as const;
  const { t, isRTL } = useLanguage();
  const ForwardArrow = isRTL ? ArrowLeft : ArrowRight;
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { activateLiveSession } = useAppAccess();
  const params = useLocalSearchParams<{ mode?: string; context?: string }>();
  const incomingUrl = Linking.useLinkingURL();
  const queryClient = useQueryClient();
  const routeMode: AuthMode | null = params.mode === "login" ? "login" : params.mode === "register" ? "register" : null;
  const [mode, setMode] = useState<AuthMode>(routeMode ?? "register");
  const [displayName, setDisplayName] = useState("");
  const [gender, setGender] = useState<ProfileGender>("female");
  const [birthDate, setBirthDate] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveryStep, setRecoveryStep] = useState<RecoveryStep>(params.mode === "recovery" ? "update" : null);
  const [status, setStatus] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);
  const [draftWarning, setDraftWarning] = useState<string | null>(null);
  const draftStorageAvailable = useRef(true);
  const draftScreenMounted = useRef(true);
  const draftEdited = useRef(false);
  const initialDraftRoute = useRef(params.mode);
  const lastDraftRoute = useRef(routeMode);
  const [draftSession] = useState(createAuthRegistrationDraftSession);
  const [hasLegacyDraft, setHasLegacyDraft] = useState(false);
  const editDraft = (action: () => void) => { draftEdited.current = true; action(); };
  const scrollRef = useRef<ScrollView>(null);
  const [registerStep, setRegisterStep] = useState(0);
  const [hasAcceptedLegal, setHasAcceptedLegal] = useState(false);
  const [hasAcceptedSensitiveData, setHasAcceptedSensitiveData] = useState(false);
  const [pendingEmailConfirmation, setPendingEmailConfirmation] = useState(false);
  const [pendingEmailAddress, setPendingEmailAddress] = useState("");
  const [showLegalDetails, setShowLegalDetails] = useState(false);
  const [isRecoveryLinkVerified, setIsRecoveryLinkVerified] = useState(false);
  const [isVerifiedRecoveryAdmin, setIsVerifiedRecoveryAdmin] = useState(false);
  const sceneAnim = useRef(new Animated.Value(1)).current;
  const handledRecoveryUrl = useRef<string | null>(null);
  const recoveryAccount = useRef<Awaited<ReturnType<typeof captureSupabaseAccount>> | null>(null);
  const passwordUpdatePending = useRef(false);
  const handledAppleOAuthUrl = useRef<string | null>(null);
  const googleReturnMounted = useRef(false);
  const googleReturn = useRef<{ url: string; result: Promise<LiveAuthSession | null>; finished: boolean } | null>(null);

  const isRegister = mode === "register";
  const isRecovering = recoveryStep !== null;
  const isAdminRecovery = isVerifiedRecoveryAdmin || params.context === "admin";
  const isCompact = width < 430;
  const derivedAge = calculateAgeFromBirthDate(birthDate);
  const hasValidBirthDate = isValidBirthDate(birthDate);
  const canSubmit = useMemo(
    () => email.trim().includes("@")
      && (isRegister ? isAcceptableNewPassword(password) : password.length > 0)
      && (!isRegister || (hasAcceptedLegal && hasAcceptedSensitiveData && displayName.trim().length >= 2 && hasValidBirthDate)),
    [displayName, email, hasAcceptedLegal, hasAcceptedSensitiveData, hasValidBirthDate, isRegister, password],
  );
  const isErrorStatus = Boolean(status && !AUTH_NON_ERROR_STATUSES.has(status));
  const registerStepValid = [
    hasAcceptedLegal && hasAcceptedSensitiveData,
    displayName.trim().length >= 2,
    hasValidBirthDate,
    email.trim().includes("@") && isAcceptableNewPassword(password),
  ];
  const currentRegisterStep = REGISTER_STEPS[registerStep];
  const currentScene = isRegister ? currentRegisterStep : LOGIN_SCENE;
  const registerProgress = ((registerStep + 1) / REGISTER_STEPS.length) * 100;
  const canGoNextRegisterStep = registerStepValid[registerStep] ?? false;
  const sceneAnimatedStyle = {
    opacity: sceneAnim,
    transform: [
      { translateY: sceneAnim.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }) },
      { scale: sceneAnim.interpolate({ inputRange: [0, 1], outputRange: [0.975, 1] }) },
    ],
  };

  const animateSceneIn = useCallback(() => {
    if (reducedMotion) { sceneAnim.setValue(1); return; }
    sceneAnim.setValue(0);
    Animated.timing(sceneAnim, {
      toValue: 1,
      duration: Platform.OS === "web" ? 260 : 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
    }).start();
  }, [sceneAnim, reducedMotion]);

  const transitionRegisterStep = useCallback((nextStep: number) => {
    if (isBusy) return;
    const boundedStep = Math.max(0, Math.min(REGISTER_STEPS.length - 1, nextStep));
    if (boundedStep === registerStep) return;
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    if (reducedMotion) { setRegisterStep(boundedStep); sceneAnim.setValue(1); return; }

    Animated.timing(sceneAnim, {
      toValue: 0,
      duration: Platform.OS === "web" ? 120 : 100,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
    }).start(() => {
      setRegisterStep(boundedStep);
      animateSceneIn();
    });
  }, [animateSceneIn, isBusy, registerStep, sceneAnim, reducedMotion]);

  const finishLiveAuthSession = useCallback(async (session: LiveAuthSession) => {
    draftEdited.current = true;
    const account = isSupabaseAuthEnabled() ? await captureSupabaseAccount(session.user.id) : null;
    try {
      account?.assertCurrent();
      if (account && account.accessToken !== session.token) throw new Error("Not signed in");
      if (!isSupabaseAuthEnabled()) {
        await queryClient.fetchQuery({ queryKey: queryKeys.profiles.currentUser, queryFn: ({ signal }) => fetchLiveCurrentUser(signal), staleTime: 0 });
        await queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live });
      }
      let cleanupFailed = false;
      draftStorageAvailable.current = false;
      try { await draftSession.retire(() => account?.isCurrent() ?? true); }
      catch { cleanupFailed = true; }
      account?.assertCurrent();
      activateLiveSession(session.user.role, session.user.requiresLegalConsent === true);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      account?.assertCurrent();
      router.replace((session.user.requiresLegalConsent ? "/legal-consent" : session.user.onboardingComplete ? "/" : "/onboarding-profile") as never);
      if (cleanupFailed) showAppAlert("Signed in", "You are signed in, but the saved registration draft could not be cleared from this device.");
    } finally { account?.dispose(); }
  }, [activateLiveSession, draftSession, queryClient]);

  useEffect(() => {
    let isMounted = true;
    draftScreenMounted.current = true;
    let timedOut = false;
    const timeout = setTimeout(() => {
      if (!isMounted) return;
      timedOut = true;
      draftStorageAvailable.current = false;
      setDraftWarning("Your registration draft could not be restored. Keep this page open while you continue.");
      setHasRestoredDraft(true);
    }, 5000);

    void draftSession.load()
      .then(({ draft, hasLegacyDraft: legacy }) => {
        if (!isMounted || timedOut) {
          return;
        }
        setHasLegacyDraft(legacy);
        const initialMode = initialDraftRoute.current;
        if (draft && !draftEdited.current && initialMode !== "recovery"
          && (!initialMode || (initialMode === "register" && draft.mode === "register") || draft.pendingEmailConfirmation)) {
          if (!initialMode) setMode(draft.mode);
          setRegisterStep(0);
          setDisplayName(draft.displayName);
          setGender(draft.gender);
          setBirthDate(draft.birthDate);
          setEmail(draft.email);
          const draftPolicyIsCurrent = draft.acceptedPolicyVersion === CURRENT_LEGAL_POLICY_VERSION;
          setHasAcceptedLegal(draftPolicyIsCurrent && draft.acceptedLegalPolicies === true);
          setHasAcceptedSensitiveData(draftPolicyIsCurrent && draft.acceptedSensitiveData === true);
          setPendingEmailConfirmation(draft.pendingEmailConfirmation === true);
          setPendingEmailAddress(draft.pendingEmailAddress ?? "");
        }
      })
      .catch(() => {
        if (!isMounted || timedOut) return;
        // Do not overwrite a draft that could not be read from this device.
        draftStorageAvailable.current = false;
        setDraftWarning("Your registration draft could not be restored. Keep this page open while you continue.");
      })
      .finally(() => {
        clearTimeout(timeout);
        if (isMounted) {
          setHasRestoredDraft(true);
        }
      });

    return () => {
      isMounted = false;
      draftScreenMounted.current = false;
      clearTimeout(timeout);
    };
  }, [draftSession]);

  useEffect(() => {
    if (lastDraftRoute.current === routeMode) return;
    lastDraftRoute.current = routeMode;
    draftEdited.current = true;
    if (!routeMode) return;
    setMode(routeMode);
    setRegisterStep(0);
  }, [routeMode]);

  useEffect(() => {
    if (params.mode !== "recovery") return;

    setMode("login");
    setRecoveryStep("update");
    if (!incomingUrl || handledRecoveryUrl.current === incomingUrl) return;

    handledRecoveryUrl.current = incomingUrl;
    let cancelled = false;
    recoveryAccount.current?.dispose();
    recoveryAccount.current = null;
    setIsRecoveryLinkVerified(false);
    setIsVerifiedRecoveryAdmin(false);
    setIsBusy(true);
    setStatus("Verifying your secure password link...");
    void completeSupabasePasswordRecovery(incomingUrl)
      .then(async (userId) => {
        if (cancelled) return;
        const scope = userId ? await captureSupabaseAccount(userId) : null;
        if (cancelled) { scope?.dispose(); return; }
        recoveryAccount.current = scope;
        const ready = Boolean(scope?.isCurrent());
        setIsRecoveryLinkVerified(ready);
        setStatus(ready ? "Secure link verified. Choose a new password." : "This password link is invalid or has expired.");
        if (ready) {
          void isSupabasePasswordRecoveryAdmin()
            .then((isAdmin) => { if (!cancelled && scope?.isCurrent()) setIsVerifiedRecoveryAdmin(isAdmin); })
            .catch(() => { if (!cancelled) setIsVerifiedRecoveryAdmin(false); });
        }
      })
      .catch(() => {
        if (cancelled) return;
        setIsRecoveryLinkVerified(false);
        setStatus("Could not verify the password link.");
      })
      .finally(() => { if (!cancelled) setIsBusy(false); });
    return () => {
      cancelled = true;
      recoveryAccount.current?.dispose();
      recoveryAccount.current = null;
      handledRecoveryUrl.current = null;
    };
  }, [incomingUrl, params.mode]);

  useEffect(() => {
    if (Platform.OS !== "web" || !IS_APPLE_AUTH_ENABLED || !hasRestoredDraft || !incomingUrl) return;
    if (!incomingUrl.includes("provider=apple") || incomingUrl.includes("mode=recovery")) return;
    if (handledAppleOAuthUrl.current === incomingUrl) return;

    handledAppleOAuthUrl.current = incomingUrl;
    setIsBusy(true);
    setStatus("Completing Apple sign-in...");
    const registrationConsent = mode === "register" && hasAcceptedLegal && hasAcceptedSensitiveData;
    void finishAppleWebOAuth(incomingUrl, registrationConsent)
      .then(async (session) => {
        if (!session) throw new Error("This Apple sign-in link is invalid or has expired.");
        await finishLiveAuthSession(session);
      })
      .catch((error) => setStatus(error instanceof Error ? error.message : "Could not complete Apple sign-in"))
      .finally(() => setIsBusy(false));
  }, [finishLiveAuthSession, hasAcceptedLegal, hasAcceptedSensitiveData, hasRestoredDraft, incomingUrl, mode]);

  useEffect(() => {
    if (Platform.OS !== "web" || !IS_GOOGLE_AUTH_CONFIGURED || !hasRestoredDraft || !incomingUrl) return;
    try { if (new URL(incomingUrl).searchParams.get("provider") !== "google") return; }
    catch { return; }
    googleReturnMounted.current = true;
    let active = true;
    if (googleReturn.current?.url !== incomingUrl) {
      const isCurrent = () => googleReturnMounted.current && googleReturn.current?.url === incomingUrl;
      googleReturn.current = { url: incomingUrl, result: Promise.resolve().then(() => finishGoogleWebOAuth(incomingUrl, isCurrent)), finished: false };
    }
    const attempt = googleReturn.current;
    setIsBusy(true);
    setStatus(null);
    void attempt.result.then(async (session) => {
      if (!active || attempt.finished) return;
      attempt.finished = true;
      if (session) await finishLiveAuthSession(session);
    }).catch((error) => {
      if (active) setStatus(error instanceof Error ? error.message : "Could not sign in with Google");
    }).finally(() => { if (active) setIsBusy(false); });
    return () => { active = false; googleReturnMounted.current = false; };
  }, [finishLiveAuthSession, hasRestoredDraft, incomingUrl]);

  useEffect(() => {
    if (!hasRestoredDraft || isBusy || isRecovering || !draftStorageAvailable.current
      || (!draftEdited.current && !pendingEmailConfirmation) || (mode !== "register" && !pendingEmailConfirmation)) {
      return;
    }

    let active = true;
    const timeout = setTimeout(() => {
      void draftSession.save({
        mode,
        displayName,
        gender,
        birthDate,
        email,
        acceptedLegalPolicies: hasAcceptedLegal,
        acceptedSensitiveData: hasAcceptedSensitiveData,
        acceptedPolicyVersion: CURRENT_LEGAL_POLICY_VERSION,
        pendingEmailConfirmation,
        pendingEmailAddress,
        updatedAt: new Date().toISOString(),
      }).then(() => {
        if (active) setDraftWarning(null);
      }).catch(() => {
        const wasAvailable = draftStorageAvailable.current;
        draftStorageAvailable.current = false;
        if (draftScreenMounted.current && wasAvailable) setDraftWarning("Your registration draft could not be saved. Keep this page open while you continue.");
      });
    }, 450);

    return () => { active = false; clearTimeout(timeout); };
  }, [birthDate, displayName, draftSession, email, gender, hasAcceptedLegal, hasAcceptedSensitiveData, hasRestoredDraft, isBusy, isRecovering, mode, pendingEmailAddress, pendingEmailConfirmation]);

  const handleSubmit = async () => {
    if (!canSubmit || isBusy) return;
    setIsBusy(true);
    setStatus(null);
    try {
      if (isRegister) {
        const result = await registerLiveUser(email.trim(), password, displayName.trim(), gender, {
          birthDate,
          acceptLegalPolicies: hasAcceptedLegal,
          acceptSensitiveData: hasAcceptedSensitiveData,
        });
        if (result.requiresEmailConfirmation || !result.session) {
          setPendingEmailConfirmation(true);
          setPendingEmailAddress(email.trim().toLowerCase());
          setPassword("");
          setMode("login");
          setRegisterStep(0);
          setStatus("Check your email, confirm the secure link, then sign in here to finish registration.");
          return;
        }
        setStatus("Account created. Complete your profile next.");
        await finishLiveAuthSession(result.session);
        return;
      }

      const canResumeLocalRegistration = pendingEmailConfirmation && pendingEmailAddress === email.trim().toLowerCase();
      const session = await loginLiveUser(email.trim(), password, canResumeLocalRegistration ? {
        email: email.trim(),
        displayName: displayName.trim(),
        gender,
        birthDate,
        acceptLegalPolicies: hasAcceptedLegal,
        acceptSensitiveData: hasAcceptedSensitiveData,
      } : undefined);
      await finishLiveAuthSession(session);
      setStatus("Signed in");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not sign in");
    } finally {
      setIsBusy(false);
    }
  };

  const handlePasswordResetRequest = async () => {
    if (!email.trim().includes("@") || isBusy) return;
    setIsBusy(true);
    setStatus(null);
    try {
      await requestSupabasePasswordReset(email.trim());
      setStatus("If this email is registered, a secure password link is on its way.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not send the password email.");
    } finally {
      setIsBusy(false);
    }
  };

  const handlePasswordUpdate = async () => {
    const account = recoveryAccount.current;
    if (!account?.isCurrent() || passwordUpdatePending.current || !isRecoveryLinkVerified || !isAcceptableNewPassword(password) || password !== confirmPassword || isBusy) return;
    passwordUpdatePending.current = true;
    setIsBusy(true);
    setStatus(null);
    try {
      await updateSupabasePassword(password, account.userId, account.isCurrent);
      account.assertCurrent();
      const signedOut = await signOutSupabase(account.userId, account.isCurrent);
      if (!signedOut || recoveryAccount.current !== account) return;
      setPassword("");
      setConfirmPassword("");
      setIsRecoveryLinkVerified(false);
      setRecoveryStep("complete");
    } catch (error) {
      if (recoveryAccount.current === account) setStatus(error instanceof Error ? error.message : "Could not update the password.");
    } finally {
      if (recoveryAccount.current === account) { passwordUpdatePending.current = false; setIsBusy(false); }
    }
  };

  return (
    <View testID="auth-screen" style={[styles.screen, { paddingTop: insets.top }]}>
    <KeyboardAvoidingView style={styles.keyboardScreen} behavior={Platform.OS === "ios" ? "padding" : Platform.OS === "android" ? "height" : undefined}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView ref={scrollRef} contentContainerStyle={[styles.content, { paddingTop: 14, paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={styles.brandRow}>
          <AppBrandBadge compact={isCompact} />
          {isRecovering ? (
            <View testID={isAdminRecovery ? "auth-admin-recovery-badge" : "auth-recovery-badge"} style={styles.adminRecoveryBadge}>
              <Lock size={14} color={colors.primary} />
              <Text style={styles.adminRecoveryBadgeText}>{isAdminRecovery ? "Admin recovery" : "Secure recovery"}</Text>
            </View>
          ) : (
            <TouchableOpacity testID="auth-back-welcome" accessibilityRole="button" accessibilityLabel="Go to start page" style={styles.startPageButton} activeOpacity={0.75} onPress={() => router.replace("/welcome" as never)}>
              <Text style={styles.startPageButtonText}>Start page</Text>
            </TouchableOpacity>
          )}
        </View>

        {isRecovering ? (
          <View testID="auth-recovery-header" style={styles.recoveryHeader}>
            <Text style={styles.recoveryTitle}>{isAdminRecovery ? "Admin password recovery" : "Password recovery"}</Text>
            {recoveryStep !== "complete" ? <Text style={styles.recoveryBody}>{recoveryStep === "request" ? "Enter your account email to receive a secure password reset link." : "Set a new password here. This link does not sign you into the app or the Admin Dashboard."}</Text> : null}
          </View>
        ) : (
        <View style={[styles.cinematicShell, isCompact && styles.cinematicShellCompact, height < 500 && styles.cinematicShellLandscape]}>
          <Image source={currentScene.image} accessibilityLabel={t(currentScene.title)} style={styles.cinematicImage} contentFit="cover" />
          <LinearGradient colors={["rgba(24,37,29,0.02)", "rgba(24,37,29,0.48)", "rgba(24,37,29,0.90)"]} style={styles.cinematicOverlay} />
          <View style={styles.sceneFlagBand}>
            <View style={styles.sceneFlagRed} />
            <View style={styles.sceneFlagWhite} />
            <View style={styles.sceneFlagSun}><Sun size={12} color={KurdLoveBrand.redDeep} strokeWidth={2.4} /></View>
            <View style={styles.sceneFlagGreen} />
          </View>
          <Animated.View style={[styles.sceneCopy, sceneAnimatedStyle]}>
            <View style={styles.sceneMetaRow}>
              <Text style={styles.sceneCounter}>{isRegister && !isRecovering ? `${String(registerStep + 1).padStart(2, "0")} / ${String(REGISTER_STEPS.length).padStart(2, "0")}` : "01 / 01"}</Text>
              <Text style={styles.sceneLabel}>{currentScene.label}</Text>
            </View>
            <Text style={styles.sceneTitle}>{currentScene.title}</Text>
            <Text style={styles.sceneBody}>{currentScene.body}</Text>
            {isRegister && !isRecovering ? (
              <View style={styles.sceneProgressTrack}>
                <View style={[styles.sceneProgressFill, { width: `${registerProgress}%` }]} />
              </View>
            ) : null}
          </Animated.View>
        </View>
        )}

        {!isRecovering ? (
        <View style={styles.authModeRow}>
          <Text style={styles.authModeText}>{isRegister ? "Already have an account?" : "New to KurdLove?"}</Text>
          <TouchableOpacity
            testID={isRegister ? "auth-open-login" : "auth-open-register"}
            accessibilityRole="button"
            accessibilityLabel={isRegister ? "Open login" : "Open register"}
            accessibilityState={{ disabled: isBusy }}
            aria-disabled={isBusy}
            disabled={isBusy}
            style={[styles.modeLinkButton, isBusy && styles.disabledControl]}
            activeOpacity={0.75}
            onPress={() => {
              editDraft(() => setMode(isRegister ? "login" : "register"));
              setRecoveryStep(null);
              setRegisterStep(0);
              animateSceneIn();
              setStatus(null);
            }}
          >
            <Text style={styles.modeLinkText}>{isRegister ? "Login" : "Create account"}</Text>
          </TouchableOpacity>
        </View>
        ) : null}

        <View style={styles.formCard}>
          <Animated.View style={[styles.sceneFormStage, sceneAnimatedStyle]}>
          {!isRecovering && HAS_SOCIAL_SIGN_IN && (isRegister ? registerStep === 0 : true) ? (
            <View style={styles.googleArea}>
              <AppleSignInControl isBusy={isBusy} isRegistration={isRegister} acceptLegalPolicies={hasAcceptedLegal && hasAcceptedSensitiveData} setIsBusy={setIsBusy} setStatus={setStatus} finishLiveAuthSession={finishLiveAuthSession} />
              <GoogleSignInControl isBusy={isBusy} isRegistration={isRegister} acceptLegalPolicies={hasAcceptedLegal && hasAcceptedSensitiveData} setIsBusy={setIsBusy} setStatus={setStatus} finishLiveAuthSession={finishLiveAuthSession} />
              <View style={styles.authDivider}>
                <View style={styles.authDividerLine} />
                <Text style={styles.authDividerText}>{isRegister ? "or continue with email" : "or use email"}</Text>
                <View style={styles.authDividerLine} />
              </View>
            </View>
          ) : null}

          {!isRecovering && isRegister && registerStep === 0 ? (
            <>
              <View style={styles.legalConsentSection}>
                <TouchableOpacity testID="auth-accept-core-policies" accessibilityRole="checkbox" accessibilityLabel="Confirm age and accept KurdLove policies" accessibilityState={{ checked: hasAcceptedLegal, disabled: isBusy }} aria-checked={hasAcceptedLegal} aria-disabled={isBusy} disabled={isBusy} style={styles.legalConsentRow} activeOpacity={0.75} onPress={() => editDraft(() => setHasAcceptedLegal((value) => !value))}>
                  <View style={[styles.legalCheckbox, hasAcceptedLegal && styles.legalCheckboxSelected]}>{hasAcceptedLegal ? <Check size={15} color={colors.primaryButtonText} /> : null}</View>
                  <Text style={styles.legalConsentText}>I confirm that I am 18 or older and accept the Terms, Privacy Policy, Community Guidelines, and Safety Policy.</Text>
                </TouchableOpacity>
                <TouchableOpacity testID="auth-accept-sensitive-data" accessibilityRole="checkbox" accessibilityLabel="Consent to sensitive profile data processing" accessibilityState={{ checked: hasAcceptedSensitiveData, disabled: isBusy }} aria-checked={hasAcceptedSensitiveData} aria-disabled={isBusy} disabled={isBusy} style={styles.legalConsentRow} activeOpacity={0.75} onPress={() => editDraft(() => setHasAcceptedSensitiveData((value) => !value))}>
                  <View style={[styles.legalCheckbox, hasAcceptedSensitiveData && styles.legalCheckboxSelected]}>{hasAcceptedSensitiveData ? <Check size={15} color={colors.primaryButtonText} /> : null}</View>
                  <Text style={styles.legalConsentText}>I explicitly consent to processing Kurdish identity, religion, dating preferences, and related sensitive profile data for matching and community features.</Text>
                </TouchableOpacity>
                <TouchableOpacity testID="auth-review-policies" accessibilityRole="button" accessibilityLabel="Review current policies" style={styles.legalReviewButton} activeOpacity={0.75} onPress={() => setShowLegalDetails((value) => !value)}>
                  <Text style={styles.legalReviewText}>{showLegalDetails ? "Hide policy summaries" : t(`Review policies (version ${CURRENT_LEGAL_POLICY_VERSION})`)}</Text>
                </TouchableOpacity>
                {showLegalDetails ? (
                  <View style={styles.legalPolicyList}>
                    <PublicDocumentLinks testIDPrefix="auth" />
                    {CURRENT_LEGAL_POLICIES.map((policy) => (
                      <View key={policy.type} style={styles.legalPolicyItem}>
                        <Text style={styles.legalPolicyTitle}>{policy.title}</Text>
                        <Text style={styles.legalPolicySummary}>{policy.summary}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
              <TouchableOpacity testID="auth-register-email-start" accessibilityRole="button" accessibilityLabel="Continue with email registration" accessibilityState={{ disabled: !canGoNextRegisterStep || isBusy }} disabled={!canGoNextRegisterStep || isBusy} style={[styles.chapterPrimaryButton, (!canGoNextRegisterStep || isBusy) && styles.submitButtonDisabled]} activeOpacity={!canGoNextRegisterStep || isBusy ? 1 : 0.78} onPress={() => transitionRegisterStep(1)}>
                <LinearGradient colors={canGoNextRegisterStep && !isBusy ? AUTH_BUTTON_GRADIENT : AUTH_BUTTON_DISABLED} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.submitButtonGradient}>
                  <Text style={styles.submitText}>Continue with email</Text>
                  <ForwardArrow size={17} color={AUTH_CREAM} style={{ flexShrink: 0 }} />
                </LinearGradient>
              </TouchableOpacity>
            </>
          ) : null}

          {!isRecovering && isRegister && registerStep === 1 ? (
            <>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionLabel}>Identity</Text>
                <View style={styles.sectionLine} />
              </View>
              <View style={styles.inputField}>
                <Text style={styles.inputLabel}>Display name</Text>
                <View style={styles.inputShell}>
                  <UserPlus size={17} color={AUTH_MUTED} />
                  <TextInput testID="auth-display-name" accessibilityLabel="Display name" accessibilityState={{ disabled: isBusy, busy: isBusy }} aria-disabled={isBusy} editable={!isBusy} style={[styles.input, WEB_TEXT_INPUT_RESET]} value={displayName} onChangeText={isBusy ? () => {} : (value) => editDraft(() => setDisplayName(value))} placeholder="How should we call you?" placeholderTextColor={AUTH_MUTED} autoCapitalize="words" maxLength={80} />
                </View>
                <View style={styles.displayNameNotice}>
                  <Text style={styles.displayNameNoticeText}>{DISPLAY_NAME_LOCK_NOTICE} {DISPLAY_NAME_MODERATION_NOTICE}</Text>
                  <Text style={styles.displayNameNoticeKurdish}>{DISPLAY_NAME_MODERATION_NOTICE_KU}</Text>
                </View>
              </View>
              <View style={styles.inputField}>
                <Text style={styles.inputLabel}>Gender</Text>
                <View style={styles.genderRow}>
                  {GENDER_OPTIONS.map((option) => {
                    const selected = option.value === gender;
                    return (
                      <TouchableOpacity key={option.value} testID={`auth-gender-${option.value}`} accessibilityRole="radio" accessibilityLabel={`Gender ${option.label}`} accessibilityState={{ checked: selected, disabled: isBusy, busy: isBusy }} aria-checked={selected} aria-disabled={isBusy} disabled={isBusy} style={[styles.genderOption, selected && styles.genderOptionSelected, isBusy && styles.disabledControl]} activeOpacity={isBusy ? 1 : 0.75} onPress={() => editDraft(() => setGender(option.value))}>
                        {selected ? <Check size={16} color={AUTH_CREAM} /> : null}
                        <Text style={[styles.genderText, selected && styles.genderTextSelected]}>{option.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            </>
          ) : null}

          {!isRecovering && isRegister && registerStep === 2 ? (
            <View style={styles.inputField}>
              <BirthdaySelector value={birthDate} onChange={(value) => editDraft(() => setBirthDate(value))} disabled={isBusy} label="Birthday" testIDPrefix="auth-birthdate" />
              <TextInput testID="auth-age" accessibilityLabel="Age compatibility field" style={styles.hiddenCompatibilityInput} value={derivedAge > 0 ? String(derivedAge) : ""} onChangeText={(value) => { if (!isBusy) editDraft(() => setBirthDate(birthDateFromAge(Number.parseInt(value, 10)))); }} />
            </View>
          ) : null}

          {!isRecovering && (!isRegister || registerStep === 3) ? (
            <>
              <View style={styles.inputField}>
                <Text style={styles.inputLabel}>Email</Text>
                <View style={styles.inputShell}>
                  <Mail size={17} color={AUTH_MUTED} />
                  <TextInput testID="auth-email" accessibilityLabel="Email address" accessibilityState={{ disabled: isBusy, busy: isBusy }} aria-disabled={isBusy} editable={!isBusy} style={[styles.input, styles.credentialInput, WEB_TEXT_INPUT_RESET]} value={email} onChangeText={isBusy ? () => {} : (value) => editDraft(() => setEmail(value))} placeholder="Email address" placeholderTextColor={AUTH_MUTED} autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" keyboardType="email-address" maxLength={254} />
                </View>
              </View>

              <View style={styles.inputField}>
                <Text style={styles.inputLabel}>Password</Text>
                <View style={styles.inputShell}>
                  <Lock size={17} color={AUTH_MUTED} />
                  <TextInput testID="auth-password" accessibilityLabel="Password" accessibilityState={{ disabled: isBusy, busy: isBusy }} aria-disabled={isBusy} editable={!isBusy} style={[styles.input, styles.credentialInput, WEB_TEXT_INPUT_RESET]} value={password} onChangeText={isBusy ? () => {} : (value) => editDraft(() => setPassword(value))} placeholder={isRegister ? "Minimum 12 characters" : "Password"} placeholderTextColor={AUTH_MUTED} autoCapitalize="none" autoCorrect={false} autoComplete={isRegister ? "new-password" : "current-password"} textContentType={isRegister ? "newPassword" : "password"} secureTextEntry maxLength={128} />
                </View>
                {isRegister ? <Text style={styles.passwordHint}>{AUTH_PASSWORD_REQUIREMENT}</Text> : null}
              </View>

            </>
          ) : null}

          {recoveryStep === "request" ? (
            <View style={styles.inputField}>
              <Text style={styles.inputLabel}>Email</Text>
              <View style={styles.inputShell}>
                <Mail size={17} color={AUTH_MUTED} />
                <TextInput testID="auth-recovery-email" accessibilityLabel="Recovery email address" accessibilityState={{ disabled: isBusy, busy: isBusy }} aria-disabled={isBusy} editable={!isBusy} style={[styles.input, styles.credentialInput, WEB_TEXT_INPUT_RESET]} value={email} onChangeText={isBusy ? () => {} : setEmail} placeholder="Email address" placeholderTextColor={AUTH_MUTED} autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" keyboardType="email-address" maxLength={254} />
              </View>
            </View>
          ) : null}

          {recoveryStep === "update" ? (
            <>
              <View style={styles.inputField}>
                <Text style={styles.inputLabel}>New password</Text>
                <View style={styles.inputShell}>
                  <Lock size={17} color={AUTH_MUTED} />
                  <TextInput testID="auth-recovery-password" accessibilityLabel="New password" accessibilityState={{ disabled: isBusy, busy: isBusy }} aria-disabled={isBusy} editable={!isBusy} style={[styles.input, styles.credentialInput, WEB_TEXT_INPUT_RESET]} value={password} onChangeText={isBusy ? () => {} : setPassword} placeholder="Minimum 12 characters" placeholderTextColor={AUTH_MUTED} autoCapitalize="none" autoCorrect={false} autoComplete="new-password" textContentType="newPassword" secureTextEntry maxLength={128} />
                </View>
                <Text style={styles.passwordHint}>{AUTH_PASSWORD_REQUIREMENT}</Text>
              </View>
              <View style={styles.inputField}>
                <Text style={styles.inputLabel}>Confirm password</Text>
                <View style={styles.inputShell}>
                  <Lock size={17} color={AUTH_MUTED} />
                  <TextInput testID="auth-recovery-confirm-password" accessibilityLabel="Confirm new password" accessibilityState={{ disabled: isBusy, busy: isBusy }} aria-disabled={isBusy} editable={!isBusy} style={[styles.input, styles.credentialInput, WEB_TEXT_INPUT_RESET]} value={confirmPassword} onChangeText={isBusy ? () => {} : setConfirmPassword} placeholder="Repeat your new password" placeholderTextColor={AUTH_MUTED} autoCapitalize="none" autoCorrect={false} autoComplete="new-password" textContentType="newPassword" secureTextEntry maxLength={128} />
                </View>
              </View>
            </>
          ) : null}

          {recoveryStep === "complete" ? (
            <View testID={isAdminRecovery ? "auth-admin-recovery-complete" : "auth-recovery-complete"} style={styles.recoveryComplete}>
              <View style={styles.recoveryCompleteIcon}>
                <Check size={24} color={KurdLoveBrand.greenDeep} strokeWidth={2.5} />
              </View>
              <Text style={styles.recoveryCompleteTitle}>{isAdminRecovery ? "Admin password updated" : "Password updated"}</Text>
              <Text style={styles.recoveryCompleteBody}>{isAdminRecovery ? "Return to the KurdLove Admin Dashboard and sign in with your new password." : "Return to the page where you requested the reset and sign in with your new password. Administrators must use the Admin Dashboard."}</Text>
            </View>
          ) : null}

          </Animated.View>

          {draftWarning ? <Text testID="auth-draft-warning" accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.statusText, { color: colors.destructive }]}>{draftWarning}</Text> : null}
          {draftWarning && hasRestoredDraft && !isBusy && !isRecovering ? <RegistrationDraftCleanup
            key={`${mode}:${params.mode ?? ""}`}
            onCleared={() => setDraftWarning("The saved registration draft was removed. Your current entries are still here but are not saved on this device.")}
          /> : null}
          {hasLegacyDraft ? <Text testID="auth-legacy-draft-notice" style={styles.draftNotice}>An older registration draft is kept separately on this device and has not been imported.</Text> : null}
          {status ? <Text testID="auth-status" accessibilityRole={isErrorStatus ? "alert" : undefined} accessibilityLiveRegion="polite" style={[styles.statusText, { color: isErrorStatus ? colors.destructive : colors.success }]}>{status}</Text> : null}

          {!isRecovering && isRegister && registerStep > 0 ? (
            <View style={styles.chapterActions}>
              <TouchableOpacity testID="auth-register-back-step" accessibilityRole="button" accessibilityLabel="Back to previous register step" accessibilityState={{ disabled: isBusy }} disabled={isBusy} style={[styles.chapterSecondaryButton, isBusy && styles.disabledControl]} activeOpacity={0.75} onPress={() => transitionRegisterStep(registerStep - 1)}>
                <Text style={styles.chapterSecondaryText}>Back</Text>
              </TouchableOpacity>
              {registerStep < REGISTER_STEPS.length - 1 ? (
                <TouchableOpacity testID="auth-register-next-step" accessibilityRole="button" accessibilityLabel="Continue registration" accessibilityState={{ disabled: !canGoNextRegisterStep || isBusy }} disabled={!canGoNextRegisterStep || isBusy} style={[styles.chapterNextButton, (!canGoNextRegisterStep || isBusy) && styles.submitButtonDisabled]} activeOpacity={!canGoNextRegisterStep || isBusy ? 1 : 0.78} onPress={() => transitionRegisterStep(registerStep + 1)}>
                  <LinearGradient colors={canGoNextRegisterStep && !isBusy ? AUTH_BUTTON_GRADIENT : AUTH_BUTTON_DISABLED} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.submitButtonGradient}>
                    <Text style={styles.submitText}>Continue</Text>
                  <ForwardArrow size={17} color={AUTH_CREAM} style={{ flexShrink: 0 }} />
                  </LinearGradient>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity testID="auth-submit" accessibilityRole="button" accessibilityLabel="Create account" accessibilityState={{ disabled: !canSubmit || isBusy, busy: isBusy }} aria-disabled={!canSubmit || isBusy} style={[styles.chapterNextButton, (!canSubmit || isBusy) && styles.submitButtonDisabled]} activeOpacity={!canSubmit || isBusy ? 1 : 0.78} disabled={!canSubmit || isBusy} onPress={handleSubmit}>
                  <LinearGradient colors={canSubmit && !isBusy ? AUTH_BUTTON_GRADIENT : AUTH_BUTTON_DISABLED} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.submitButtonGradient}>
                    <Text style={styles.submitText}>{isBusy ? "Please wait..." : "Create account"}</Text>
                  <ForwardArrow size={17} color={AUTH_CREAM} style={{ flexShrink: 0 }} />
                  </LinearGradient>
                </TouchableOpacity>
              )}
            </View>
          ) : null}

          {!isRecovering && !isRegister ? (
            <>
              <TouchableOpacity testID="auth-submit" accessibilityRole="button" accessibilityLabel="Sign in" accessibilityState={{ disabled: !canSubmit || isBusy, busy: isBusy }} aria-disabled={!canSubmit || isBusy} style={[styles.submitButton, (!canSubmit || isBusy) && styles.submitButtonDisabled]} activeOpacity={!canSubmit || isBusy ? 1 : 0.78} disabled={!canSubmit || isBusy} onPress={handleSubmit}>
                <LinearGradient colors={canSubmit && !isBusy ? AUTH_BUTTON_GRADIENT : AUTH_BUTTON_DISABLED} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.submitButtonGradient}>
                  <Text style={styles.submitText}>{isBusy ? "Please wait..." : "Sign in"}</Text>
                  <ForwardArrow size={17} color={AUTH_CREAM} style={{ flexShrink: 0 }} />
                </LinearGradient>
              </TouchableOpacity>
              <TouchableOpacity testID="auth-forgot-password" accessibilityRole="button" accessibilityLabel="Forgot password" accessibilityState={{ disabled: isBusy }} disabled={isBusy} style={[styles.recoveryLinkButton, isBusy && styles.disabledControl]} activeOpacity={0.75} onPress={() => { editDraft(() => setRecoveryStep("request")); setStatus(null); }}>
                <Text style={styles.modeLinkText}>Forgot password?</Text>
              </TouchableOpacity>
            </>
          ) : null}

          {recoveryStep === "request" ? (
            <View style={styles.recoveryActions}>
              <TouchableOpacity testID="auth-recovery-send" accessibilityRole="button" accessibilityLabel="Send password reset email" accessibilityState={{ disabled: !email.trim().includes("@") || isBusy, busy: isBusy }} disabled={!email.trim().includes("@") || isBusy} style={[styles.submitButton, (!email.trim().includes("@") || isBusy) && styles.submitButtonDisabled]} activeOpacity={0.78} onPress={handlePasswordResetRequest}>
                <LinearGradient colors={email.trim().includes("@") && !isBusy ? AUTH_BUTTON_GRADIENT : AUTH_BUTTON_DISABLED} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.submitButtonGradient}>
                  <Text style={styles.submitText}>{isBusy ? "Please wait..." : "Send secure link"}</Text>
                  <ForwardArrow size={17} color={AUTH_CREAM} style={{ flexShrink: 0 }} />
                </LinearGradient>
              </TouchableOpacity>
              <TouchableOpacity testID="auth-recovery-back" accessibilityRole="button" accessibilityLabel="Back to sign in" accessibilityState={{ disabled: isBusy }} aria-disabled={isBusy} disabled={isBusy} style={[styles.recoveryLinkButton, isBusy && styles.disabledControl]} activeOpacity={isBusy ? 1 : 0.75} onPress={() => { setRecoveryStep(null); setStatus(null); }}>
                <Text style={styles.modeLinkText}>Back to sign in</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {recoveryStep === "update" ? (
            <TouchableOpacity testID="auth-recovery-update" accessibilityRole="button" accessibilityLabel="Update password" accessibilityState={{ disabled: !isRecoveryLinkVerified || !isAcceptableNewPassword(password) || password !== confirmPassword || isBusy, busy: isBusy }} disabled={!isRecoveryLinkVerified || !isAcceptableNewPassword(password) || password !== confirmPassword || isBusy} style={[styles.submitButton, (!isRecoveryLinkVerified || !isAcceptableNewPassword(password) || password !== confirmPassword || isBusy) && styles.submitButtonDisabled]} activeOpacity={0.78} onPress={handlePasswordUpdate}>
              <LinearGradient colors={isRecoveryLinkVerified && isAcceptableNewPassword(password) && password === confirmPassword && !isBusy ? AUTH_BUTTON_GRADIENT : AUTH_BUTTON_DISABLED} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.submitButtonGradient}>
                <Text style={styles.submitText}>{isBusy ? "Please wait..." : "Update password"}</Text>
                  <ForwardArrow size={17} color={AUTH_CREAM} style={{ flexShrink: 0 }} />
              </LinearGradient>
            </TouchableOpacity>
          ) : null}
        </View>

      </ScrollView>
    </KeyboardAvoidingView>
    </View>
  );
}

function AppleSignInControl({
  isBusy,
  isRegistration,
  acceptLegalPolicies,
  setIsBusy,
  setStatus,
  finishLiveAuthSession,
}: {
  isBusy: boolean;
  isRegistration: boolean;
  acceptLegalPolicies: boolean;
  setIsBusy: React.Dispatch<React.SetStateAction<boolean>>;
  setStatus: React.Dispatch<React.SetStateAction<string | null>>;
  finishLiveAuthSession: (session: LiveAuthSession) => Promise<void>;
}) {
  const [isAvailable, setIsAvailable] = useState(Platform.OS === "web" && IS_APPLE_AUTH_ENABLED);
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  useEffect(() => {
    let active = true;
    if (!IS_APPLE_AUTH_ENABLED || Platform.OS !== "ios") return () => { active = false; };
    void AppleAuthentication.isAvailableAsync()
      .then((available) => {
        if (active) setIsAvailable(available);
      })
      .catch(() => {
        if (active) setIsAvailable(false);
      });
    return () => { active = false; };
  }, []);

  const handleApplePress = useCallback(async () => {
    if (isBusy) return;
    if (isRegistration && !acceptLegalPolicies) {
      setStatus("Accept the current policies before creating an account with Apple.");
      return;
    }

    setIsBusy(true);
    setStatus(null);
    try {
      if (Platform.OS === "web") {
        await startAppleWebOAuth(isRegistration);
        return;
      }
      const rawNonce = Crypto.randomUUID();
      const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
      const credential = await AppleAuthentication.signInAsync({
        nonce: hashedNonce,
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });
      if (!credential.identityToken) throw new Error("Apple did not return an identity token. Try again.");
      const appleDisplayName = credential.fullName ? AppleAuthentication.formatFullName(credential.fullName).trim() : "";
      const session = await loginWithApple(credential.identityToken, rawNonce, appleDisplayName, isRegistration && acceptLegalPolicies);
      await finishLiveAuthSession(session);
    } catch (error) {
      const errorCode = error && typeof error === "object" && "code" in error ? String(error.code) : "";
      if (errorCode !== "ERR_REQUEST_CANCELED") {
        setStatus(error instanceof Error ? error.message : "Could not sign in with Apple");
      }
    } finally {
      setIsBusy(false);
    }
  }, [acceptLegalPolicies, finishLiveAuthSession, isBusy, isRegistration, setIsBusy, setStatus]);

  if (!isAvailable) return null;
  const disabled = isBusy || (isRegistration && !acceptLegalPolicies);
  if (Platform.OS === "web") {
    return (
      <TouchableOpacity testID="auth-apple" accessibilityRole="button" accessibilityLabel="Continue with Apple" accessibilityState={{ disabled, busy: isBusy }} disabled={disabled} style={[styles.appleWebButton, disabled && styles.disabledControl]} activeOpacity={disabled ? 1 : 0.78} onPress={() => void handleApplePress()}>
        <FontAwesome name="apple" size={19} color="#ffffff" />
        <Text style={styles.appleWebButtonText}>Continue with Apple</Text>
      </TouchableOpacity>
    );
  }
  return (
    <View style={[styles.appleButtonShell, disabled && styles.disabledControl]} pointerEvents={disabled ? "none" : "auto"}>
      <AppleAuthentication.AppleAuthenticationButton
        testID="auth-apple"
        accessibilityLabel="Continue with Apple"
        buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
        buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
        cornerRadius={8}
        style={styles.appleButton}
        onPress={() => void handleApplePress()}
      />
    </View>
  );
}

type GoogleSignInProps = {
  isBusy: boolean;
  isRegistration: boolean;
  acceptLegalPolicies: boolean;
  setIsBusy: React.Dispatch<React.SetStateAction<boolean>>;
  setStatus: React.Dispatch<React.SetStateAction<string | null>>;
  finishLiveAuthSession: (session: LiveAuthSession) => Promise<void>;
};

function GoogleSignInControl(props: GoogleSignInProps) {
  if (!IS_GOOGLE_AUTH_CONFIGURED) return null;
  if (Platform.OS === "web") return <ConfiguredGoogleSignInButton {...props} />;
  return <GoogleCredentialButton {...props} ready requestCredential={(isCurrent) => requestNativeGoogleCredential({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    iosClientId: GOOGLE_IOS_CLIENT_ID,
  }, isCurrent)} />;
}

function ConfiguredGoogleSignInButton(props: GoogleSignInProps) {
  const { isRegistration, acceptLegalPolicies } = props;
  const requestCredential = useCallback(async (isCurrent: () => boolean): Promise<null> => {
    await startGoogleWebOAuth(isRegistration, acceptLegalPolicies, isCurrent);
    return null;
  }, [isRegistration, acceptLegalPolicies]);
  return <GoogleCredentialButton {...props} ready requestCredential={requestCredential} />;
}

function GoogleCredentialButton({
  isBusy,
  isRegistration,
  acceptLegalPolicies,
  setIsBusy,
  setStatus,
  finishLiveAuthSession,
  ready,
  requestCredential,
}: GoogleSignInProps & {
  ready: boolean;
  requestCredential: (isCurrent: () => boolean) => Promise<GoogleCredential | null>;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const pending = useRef(false);
  const mounted = useRef(true);
  const context = useRef({ isRegistration, acceptLegalPolicies });
  context.current = { isRegistration, acceptLegalPolicies };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const handleGooglePress = useCallback(async () => {
    if (isBusy || pending.current) return;
    if (isRegistration && !acceptLegalPolicies) {
      setStatus("Accept the current policies before creating an account with Google.");
      return;
    }
    if (!ready) {
      setStatus("Google sign-in is not ready yet.");
      return;
    }

    const isCurrent = () => mounted.current && context.current.isRegistration === isRegistration
      && (!isRegistration || context.current.acceptLegalPolicies);
    pending.current = true;
    setIsBusy(true);
    setStatus(null);
    try {
      const credential = await requestCredential(isCurrent).catch(() => {
        throw new Error("Could not sign in with Google");
      });
      if (!credential || !isCurrent()) return;
      const session = await loginWithGoogle(credential.idToken, isRegistration && acceptLegalPolicies, credential.nonce);
      if (isCurrent()) await finishLiveAuthSession(session);
    } catch (error) {
      if (isCurrent()) setStatus(error instanceof Error ? error.message : "Could not sign in with Google");
    } finally {
      pending.current = false;
      if (mounted.current) setIsBusy(false);
    }
  }, [acceptLegalPolicies, finishLiveAuthSession, isBusy, isRegistration, ready, requestCredential, setIsBusy, setStatus]);

  const disabled = isBusy || !ready || (isRegistration && !acceptLegalPolicies);
  return (
    <TouchableOpacity testID="auth-google" accessibilityRole="button" accessibilityLabel="Continue with Google" accessibilityState={{ disabled, busy: isBusy }} aria-disabled={disabled} disabled={disabled} style={[styles.googleButton, disabled && styles.disabledControl]} activeOpacity={disabled ? 1 : 0.78} onPress={handleGooglePress}>
      <FontAwesome name="google" size={17} color={colors.primary} />
      <Text style={styles.googleButtonText}>Continue with Google</Text>
    </TouchableOpacity>
  );
}

const createStyles = (colors: ThemeColors) => {
  const AUTH_INK = colors.foreground;
  const AUTH_PLUM = colors.accent;
  const AUTH_CREAM = colors.primaryButtonText;
  const AUTH_MUTED = colors.mutedForeground;
  const AUTH_LINE = colors.border;
  const AUTH_FIELD = colors.secondary;
  return StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  keyboardScreen: { flex: 1 },
  content: { flexGrow: 1, width: "100%", maxWidth: 720, alignSelf: "center", justifyContent: "flex-start", paddingHorizontal: 0, paddingBottom: 30, gap: 16 },
  brandRow: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 12, marginBottom: 0, paddingHorizontal: 16 },
  startPageButton: { minHeight: 48, borderRadius: 8, borderWidth: 1, borderColor: AUTH_LINE, backgroundColor: colors.card, alignItems: "center", justifyContent: "center", paddingHorizontal: 14 },
  startPageButtonText: { color: colors.primary, fontSize: 12, fontWeight: "800" as const, letterSpacing: 0 },
  adminRecoveryBadge: { minHeight: 40, maxWidth: "100%", borderRadius: 8, borderWidth: 1, borderColor: AUTH_LINE, backgroundColor: colors.secondary, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7, paddingHorizontal: 12, paddingVertical: 8 },
  adminRecoveryBadgeText: { flexShrink: 1, color: colors.primary, fontSize: 12, fontWeight: "800" as const, letterSpacing: 0 },
  recoveryHeader: { gap: 10, paddingHorizontal: 24, paddingTop: 24, paddingBottom: 8 },
  recoveryTitle: { color: AUTH_INK, fontSize: 26, lineHeight: 32, fontWeight: "800" as const, letterSpacing: 0 },
  recoveryBody: { color: AUTH_MUTED, fontSize: 14, lineHeight: 21 },
  heroCard: { gap: 6, paddingTop: 2, paddingBottom: 2 },
  authPhotoFrame: { height: 184, borderRadius: 8, overflow: "hidden", backgroundColor: AUTH_INK, marginBottom: 4 },
  authPhoto: { ...StyleSheet.absoluteFill },
  authPhotoOverlay: { ...StyleSheet.absoluteFill },
  authPhotoBadge: { position: "absolute", left: 14, bottom: 14, minHeight: 34, borderRadius: 999, paddingHorizontal: 12, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.90)" },
  authPhotoBadgeText: { color: AUTH_PLUM, fontSize: 12, fontWeight: "900" as const, letterSpacing: 0 },
  heroIcon: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", marginBottom: 12 },
  title: { color: AUTH_INK, fontSize: 31, lineHeight: 34, fontWeight: "900" as const, textAlign: "center" as const },
  titleItalic: { color: KurdLoveBrand.redDeep, fontStyle: "italic" as const, fontWeight: "900" as const },
  subtitle: { color: AUTH_MUTED, fontSize: 14, lineHeight: 20, marginTop: 2, textAlign: "center" as const },
  heroChips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 2 },
  heroChip: { minHeight: 30, borderRadius: 999, paddingHorizontal: 10, paddingTop: 7, color: KurdLoveBrand.greenDeep, backgroundColor: KurdLoveBrand.greenSoft, fontSize: 10, fontWeight: "900" as const, letterSpacing: 0 },
  cinematicShell: { minHeight: 220, marginHorizontal: 14, borderRadius: 8, overflow: "hidden", backgroundColor: KurdLoveBrand.ink, borderWidth: 1, borderColor: colors.border },
  cinematicShellCompact: { minHeight: 200 },
  cinematicShellLandscape: { minHeight: 148 },
  cinematicImage: { ...StyleSheet.absoluteFill },
  cinematicOverlay: { ...StyleSheet.absoluteFill },
  sceneFlagBand: { position: "absolute", top: 0, left: 0, right: 0, height: 7, flexDirection: "row", overflow: "hidden", pointerEvents: "none" },
  sceneFlagRed: { flex: 1, backgroundColor: KurdLoveBrand.red },
  sceneFlagWhite: { flex: 1, backgroundColor: KurdLoveBrand.surface },
  sceneFlagSun: { width: 28, alignItems: "center", justifyContent: "center", backgroundColor: KurdLoveBrand.sun },
  sceneFlagGreen: { flex: 1, backgroundColor: KurdLoveBrand.green },
  sceneCopy: { flex: 1, justifyContent: "flex-end", paddingHorizontal: 18, paddingBottom: 18, paddingTop: 20, gap: 8 },
  sceneMetaRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  sceneCounter: { color: "#ffffff", fontSize: 12, fontWeight: "900" as const, letterSpacing: 0 },
  sceneLabel: { color: "rgba(255,255,255,0.78)", fontSize: 11, fontWeight: "800" as const, letterSpacing: 0 },
  sceneTitle: { color: "#ffffff", fontSize: 24, lineHeight: 32, fontWeight: "800" as const, maxWidth: 460 },
  sceneBody: { color: "rgba(255,255,255,0.86)", fontSize: 14, lineHeight: 20, fontWeight: "600" as const, maxWidth: 390 },
  sceneProgressTrack: { height: 3, borderRadius: 999, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.22)", marginTop: 3 },
  sceneProgressFill: { height: "100%", borderRadius: 999, backgroundColor: KurdLoveBrand.sun },
  formCard: { gap: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: AUTH_LINE, borderRadius: 8, padding: 16, marginHorizontal: 14 },
  sceneFormStage: { gap: 14 },
  authModeRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 16 },
  authModeText: { flexShrink: 1, color: AUTH_MUTED, fontSize: 12, fontWeight: "700" as const },
  modeLinkButton: { minHeight: 48, minWidth: 48, maxWidth: "100%", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, alignItems: "center", justifyContent: "center", backgroundColor: colors.secondary },
  modeLinkText: { flexShrink: 1, color: colors.primary, fontSize: 12, fontWeight: "800" as const, letterSpacing: 0 },
  chapterActions: { flexDirection: "row", gap: 10, alignItems: "center" },
  chapterSecondaryButton: { minHeight: 54, maxWidth: "40%", borderRadius: 8, borderWidth: 1, borderColor: AUTH_LINE, backgroundColor: colors.secondary, alignItems: "center", justifyContent: "center", paddingHorizontal: 14, paddingVertical: 10 },
  chapterSecondaryText: { color: AUTH_INK, fontSize: 13, fontWeight: "900" as const },
  chapterNextButton: { flex: 1, minHeight: 54, borderRadius: 8, overflow: "hidden" },
  chapterPrimaryButton: { minHeight: 54, borderRadius: 8, overflow: "hidden" },
  modeSwitch: { flexDirection: "row", borderWidth: 1, borderColor: AUTH_LINE, borderRadius: 8, padding: 4, backgroundColor: KurdLoveBrand.surface },
  modeButton: { flex: 1, minHeight: 48, borderRadius: 6, paddingVertical: 12, alignItems: "center", justifyContent: "center", backgroundColor: "transparent" },
  modeButtonSelected: { backgroundColor: KurdLoveBrand.redDeep },
  modeText: { color: KurdLoveBrand.redDeep, fontSize: 13, fontWeight: "900" as const, letterSpacing: 0 },
  modeTextSelected: { color: AUTH_CREAM },
  disabledControl: { opacity: 0.58 },
  hiddenCompatibilityInput: { height: 0, opacity: 0, overflow: "hidden", width: 0 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 2 },
  sectionLabel: { color: colors.primary, fontSize: 12, letterSpacing: 0, fontWeight: "800" as const },
  sectionLine: { flex: 1, height: 1, backgroundColor: AUTH_LINE },
  inputField: { gap: 8 },
  inputLabel: { color: colors.foreground, fontSize: 12, letterSpacing: 0, fontWeight: "800" as const },
  inputShell: { borderWidth: 1, borderColor: AUTH_LINE, backgroundColor: AUTH_FIELD, borderRadius: 8, paddingHorizontal: 13, minHeight: 54, flexDirection: "row", alignItems: "center", gap: 10 },
  input: { flex: 1, minWidth: 0, minHeight: 48, color: AUTH_INK, fontSize: 16, outlineStyle: "none" as never },
  credentialInput: { writingDirection: "ltr", textAlign: "left" },
  passwordHint: { color: AUTH_MUTED, fontSize: 12, lineHeight: 17 },
  displayNameNotice: { gap: 4, paddingHorizontal: 2 },
  displayNameNoticeText: { color: colors.mutedForeground, fontSize: 12, lineHeight: 18, fontWeight: "600" as const },
  displayNameNoticeKurdish: { color: AUTH_MUTED, fontSize: 13, lineHeight: 21, fontWeight: "700" as const, textAlign: "right" as const, writingDirection: "rtl" as const },
  genderRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  genderOption: { flexGrow: 1, minHeight: 52, borderWidth: 1, borderColor: AUTH_LINE, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7, backgroundColor: colors.secondary },
  genderOptionSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  genderText: { color: AUTH_INK, fontSize: 13, fontWeight: "900" as const, letterSpacing: 0 },
  genderTextSelected: { color: AUTH_CREAM },
  googleArea: { gap: 10 },
  appleButtonShell: { width: "100%", height: 52 },
  appleButton: { width: "100%", height: 52 },
  appleWebButton: { minHeight: 52, borderRadius: 8, backgroundColor: "#000000", paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  appleWebButtonText: { color: "#ffffff", fontSize: 14, fontWeight: "900" as const },
  googleButton: { minHeight: 52, borderRadius: 8, borderWidth: 1, borderColor: AUTH_LINE, backgroundColor: colors.secondary, paddingHorizontal: 14, paddingVertical: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  googleButtonText: { color: AUTH_INK, fontSize: 14, fontWeight: "900" as const },
  legalConsentSection: { gap: 10, paddingTop: 2 },
  legalConsentRow: { minHeight: 48, flexDirection: "row", alignItems: "flex-start", gap: 10 },
  legalCheckbox: { width: 24, height: 24, borderRadius: 6, borderWidth: 1, borderColor: AUTH_LINE, backgroundColor: colors.secondary, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  legalCheckboxSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  legalConsentText: { flex: 1, color: AUTH_INK, fontSize: 13, lineHeight: 20, fontWeight: "500" as const },
  legalReviewButton: { minHeight: 48, alignItems: "flex-start", justifyContent: "center", paddingStart: 34 },
  legalReviewText: { color: colors.primary, fontSize: 12, fontWeight: "800" as const },
  legalPolicyList: { gap: 10, borderTopWidth: 1, borderTopColor: AUTH_LINE, paddingTop: 12 },
  legalPolicyItem: { gap: 3 },
  legalPolicyTitle: { color: AUTH_INK, fontSize: 12, fontWeight: "900" as const },
  legalPolicySummary: { color: AUTH_MUTED, fontSize: 11, lineHeight: 16, fontWeight: "600" as const },
  authDivider: { flexDirection: "row", alignItems: "center", gap: 10 },
  authDividerLine: { flex: 1, height: 1, backgroundColor: AUTH_LINE },
  authDividerText: { color: AUTH_MUTED, fontSize: 10, fontWeight: "900" as const, letterSpacing: 0 },
  statusText: { fontSize: 12, fontWeight: "800" as const, lineHeight: 17 },
  draftNotice: { fontSize: 12, lineHeight: 20, color: colors.mutedForeground },
  submitButton: { minHeight: 54, borderRadius: 8, overflow: "hidden" },
  submitButtonGradient: { flexGrow: 1, minHeight: 54, paddingHorizontal: 12, paddingVertical: 12, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 9 },
  submitButtonDisabled: { opacity: 0.76 },
  recoveryActions: { gap: 10 },
  recoveryLinkButton: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  recoveryComplete: { alignItems: "center", gap: 10, paddingHorizontal: 10, paddingVertical: 12 },
  recoveryCompleteIcon: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: colors.secondary },
  recoveryCompleteTitle: { color: AUTH_INK, fontSize: 20, lineHeight: 25, fontWeight: "900" as const, textAlign: "center" as const },
  recoveryCompleteBody: { color: AUTH_MUTED, fontSize: 13, lineHeight: 20, fontWeight: "600" as const, textAlign: "center" as const, maxWidth: 430 },
  submitText: { flexShrink: 1, color: AUTH_CREAM, fontSize: 14, lineHeight: 22, fontWeight: "800" as const, textAlign: "center", letterSpacing: 0 },
  });
};
