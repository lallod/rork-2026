import React, { useRef, useSyncExternalStore } from "react";
import { useIsFocused } from "expo-router/react-navigation";
import { useQuery } from "@tanstack/react-query";
import { useMemberTranslation } from "@/contexts/MemberTranslationContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { getApiBaseUrl } from "@/lib/api/client";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { matchesSyntheticService, readSyntheticServiceTranslationSource, syntheticServiceReference,
  type SyntheticServiceKind } from "@/lib/translation/syntheticServiceTranslationSource";
import { MemberTranslationField } from "./MemberTranslationField";

type Props = {
  kind: SyntheticServiceKind; id: string; field: string; memberId: string; ownerId: string;
  providerId: string; providerOwnerId: string; original: string; eligible: boolean; compact?: boolean;
  isAccessible: () => boolean; children: (text: string) => React.ReactNode;
};
const emptySubscribe = () => () => {};
const unavailable = () => "unavailable";
const noConsent = () => null;

export function SyntheticServiceTranslation(props: Props) {
  const runtime = useMemberTranslation(), focused = useIsFocused();
  const viewKey = useSyncExternalStore(runtime?.subscribe ?? emptySubscribe, runtime?.getViewKey ?? unavailable, unavailable);
  const consent = useSyncExternalStore(runtime?.session.subscribe ?? emptySubscribe, runtime?.session.getSnapshot ?? noConsent, noConsent);
  if (!runtime || viewKey === "unavailable" || !consent?.granted || !focused || !props.eligible || !props.isAccessible()
    || runtime.session.getScope()?.memberId !== props.memberId || !isSupabaseAuthEnabled() || getApiBaseUrl()
    || !props.ownerId || !props.providerOwnerId || !props.providerId
    || !syntheticServiceReference(props.kind, props.id, props.field, props.memberId)) return props.children(props.original);
  return <ResolvedService key={JSON.stringify([props.memberId, props.kind, props.id, props.field, props.ownerId,
    props.providerId, props.providerOwnerId, props.original, consent.receiptId])} {...props} />;
}

function ResolvedService(props: Props) {
  const { t } = useLanguage();
  const scope = JSON.stringify([props.kind, props.id, props.field, props.ownerId, props.providerId, props.providerOwnerId, props.original]);
  const account = useSettingsAccount(props.memberId, scope);
  const latest = useRef(props); latest.current = props;
  const isCurrent = () => account.isCurrent() && latest.current.eligible && latest.current.isAccessible();
  const source = useQuery({
    queryKey: ["member-translation-synthetic-service-source", props.memberId, scope],
    queryFn: ({ signal }) => readSyntheticServiceTranslationSource(props.kind, props.id, props.field, props.memberId, signal, isCurrent),
    staleTime: 0, gcTime: 0, retry: false,
  });
  const row = source.data;
  const accessible = () => isCurrent() && source.isSuccess && !source.isFetching
    && matchesSyntheticService(row, props.kind, props.id, props.field, props.memberId, props.original,
      props.ownerId, props.providerId, props.providerOwnerId);
  if (!row || !accessible()) return props.children(props.original);
  return <MemberTranslationField kind={row.kind} id={row.id} parentId={row.ownerId} field={row.field}
    memberId={props.memberId} original={row.original} displayText={props.original} eligible={props.eligible}
    isAccessible={accessible} compact={props.compact}>
    {text => props.children(text === props.original || props.kind !== "synthetic-service-review" ? text : `${t("AI test")} \u00b7 ${text}`)}
  </MemberTranslationField>;
}
