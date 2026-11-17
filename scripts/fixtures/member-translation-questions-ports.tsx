export * from "./member-translation-service-secondary-ports";
export { default } from "./member-translation-chat-context-ports";

export async function withPublicationAccount(memberId: string, run: (account: any) => Promise<unknown>) {
  const f = (window as any).questionsFixture;
  return run({ assertCurrent() { if (f.memberId !== memberId) throw Error("Synthetic account changed"); }, client: {
    rpc(name: string, args: any) { return { async abortSignal(signal: AbortSignal) {
      f.sourceReads.push({ name, args, memberId });
      signal.addEventListener("abort", () => f.sourceAborts++, { once: true });
      if (f.holdSource) await new Promise<void>(done => f.sourcePending.push(done));
      if (f.sourceDenied) return { data: [], error: null };
      if (name === "beta_synthetic_public_activities") return { data: f.activities.filter((item: any) => item.id === `ai:${args.activity_id_value}` && item.activityType === args.activity_type_value).map((activity: any) => ({ activity })), error: null };
      if (name === "beta_synthetic_activity_engagement") return { data: args.activity_ids.map((id: string) => ({ activity_id: id, hidden: f.sourceHidden })), error: null };
      const rows = name === "member_translation_question" ? f.questions : name === "member_translation_answer" ? f.answers : name === "member_translation_ai_question_answer" ? f.memberAnswers : null;
      if (!rows) throw Error("Unexpected Q&A source RPC");
      return { data: rows.filter((row: any) => row.id === (args.question_id_value ?? args.answer_id_value)), error: null };
    } }; },
  } });
}
