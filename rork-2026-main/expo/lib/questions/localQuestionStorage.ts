import AsyncStorage from "@react-native-async-storage/async-storage";
import type { LiveAnswer, LiveQuestion } from "@/lib/api/questions";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";

const MAX_CHARACTERS = 2_000_000;
type Transaction = object;
const activeTransactions = new WeakSet<Transaction>();
let queue: Promise<unknown> = Promise.resolve();

export type LocalQuestionRecord = LiveQuestion & { localDeletionPending?: true };

export function validLocalQuestionId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

const isCount = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0;
const isStatus = (value: unknown) => ["published", "pending", "hidden", "reported"].includes(value as string);

function isQuestion(value: unknown): value is LocalQuestionRecord {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<LocalQuestionRecord>;
  return validLocalQuestionId(row.id) && validLocalQuestionId(row.authorId)
    && typeof row.title === "string" && typeof row.body === "string"
    && typeof row.category === "string" && typeof row.city === "string"
    && typeof row.country === "string" && typeof row.language === "string"
    && isCount(row.answersCount) && typeof row.createdAt === "string" && isStatus(row.status)
    && (row.isAnonymous === undefined || typeof row.isAnonymous === "boolean")
    && (row.localDeletionPending === undefined || row.localDeletionPending === true)
    && (row.author === undefined || (row.author !== null && typeof row.author === "object" && validLocalQuestionId(row.author.id)));
}

function isAnswer(value: unknown): value is LiveAnswer {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<LiveAnswer>;
  return validLocalQuestionId(row.id) && validLocalQuestionId(row.authorId) && validLocalQuestionId(row.questionId)
    && typeof row.body === "string" && isCount(row.likes) && typeof row.createdAt === "string"
    && (row.status === undefined || isStatus(row.status))
    && (row.isBestAnswer === undefined || typeof row.isBestAnswer === "boolean");
}

function createStore<T extends { id: string }>(address: string, valid: (value: unknown) => value is T) {
  function parse(value: string): T[] {
    if (value.length > MAX_CHARACTERS) throw new Error("LOCAL_QUESTION_STORE_TOO_LARGE");
    const rows: unknown = JSON.parse(value);
    if (!Array.isArray(rows) || !rows.every(valid)) throw new Error("LOCAL_QUESTION_STORE_INVALID");
    if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error("LOCAL_QUESTION_DUPLICATE_ID");
    return rows;
  }

  function snapshot(rows: T[]): T[] { return parse(JSON.stringify(rows)); }

  function run<R>(operation: (
    rows: T[], save: (next: T[], guard?: () => Promise<void>) => Promise<void>,
    transaction: Transaction, assertCurrent: () => Promise<void>,
  ) => Promise<R> | R, transaction?: Transaction): Promise<R> {
    const execute = async (scope: Transaction) => {
      let expected = await AsyncStorage.getItem(address);
      const decoded = expected === null ? null : await readDraftRecord(address, expected, MAX_CHARACTERS);
      const rows = decoded === null ? [] : parse(decoded);
      const assertCurrent = async () => {
        if (await AsyncStorage.getItem(address) !== expected) throw new Error("LOCAL_QUESTION_STORE_CHANGED");
      };
      await assertCurrent();
      let written = false;
      const write = async (value: string, guard?: () => Promise<void>) => {
        parse(value);
        expected = await writeDraftRecord(address, expected, value, MAX_CHARACTERS, async () => {
          await assertCurrent();
          await guard?.();
        }, false);
        written = true;
      };
      const result = await operation(rows, (next, guard) => write(JSON.stringify(snapshot(next)), guard), scope, assertCurrent);
      if (!written && expected !== null && decoded !== null && needsDraftEncryption(expected, MAX_CHARACTERS)) await write(decoded);
      return result;
    };
    // Both collections share one queue; nested work uses only the current transaction.
    if (transaction) {
      if (!activeTransactions.has(transaction)) return Promise.reject(new Error("LOCAL_QUESTION_TRANSACTION_EXPIRED"));
      return execute(transaction);
    }
    const pending = queue.then(async () => {
      const scope: Transaction = {};
      activeTransactions.add(scope);
      try { return await execute(scope); }
      finally { activeTransactions.delete(scope); }
    });
    queue = pending.catch(() => undefined);
    return pending;
  }
  return { run, snapshot };
}

export const questionsStore = createStore("kurdlove_local_questions", isQuestion);
export const answersStore = createStore("kurdlove_local_question_answers", isAnswer);

// Retain the owned question until child deletion is acknowledged. A restart can
// finish only this persisted deletion intent, never infer intent from missing data.
export async function finishLocalQuestionDeletion(
  rows: LocalQuestionRecord[], questionId: string,
  saveQuestions: (next: LocalQuestionRecord[]) => Promise<void>,
  transaction: Transaction, assertQuestionCurrent: () => Promise<void>,
) {
  const existing = rows.find(row => row.id === questionId);
  if (!existing) return rows;
  return answersStore.run(async (answers, saveAnswers) => {
    if (!existing.localDeletionPending) {
      await saveQuestions(rows.map(row => row.id === questionId ? { ...row, localDeletionPending: true } : row));
    }
    const remainingAnswers = answers.filter(row => row.questionId !== questionId);
    if (remainingAnswers.length !== answers.length) await saveAnswers(remainingAnswers, assertQuestionCurrent);
    const remainingQuestions = rows.filter(row => row.id !== questionId);
    await saveQuestions(remainingQuestions);
    return remainingQuestions;
  }, transaction);
}
