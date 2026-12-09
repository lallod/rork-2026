import React, { useRef, useSyncExternalStore } from "react";
import { useIsFocused } from "expo-router/react-navigation";
import { useQuery } from "@tanstack/react-query";
import { useMemberTranslation } from "@/contexts/MemberTranslationContext";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { getApiBaseUrl } from "@/lib/api/client";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { isSharedTranslationReference, matchesSharedTranslation, readSharedTranslationSource, type SharedPreviewMode } from "@/lib/translation/sharedTranslationSource";
import { MemberTranslationField } from "./MemberTranslationField";
import { SharedSyntheticPostTranslation } from "./SharedSyntheticPostTranslation";
import { SyntheticEventTranslation } from "./SyntheticEventTranslation";

type Props = {
  kind: string;
  id: string;
  scopeId: string;
  memberId: string;
  original: string;
  previewMode?: SharedPreviewMode;
  eligible: boolean;
  isAccessible: () => boolean;
  isOwnerAccessible: (ownerId: string) => boolean;
  actionColor?: string;
  children: (text: string) => React.ReactNode;
};
const emptySubscribe = () => () => {};
const unavailable = () => "unavailable";

export function SharedMemberTranslation(props: Props) {
  const runtime = useMemberTranslation(), focused = useIsFocused();
  const viewKey = useSyncExternalStore(runtime?.subscribe ?? emptySubscribe, runtime?.getViewKey ?? unavailable, unavailable);
  if (!runtime || viewKey === "unavailable" || !focused || !props.eligible || !props.isAccessible()
    || runtime.session.getScope()?.memberId !== props.memberId || !isSupabaseAuthEnabled() || getApiBaseUrl()) return props.children(props.original);
  if (props.kind === "event" && props.id.startsWith("ai:")) return <SyntheticEventTranslation {...props} field="title"
    previewMode={props.previewMode === "exact" ? "display" : "shared"} compact />;
  if (!isSharedTranslationReference(props.kind, props.id, props.memberId)) return <SharedSyntheticPostTranslation {...props} />;
  return <ResolvedSharedTranslation key={JSON.stringify([props.memberId, props.scopeId, props.kind, props.id, props.previewMode])} {...props} />;
}

function ResolvedSharedTranslation(props: Props) {
  const account = useSettingsAccount(props.memberId, JSON.stringify([props.scopeId, props.kind, props.id]));
  const latest = useRef(props); latest.current = props;
  const isCurrent = () => account.isCurrent() && latest.current.eligible && latest.current.isAccessible();
  const source = useQuery({
    queryKey: ["member-translation-shared-source", props.memberId, props.scopeId, props.kind, props.id],
    queryFn: ({ signal }) => readSharedTranslationSource(props.kind, props.id, props.memberId, signal, isCurrent),
    staleTime: 0, gcTime: 0, retry: false,
  });
  const row = source.data;
  const accessible = () => isCurrent() && source.isSuccess && !source.isFetching
    && matchesSharedTranslation(row, props.kind, props.id, props.memberId, props.original, props.previewMode)
    && Boolean(row && props.isOwnerAccessible(row.ownerId));
  if (!row || !accessible()) return props.children(props.original);
  return <MemberTranslationField kind={row.kind} id={row.id} parentId={row.ownerId} field={row.field}
    memberId={props.memberId} original={row.original} displayText={props.original} eligible={props.eligible}
    isAccessible={accessible} compact actionColor={props.actionColor}>{props.children}</MemberTranslationField>;
}
