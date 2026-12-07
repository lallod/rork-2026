export * from "./member-translation-service-secondary-ports";
export async function withPublicationAccount(memberId: string, run: (account: any) => Promise<unknown>) {
  const f = (window as any).syntheticPostsFixture;
  return run({ userId: memberId, assertCurrent() { if (f.memberId !== memberId) throw Error("Synthetic account changed"); }, client: {
    from() { throw Error("Unexpected table access"); }, rpc(rpc: string, args: any) {
      let signal: AbortSignal;
      const q = { abortSignal(value: AbortSignal) { signal = value; return q; }, then(resolve: any, reject: any) {
        f.sourceReads.push({ rpc, args }); signal.addEventListener("abort", () => f.sourceAborts++, { once: true });
        return Promise.resolve().then(() => f.holdSource ? new Promise<void>(done => f.sourcePending.push(done)) : undefined)
          .then(() => ({ error: null, data: f.sourceDenied ? [] : rpc === "member_translation_ai_post_comment"
            ? f.memberComments[args.comment_id_value] && f.hiddenId !== f.memberComments[args.comment_id_value].post_activity_id
              ? [f.memberComments[args.comment_id_value]] : []
            : rpc === "beta_synthetic_activity_engagement"
            ? args.activity_ids.map((id: string) => ({ activity_id: id, hidden: f.hiddenId === id }))
            : f.activities[args.activity_id_value] ? [{ activity: f.activities[args.activity_id_value] }] : [] })).then(resolve, reject);
      } }; return q;
    },
  } });
}
