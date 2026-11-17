import React, { useRef, useSyncExternalStore } from "react";
import { useIsFocused } from "expo-router/react-navigation";
import { useQuery } from "@tanstack/react-query";
import { useMemberTranslation } from "@/contexts/MemberTranslationContext";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { getApiBaseUrl } from "@/lib/api/client";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { aiServiceMemberReviewReference, matchesAiServiceMemberReview, readAiServiceMemberReviewSource } from "@/lib/translation/aiServiceMemberReviewSource";
import { MemberTranslationField } from "./MemberTranslationField";

type Props = {
  id: string; parentId: string; ownerId: string; providerOwnerId: string; memberId: string;
  original: string; displayText: string; eligible: boolean;
  isAccessible: () => boolean; children: (text: string) => React.ReactNode;
};
const emptySubscribe = () => () => {};
const unavailable = () => "unavailable";
const noConsent = () => null;

export function AiServiceMemberReviewTranslation(props: Props) {
  const runtime = useMemberTranslation(), focused = useIsFocused();
  const viewKey = useSyncExternalStore(runtime?.subscribe ?? emptySubscribe, runtime?.getViewKey ?? unavailable, unavailable);
  const consent = useSyncExternalStore(runtime?.session.subscribe ?? emptySubscribe, runtime?.session.getSnapshot ?? noConsent, noConsent);
  if (!runtime || viewKey === "unavailable" || !consent?.granted || !focused || !props.eligible || !props.isAccessible()
    || runtime.session.getScope()?.memberId !== props.memberId || !isSupabaseAuthEnabled() || getApiBaseUrl()
    || !props.providerOwnerId || !aiServiceMemberReviewReference(props.id, props.parentId, props.memberId)) return props.children(props.displayText);
  return <ResolvedMemberReview key={JSON.stringify([props.memberId, props.id, props.parentId, props.ownerId, props.providerOwnerId, props.original, consent.receiptId])} {...props} />;
}

function ResolvedMemberReview(props: Props) {
  const account = useSettingsAccount(props.memberId, JSON.stringify([props.id, props.parentId, props.ownerId, props.providerOwnerId, props.original]));
  const latest = useRef(props); latest.current = props;
  const isCurrent = () => account.isCurrent() && latest.current.eligible && latest.current.isAccessible();
  const source = useQuery({
    queryKey: ["member-translation-ai-member-review-source", props.memberId, props.id, props.parentId, props.ownerId, props.providerOwnerId, props.original],
    queryFn: ({ signal }) => readAiServiceMemberReviewSource(props.id, props.parentId, props.memberId, signal, isCurrent),
    staleTime: 0, gcTime: 0, retry: false,
  });
  const row = source.data;
  const accessible = () => isCurrent() && source.isSuccess && !source.isFetching
    && matchesAiServiceMemberReview(row, props.id, props.parentId, props.ownerId, props.memberId, props.original, props.providerOwnerId);
  if (!row || !accessible()) return props.children(props.displayText);
  return <MemberTranslationField kind={row.kind} id={row.id} parentId={row.parentId} field={row.field}
    memberId={props.memberId} original={row.original} displayText={props.displayText} eligible={props.eligible} isAccessible={accessible}>
    {props.children}
  </MemberTranslationField>;
}
