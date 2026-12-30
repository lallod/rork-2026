import React, { useSyncExternalStore } from "react";
import { StyleSheet, View, type StyleProp, type TextStyle } from "react-native";
import { Check, Languages, RotateCcw, ShieldCheck, X } from "lucide-react-native";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import type { MemberTranslationSession, TranslationDisclosure } from "@/lib/translation/memberTranslationSession";
import type { MemberTranslationTextController } from "@/lib/translation/memberTranslationText";

// The app host owns account, foreground and content-access invalidation.
export function MemberTranslationConsent({ session, disclosure }: {
  session: MemberTranslationSession;
  disclosure: TranslationDisclosure | null;
}) {
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const { colors } = useTheme(), { language, isRTL } = useLanguage();
  const busy = ["loading", "saving", "revoking"].includes(state.phase);
  const reviewMatches = !!state.review && state.review.locale === language;
  const canReview = !!disclosure && disclosure.locale === language && disclosure.version === state.version && state.canReview;
  const action = (label: string, onPress: () => void, icon: React.ReactNode, disabled = busy) => (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
      accessibilityState={{ disabled, busy }} onPress={onPress}
      style={[styles.action, { borderColor: colors.border, opacity: disabled ? 0.5 : 1 }]}>
      {icon}<Text style={[styles.actionText, { color: colors.primary }]}>{label}</Text>
    </TouchableOpacity>
  );
  return <View testID="member-translation-consent" style={[styles.section, { direction: isRTL ? "rtl" : "ltr" }]}>
    <View style={styles.heading}>
      <Languages size={18} color={colors.primary} />
      <Text accessibilityRole="header" style={[styles.headingText, { color: colors.foreground }]}>Community translation</Text>
    </View>
    {busy ? <Text accessibilityLiveRegion="polite" style={[styles.hint, { color: colors.mutedForeground }]}>Updating translation consent...</Text> : null}
    {state.revocationUnconfirmed ? <Text accessibilityRole="alert" style={[styles.hint, { color: colors.destructive }]}>Translation is stopped here. Withdrawal is not yet confirmed on the server.</Text>
      : state.phase === "error" ? <Text accessibilityRole="alert" style={[styles.hint, { color: colors.destructive }]}>Could not confirm translation settings. Original text is kept.</Text>
      : !busy && !state.granted && !canReview ? <Text style={[styles.hint, { color: colors.mutedForeground }]}>Community translation is unavailable.</Text> : null}
    {state.granted ? <Text style={[styles.hint, { color: colors.mutedForeground }]}>Translation consent is active.</Text> : null}
    {reviewMatches ? <View testID="member-translation-review" style={styles.review}>
      <Text translate={false} style={[styles.hint, { color: colors.mutedForeground }]}>Cloudflare Workers AI</Text>
      {state.review!.paragraphs.map((paragraph, index) => <Text key={index} translate={false}
        style={[styles.body, { color: colors.foreground }]}>{paragraph}</Text>)}
      <Text translate={false} style={[styles.hint, { color: colors.mutedForeground }]}>{state.review!.version}</Text>
      <View style={styles.actions}>
        {action("Allow translation", () => { void session.grant(); }, <Check size={18} color={colors.primary} />)}
        {action("Keep original", session.dismissReview, <X size={18} color={colors.primary} />)}
      </View>
    </View> : canReview ? action("Review translation consent", () => {
      if (disclosure && (language === "en" || language === "ckb")) session.beginReview(disclosure, language);
    }, <ShieldCheck size={18} color={colors.primary} />) : null}
    {state.receiptId || state.revocationUnconfirmed ? action("Withdraw translation consent", () => { void session.revoke(); }, <X size={18} color={colors.primary} />) : null}
    {!busy && (state.phase === "error" || state.phase === "unavailable") ? action("Check again", () => { void session.refresh(); },
      <RotateCcw size={18} color={colors.primary} />) : null}
    {state.review && !reviewMatches ? <Text accessibilityRole="alert" style={[styles.hint, { color: colors.mutedForeground }]}>Review translation consent again in your selected language.</Text> : null}
  </View>;
}

export function MemberTranslationText({ controller, style, numberOfLines, renderText, fallback, actionColor, compact = false, onAction }: {
  controller: MemberTranslationTextController;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  renderText?: (text: string, translated: boolean) => React.ReactNode;
  fallback?: React.ReactNode;
  actionColor?: string;
  compact?: boolean;
  onAction?: () => void;
}) {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const { colors } = useTheme(), { isRTL } = useLanguage();
  if (state.phase === "unavailable") return fallback ?? null;
  const translated = state.phase === "translated", loading = state.phase === "loading";
  const controlColor = actionColor ?? colors.primary;
  const hintColor = actionColor ?? colors.mutedForeground;
  if (renderText && !state.canTranslate && !loading && state.phase !== "error") return renderText(state.text, false);
  const body = renderText ? renderText(state.text, translated) : <Text testID="member-translation-body" translate={false} selectable numberOfLines={numberOfLines}
    style={[styles.body, { color: colors.foreground, writingDirection: "auto" }, style]}>{state.text}</Text>;
  const action = (state.canTranslate || loading) ? <TouchableOpacity accessibilityRole="button"
      accessibilityLabel={translated ? "Show original" : loading ? "Cancel translation" : "Translate text"}
      accessibilityState={{ busy: loading }}
      onPress={() => { onAction?.(); if (translated || loading) controller.showOriginal(); else void controller.request(); }}
      style={[styles.textAction, compact && styles.compactAction]}>
      {translated || loading ? <RotateCcw size={15} color={controlColor} /> : <Languages size={15} color={controlColor} />}
      {!compact && <Text style={[styles.actionText, { color: controlColor }]}>{translated ? "Show original" : loading ? "Cancel translation" : "Translate text"}</Text>}
    </TouchableOpacity> : null;
  return <View testID="member-translation-text" style={{ minWidth: 0, direction: isRTL ? "rtl" : "ltr" }}>
    {compact ? <View style={styles.compactRow}><View style={styles.compactBody}>{body}</View>{action}</View> : body}
    {translated ? <Text style={[styles.hint, { color: hintColor }]}>Automatic translation may contain mistakes.</Text> : null}
    {state.phase === "error" ? <Text accessibilityLiveRegion="polite" style={[styles.hint, { color: hintColor }]}>Translation unavailable. Original text is shown.</Text> : null}
    {!compact && action}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 10, minWidth: 0 },
  heading: { flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 },
  headingText: { fontSize: 16, fontWeight: "600", flex: 1 },
  body: { fontSize: 16, lineHeight: 24 },
  hint: { fontSize: 13, lineHeight: 20 },
  review: { gap: 12 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  action: { minHeight: 48, maxWidth: "100%", alignSelf: "flex-start", flexDirection: "row",
    alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 10 },
  actionText: { fontSize: 13, lineHeight: 20, fontWeight: "600", flexShrink: 1 },
  textAction: { minHeight: 48, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 10 },
  compactRow: { flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 },
  compactBody: { flex: 1, minWidth: 0 },
  compactAction: { width: 48, height: 48, flexShrink: 0, justifyContent: "center", alignSelf: "center" },
});
