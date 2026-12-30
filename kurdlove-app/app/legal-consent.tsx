import { useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { LocalizedActivityIndicator as ActivityIndicator , LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";
import { Stack, router } from "expo-router";
import { Check, LogOut, ShieldCheck } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { acceptCurrentLegalPolicies } from "@/lib/api/legal";
import { logoutLiveUser } from "@/lib/api/auth";
import { fetchSupabaseAuthUser } from "@/lib/supabase/auth";
import { CURRENT_LEGAL_POLICIES, CURRENT_LEGAL_POLICY_VERSION } from "@/lib/legal/policies";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { captureSupabaseAccount } from "@/lib/supabase/accountScope";
import { createAccountSupabaseClient } from "@/lib/supabase/client";
import PublicDocumentLinks from "@/components/PublicDocumentLinks";

export default function LegalConsentScreen() {
  const { authUserId } = useAppAccess();
  return <LegalConsentForm key={authUserId ?? "signed-out"} userId={authUserId ?? ""} />;
}

function LegalConsentForm({ userId }: { userId: string }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { markLegalConsentComplete } = useAppAccess();
  const [acceptCorePolicies, setAcceptCorePolicies] = useState(false);
  const [acceptSensitiveData, setAcceptSensitiveData] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const account = useSettingsAccount(userId, "live");
  const pending = useRef(false);
  const canAccept = acceptCorePolicies && acceptSensitiveData && !isBusy;

  const handleAccept = async () => {
    if (!canAccept || pending.current || !account.isCurrent() || !userId) return;
    pending.current = true;
    setIsBusy(true);
    setStatus(null);
    try {
      const scope = await captureSupabaseAccount(userId);
      try {
        if (!account.isCurrent()) return;
        await acceptCurrentLegalPolicies("reconsent", createAccountSupabaseClient(scope.accessToken));
        scope.assertCurrent();
        if (!account.isCurrent()) return;
        const user = await fetchSupabaseAuthUser(userId);
        scope.assertCurrent();
        if (!account.isCurrent()) return;
        if (!user || user.requiresLegalConsent) {
          throw new Error("The server could not confirm all current policy versions.");
        }
        markLegalConsentComplete();
        router.replace((user.onboardingComplete ? "/" : "/onboarding-profile") as never);
      } finally { scope.dispose(); }
    } catch (error) {
      if (account.isCurrent()) setStatus(error instanceof Error ? error.message : "Could not save your consent.");
    } finally {
      if (account.isCurrent()) { pending.current = false; setIsBusy(false); }
    }
  };

  const handleLogout = async () => {
    if (isBusy || pending.current || !account.isCurrent() || !userId) return;
    pending.current = true;
    setIsBusy(true);
    try {
      const signedOut = await logoutLiveUser(userId, account.isCurrent);
      if (signedOut && account.isCurrent()) router.replace("/welcome" as never);
    } catch {
      if (account.isCurrent()) setStatus("Could not sign out. Please try again.");
    } finally {
      if (account.isCurrent()) { pending.current = false; setIsBusy(false); }
    }
  };

  return (
    <View testID="legal-consent-screen" style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]} showsVerticalScrollIndicator={false}>
        <View style={[styles.icon, { backgroundColor: colors.card }]}>
          <ShieldCheck size={28} color={colors.primary} />
        </View>
        <Text style={[styles.eyebrow, { color: colors.primary }]}>POLICY UPDATE</Text>
        <Text style={[styles.title, { color: colors.foreground }]}>Review before continuing</Text>
        <Text style={[styles.intro, { color: colors.mutedForeground }]}>KurdLove requires an auditable acceptance of every current policy. This review is version {CURRENT_LEGAL_POLICY_VERSION}.</Text>

        <PublicDocumentLinks testIDPrefix="legal" />
        <View style={[styles.policyList, { borderColor: colors.cardBorder }]}>
          {CURRENT_LEGAL_POLICIES.map((policy, index) => (
            <View key={policy.type} style={[styles.policyItem, index > 0 && { borderTopWidth: 1, borderTopColor: colors.cardBorder }]}>
              <Text style={[styles.policyTitle, { color: colors.foreground }]}>{policy.title}</Text>
              <Text style={[styles.policySummary, { color: colors.mutedForeground }]}>{policy.summary}</Text>
              <Text style={[styles.policyVersion, { color: colors.primary }]}>Version {policy.version}</Text>
            </View>
          ))}
        </View>

        <TouchableOpacity testID="legal-consent-core" accessibilityRole="checkbox" accessibilityState={{ checked: acceptCorePolicies, disabled: isBusy }} aria-checked={acceptCorePolicies} aria-disabled={isBusy} disabled={isBusy} style={styles.consentRow} activeOpacity={0.75} onPress={() => setAcceptCorePolicies((value) => !value)}>
          <View style={[styles.checkbox, { borderColor: colors.cardBorder }, acceptCorePolicies && { backgroundColor: colors.primary, borderColor: colors.primary }]}>{acceptCorePolicies ? <Check size={16} color={colors.primaryButtonText} /> : null}</View>
          <Text style={[styles.consentText, { color: colors.foreground }]}>I confirm that I am 18 or older and accept the Terms, Privacy Policy, Community Guidelines, and Safety Policy.</Text>
        </TouchableOpacity>

        <TouchableOpacity testID="legal-consent-sensitive-data" accessibilityRole="checkbox" accessibilityState={{ checked: acceptSensitiveData, disabled: isBusy }} aria-checked={acceptSensitiveData} aria-disabled={isBusy} disabled={isBusy} style={styles.consentRow} activeOpacity={0.75} onPress={() => setAcceptSensitiveData((value) => !value)}>
          <View style={[styles.checkbox, { borderColor: colors.cardBorder }, acceptSensitiveData && { backgroundColor: colors.primary, borderColor: colors.primary }]}>{acceptSensitiveData ? <Check size={16} color={colors.primaryButtonText} /> : null}</View>
          <Text style={[styles.consentText, { color: colors.foreground }]}>I explicitly consent to processing Kurdish identity, religion, dating preferences, and related sensitive profile data for matching and community features.</Text>
        </TouchableOpacity>

        {status ? <Text testID="legal-consent-status" accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.status, { color: colors.destructive }]}>{status}</Text> : null}

        <TouchableOpacity testID="legal-consent-submit" accessibilityRole="button" accessibilityState={{ disabled: !canAccept, busy: isBusy }} disabled={!canAccept} style={[styles.primaryButton, { backgroundColor: canAccept ? colors.primary : colors.cardBorder }]} activeOpacity={canAccept ? 0.78 : 1} onPress={handleAccept}>
          {isBusy ? <ActivityIndicator accessibilityLabel="Saving legal consent" aria-label="Saving legal consent" color={colors.primaryButtonText} /> : <Text style={[styles.primaryButtonText, { color: canAccept ? colors.primaryButtonText : colors.mutedForeground }]}>Accept and continue</Text>}
        </TouchableOpacity>

        <TouchableOpacity testID="legal-consent-logout" accessibilityRole="button" accessibilityState={{ disabled: isBusy }} disabled={isBusy} style={styles.logoutButton} activeOpacity={0.75} onPress={handleLogout}>
          <LogOut size={17} color={colors.mutedForeground} />
          <Text style={[styles.logoutText, { color: colors.mutedForeground }]}>Do not accept and sign out</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { width: "100%", maxWidth: 620, alignSelf: "center", paddingHorizontal: 22, paddingTop: 24, gap: 16 },
  icon: { width: 52, height: 52, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  eyebrow: { fontSize: 12, fontWeight: "700" as const },
  title: { fontSize: 24, lineHeight: 34, fontWeight: "800" as const },
  intro: { fontSize: 14, lineHeight: 21, fontWeight: "600" as const },
  policyList: { borderWidth: 1, borderRadius: 8, overflow: "hidden" },
  policyItem: { padding: 14, gap: 5 },
  policyTitle: { fontSize: 14, fontWeight: "700" as const },
  policySummary: { fontSize: 12, lineHeight: 18, fontWeight: "600" as const },
  policyVersion: { fontSize: 12, fontWeight: "700" as const },
  consentRow: { minHeight: 52, flexDirection: "row", alignItems: "flex-start", gap: 11 },
  checkbox: { width: 25, height: 25, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  consentText: { flex: 1, fontSize: 13, lineHeight: 19, fontWeight: "700" as const },
  status: { fontSize: 12, lineHeight: 18, fontWeight: "700" as const },
  primaryButton: { minHeight: 54, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 12, alignItems: "center", justifyContent: "center" },
  primaryButtonText: { fontSize: 14, lineHeight: 22, fontWeight: "700" as const, textAlign: "center" },
  logoutButton: { minHeight: 48, paddingVertical: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  logoutText: { flexShrink: 1, fontSize: 12, lineHeight: 20, fontWeight: "700" as const },
});
