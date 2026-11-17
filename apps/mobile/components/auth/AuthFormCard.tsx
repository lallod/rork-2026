import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { CardSurface } from "@/components/common/CardSurface";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import type { ProfileGender } from "@/types";

const GENDER_OPTIONS: { label: string; value: ProfileGender }[] = [
  { label: "Woman", value: "female" },
  { label: "Man", value: "male" },
  { label: "Non-binary", value: "non-binary" }
];

type AuthFormCardProps = {
  mode: "login" | "signup";
  displayName: string;
  gender: ProfileGender;
  email: string;
  password: string;
  loading: boolean;
  error?: string | null;
  onModeChange: (mode: "login" | "signup") => void;
  onDisplayNameChange: (value: string) => void;
  onGenderChange: (value: ProfileGender) => void;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onSubmit: () => void;
};

export function AuthFormCard({
  mode,
  displayName,
  gender,
  email,
  password,
  loading,
  error,
  onModeChange,
  onDisplayNameChange,
  onGenderChange,
  onEmailChange,
  onPasswordChange,
  onSubmit
}: AuthFormCardProps) {
  const { colors, palette } = useThemeV2();
  const hasValidEmail = email.trim().includes("@");
  const canSubmit =
    mode === "login"
      ? hasValidEmail && password.length > 0
      : displayName.trim().length >= 2 && hasValidEmail && password.length >= 8;

  return (
    <CardSurface backgroundColor={colors.panelStrong} borderColor={colors.border} padding={16} gap={12}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text style={[styles.title, { color: colors.text }]}>{mode === "login" ? "Enter KurdLove" : "Create your profile"}</Text>
          <Text style={[styles.subtitle, { color: colors.muted }]}>Sign in or create an account to personalize dating, services, events, and community discovery.</Text>
        </View>
        <BadgeLabel label="Account access" textColor={palette.ice} backgroundColor="rgba(255,255,255,0.06)" borderColor={colors.border} />
      </View>
      <View style={[styles.toggleRow, { backgroundColor: "rgba(255,255,255,0.04)" }]}>
        <Pressable
          testID="auth-mode-login"
          accessibilityRole="tab"
          accessibilityLabel="Login mode"
          accessibilityState={{ selected: mode === "login", disabled: loading }}
          disabled={loading}
          style={[styles.toggle, mode === "login" && styles.toggleActive, mode === "login" ? { backgroundColor: palette.coral } : null, loading && styles.disabledControl]}
          onPress={() => onModeChange("login")}
        >
          <Text style={[styles.toggleText, { color: colors.muted }, mode === "login" && styles.toggleTextActive]}>Login</Text>
        </Pressable>
        <Pressable
          testID="auth-mode-signup"
          accessibilityRole="tab"
          accessibilityLabel="Sign up mode"
          accessibilityState={{ selected: mode === "signup", disabled: loading }}
          disabled={loading}
          style={[styles.toggle, mode === "signup" && styles.toggleActive, mode === "signup" ? { backgroundColor: palette.coral } : null, loading && styles.disabledControl]}
          onPress={() => onModeChange("signup")}
        >
          <Text style={[styles.toggleText, { color: colors.muted }, mode === "signup" && styles.toggleTextActive]}>Sign up</Text>
        </Pressable>
      </View>
      {mode === "signup" ? (
        <>
          <TextInput
            testID="auth-display-name"
            accessibilityLabel="Display name"
            value={displayName}
            onChangeText={loading ? () => {} : onDisplayNameChange}
            placeholder="Display name"
            editable={!loading}
            accessibilityState={{ disabled: loading }}
            style={[styles.input, { backgroundColor: colors.backgroundElevated, color: colors.text, borderColor: colors.border }, loading && styles.disabledControl]}
            placeholderTextColor={colors.muted}
            maxLength={80}
          />
          <View style={styles.genderGroup}>
            <Text style={[styles.genderLabel, { color: colors.muted }]}>Gender</Text>
            <View style={styles.genderRow}>
              {GENDER_OPTIONS.map((option) => {
                const selected = option.value === gender;
                return (
                  <Pressable
                    key={option.value}
                    testID={`auth-gender-${option.value}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Select ${option.label}`}
                    accessibilityState={{ selected, disabled: loading }}
                    disabled={loading}
                    style={[
                      styles.genderOption,
                      {
                        backgroundColor: selected ? palette.coral : colors.backgroundElevated,
                        borderColor: selected ? palette.coral : colors.border
                      },
                      loading && styles.disabledControl
                    ]}
                    onPress={() => onGenderChange(option.value)}
                  >
                    <Text style={[styles.genderText, { color: selected ? "#FFFFFF" : colors.text }]}>{option.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </>
      ) : null}
      <TextInput testID="auth-email" accessibilityLabel="Email" value={email} onChangeText={loading ? () => {} : onEmailChange} placeholder="Email" style={[styles.input, { backgroundColor: colors.backgroundElevated, color: colors.text, borderColor: colors.border }, loading && styles.disabledControl]} placeholderTextColor={colors.muted} autoCapitalize="none" maxLength={254} editable={!loading} accessibilityState={{ disabled: loading }} />
      <TextInput testID="auth-password" accessibilityLabel="Password" value={password} onChangeText={loading ? () => {} : onPasswordChange} placeholder="Password" style={[styles.input, { backgroundColor: colors.backgroundElevated, color: colors.text, borderColor: colors.border }, loading && styles.disabledControl]} placeholderTextColor={colors.muted} secureTextEntry maxLength={128} editable={!loading} accessibilityState={{ disabled: loading }} />
      {error ? (
        <View style={[styles.errorBox, { backgroundColor: "rgba(255, 92, 92, 0.12)", borderColor: "rgba(255, 92, 92, 0.28)" }]}>
          <Text style={[styles.errorText, { color: "#FFD3D3" }]}>{error}</Text>
        </View>
      ) : null}
      <ActionPillButton
        label={loading ? "Please wait" : mode === "login" ? "Enter KurdLove" : "Create account"}
        onPress={() => {
          if (!canSubmit) {
            return;
          }
          onSubmit();
        }}
        backgroundColor={palette.coral}
        textColor="#FFF8F0"
        disabled={loading || !canSubmit}
        busy={loading}
        minHeight={52}
        fontSize={14}
        testID="auth-submit"
      />
      <Text style={[styles.helper, { color: colors.muted }]}>
        Login connects to the API when configured and keeps your session available on this device when offline.
      </Text>
    </CardSurface>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12
  },
  headerCopy: {
    flex: 1,
    gap: 4
  },
  title: {
    fontSize: 18,
    fontWeight: "800"
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19
  },
  toggleRow: {
    flexDirection: "row",
    borderRadius: 999,
    padding: 4,
    marginBottom: 6
  },
  toggle: {
    flex: 1,
    borderRadius: 999,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center"
  },
  toggleActive: {
  },
  toggleText: {
    fontWeight: "700"
  },
  toggleTextActive: {
    color: "#FFFFFF"
  },
  input: {
    minHeight: 52,
    borderRadius: 18,
    paddingHorizontal: 14,
    borderWidth: 1,
  },
  genderGroup: {
    gap: 8
  },
  genderLabel: {
    fontSize: 12,
    fontWeight: "800"
  },
  genderRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  },
  genderOption: {
    flexGrow: 1,
    borderWidth: 1,
    borderRadius: 16,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12
  },
  genderText: {
    fontSize: 12,
    fontWeight: "800"
  },
  disabledControl: {
    opacity: 0.62
  },
  errorBox: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10
  },
  errorText: {
    fontSize: 13,
    fontWeight: "700",
    lineHeight: 18
  },
  helper: {
    lineHeight: 20,
    fontSize: 13
  }
});
