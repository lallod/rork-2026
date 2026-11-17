import React, { useRef, useSyncExternalStore } from "react";
import { useIsFocused } from "expo-router/react-navigation";
import { useQuery } from "@tanstack/react-query";
import { useMemberTranslation } from "@/contexts/MemberTranslationContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { getApiBaseUrl } from "@/lib/api/client";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { isSharedSyntheticPostReference, matchesSharedSyntheticPost, readSharedSyntheticPostSource } from "@/lib/translation/sharedSyntheticPostSource";
import { MemberTranslationField } from "./MemberTranslationField";

type Props = {
  kind: string; id: string; scopeId: string; memberId: string; original: string;
  previewMode?: "stored" | "exact"; eligible: boolean; actionColor?: string;
  isAccessible: () => boolean; isOwnerAccessible: (ownerId: string) => boolean;
  children: (text: string) => React.ReactNode;
};
const emptySubscribe = () => () => {};
const unavailable = () => "unavailable";
const noConsent = () => null;

export function SharedSyntheticPostTranslation(props: Props) {
  const runtime = useMemberTranslation(), focused = useIsFocused();
  const viewKey = useSyncExternalStore(runtime?.subscribe ?? emptySubscribe, runtime?.getViewKey ?? unavailable, unavailable);
  const consent = useSyncExternalStore(runtime?.session.subscribe ?? emptySubscribe, runtime?.session.getSnapshot ?? noConsent, noConsent);
  if (!runtime || viewKey === "unavailable" || !consent?.granted || !focused || !props.eligible || !props.isAccessible()
    || runtime.session.getScope()?.memberId !== props.memberId || !isSupabaseAuthEnabled() || getApiBaseUrl()
    || props.previewMode === "exact" || !isSharedSyntheticPostReference(props.kind, props.id, props.memberId)) return props.children(props.original);
  return <ResolvedSharedPost key={JSON.stringify([props.memberId, props.scopeId, props.id, props.original, consent.receiptId])} {...props} />;
}

function ResolvedSharedPost(props: Props) {
  const { t } = useLanguage();
  const account = useSettingsAccount(props.memberId, JSON.stringify([props.scopeId, props.id, props.original]));
  const latest = useRef(props); latest.current = props;
  const isCurrent = () => account.isCurrent() && latest.current.eligible && latest.current.isAccessible();
  const source = useQuery({
    queryKey: ["member-translation-shared-ai-post-source", props.memberId, props.scopeId, props.id, props.original],
    queryFn: ({ signal }) => readSharedSyntheticPostSource(props.kind, props.id, props.memberId, signal, isCurrent),
    staleTime: 0, gcTime: 0, retry: false,
  });
  const row = source.data;
  const accessible = () => isCurrent() && source.isSuccess && !source.isFetching
    && matchesSharedSyntheticPost(row, props.kind, props.id, props.memberId, props.original)
    && Boolean(row && props.isOwnerAccessible(row.ownerId));
  if (!row || !accessible()) return props.children(props.original);
  return <MemberTranslationField kind={row.kind} id={row.id} parentId={row.ownerId} field={row.field}
    memberId={props.memberId} original={row.original} displayText={props.original} eligible={props.eligible}
    isAccessible={accessible} compact actionColor={props.actionColor}>
    {text => props.children(text === props.original ? text : `${t("AI test")}: ${text}`)}
  </MemberTranslationField>;
}
