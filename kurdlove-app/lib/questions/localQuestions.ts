import type { LiveQuestion } from "@/lib/api/questions";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";
import { finishLocalQuestionDeletion, questionsStore, validLocalQuestionId } from "@/lib/questions/localQuestionStorage";

function getLocalQuestionDedupeKey(question: LiveQuestion) {
  const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
  return JSON.stringify([question.authorId, normalize(question.title), normalize(question.body), normalize(question.category),
    normalize(question.city), normalize(question.country), question.language, Boolean(question.isAnonymous), question.status]);
}

function visibleQuestions(questions: LiveQuestion[]) {
  const seen = new Set<string>();
  return questions.filter(question => {
    if (isLocalQaArtifactText(question.id, question.title, question.body)) return false;
    const key = getLocalQuestionDedupeKey(question);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function readLocalQuestions() {
  return questionsStore.run(async (questions, save, transaction, assertCurrent) => {
    let remaining = questions;
    for (const question of questions) {
      if (question.localDeletionPending) {
        remaining = await finishLocalQuestionDeletion(remaining, question.id, save, transaction, assertCurrent);
      }
    }
    return remaining;
  });
}

export async function fetchLocalQuestions(): Promise<LiveQuestion[]> {
  return visibleQuestions(await readLocalQuestions());
}

export async function fetchLocalQuestion(questionId: string): Promise<LiveQuestion | null> {
  if (!questionId) return null;
  return (await readLocalQuestions()).find(question => question.id === questionId) ?? null;
}

export async function prependLocalQuestion(question: LiveQuestion) {
  const [snapshot] = questionsStore.snapshot([question]);
  if (snapshot.localDeletionPending) throw new Error("LOCAL_QUESTION_DELETE_PENDING");
  return questionsStore.run(async (questions, save) => {
    const existing = questions.find(item => item.id === snapshot.id);
    if (existing) {
      if (existing.localDeletionPending || existing.authorId !== snapshot.authorId || existing.title !== snapshot.title
        || existing.body !== snapshot.body || existing.category !== snapshot.category || existing.city !== snapshot.city
        || existing.country !== snapshot.country || existing.language !== snapshot.language
        || Boolean(existing.isAnonymous) !== Boolean(snapshot.isAnonymous)) throw new Error("LOCAL_QUESTION_ID_CONFLICT");
      return visibleQuestions(questions.filter(item => !item.localDeletionPending));
    }
    const next = [snapshot, ...questions];
    await save(next);
    return visibleQuestions(next.filter(item => !item.localDeletionPending));
  });
}

export async function removeLocalQuestion(questionId: string, ownerId?: string) {
  if (!validLocalQuestionId(questionId) || !validLocalQuestionId(ownerId)) throw new Error("LOCAL_QUESTION_DELETE_INVALID");
  return questionsStore.run(async (questions, save, transaction, assertCurrent) => {
    const existing = questions.find(question => question.id === questionId);
    if (!existing) return visibleQuestions(questions.filter(item => !item.localDeletionPending));
    if (!isSameLiveUserId(existing.authorId, ownerId)) throw new Error("LOCAL_QUESTION_OWNER_MISMATCH");
    const next = await finishLocalQuestionDeletion(questions, questionId, save, transaction, assertCurrent);
    return visibleQuestions(next.filter(item => !item.localDeletionPending));
  });
}
