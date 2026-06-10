import React, { useCallback, useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { ArrowRight, Calendar, Image as ImageIcon, ImagePlus, Lock, LogIn, Mail, UserPlus } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import { loginLiveUser, registerLiveUser } from "@/lib/api/auth";
import { fetchLiveCurrentUser, updateLiveCurrentUserProfile } from "@/lib/api/profiles";
import { queryKeys } from "@/lib/api/queryKeys";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { pickImageUris } from "@/lib/media/imagePicker";
import { isHttpUrl, isImageReference } from "@/lib/validation/urls";
import { uploadImageReference } from "@/lib/media/uploadMedia";
import { showAppAlert } from "@/lib/ui/alerts";

type AuthMode = "login" | "register";
type ProfileGender = "female" | "male" | "non-binary";

const GENDER_OPTIONS: { label: string; value: ProfileGender }[] = [
  { label: "Woman", value: "female" },
  { label: "Man", value: "male" },
  { label: "Non-binary", value: "non-binary" },
];
const ALLOW_DEMO_ACCESS = process.env.EXPO_PUBLIC_ALLOW_DEMO_ACCESS === "true";
const ALLOW_DEMO_SKIP = (process.env.NODE_ENV !== "production" || ALLOW_DEMO_ACCESS) && process.env.EXPO_PUBLIC_REQUIRE_AUTH !== "true";

export default function AuthScreen() {
  const { colors } = useTheme();
  const { setDataSourceMode } = useAppAccess();
  const params = useLocalSearchParams<{ mode?: string }>();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<AuthMode>(params.mode === "login" ? "login" : "register");
  const [displayName, setDisplayName] = useState("");
  const [gender, setGender] = useState<ProfileGender>("female");
  const [age, setAge] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isPickingPhoto, setIsPickingPhoto] = useState(false);

  const isRegister = mode === "register";
  const parsedAge = Number.parseInt(age, 10);
  const hasValidAge = Number.isFinite(parsedAge) && parsedAge >= 18 && parsedAge <= 100;
  const trimmedPhotoUrl = photoUrl.trim();
  const hasValidPhotoUrl = !trimmedPhotoUrl || isImageReference(trimmedPhotoUrl);
  const canSubmit = useMemo(
    () => email.trim().includes("@")
      && password.length >= 8
      && (!isRegister || (displayName.trim().length >= 2 && hasValidAge && hasValidPhotoUrl)),
    [displayName, email, hasValidAge, hasValidPhotoUrl, isRegister, password],
  );
  const isErrorStatus = status
    ? /could not|failed|invalid|required|already|must|error/i.test(status)
    : false;

  const pickProfilePhoto = useCallback(async () => {
    if (isPickingPhoto || isBusy) return;

    setIsPickingPhoto(true);
    try {
      const pickedUris = await pickImageUris({
        allowsEditing: true,
        aspect: [1, 1],
        errorMessage: "Could not open your photo library. You can still paste an image URL.",
        errorTitle: "Could not choose photo",
        permissionMessage: "Allow photo access to choose a profile photo from your device. You can still paste an image URL.",
        selectionLimit: 1,
      });
      if (pickedUris[0]) {
        setPhotoUrl(pickedUris[0]);
      }
    } finally {
      setIsPickingPhoto(false);
    }
  }, [isBusy, isPickingPhoto]);

  const handleSubmit = async () => {
    if (!canSubmit || isBusy) return;
    setIsBusy(true);
    setStatus(null);
    try {
      if (isRegister) {
        await registerLiveUser(email.trim(), password, displayName.trim(), gender, { age: parsedAge, photoUrl: isHttpUrl(trimmedPhotoUrl) ? trimmedPhotoUrl : undefined });
        setDataSourceMode("live");
        if (trimmedPhotoUrl) {
          try {
            setStatus("Uploading profile photo...");
            const uploadedPhotoUrl = await uploadImageReference(trimmedPhotoUrl);
            await updateLiveCurrentUserProfile({ avatar: uploadedPhotoUrl, photos: [uploadedPhotoUrl] });
          } catch {
            setStatus("Account created. Profile photo upload failed, but you can add it again in Edit Profile.");
            showAppAlert("Profile photo not synced", "Your account was created, but the profile photo upload failed. Add it again in Edit Profile.");
          }
        }
        await queryClient.fetchQuery({ queryKey: queryKeys.profiles.currentUser, queryFn: fetchLiveCurrentUser, staleTime: 0 });
        await queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live });
        setStatus("Account created. Complete your profile next.");
        router.replace("/onboarding-profile" as never);
        return;
      }

      const session = await loginLiveUser(email.trim(), password);
      setDataSourceMode("live");
      await queryClient.fetchQuery({ queryKey: queryKeys.profiles.currentUser, queryFn: fetchLiveCurrentUser, staleTime: 0 });
      await queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live });
      setStatus("Signed in");
      router.replace((session.user.onboardingComplete ? "/" : "/onboarding-profile") as never);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not sign in");
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: colors.background }]} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.brandRow}>
          <AppBrandBadge />
        </View>

        <View style={[styles.heroCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={[styles.heroIcon, { backgroundColor: colors.primary + "16" }]}>
            {isRegister ? <UserPlus size={25} color={colors.primary} /> : <LogIn size={25} color={colors.primary} />}
          </View>
          <Text style={[styles.title, { color: colors.foreground }]}>{isRegister ? "Create your account" : "Welcome back"}</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            {isRegister
              ? "Start with a real profile, then finish your dating and community details."
              : "Sign in to continue with your profile, chat, services, and events."}
          </Text>
        </View>

        <View style={[styles.formCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={[styles.modeSwitch, { backgroundColor: colors.secondary }]}>
            {(["register", "login"] as const).map((item) => {
              const selected = mode === item;
              return (
                <TouchableOpacity key={item} testID={`auth-mode-${item}`} accessibilityRole="radio" accessibilityLabel={item === "register" ? "Register mode" : "Login mode"} accessibilityState={{ checked: selected, disabled: isBusy, busy: isBusy }} aria-checked={selected} aria-disabled={isBusy} disabled={isBusy} style={[styles.modeButton, selected && { backgroundColor: colors.primary }, isBusy && styles.disabledControl]} activeOpacity={isBusy ? 1 : 0.75} onPress={() => setMode(item)}>
                  <Text style={[styles.modeText, { color: selected ? colors.primaryButtonText : colors.mutedForeground }]}>{item === "register" ? "Register" : "Login"}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {isRegister ? (
            <>
              <View style={styles.inputField}>
                <Text style={[styles.inputLabel, { color: colors.foreground }]}>Display name</Text>
                <View style={[styles.inputShell, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                  <UserPlus size={17} color={colors.mutedForeground} />
            <TextInput testID="auth-display-name" accessibilityLabel="Display name" accessibilityState={{ disabled: isBusy, busy: isBusy }} aria-disabled={isBusy} editable={!isBusy} style={[styles.input, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]} value={displayName} onChangeText={isBusy ? () => {} : setDisplayName} placeholder="Your name" placeholderTextColor={colors.mutedForeground} autoCapitalize="words" maxLength={80} />
                </View>
              </View>
              <View style={styles.inputField}>
                <Text style={[styles.inputLabel, { color: colors.foreground }]}>Gender</Text>
                <View style={styles.genderRow}>
                  {GENDER_OPTIONS.map((option) => {
                    const selected = option.value === gender;
                    return (
                      <TouchableOpacity key={option.value} testID={`auth-gender-${option.value}`} accessibilityRole="radio" accessibilityLabel={`Gender ${option.label}`} accessibilityState={{ checked: selected, disabled: isBusy, busy: isBusy }} aria-checked={selected} aria-disabled={isBusy} disabled={isBusy} style={[styles.genderOption, { backgroundColor: selected ? colors.primary : colors.secondary, borderColor: selected ? colors.primary : colors.border }, isBusy && styles.disabledControl]} activeOpacity={isBusy ? 1 : 0.75} onPress={() => setGender(option.value)}>
                        <Text style={[styles.genderText, { color: selected ? colors.primaryButtonText : colors.primary }]}>{option.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
              <View style={styles.inputField}>
                <Text style={[styles.inputLabel, { color: colors.foreground }]}>Age</Text>
                <View style={[styles.inputShell, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                  <Calendar size={17} color={colors.mutedForeground} />
            <TextInput testID="auth-age" accessibilityLabel="Age" accessibilityState={{ disabled: isBusy, busy: isBusy }} aria-disabled={isBusy} editable={!isBusy} style={[styles.input, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]} value={age} onChangeText={isBusy ? () => {} : (value) => setAge(value.replace(/\D/g, "").slice(0, 3))} placeholder="18-100" placeholderTextColor={colors.mutedForeground} keyboardType="number-pad" maxLength={3} />
                </View>
              </View>
              <View style={styles.inputField}>
                <Text style={[styles.inputLabel, { color: colors.foreground }]}>Profile photo</Text>
                {trimmedPhotoUrl ? (
                  <View style={[styles.photoPreviewRow, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                    <Image source={{ uri: trimmedPhotoUrl }} style={styles.photoPreview} contentFit="cover" />
                    <View style={styles.photoPreviewCopy}>
                      <Text style={[styles.photoPreviewTitle, { color: colors.foreground }]}>Photo selected</Text>
                      <Text style={[styles.photoPreviewHint, { color: colors.mutedForeground }]} numberOfLines={1}>{trimmedPhotoUrl}</Text>
                    </View>
                  </View>
                ) : null}
                <TouchableOpacity testID="auth-pick-photo" accessibilityRole="button" accessibilityLabel="Choose profile photo from device" accessibilityState={{ disabled: isPickingPhoto || isBusy, busy: isPickingPhoto }} aria-disabled={isPickingPhoto || isBusy} style={[styles.pickPhotoButton, { backgroundColor: colors.primary }, (isPickingPhoto || isBusy) && { opacity: 0.64 }]} activeOpacity={isPickingPhoto || isBusy ? 1 : 0.75} onPress={pickProfilePhoto} disabled={isPickingPhoto || isBusy}>
                  <ImagePlus size={17} color={colors.primaryButtonText} />
                  <Text style={[styles.pickPhotoButtonText, { color: colors.primaryButtonText }]}>{isPickingPhoto ? "Opening..." : "Choose photo"}</Text>
                </TouchableOpacity>
                <View style={[styles.inputShell, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                  <ImageIcon size={17} color={colors.mutedForeground} />
            <TextInput testID="auth-photo-url" accessibilityLabel="Optional public image URL" accessibilityState={{ disabled: isBusy || isPickingPhoto, busy: isBusy || isPickingPhoto }} aria-disabled={isBusy || isPickingPhoto} editable={!isBusy && !isPickingPhoto} style={[styles.input, { color: colors.foreground }, (isBusy || isPickingPhoto) && styles.disabledControl, WEB_TEXT_INPUT_RESET]} value={photoUrl} onChangeText={isBusy || isPickingPhoto ? () => {} : setPhotoUrl} placeholder="Optional image URL" placeholderTextColor={colors.mutedForeground} autoCapitalize="none" autoCorrect={false} maxLength={4000} />
                </View>
                <Text style={[styles.inputHint, { color: hasValidPhotoUrl ? colors.mutedForeground : colors.destructive }]}>
                  {hasValidPhotoUrl ? "Optional. Choose from your device, paste a public image URL, or add photos later." : "Use a valid image URL or choose a photo from your device."}
                </Text>
              </View>
            </>
          ) : null}

          <View style={styles.inputField}>
            <Text style={[styles.inputLabel, { color: colors.foreground }]}>Email</Text>
            <View style={[styles.inputShell, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
              <Mail size={17} color={colors.mutedForeground} />
            <TextInput testID="auth-email" accessibilityLabel="Email address" accessibilityState={{ disabled: isBusy, busy: isBusy }} aria-disabled={isBusy} editable={!isBusy} style={[styles.input, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]} value={email} onChangeText={isBusy ? () => {} : setEmail} placeholder="you@example.com" placeholderTextColor={colors.mutedForeground} autoCapitalize="none" keyboardType="email-address" maxLength={254} />
            </View>
          </View>

          <View style={styles.inputField}>
            <Text style={[styles.inputLabel, { color: colors.foreground }]}>Password</Text>
            <View style={[styles.inputShell, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
              <Lock size={17} color={colors.mutedForeground} />
            <TextInput testID="auth-password" accessibilityLabel="Password" accessibilityState={{ disabled: isBusy, busy: isBusy }} aria-disabled={isBusy} editable={!isBusy} style={[styles.input, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]} value={password} onChangeText={isBusy ? () => {} : setPassword} placeholder="Minimum 8 characters" placeholderTextColor={colors.mutedForeground} secureTextEntry maxLength={128} />
            </View>
          </View>

          {status ? <Text style={[styles.statusText, { color: isErrorStatus ? colors.destructive : colors.success }]}>{status}</Text> : null}

          <TouchableOpacity testID="auth-submit" accessibilityRole="button" accessibilityLabel={isRegister ? "Create account" : "Sign in"} accessibilityState={{ disabled: !canSubmit || isBusy, busy: isBusy }} aria-disabled={!canSubmit || isBusy} style={[styles.submitButton, { backgroundColor: canSubmit && !isBusy ? colors.primary : colors.border }]} activeOpacity={!canSubmit || isBusy ? 1 : 0.78} disabled={!canSubmit || isBusy} onPress={handleSubmit}>
            <Text style={[styles.submitText, { color: colors.primaryButtonText }]}>{isBusy ? "Please wait..." : isRegister ? "Create account" : "Sign in"}</Text>
            <ArrowRight size={17} color={colors.primaryButtonText} />
          </TouchableOpacity>
        </View>

        {ALLOW_DEMO_SKIP ? (
          <TouchableOpacity
            testID="auth-skip"
            accessibilityRole="button"
            accessibilityLabel="Continue to KurdLove"
            accessibilityState={{ disabled: isBusy, busy: isBusy }}
            aria-disabled={isBusy}
            disabled={isBusy}
            style={[styles.skipButton, isBusy && styles.disabledControl]}
            activeOpacity={isBusy ? 1 : 0.75}
            onPress={() => {
              setDataSourceMode("demo");
              router.replace("/");
            }}
          >
            <Text style={[styles.skipText, { color: colors.mutedForeground }]}>Continue to KurdLove</Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "center", padding: 18, gap: 14 },
  brandRow: { alignItems: "center", marginBottom: 6 },
  heroCard: { borderWidth: 1, borderRadius: 24, padding: 20, alignItems: "center" },
  heroIcon: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", marginBottom: 12 },
  title: { fontSize: 24, fontWeight: "900" as const, textAlign: "center" as const },
  subtitle: { fontSize: 13, lineHeight: 19, textAlign: "center" as const, marginTop: 7 },
  formCard: { borderWidth: 1, borderRadius: 22, padding: 14, gap: 13 },
  modeSwitch: { flexDirection: "row", borderRadius: 18, padding: 4, gap: 4 },
  modeButton: { flex: 1, minHeight: 44, borderRadius: 18, paddingVertical: 11, alignItems: "center", justifyContent: "center" },
  modeText: { fontSize: 13, fontWeight: "900" as const },
  disabledControl: { opacity: 0.58 },
  inputField: { gap: 7 },
  inputLabel: { fontSize: 12, fontWeight: "900" as const },
  inputShell: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 17, paddingHorizontal: 12, minHeight: 48, flexDirection: "row", alignItems: "center", gap: 9 },
  input: { flex: 1, minHeight: 44, fontSize: 14, outlineStyle: "none" as never },
  inputHint: { fontSize: 11, lineHeight: 15, fontWeight: "700" as const },
  photoPreviewRow: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 8, flexDirection: "row", alignItems: "center", gap: 10 },
  photoPreview: { width: 52, height: 52, borderRadius: 26 },
  photoPreviewCopy: { flex: 1, minWidth: 0 },
  photoPreviewTitle: { fontSize: 13, fontWeight: "900" as const },
  photoPreviewHint: { fontSize: 11, fontWeight: "700" as const, marginTop: 3 },
  pickPhotoButton: { minHeight: 46, borderRadius: 18, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  pickPhotoButtonText: { fontSize: 13, fontWeight: "900" as const },
  genderRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  genderOption: { flexGrow: 1, minHeight: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 10, alignItems: "center", justifyContent: "center" },
  genderText: { fontSize: 12, fontWeight: "900" as const },
  statusText: { fontSize: 12, fontWeight: "800" as const, lineHeight: 17 },
  submitButton: { minHeight: 48, borderRadius: 18, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 },
  submitText: { fontSize: 14, fontWeight: "900" as const },
  skipButton: { minHeight: 36, alignItems: "center", justifyContent: "center", paddingVertical: 8 },
  skipText: { fontSize: 13, fontWeight: "800" as const },
});
