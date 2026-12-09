import React from "react";
import { useIsFocused } from "expo-router/react-navigation";
import { useLanguage } from "@/contexts/LanguageContext";
import { useMemberTranslation, useMemberTranslationField } from "@/contexts/MemberTranslationContext";
import { getApiBaseUrl } from "@/lib/api/client";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { memberFieldInput, type MemberFieldSource } from "@/lib/translation/memberTranslationField";
import { MemberTranslationConsent, MemberTranslationText } from "./MemberTranslationControls";

type Props = MemberFieldSource & {
  displayText?: string;
  isAccessible: () => boolean;
  actionColor?: string;
  compact?: boolean;
  onAction?: () => void;
  children: (text: string) => React.ReactNode;
};

/** The disabled path returns the existing route markup, without a new layout container. */
export function MemberTranslationField(props: Props) {
  const runtime = useMemberTranslation();
  if (!runtime || !isSupabaseAuthEnabled() || getApiBaseUrl()) return props.children(props.displayText ?? props.original);
  return <EnabledField {...props} />;
}

function EnabledField(props: Props) {
  const { language } = useLanguage();
  const runtime = useMemberTranslation();
  const accessible = props.isAccessible();
  const input = accessible ? memberFieldInput(props, language) : null;
  const controller = useMemberTranslationField(input, () => props.eligible && props.isAccessible()
    && runtime?.session.getScope()?.memberId === props.memberId);
  const original = props.displayText ?? props.original;
  if (!input || !controller || !accessible) return props.children(original);
  return <MemberTranslationText controller={controller} actionColor={props.actionColor} compact={props.compact} onAction={props.onAction}
    fallback={props.children(original)} renderText={(text, translated) => props.children(translated ? text : original)} />;
}

export function MemberTranslationSettings() {
  const runtime = useMemberTranslation();
  const focused = useIsFocused();
  // No approved EN/Sorani disclosure exists yet. Draft copy must never enable a grant.
  return runtime && focused ? <MemberTranslationConsent session={runtime.session} disclosure={null} /> : null;
}
