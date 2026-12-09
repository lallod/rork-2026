import React, { useRef, useSyncExternalStore } from "react";
import { useIsFocused } from "expo-router/react-navigation";
import { useQuery } from "@tanstack/react-query";
import { useMemberTranslation } from "@/contexts/MemberTranslationContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { getApiBaseUrl } from "@/lib/api/client";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import type { LiveAnswer, LiveQuestion } from "@/lib/api/questions";
import { matchesQuestionText, questionTextReference, readQuestionTextSource,
  type QuestionTextKind, type QuestionTextPreview } from "@/lib/translation/questionTranslationSource";
import { MemberTranslationField } from "./MemberTranslationField";

export type QuestionTranslationAccess = { memberId: string; eligible: boolean; isAccessible: () => boolean;
  isOwnerAccessible?: (ownerId: string) => boolean };
type Props = QuestionTranslationAccess & {
  kind: QuestionTextKind; id: string; questionId: string; field: "title" | "body"; original: string;
  ownerId?: string | null; questionOwnerId?: string | null; isAnonymous?: boolean; previewMode?: QuestionTextPreview;
  compact?: boolean; children: (text: string) => React.ReactNode;
};
const emptySubscribe = () => () => {};
const unavailable = () => "unavailable";
const noConsent = () => null;

export function QuestionTextTranslation(props: Props) {
  const runtime = useMemberTranslation(), focused = useIsFocused();
  const viewKey = useSyncExternalStore(runtime?.subscribe ?? emptySubscribe, runtime?.getViewKey ?? unavailable, unavailable);
  const consent = useSyncExternalStore(runtime?.session.subscribe ?? emptySubscribe, runtime?.session.getSnapshot ?? noConsent, noConsent);
  if (!runtime || viewKey === "unavailable" || !consent?.granted || !focused || !props.eligible || !props.isAccessible()
    || runtime.session.getScope()?.memberId !== props.memberId || !isSupabaseAuthEnabled() || getApiBaseUrl()
    || !questionTextReference(props.kind, props.id, props.field, props.questionId, props.memberId)) return props.children(props.original);
  return <ResolvedQuestionText key={JSON.stringify([props.memberId, props.kind, props.id, props.field, props.questionId,
    props.ownerId, props.questionOwnerId, props.isAnonymous, props.original, props.previewMode, consent.receiptId])} {...props} />;
}

function ResolvedQuestionText(props: Props) {
  const { t } = useLanguage();
  const scope = JSON.stringify([props.kind, props.id, props.field, props.questionId, props.ownerId,
    props.questionOwnerId, props.isAnonymous, props.original, props.previewMode]);
  const account = useSettingsAccount(props.memberId, scope);
  const latest = useRef(props); latest.current = props;
  const isCurrent = () => account.isCurrent() && latest.current.eligible && latest.current.isAccessible();
  const source = useQuery({
    queryKey: ["member-translation-question-source", props.memberId, scope],
    queryFn: ({ signal }) => readQuestionTextSource(props.kind, props.id, props.field, props.questionId, props.memberId, signal, isCurrent),
    staleTime: 0, gcTime: 0, retry: false,
  });
  const row = source.data;
  const accessible = () => isCurrent() && source.isSuccess && !source.isFetching
    && matchesQuestionText(row, props.kind, props.id, props.field, props.questionId, props.memberId, props.original,
      props.previewMode ?? "display", props.ownerId, props.questionOwnerId, props.isAnonymous)
    && [row?.ownerId, row?.questionOwnerId].every(id => !id || !latest.current.isOwnerAccessible || latest.current.isOwnerAccessible(id));
  if (!row || !accessible()) return props.children(props.original);
  const label = props.kind === "synthetic-answer" || props.kind === "synthetic-question" && props.field === "title";
  return <MemberTranslationField kind={row.kind} id={row.id} parentId={row.questionId.replace(/^ai:/, "")} field={row.field}
    memberId={props.memberId} original={row.original} displayText={props.original} eligible={props.eligible}
    isAccessible={accessible} compact={props.compact}>
    {text => props.children(text === props.original || !label ? text : `${t("AI test")} \u00b7 ${text}`)}
  </MemberTranslationField>;
}

type QuestionIdentity = Pick<LiveQuestion, "id" | "authorId" | "isAnonymous" | "isSynthetic" | "status" | "title" | "body">;
export function QuestionContentTranslation({ question, field, translation, children, compact }: {
  question: QuestionIdentity; field: "title" | "body"; translation: QuestionTranslationAccess;
  children: (text: string) => React.ReactNode; compact?: boolean;
}) {
  const anonymous = Boolean(question.isAnonymous), owner = anonymous ? null : question.authorId;
  return <QuestionTextTranslation {...translation} kind={question.isSynthetic ? "synthetic-question" : "question"}
    id={question.id} questionId={question.id} field={field} original={question[field]} ownerId={owner} questionOwnerId={owner}
    isAnonymous={anonymous} eligible={translation.eligible && question.status === "published"} compact={compact}>{children}</QuestionTextTranslation>;
}

export function AnswerContentTranslation({ answer, question, translation, children }: {
  answer: LiveAnswer; question: QuestionIdentity; translation: QuestionTranslationAccess; children: (text: string) => React.ReactNode;
}) {
  return <QuestionTextTranslation {...translation}
    kind={answer.isSynthetic ? "synthetic-answer" : question.isSynthetic ? "ai-question-member-answer" : "answer"}
    id={answer.id} questionId={question.id} field="body" original={answer.body} ownerId={answer.authorId}
    questionOwnerId={question.isAnonymous ? null : question.authorId} isAnonymous={Boolean(question.isAnonymous)}
    eligible={translation.eligible && answer.status === "published" && question.status === "published" && answer.questionId === question.id}>
    {children}
  </QuestionTextTranslation>;
}
