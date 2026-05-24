import React, { useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Lock, LogIn, Mail, UserPlus } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import { loginLiveUser, registerLiveUser } from "@/lib/api/auth";
import { queryKeys } from "@/lib/api/queryKeys";
import { currentUser as mockCurrentUser } from "@/mocks/users";
import { fetchLocalCurrentUser, saveLocalCurrentUser } from "@/lib/profiles/localCurrentUser";

type AuthMode = "login" | "register";
type ProfileGender = "female" | "male" | "non-binary";

const GENDER_OPTIONS: { label: string; value: ProfileGender }[] = [
  { label: "Woman", value: "female" },
  { label: "Man", value: "male" },
  { label: "Non-binary", value: "non-binary" },
];

export default function AuthScreen() {
  const { colors } = useTheme();
  const { dataSourceMode, setDataSourceMode } = useAppAccess();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<AuthMode>("register");
  const [displayName, setDisplayName] = useState("");
  const [gender, setGender] = useState<ProfileGender>("female");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const isRegister = mode === "register";
  const isLiveMode = dataSourceMode === "live";
  const canSubmit = useMemo(() => email.trim().includes("@") && password.length >= 8 && (!isRegister || displayName.trim().length >= 2), [displayName, email, isRegister, password]);

  const handleSubmit = async () => {
    if (!canSubmit || isBusy) return;
    setIsBusy(true);
    setStatus(null);
    try {
      if (!isLiveMode) {
        if (isRegister) {
          const localUser = {
            ...mockCurrentUser,
            id: "me",
            name: displayName.trim(),
            gender,
            verified: false,
            premium: false,
            online: true,
            lastActive: "Now",
          };
          await saveLocalCurrentUser(localUser);
          queryClient.setQueryData(queryKeys.profiles.localCurrentUser, localUser);
          setStatus("Preview account created. Complete your profile next.");
          router.replace("/edit-profile");
          return;
        }

        const localUser = await fetchLocalCurrentUser();
        queryClient.setQueryData(queryKeys.profiles.localCurrentUser, localUser);
        setStatus("Signed in to KurdLove");
        router.replace("/");
        return;
      }

      if (isRegister) {
        await registerLiveUser(email.trim(), password, displayName.trim(), gender);
        await queryClient.invalidateQueries({ queryKey: queryKeys.profiles.currentUser });
        await queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live });
        setStatus("Account created. Complete your profile next.");
        router.replace("/edit-profile");
        return;
      }

      await loginLiveUser(email.trim(), password);
      await queryClient.invalidateQueries({ queryKey: queryKeys.profiles.currentUser });
      await queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live });
      setStatus("Signed in");
      router.replace("/");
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
              : isLiveMode
                ? "Sign in to continue with live profile, chat, services, and events."
                : "Sign in to continue with KurdLove."}
          </Text>
        </View>

        <View style={[styles.formCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={[styles.modeSwitch, { backgroundColor: colors.secondary }]}>
            {(["register", "login"] as const).map((item) => {
              const selected = mode === item;
              return (
                <TouchableOpacity key={item} testID={`auth-mode-${item}`} style={[styles.modeButton, selected && { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => setMode(item)}>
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
                  <TextInput testID="auth-display-name" style={[styles.input, { color: colors.foreground }]} value={displayName} onChangeText={setDisplayName} placeholder="Your name" placeholderTextColor={colors.mutedForeground} autoCapitalize="words" />
                </View>
              </View>
              <View style={styles.inputField}>
                <Text style={[styles.inputLabel, { color: colors.foreground }]}>Gender</Text>
                <View style={styles.genderRow}>
                  {GENDER_OPTIONS.map((option) => {
                    const selected = option.value === gender;
                    return (
                      <TouchableOpacity key={option.value} testID={`auth-gender-${option.value}`} style={[styles.genderOption, { backgroundColor: selected ? colors.primary : colors.secondary, borderColor: selected ? colors.primary : colors.border }]} activeOpacity={0.75} onPress={() => setGender(option.value)}>
                        <Text style={[styles.genderText, { color: selected ? colors.primaryButtonText : colors.primary }]}>{option.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            </>
          ) : null}

          <View style={styles.inputField}>
            <Text style={[styles.inputLabel, { color: colors.foreground }]}>Email</Text>
            <View style={[styles.inputShell, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
              <Mail size={17} color={colors.mutedForeground} />
              <TextInput testID="auth-email" style={[styles.input, { color: colors.foreground }]} value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor={colors.mutedForeground} autoCapitalize="none" keyboardType="email-address" />
            </View>
          </View>

          <View style={styles.inputField}>
            <Text style={[styles.inputLabel, { color: colors.foreground }]}>Password</Text>
            <View style={[styles.inputShell, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
              <Lock size={17} color={colors.mutedForeground} />
              <TextInput testID="auth-password" style={[styles.input, { color: colors.foreground }]} value={password} onChangeText={setPassword} placeholder="Minimum 8 characters" placeholderTextColor={colors.mutedForeground} secureTextEntry />
            </View>
          </View>

          {status ? <Text style={[styles.statusText, { color: status.toLowerCase().includes("could not") || status.toLowerCase().includes("failed") ? colors.destructive : colors.success }]}>{status}</Text> : null}

          <TouchableOpacity testID="auth-submit" accessibilityLabel={isRegister ? "Create account" : "Sign in"} accessibilityState={{ disabled: !canSubmit || isBusy }} style={[styles.submitButton, { backgroundColor: canSubmit ? colors.primary : colors.border }]} activeOpacity={0.78} disabled={!canSubmit || isBusy} onPress={handleSubmit}>
            <Text style={[styles.submitText, { color: colors.primaryButtonText }]}>{isBusy ? "Please wait..." : isRegister ? "Create account" : "Sign in"}</Text>
            <ArrowRight size={17} color={colors.primaryButtonText} />
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          testID="auth-skip"
          style={styles.skipButton}
          activeOpacity={0.75}
          onPress={() => {
            setDataSourceMode("demo");
            router.replace("/");
          }}
        >
          <Text style={[styles.skipText, { color: colors.mutedForeground }]}>Continue to KurdLove</Text>
        </TouchableOpacity>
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
  modeButton: { flex: 1, borderRadius: 14, paddingVertical: 10, alignItems: "center" },
  modeText: { fontSize: 13, fontWeight: "900" as const },
  inputField: { gap: 7 },
  inputLabel: { fontSize: 12, fontWeight: "900" as const },
  inputShell: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 17, paddingHorizontal: 12, minHeight: 48, flexDirection: "row", alignItems: "center", gap: 9 },
  input: { flex: 1, fontSize: 14, outlineStyle: "none" as never },
  genderRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  genderOption: { flexGrow: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, alignItems: "center" },
  genderText: { fontSize: 12, fontWeight: "900" as const },
  statusText: { fontSize: 12, fontWeight: "800" as const, lineHeight: 17 },
  submitButton: { minHeight: 48, borderRadius: 18, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 },
  submitText: { fontSize: 14, fontWeight: "900" as const },
  skipButton: { alignItems: "center", paddingVertical: 8 },
  skipText: { fontSize: 13, fontWeight: "800" as const },
});
