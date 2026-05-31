import AsyncStorage from "@react-native-async-storage/async-storage";
import type { LiveAnswer } from "@/lib/api/questions";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";

const LOCAL_QUESTION_ANSWERS_STORAGE_KEY = "kurdlove_local_question_answers";

function isLiveAnswer(value: unknown): value is LiveAnswer {
  if (!value || typeof value !== "object") {
    return false;
  }

  const answer = value as Partial<LiveAnswer>;
  return typeof answer.id === "string"
    && typeof answer.questionId === "string"
    && typeof answer.authorId === "string"
    && typeof answer.body === "string"
    && typeof answer.likes === "number"
    && typeof answer.createdAt === "string"
    && (typeof answer.status === "undefined" || answer.status === "published" || answer.status === "hidden" || answer.status === "reported")
    && (typeof answer.isBestAnswer === "undefined" || typeof answer.isBestAnswer === "boolean");
}

function normalizeDedupeText(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function getLocalAnswerDedupeKey(answer: LiveAnswer) {
  return [
    answer.questionId,
    answer.authorId,
    normalizeDedupeText(answer.body),
  ].join("|");
}

function dedupeLocalAnswers(answers: LiveAnswer[]) {
  const seenIds = new Set<string>();
  const seenContentKeys = new Set<string>();
  return answers.filter((answer) => {
    const contentKey = getLocalAnswerDedupeKey(answer);
    if (seenIds.has(answer.id) || seenContentKeys.has(contentKey)) {
      return false;
    }
    seenIds.add(answer.id);
    seenContentKeys.add(contentKey);
    return true;
  });
}

async function readStoredAnswersRaw() {
  const rawValue = await AsyncStorage.getItem(LOCAL_QUESTION_ANSWERS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed)) {
      return dedupeLocalAnswers(parsed.filter(isLiveAnswer));
    }
  } catch {
    return [];
  }

  return [];
}

async function readVisibleStoredAnswers() {
  const answers = await readStoredAnswersRaw();
  return answers.filter((answer) => !isLocalQaArtifactText(answer.id, answer.body));
}

async function saveStoredAnswers(answers: LiveAnswer[]) {
  await AsyncStorage.setItem(LOCAL_QUESTION_ANSWERS_STORAGE_KEY, JSON.stringify(dedupeLocalAnswers(answers)));
}

export async function fetchLocalQuestionAnswers(questionId: string): Promise<LiveAnswer[]> {
  const answers = await readVisibleStoredAnswers();
  return answers.filter((answer) => answer.questionId === questionId);
}

export async function fetchLocalQuestionAnswerCounts(): Promise<Record<string, number>> {
  const answers = await readVisibleStoredAnswers();
  return answers.reduce<Record<string, number>>((counts, answer) => {
    if (answer.status !== "published") {
      return counts;
    }

    counts[answer.questionId] = (counts[answer.questionId] ?? 0) + 1;
    return counts;
  }, {});
}

export async function prependLocalQuestionAnswer(answer: LiveAnswer) {
  const answers = await readStoredAnswersRaw();
  const answerDedupeKey = getLocalAnswerDedupeKey(answer);
  const nextAnswers = [
    answer,
    ...answers.filter((item) => item.id !== answer.id && getLocalAnswerDedupeKey(item) !== answerDedupeKey),
  ];
  await saveStoredAnswers(nextAnswers);
  return nextAnswers.filter((item) => item.questionId === answer.questionId && !isLocalQaArtifactText(item.id, item.body));
}
