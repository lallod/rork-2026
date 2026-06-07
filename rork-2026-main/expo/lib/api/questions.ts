import { apiClient, withApiQuery } from "@/lib/api/client";
import type { UserProfile } from "@/mocks/users";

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
  status: "published" | "hidden" | "reported";
  author?: UserProfile;
}

export interface LiveAnswer {
  id: string;
  questionId: string;
  authorId: string;
  body: string;
  likes: number;
  createdAt: string;
  isBestAnswer?: boolean;
  status: "published" | "hidden" | "reported";
}

interface QuestionListResponse {
  data: LiveQuestion[];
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
  userId?: string;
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

export async function fetchLiveQuestions(cityOrParams?: string | QuestionQueryParams): Promise<LiveQuestion[]> {
  const params = typeof cityOrParams === "string" ? { city: cityOrParams } : cityOrParams ?? {};
  const payload = await apiClient.get<QuestionListResponse>(withApiQuery("/api/questions", params));
  if (!Array.isArray(payload.data)) {
    throw new Error("Invalid live questions payload");
  }

  return payload.data;
}

export async function fetchLiveQuestion(questionId: string): Promise<LiveQuestion> {
  const payload = await apiClient.get<QuestionResponse>(`/api/questions/${encodeURIComponent(questionId)}`);
  if (!payload.data?.id) {
    throw new Error("Invalid live question payload");
  }

  return payload.data;
}

export async function createLiveQuestion(payload: CreateQuestionPayload): Promise<LiveQuestion> {
  const { userId: _userId, ...requestPayload } = payload;
  const response = await apiClient.post<QuestionResponse>("/api/questions", requestPayload);
  if (!response.data?.id) {
    throw new Error("Invalid created question payload");
  }

  return response.data;
}

export async function fetchLiveQuestionAnswers(questionId: string): Promise<LiveAnswer[]> {
  const payload = await apiClient.get<AnswerListResponse>(`/api/questions/${encodeURIComponent(questionId)}/answers`);
  if (!Array.isArray(payload.data)) {
    throw new Error("Invalid live question answers payload");
  }

  return payload.data;
}

export async function createLiveQuestionAnswer(questionId: string, body: string, userId: string): Promise<LiveAnswer> {
  void userId;
  const response = await apiClient.post<AnswerResponse>(`/api/questions/${encodeURIComponent(questionId)}/answers`, { body });
  if (!response.data?.id) {
    throw new Error("Invalid created answer payload");
  }

  return response.data;
}
