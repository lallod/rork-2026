import React, { useRef, useSyncExternalStore } from "react";
import { useIsFocused } from "expo-router/react-navigation";
import { useQuery } from "@tanstack/react-query";
import { useMemberTranslation } from "@/contexts/MemberTranslationContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { getApiBaseUrl } from "@/lib/api/client";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { matchesSyntheticEvent, readSyntheticEventTranslationSource, syntheticEventReference,
  type SyntheticEventField, type SyntheticEventPreview } from "@/lib/translation/syntheticEventTranslationSource";
import { MemberTranslationField } from "./MemberTranslationField";

type Props = {
  id: string; field: SyntheticEventField; memberId: string; ownerId?: string; scopeId?: string;
  original: string; eligible: boolean; previewMode?: SyntheticEventPreview; compact?: boolean; actionColor?: string;
  isAccessible: () => boolean; isOwnerAccessible?: (ownerId: string) => boolean;
  children: (text: string) => React.ReactNode;
};
const emptySubscribe = () => () => {};
const unavailable = () => "unavailable";
const noConsent = () => null;

export function SyntheticEventTranslation(props: Props) {
  const runtime = useMemberTranslation(), focused = useIsFocused();
  const viewKey = useSyncExternalStore(runtime?.subscribe ?? emptySubscribe, runtime?.getViewKey ?? unavailable, unavailable);
  const consent = useSyncExternalStore(runtime?.session.subscribe ?? emptySubscribe, runtime?.session.getSnapshot ?? noConsent, noConsent);
  if (!runtime || viewKey === "unavailable" || !consent?.granted || !focused || !props.eligible || !props.isAccessible()
    || runtime.session.getScope()?.memberId !== props.memberId || !isSupabaseAuthEnabled() || getApiBaseUrl()
    || (!props.ownerId && !props.isOwnerAccessible)
    || !syntheticEventReference(props.id, props.field, props.memberId, props.previewMode)) return props.children(props.original);
  return <ResolvedEvent key={JSON.stringify([props.memberId, props.scopeId, props.id, props.field, props.ownerId, props.original, props.previewMode, consent.receiptId])} {...props} />;
}

function ResolvedEvent(props: Props) {
  const { t } = useLanguage(), mode = props.previewMode ?? "display";
  const account = useSettingsAccount(props.memberId, JSON.stringify([props.scopeId, props.id, props.field, props.ownerId, props.original, mode]));
  const latest = useRef(props); latest.current = props;
  const isCurrent = () => account.isCurrent() && latest.current.eligible && latest.current.isAccessible();
  const source = useQuery({
    queryKey: ["member-translation-synthetic-event-source", props.memberId, props.scopeId, props.id, props.field, props.ownerId, props.original, mode],
    queryFn: ({ signal }) => readSyntheticEventTranslationSource(props.id, props.field, props.memberId, mode, signal, isCurrent),
    staleTime: 0, gcTime: 0, retry: false,
  });
  const row = source.data;
  const accessible = () => isCurrent() && source.isSuccess && !source.isFetching
    && matchesSyntheticEvent(row, props.id, props.field, props.memberId, props.original, mode, props.ownerId)
    && Boolean(row && (!props.isOwnerAccessible || props.isOwnerAccessible(row.ownerId)));
  if (!row || !accessible()) return props.children(props.original);
  return <MemberTranslationField kind={row.kind} id={row.id} parentId={row.ownerId} field={row.field}
    memberId={props.memberId} original={row.original} displayText={props.original} eligible={props.eligible}
    isAccessible={accessible} compact={props.compact} actionColor={props.actionColor}>
    {text => props.children(text === props.original || props.field === "description" ? text
      : `${t("AI test")}${mode === "shared" ? ": " : " \u00b7 "}${text}`)}
  </MemberTranslationField>;
}

type EventProps = Omit<React.ComponentProps<typeof MemberTranslationField>, "kind" | "field"> & {
  kind: "event"; field: SyntheticEventField; isSynthetic?: boolean;
};

export function EventTranslationField(props: EventProps) {
  return props.isSynthetic ? <SyntheticEventTranslation {...props} ownerId={props.parentId} />
    : <MemberTranslationField {...props} />;
}
