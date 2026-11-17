import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useIsFocused } from "expo-router/react-navigation";
import { useQuery } from "@tanstack/react-query";
import { useMemberTranslation } from "@/contexts/MemberTranslationContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { getApiBaseUrl } from "@/lib/api/client";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { matchesStoryTranslation, readStoryTranslationSource, storyTranslationReference } from "@/lib/translation/storyTranslationSource";
import { MemberTranslationField } from "./MemberTranslationField";

type Props = {
  id: string;
  ownerId: string;
  memberId: string;
  caption: string;
  eligible: boolean;
  isAccessible: () => boolean;
  onAction: () => void;
  children: (text: string) => React.ReactNode;
};
const emptySubscribe = () => () => {};
const unavailable = () => "unavailable";

export function StoryCaptionTranslation(props: Props) {
  const runtime = useMemberTranslation(), focused = useIsFocused();
  const viewKey = useSyncExternalStore(runtime?.subscribe ?? emptySubscribe, runtime?.getViewKey ?? unavailable, unavailable);
  if (!runtime || viewKey === "unavailable" || !focused || !props.eligible || !props.isAccessible()
    || runtime.session.getScope()?.memberId !== props.memberId || !isSupabaseAuthEnabled() || getApiBaseUrl()
    || !storyTranslationReference(props.id, props.memberId)) return props.children(props.caption);
  return <ResolvedStoryCaption key={JSON.stringify([props.memberId, props.id, props.ownerId, props.caption])} {...props} />;
}

function ResolvedStoryCaption(props: Props) {
  const { t } = useLanguage();
  const account = useSettingsAccount(props.memberId, JSON.stringify([props.id, props.ownerId, props.caption]));
  const latest = useRef(props); latest.current = props;
  const [expired, setExpired] = useState(false);
  const isCurrent = () => account.isCurrent() && latest.current.eligible && latest.current.isAccessible();
  const source = useQuery({
    queryKey: ["member-translation-story-source", props.memberId, props.id, props.ownerId],
    queryFn: ({ signal }) => readStoryTranslationSource(props.id, props.memberId, signal, isCurrent),
    staleTime: 0, gcTime: 0, retry: false,
  });
  const row = source.data;
  useEffect(() => {
    setExpired(false);
    if (row?.expiresAt === null || row?.expiresAt === undefined) return;
    // Remove a displayed translation at expiry, even when the story timer is paused.
    const timer = setTimeout(() => setExpired(true), Math.max(0, Math.min(2_147_483_647, row.expiresAt - Date.now())));
    return () => clearTimeout(timer);
  }, [row]);
  const accessible = () => !expired && isCurrent() && source.isSuccess && !source.isFetching
    && matchesStoryTranslation(row, props.id, props.ownerId, props.memberId, props.caption);
  if (!row || !accessible()) return props.children(props.caption);
  return <MemberTranslationField kind={row.kind} id={row.id} parentId={row.ownerId} field="caption"
    memberId={props.memberId} original={row.original} displayText={props.caption} eligible={props.eligible}
    isAccessible={accessible} compact actionColor="#FFFFFF" onAction={() => { if (accessible()) props.onAction(); }}>
    {text => props.children(row.kind === "synthetic-story" && text !== props.caption ? `${t("AI test")} \u00b7 ${text}` : text)}
  </MemberTranslationField>;
}
