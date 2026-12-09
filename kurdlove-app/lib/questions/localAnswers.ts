import type { LiveAnswer } from "@/lib/api/questions";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";
import { answersStore, questionsStore, validLocalQuestionId } from "@/lib/questions/localQuestionStorage";

function visibleAnswers(answers: LiveAnswer[]) {
  const seen = new Set<string>();
  return answers.filter(answer => {
    if (isLocalQaArtifactText(answer.id, answer.body)) return false;
    const key = JSON.stringify([answer.questionId, answer.authorId, answer.body.trim().replace(/\s+/g, " ").toLowerCase(), answer.status]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function fetchLocalQuestionAnswers(questionId: string): Promise<LiveAnswer[]> {
  return answersStore.run(answers => visibleAnswers(answers.filter(answer => answer.questionId === questionId)));
}

export async function fetchLocalQuestionAnswerCounts(): Promise<Record<string, number>> {
  return answersStore.run(answers => visibleAnswers(answers).reduce<Record<string, number>>((counts, answer) => {
    if (answer.status === "published") counts[answer.questionId] = (counts[answer.questionId] ?? 0) + 1;
    return counts;
  }, Object.create(null) as Record<string, number>));
}

export async function prependLocalQuestionAnswer(answer: LiveAnswer) {
  const [snapshot] = answersStore.snapshot([answer]);
  return answersStore.run(async (answers, save, transaction) => {
    let assertParentCurrent: (() => Promise<void>) | undefined;
    // Preview seed questions are not stored here; locally authored parents must exist.
    if (snapshot.questionId.startsWith("local-question-")) {
      assertParentCurrent = await questionsStore.run((questions, _save, _transaction, assertCurrent) => {
        const parent = questions.find(row => row.id === snapshot.questionId);
        if (!parent || parent.localDeletionPending) throw new Error("LOCAL_QUESTION_NOT_AVAILABLE");
        return assertCurrent;
      }, transaction);
    }
    const existing = answers.find(item => item.id === snapshot.id);
    if (existing && (existing.authorId !== snapshot.authorId || existing.questionId !== snapshot.questionId || existing.body !== snapshot.body)) {
      throw new Error("LOCAL_ANSWER_ID_CONFLICT");
    }
    const next = existing ? answers : [snapshot, ...answers];
    if (!existing) await save(next, assertParentCurrent);
    return visibleAnswers(next.filter(item => item.questionId === snapshot.questionId));
  });
}

export async function removeLocalQuestionAnswer(answerId: string, ownerId?: string) {
  if (!validLocalQuestionId(answerId) || !validLocalQuestionId(ownerId)) throw new Error("LOCAL_ANSWER_DELETE_INVALID");
  return answersStore.run(async (answers, save) => {
    const existing = answers.find(answer => answer.id === answerId);
    if (existing && !isSameLiveUserId(existing.authorId, ownerId)) throw new Error("LOCAL_ANSWER_OWNER_MISMATCH");
    const next = answers.filter(answer => answer.id !== answerId);
    if (existing) await save(next);
    return { questionId: existing?.questionId,
      answers: visibleAnswers(existing ? next.filter(item => item.questionId === existing.questionId) : next) };
  });
}
