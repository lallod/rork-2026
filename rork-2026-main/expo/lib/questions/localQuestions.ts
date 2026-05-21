import AsyncStorage from "@react-native-async-storage/async-storage";
import type { LiveQuestion } from "@/lib/api/questions";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";

const LOCAL_QUESTIONS_STORAGE_KEY = "kurdlove_local_questions";

function isAuthor(value: unknown): value is NonNullable<LiveQuestion["author"]> {
  return Boolean(value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string");
}

function isLocalQuestion(value: unknown): value is LiveQuestion {
  if (!value || typeof value !== "object") {
    return false;
  }

  const question = value as Partial<LiveQuestion>;
  return typeof question.id === "string"
    && typeof question.authorId === "string"
    && typeof question.title === "string"
    && typeof question.body === "string"
    && typeof question.category === "string"
    && typeof question.city === "string"
    && typeof question.country === "string"
    && typeof question.language === "string"
    && typeof question.answersCount === "number"
    && typeof question.createdAt === "string"
    && (typeof question.isAnonymous === "undefined" || typeof question.isAnonymous === "boolean")
    && (question.status === "published" || question.status === "hidden" || question.status === "reported")
    && (typeof question.author === "undefined" || isAuthor(question.author));
}

export async function fetchLocalQuestions(): Promise<LiveQuestion[]> {
  const rawValue = await AsyncStorage.getItem(LOCAL_QUESTIONS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed) && parsed.every(isLocalQuestion)) {
      return parsed.filter((question) => !isLocalQaArtifactText(question.id, question.title, question.body));
    }
  } catch {
    return [];
  }

  return [];
}

export async function saveLocalQuestions(questions: LiveQuestion[]) {
  await AsyncStorage.setItem(LOCAL_QUESTIONS_STORAGE_KEY, JSON.stringify(questions));
}

export async function prependLocalQuestion(question: LiveQuestion) {
  const currentQuestions = await fetchLocalQuestions();
  const nextQuestions = [
    question,
    ...currentQuestions.filter((item) => item.id !== question.id),
  ];
  await saveLocalQuestions(nextQuestions);
  return nextQuestions;
}
