import { apiClient, withApiQuery } from "@/lib/api/client";
import * as Crypto from "expo-crypto";
import { confirmPublication, withPublicationAccount } from "./publicationAccount";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";
import { fetchSupabaseProfileAvatars } from "@/lib/api/profiles";
import type { UserProfile } from "@/types/domain";
import {
  fetchSyntheticActivities,
  isSyntheticActivityId,
  rawSyntheticActivityId,
  syntheticActivityReadOnlyError,
  type SyntheticActivityRecord,
} from "@/lib/api/syntheticActivity";
import { fetchSyntheticActivityEngagement } from "@/lib/api/syntheticInteractions";

export interface LiveQuestion {
  id: string;
  authorId: string;
  title: string;
  body: string;
  category: string;
  city: string;
  country: string;
  language: string;
  answersCount: number;
  createdAt: string;
  isAnonymous?: boolean;
  status: "published" | "pending" | "hidden" | "reported";
  saved?: boolean;
  author?: UserProfile;
  isSynthetic?: boolean;
  syntheticDisclosure?: string;
}

export interface LiveAnswer {
  id: string;
  questionId: string;
  authorId: string;
  body: string;
  likes: number;
  createdAt: string;
  isBestAnswer?: boolean;
  status: "published" | "pending" | "hidden" | "reported";
  isSynthetic?: boolean;
  syntheticDisclosure?: string;
}

type SyntheticQuestionActivity = SyntheticActivityRecord & {
  title?: string; body?: string; category?: string; city?: string; country?: string;
  language?: string; answersCount?: number;
};
type SyntheticAnswerActivity = SyntheticActivityRecord & { body?: string; likes?: number; isBestAnswer?: boolean };

function mapSyntheticQuestion(activity: SyntheticQuestionActivity): LiveQuestion {
  return {
    id: activity.id,
    authorId: activity.actor.id,
    title: `AI test · ${activity.title ?? "Synthetic test question"}`,
    body: activity.body ?? "",
    category: activity.category === "Culture" ? "Kurdish culture" : activity.category ?? "Community",
    city: activity.city ?? activity.actor.city ?? "",
    country: activity.country ?? activity.actor.country ?? "",
    language: activity.language ?? "English",
    answersCount: Number(activity.answersCount ?? 0),
    createdAt: activity.occurredAt,
    status: "published",
    author: {
      id: activity.actor.id,
      name: `${activity.actor.name} · AI test`,
      avatar: activity.actor.avatar,
      isSynthetic: true,
      syntheticDisclosure: activity.syntheticDisclosure,
    } as UserProfile,
    isSynthetic: true,
    syntheticDisclosure: activity.syntheticDisclosure,
  };
}

function mapSyntheticAnswer(activity: SyntheticAnswerActivity, questionId: string): LiveAnswer {
  return {
    id: activity.id,
    questionId,
    authorId: activity.actor.id,
    body: `AI test · ${activity.body ?? "Synthetic test answer"}`,
    likes: Number(activity.likes ?? 0),
    createdAt: activity.occurredAt,
    isBestAnswer: Boolean(activity.isBestAnswer),
    status: "published",
    isSynthetic: true,
    syntheticDisclosure: activity.syntheticDisclosure,
  };
}

function syntheticMemberAnswerRows(data: unknown): LiveAnswer[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    const value = row && typeof row === "object" && "answer" in row ? (row as { answer?: unknown }).answer : row;
    if (!value || typeof value !== "object") return [];
    const item = value as Record<string, unknown>;
    if (!item.id || !item.questionId || !item.authorId || !item.body || !item.createdAt) return [];
    return [{
      id: String(item.id),
      questionId: String(item.questionId),
      authorId: String(item.authorId),
      body: String(item.body),
      likes: Number(item.likes ?? 0),
      createdAt: String(item.createdAt),
      status: "published" as const,
    }];
  });
}

async function mapSyntheticQuestionsWithMemberState(activities: SyntheticQuestionActivity[]) {
  const rawIds = activities.map((activity) => rawSyntheticActivityId(activity.id)).filter((id): id is string => Boolean(id));
  const [engagementById, countResult] = await Promise.all([
    fetchSyntheticActivityEngagement(activities.map((activity) => activity.id)),
    rawIds.length > 0
      ? supabase.rpc("beta_synthetic_question_answer_counts", { question_activity_ids: rawIds })
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (countResult.error) throw countResult.error;
  const answerCounts = new Map<string, number>();
  for (const row of Array.isArray(countResult.data) ? countResult.data : []) {
    if (!row || typeof row !== "object") continue;
    const questionId = String((row as { question_activity_id?: unknown }).question_activity_id ?? "");
    if (questionId) answerCounts.set(questionId, Number((row as { answer_count?: unknown }).answer_count ?? 0));
  }
  return activities.map((activity) => {
    const question = mapSyntheticQuestion(activity);
    return {
      ...question,
      answersCount: question.answersCount + (answerCounts.get(rawSyntheticActivityId(activity.id) ?? "") ?? 0),
      saved: Boolean(engagementById.get(activity.id)?.saved),
    };
  });
}

interface QuestionListResponse {
  data: LiveQuestion[];
}

interface QuestionCategoriesResponse {
  data?: LiveQuestionCategory[];
  categories?: LiveQuestionCategory[];
}

interface QuestionResponse {
  data: LiveQuestion;
}

interface AnswerListResponse {
  data: LiveAnswer[];
}

interface AnswerResponse {
  data: LiveAnswer;
}

export interface CreateQuestionPayload {
  userId: string;
  clientActionId?: string;
  title: string;
  body: string;
  category: string;
  city: string;
  country?: string;
  language?: string;
  isAnonymous?: boolean;
}

export interface QuestionQueryParams {
  city?: string;
  language?: string;
  category?: string;
  query?: string;
  q?: string;
  limit?: number;
  offset?: number;
}

export interface LiveQuestionCategory {
  slug: string;
  label: string;
}

type QuestionRow = {
  id: string;
  author_id: string | null;
  title: string;
  body: string | null;
  category: string | null;
  city: string | null;
  country: string | null;
  language: string | null;
  is_anonymous: boolean | null;
  status: string;
  created_at: string;
};

type AnswerRow = {
  id: string;
  question_id: string;
  author_id: string | null;
  body: string | null;
  status: string;
  is_best_answer: boolean | null;
  created_at: string;
};

type ProfileLite = {
  user_id: string;
  display_name: string | null;
  status?: string | null;
  profile_completed_at?: string | null;
  completion_score?: number | null;
  is_synthetic_user?: boolean | null;
};

const DEFAULT_QUESTION_CATEGORIES = ["Community", "Dating", "Culture", "Services", "Events", "Life"];

export function getDefaultQuestionCategoryLabels() {
  return DEFAULT_QUESTION_CATEGORIES;
}

function mapStatus(status: string): LiveQuestion["status"] {
  if (status === "pending") return "pending";
  if (status === "hidden") return "hidden";
  if (status === "reported") return "reported";
  return "published";
}

function mapCreatedQuestion(row: QuestionRow): LiveQuestion {
  return {
    id: row.id,
    authorId: row.author_id ?? "",
    title: row.title,
    body: row.body ?? "",
    category: row.category ?? "General",
    city: row.city ?? "",
    country: row.country ?? "",
    language: row.language ?? "",
    answersCount: 0,
    createdAt: row.created_at,
    isAnonymous: Boolean(row.is_anonymous),
    status: mapStatus(row.status),
  };
}

function mapCreatedAnswer(row: AnswerRow): LiveAnswer {
  return {
    id: row.id,
    questionId: row.question_id,
    authorId: row.author_id ?? "",
    body: row.body ?? "",
    likes: 0,
    createdAt: row.created_at,
    isBestAnswer: Boolean(row.is_best_answer),
    status: mapStatus(row.status),
  };
}

async function getCurrentUserId() {
  const { data, error } = await supabase.auth.getUser();
  if (error) return null;
  return data.user?.id ?? null;
}

async function mapQuestionRows(rows: QuestionRow[]): Promise<LiveQuestion[]> {
  if (rows.length === 0) return [];

  const currentUserId = await getCurrentUserId();
  const ids = rows.map((row) => row.id);
  const authorIds = [...new Set(rows
    .filter((row) => !row.is_anonymous)
    .map((row) => row.author_id)
    .filter(Boolean))] as string[];
  const [answerResult, profileResult, authorAvatars] = await Promise.all([
    supabase.from("answers").select("question_id").in("question_id", ids).is("deleted_at", null).eq("status", "approved"),
    authorIds.length
      ? supabase.from("profiles").select("user_id,display_name,status,profile_completed_at,completion_score,is_synthetic_user").in("user_id", authorIds).eq("status", "active").not("profile_completed_at", "is", null).gte("completion_score", 70).eq("is_synthetic_user", false).is("deleted_at", null)
      : Promise.resolve({ data: [] as ProfileLite[], error: null }),
    fetchSupabaseProfileAvatars(authorIds),
  ]);
  if (answerResult.error) throw answerResult.error;
  if (profileResult.error) throw profileResult.error;
  const answerRows = answerResult.data;
  const profiles = profileResult.data;

  const counts = new Map<string, number>();
  for (const answer of (answerRows ?? []) as { question_id: string }[]) {
    counts.set(answer.question_id, (counts.get(answer.question_id) ?? 0) + 1);
  }

  const profileMap = new Map((profiles as ProfileLite[] | null ?? []).map((profile) => [profile.user_id, profile]));

  const mappedQuestions: Array<LiveQuestion | null> = rows.map((row) => {
    const profile = row.author_id ? profileMap.get(row.author_id) : undefined;
    if (!row.is_anonymous && row.author_id && !profile) return null;
    const hidesForeignAuthor = Boolean(row.is_anonymous && !isSameLiveUserId(row.author_id ?? undefined, currentUserId));
    return {
      id: row.id,
      authorId: hidesForeignAuthor ? "" : row.author_id ?? "",
      title: row.title,
      body: row.body ?? "",
      category: row.category ?? "General",
      city: row.city ?? "",
      country: row.country ?? "",
      language: row.language ?? "",
      answersCount: counts.get(row.id) ?? 0,
      createdAt: row.created_at,
      isAnonymous: Boolean(row.is_anonymous),
      status: mapStatus(row.status),
      author: row.is_anonymous
        ? undefined
        : ({
            id: row.author_id ?? "",
            name: profile?.display_name ?? "KurdLove member",
            avatar: row.author_id ? authorAvatars.get(row.author_id) ?? "" : "",
          } as UserProfile),
    };
  });
  return mappedQuestions.filter((question): question is LiveQuestion => Boolean(question));
}

async function fetchSupabaseQuestions(params: QuestionQueryParams = {}): Promise<LiveQuestion[]> {
  const limit = Math.min(Math.max(params.limit ?? 25, 1), 100);
  const offset = Math.max(params.offset ?? 0, 0);
  const search = params.query ?? params.q;
  const { data, error } = await supabase.rpc("get_visible_questions", {
    requested_question_id: null,
    requested_city: params.city?.trim() || null,
    requested_language: params.language?.trim() || null,
    requested_category: params.category && params.category !== "all" ? params.category.trim() : null,
    search_value: search?.trim() || null,
    result_limit: limit,
    result_offset: offset,
  });
  if (error) throw error;
  return mapQuestionRows((data ?? []) as QuestionRow[]);
}

async function mapAnswerRows(rows: AnswerRow[]): Promise<LiveAnswer[]> {
  if (rows.length === 0) return [];

  const ids = rows.map((row) => row.id);
  const authorIds = [...new Set(rows.map((row) => row.author_id).filter(Boolean))] as string[];
  const [reactionResult, profileResult] = await Promise.all([
    supabase.from("answer_reactions").select("answer_id").in("answer_id", ids),
    authorIds.length
      ? supabase.from("profiles").select("user_id,status,profile_completed_at,completion_score,is_synthetic_user").in("user_id", authorIds).eq("status", "active").not("profile_completed_at", "is", null).gte("completion_score", 70).eq("is_synthetic_user", false).is("deleted_at", null)
      : Promise.resolve({ data: [] as ProfileLite[], error: null }),
  ]);
  if (reactionResult.error) throw reactionResult.error;
  if (profileResult.error) throw profileResult.error;
  const reactions = reactionResult.data;
  const profiles = profileResult.data;
  const likes = new Map<string, number>();
  for (const reaction of (reactions ?? []) as { answer_id: string }[]) {
    likes.set(reaction.answer_id, (likes.get(reaction.answer_id) ?? 0) + 1);
  }

  const profileIds = new Set(((profiles ?? []) as ProfileLite[]).map((profile) => profile.user_id));
  const mappedAnswers: Array<LiveAnswer | null> = rows.map((row) => {
    if (row.author_id && !profileIds.has(row.author_id)) return null;
    return {
      id: row.id,
      questionId: row.question_id,
      authorId: row.author_id ?? "",
      body: row.body ?? "",
      likes: likes.get(row.id) ?? 0,
      createdAt: row.created_at,
      isBestAnswer: Boolean(row.is_best_answer),
      status: mapStatus(row.status),
    };
  });
  return mappedAnswers.filter((answer): answer is LiveAnswer => Boolean(answer));
}

export async function fetchLiveQuestions(cityOrParams?: string | QuestionQueryParams): Promise<LiveQuestion[]> {
  const params = typeof cityOrParams === "string" ? { city: cityOrParams } : cityOrParams ?? {};
  if (isSupabaseAuthEnabled()) {
    const liveQuestions = await fetchSupabaseQuestions(params);
    if ((params.offset ?? 0) > 0) return liveQuestions;
    const activities = await fetchSyntheticActivities<SyntheticQuestionActivity>("question", { limit: params.limit ?? 25 });
    const search = (params.query ?? params.q ?? "").toLowerCase();
    const syntheticQuestions = (await mapSyntheticQuestionsWithMemberState(activities)).filter((question) =>
      (!params.city || question.city.toLowerCase().includes(params.city.toLowerCase()))
      && (!params.language || question.language === params.language)
      && (!params.category || params.category === "all" || question.category === params.category)
      && (!search || `${question.title} ${question.body} ${question.city} ${question.category}`.toLowerCase().includes(search))
    );
    return [...liveQuestions, ...syntheticQuestions]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, params.limit ?? 25);
  }

  const payload = await apiClient.get<QuestionListResponse>(withApiQuery("/api/questions", params));
  if (!Array.isArray(payload.data)) {
    throw new Error("Invalid live questions payload");
  }

  return payload.data;
}

export async function fetchLiveQuestion(questionId: string, viewerId?: string): Promise<LiveQuestion> {
  void viewerId;
  if (isSupabaseAuthEnabled()) {
    if (isSyntheticActivityId(questionId)) {
      const [activity] = await fetchSyntheticActivities<SyntheticQuestionActivity>("question", { activityId: questionId, limit: 1 });
      if (!activity) throw new Error("AI test question is not available");
      const [question] = await mapSyntheticQuestionsWithMemberState([activity]);
      return question ?? mapSyntheticQuestion(activity);
    }
    const { data, error } = await supabase.rpc("get_visible_questions", {
      requested_question_id: questionId,
      requested_city: null,
      requested_language: null,
      requested_category: null,
      search_value: null,
      result_limit: 1,
      result_offset: 0,
    });
    if (error) throw error;
    const row = ((data ?? []) as QuestionRow[])[0];
    if (!row) throw new Error("Question is not available");
    const [question] = await mapQuestionRows([row]);
    if (!question?.id) throw new Error("Invalid live question payload");
    return question;
  }

  const payload = await apiClient.get<QuestionResponse>(`/api/questions/${encodeURIComponent(questionId)}`);
  if (!payload.data?.id) {
    throw new Error("Invalid live question payload");
  }

  return payload.data;
}

export async function createLiveQuestion(payload: CreateQuestionPayload): Promise<LiveQuestion> {
  const { userId: _userId, clientActionId: _clientActionId, ...requestPayload } = payload;
  if (isSupabaseAuthEnabled()) {
    return withPublicationAccount(payload.userId, async (account) => {
      const clientActionId = payload.clientActionId ?? Crypto.randomUUID();
      const columns = "id,author_id,title,body,category,city,country,language,is_anonymous,status,created_at";
      const data = await confirmPublication<QuestionRow>({
        id: clientActionId, account,
        insert: () => account.client.from("questions").insert({
          id: clientActionId,
          author_id: account.userId,
          title: payload.title,
          body: payload.body,
          category: payload.category,
          city: payload.city,
          country: payload.country ?? null,
          language: payload.language ?? null,
          is_anonymous: Boolean(payload.isAnonymous),
          status: "pending",
          visibility: "public",
        }).select(columns).single(),
        findExisting: () => account.client.from("questions").select(columns)
          .eq("id", clientActionId).eq("author_id", account.userId).is("deleted_at", null).maybeSingle(),
      });
      return mapCreatedQuestion(data);
    });
  }

  const response = await apiClient.post<QuestionResponse>("/api/questions", requestPayload);
  if (!response.data?.id) {
    throw new Error("Invalid created question payload");
  }

  return response.data;
}

export async function fetchLiveQuestionCategories(): Promise<string[]> {
  if (isSupabaseAuthEnabled()) {
    const { data, error } = await supabase
      .from("question_categories")
      .select("slug,label")
      .eq("active", true)
      .order("sort_order", { ascending: true })
      .order("label", { ascending: true });
    if (error) throw error;
    const labels = ((data ?? []) as LiveQuestionCategory[])
      .map((category) => category.label?.trim())
      .filter((label): label is string => Boolean(label));
    return labels.length > 0 ? labels : DEFAULT_QUESTION_CATEGORIES;
  }

  const payload = await apiClient.get<QuestionCategoriesResponse>("/api/questions/categories");
  const categories = payload.categories ?? payload.data ?? [];
  const labels = categories
    .map((category) => category.label?.trim())
    .filter((label): label is string => Boolean(label));
  return labels.length > 0 ? labels : DEFAULT_QUESTION_CATEGORIES;
}

export async function deleteLiveQuestion(questionId: string): Promise<void> {
  if (isSyntheticActivityId(questionId)) throw syntheticActivityReadOnlyError();
  if (isSupabaseAuthEnabled()) {
    const currentUserId = await getCurrentUserId();
    if (!currentUserId) throw new Error("You must be signed in to delete a question");
    const { data, error } = await supabase
      .from("questions")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", questionId)
      .eq("author_id", currentUserId)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data?.id) throw new Error("Question was not found or cannot be deleted.");
    return;
  }

  await apiClient.delete(`/api/questions/${encodeURIComponent(questionId)}`);
}

export async function fetchLiveQuestionAnswers(questionId: string): Promise<LiveAnswer[]> {
  if (isSupabaseAuthEnabled()) {
    if (isSyntheticActivityId(questionId)) {
      const rawQuestionId = rawSyntheticActivityId(questionId);
      if (!rawQuestionId) return [];
      const [activities, memberResult] = await Promise.all([
        fetchSyntheticActivities<SyntheticAnswerActivity>("answer", { parentId: questionId, limit: 100 }),
        supabase.rpc("beta_synthetic_question_answers", {
          question_activity_id_value: rawQuestionId,
          result_limit: 100,
        }),
      ]);
      if (memberResult.error) throw memberResult.error;
      return [...activities.map((activity) => mapSyntheticAnswer(activity, questionId)), ...syntheticMemberAnswerRows(memberResult.data)]
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    }
    const currentUserId = await getCurrentUserId();
    const approvedPromise = supabase
      .from("answers")
      .select("id,question_id,author_id,body,status,is_best_answer,created_at")
      .eq("question_id", questionId)
      .is("deleted_at", null)
      .eq("status", "approved")
      .order("is_best_answer", { ascending: false })
      .order("created_at", { ascending: true })
      .limit(100);
    const ownPendingPromise = currentUserId
      ? supabase
          .from("answers")
          .select("id,question_id,author_id,body,status,is_best_answer,created_at")
          .eq("question_id", questionId)
          .eq("author_id", currentUserId)
          .is("deleted_at", null)
          .eq("status", "pending")
          .order("created_at", { ascending: true })
          .limit(100)
      : Promise.resolve({ data: [] as AnswerRow[], error: null });
    const [approvedResult, ownPendingResult] = await Promise.all([approvedPromise, ownPendingPromise]);
    if (approvedResult.error) throw approvedResult.error;
    if (ownPendingResult.error) throw ownPendingResult.error;
    const uniqueRows = new Map<string, AnswerRow>();
    for (const row of [...(approvedResult.data ?? []), ...(ownPendingResult.data ?? [])] as AnswerRow[]) {
      uniqueRows.set(row.id, row);
    }
    return mapAnswerRows([...uniqueRows.values()]);
  }

  const payload = await apiClient.get<AnswerListResponse>(`/api/questions/${encodeURIComponent(questionId)}/answers`);
  if (!Array.isArray(payload.data)) {
    throw new Error("Invalid live question answers payload");
  }

  return payload.data;
}

export async function createLiveQuestionAnswer(questionId: string, body: string, userId: string, clientActionId = Crypto.randomUUID()): Promise<LiveAnswer> {
  if (isSupabaseAuthEnabled()) {
    if (isSyntheticActivityId(questionId)) {
      const rawQuestionId = rawSyntheticActivityId(questionId);
      if (!rawQuestionId) throw new Error("AI test question is not available");
      return withPublicationAccount(userId, async (account) => {
        const { data, error } = await account.client.rpc("create_beta_synthetic_question_answer", {
          question_activity_id_value: rawQuestionId,
          body_value: body,
          client_action_id_value: clientActionId,
        });
        account.assertCurrent();
        if (error) throw error;
        const [answer] = syntheticMemberAnswerRows([data]);
        if (!answer || answer.id !== clientActionId || answer.questionId !== questionId
          || answer.authorId !== account.userId || answer.body !== body.trim()) {
          throw new Error("Invalid created AI test answer payload");
        }
        return answer;
      });
    }
    const currentUserId = await getCurrentUserId();
    if (!currentUserId) throw new Error("You must be signed in to answer");
    const { data, error } = await supabase
      .from("answers")
      .insert({ id: clientActionId, question_id: questionId, author_id: currentUserId, body, status: "pending" })
      .select("id,question_id,author_id,body,status,is_best_answer,created_at")
      .single();
    let storedAnswer = data;
    if (error) {
      if (error.code !== "23505") throw error;
      const { data: existingAnswer, error: existingError } = await supabase
        .from("answers")
        .select("id,question_id,author_id,body,status,is_best_answer,created_at")
        .eq("id", clientActionId)
        .eq("question_id", questionId)
        .eq("author_id", currentUserId)
        .is("deleted_at", null)
        .maybeSingle();
      if (existingError) throw existingError;
      storedAnswer = existingAnswer;
    }
    if (!storedAnswer?.id) throw new Error("Invalid created answer payload");
    return mapCreatedAnswer(storedAnswer as AnswerRow);
  }

  const response = await apiClient.post<AnswerResponse>(`/api/questions/${encodeURIComponent(questionId)}/answers`, { body });
  if (!response.data?.id) {
    throw new Error("Invalid created answer payload");
  }

  return response.data;
}

export async function deleteLiveQuestionAnswer(questionId: string, answerId: string): Promise<void> {
  if (isSyntheticActivityId(answerId)) throw syntheticActivityReadOnlyError();
  if (isSupabaseAuthEnabled()) {
    if (isSyntheticActivityId(questionId)) {
      const rawQuestionId = rawSyntheticActivityId(questionId);
      if (!rawQuestionId) throw new Error("Answer is not available");
      const { data, error } = await supabase.rpc("delete_beta_synthetic_question_answer", {
        question_activity_id_value: rawQuestionId,
        answer_id_value: answerId,
      });
      if (error) throw error;
      if (data !== true) throw new Error("Answer was not found or cannot be deleted.");
      return;
    }
    const currentUserId = await getCurrentUserId();
    if (!currentUserId) throw new Error("You must be signed in to delete an answer");
    const { data, error } = await supabase
      .from("answers")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", answerId)
      .eq("question_id", questionId)
      .eq("author_id", currentUserId)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data?.id) throw new Error("Answer was not found or cannot be deleted.");
    return;
  }

  await apiClient.delete(`/api/questions/${encodeURIComponent(questionId)}/answers/${encodeURIComponent(answerId)}`);
}
