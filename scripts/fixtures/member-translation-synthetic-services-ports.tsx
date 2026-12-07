export * from "./member-translation-service-secondary-ports";
export { default } from "./member-translation-chat-context-ports";

export async function withPublicationAccount(memberId: string, run: (account: any) => Promise<unknown>) {
  const f = (window as any).servicesFixture;
  return run({ assertCurrent() { if (f.memberId !== memberId) throw Error("Synthetic account changed"); }, client: {
    rpc(name: string, args: any) {
      return { async abortSignal(signal: AbortSignal) {
        f.sourceReads.push({ name, args, memberId });
        signal.addEventListener("abort", () => f.sourceAborts++, { once: true });
        if (f.holdSource) await new Promise<void>(done => f.sourcePending.push(done));
        if (f.sourceDenied) return { data: [], error: null };
        if (name === "beta_synthetic_public_activities") {
          const item = args.activity_type_value === "service_review" ? f.review : f.service;
          return { data: item.id === `ai:${args.activity_id_value}` ? [{ activity: item }] : [], error: null };
        }
        if (name === "beta_synthetic_activity_engagement") return { data: args.activity_ids.map((id: string) => ({ activity_id: id, hidden: f.sourceHidden })), error: null };
        if (name === "member_translation_ai_service_review") return { data: f.memberReview.id === args.review_id_value ? [f.memberReview] : [], error: null };
        throw Error("Unexpected service source RPC");
      } };
    },
  } });
}
