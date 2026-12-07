import React, { useRef, useSyncExternalStore } from "react";
import { useIsFocused } from "expo-router/react-navigation";
import { useQuery } from "@tanstack/react-query";
import { useMemberTranslation } from "@/contexts/MemberTranslationContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { getApiBaseUrl } from "@/lib/api/client";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { matchesSyntheticPostSource, readSyntheticPostTranslationSource, syntheticPostReference, type SyntheticPostSurface } from "@/lib/translation/syntheticPostTranslationSource";
import { MemberTranslationField } from "./MemberTranslationField";

type Props = {
  type: SyntheticPostSurface;
  id: string;
  parentId?: string;
  ownerId: string;
  memberId: string;
  original: string;
  displayText: string;
  eligible: boolean;
  isAccessible: () => boolean;
  children: (text: string) => React.ReactNode;
};
const emptySubscribe = () => () => {};
const unavailable = () => "unavailable";

export function SyntheticPostTranslation(props: Props) {
  const runtime = useMemberTranslation(), focused = useIsFocused();
  const viewKey = useSyncExternalStore(runtime?.subscribe ?? emptySubscribe, runtime?.getViewKey ?? unavailable, unavailable);
  if (!runtime || viewKey === "unavailable" || !focused || !props.eligible || !props.isAccessible()
    || runtime.session.getScope()?.memberId !== props.memberId || !isSupabaseAuthEnabled() || getApiBaseUrl()
    || !syntheticPostReference(props.type, props.id, props.parentId, props.memberId)) return props.children(props.displayText);
  return <ResolvedSyntheticPost key={JSON.stringify([props.memberId, props.id, props.parentId, props.ownerId, props.original])} {...props} />;
}

function ResolvedSyntheticPost(props: Props) {
  const { t } = useLanguage();
  const account = useSettingsAccount(props.memberId, JSON.stringify([props.type, props.id, props.parentId, props.ownerId, props.original]));
  const latest = useRef(props); latest.current = props;
  const isCurrent = () => account.isCurrent() && latest.current.eligible && latest.current.isAccessible();
  const source = useQuery({
    queryKey: ["member-translation-synthetic-post-source", props.memberId, props.type, props.id, props.parentId, props.ownerId],
    queryFn: ({ signal }) => readSyntheticPostTranslationSource(props.type, props.id, props.parentId, props.memberId, signal, isCurrent),
    staleTime: 0, gcTime: 0, retry: false,
  });
  const row = source.data;
  const accessible = () => isCurrent() && source.isSuccess && !source.isFetching
    && matchesSyntheticPostSource(row, props.type, props.id, props.parentId, props.ownerId, props.memberId, props.original);
  if (!row || !accessible()) return props.children(props.displayText);
  return <MemberTranslationField kind={row.kind} id={row.id} parentId={row.parentId ?? row.ownerId} field={row.field}
    memberId={props.memberId} original={row.original} displayText={props.displayText} eligible={props.eligible} isAccessible={accessible}>
    {text => {
      if (text === props.displayText) return props.children(text);
      // Post hashtags already have their own original, navigable row.
      const caption = props.type === "post" ? text.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, " ").replace(/\s+/g, " ").trim() : text;
      return props.children(`${t("AI test")} \u00b7 ${caption}`);
    }}
  </MemberTranslationField>;
}
