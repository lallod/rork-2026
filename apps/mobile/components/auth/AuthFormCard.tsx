import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { CardSurface } from "@/components/common/CardSurface";
import { useThemeV2 } from "@/hooks/use-theme-v2";

type AuthFormCardProps = {
  mode: "login" | "signup";
  displayName: string;
  email: string;
  password: string;
  loading: boolean;
  error?: string | null;
  onModeChange: (mode: "login" | "signup") => void;
  onDisplayNameChange: (value: string) => void;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onSubmit: () => void;
};

export function AuthFormCard({
  mode,
  displayName,
  email,
  password,
  loading,
  error,
  onModeChange,
  onDisplayNameChange,
  onEmailChange,
  onPasswordChange,
  onSubmit
}: AuthFormCardProps) {
  const { colors, palette } = useThemeV2();

  return (
    <CardSurface backgroundColor={colors.panelStrong} borderColor={colors.border} padding={16} gap={12}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text style={[styles.title, { color: colors.text }]}>{mode === "login" ? "Enter KurdLove" : "Create your profile"}</Text>
          <Text style={[styles.subtitle, { color: colors.muted }]}>Use the current beta sign-in flow while the full account experience continues to mature.</Text>
        </View>
        <BadgeLabel label="Preview auth" textColor={palette.ice} backgroundColor="rgba(255,255,255,0.06)" borderColor={colors.border} />
      </View>
      <View style={[styles.toggleRow, { backgroundColor: "rgba(255,255,255,0.04)" }]}>
        <Pressable style={[styles.toggle, mode === "login" && styles.toggleActive, mode === "login" ? { backgroundColor: palette.coral } : null]} onPress={() => onModeChange("login")}>
          <Text style={[styles.toggleText, { color: colors.muted }, mode === "login" && styles.toggleTextActive]}>Login</Text>
        </Pressable>
        <Pressable style={[styles.toggle, mode === "signup" && styles.toggleActive, mode === "signup" ? { backgroundColor: palette.coral } : null]} onPress={() => onModeChange("signup")}>
          <Text style={[styles.toggleText, { color: colors.muted }, mode === "signup" && styles.toggleTextActive]}>Sign up</Text>
        </Pressable>
      </View>
      {mode === "signup" ? (
        <TextInput
          value={displayName}
          onChangeText={onDisplayNameChange}
          placeholder="Display name"
          style={[styles.input, { backgroundColor: colors.backgroundElevated, color: colors.text, borderColor: colors.border }]}
          placeholderTextColor={colors.muted}
        />
      ) : null}
      <TextInput value={email} onChangeText={onEmailChange} placeholder="Email" style={[styles.input, { backgroundColor: colors.backgroundElevated, color: colors.text, borderColor: colors.border }]} placeholderTextColor={colors.muted} autoCapitalize="none" />
      <TextInput value={password} onChangeText={onPasswordChange} placeholder="Password" style={[styles.input, { backgroundColor: colors.backgroundElevated, color: colors.text, borderColor: colors.border }]} placeholderTextColor={colors.muted} secureTextEntry />
      {error ? (
        <View style={[styles.errorBox, { backgroundColor: "rgba(255, 92, 92, 0.12)", borderColor: "rgba(255, 92, 92, 0.28)" }]}>
          <Text style={[styles.errorText, { color: "#FFD3D3" }]}>{error}</Text>
        </View>
      ) : null}
      <ActionPillButton
        label={loading ? "Please wait" : mode === "login" ? "Enter KurdLove" : "Create account"}
        onPress={() => {
          onSubmit();
        }}
        backgroundColor={palette.coral}
        textColor="#FFF8F0"
        disabled={loading}
        minHeight={52}
        fontSize={14}
      />
      <Text style={[styles.helper, { color: colors.muted }]}>
        Login connects to the local API when it is configured, with a local demo fallback for preview sessions.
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
