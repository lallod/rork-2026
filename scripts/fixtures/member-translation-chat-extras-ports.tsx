export * from "./member-translation-lists-ports";
export { default } from "./member-translation-lists-ports";
export async function withPublicationAccount(memberId: string, run: (account: any) => Promise<unknown>) {
  const fixture = (window as any).extrasFixture;
  return run({ userId: memberId, assertCurrent: () => {
    if (fixture.memberId !== memberId) throw Error("Synthetic account changed");
  }, client: { from(table: string) {
    let id = "", signal: AbortSignal;
    const query = {
      select: () => query, eq: (key: string, value: string) => { if (key === "id") id = value; return query; },
      is: () => query, limit: () => query, abortSignal: (value: AbortSignal) => { signal = value; return query; },
      then: (resolve: any, reject: any) => {
        fixture.sourceReads.push({ table, id, memberId });
        signal.addEventListener("abort", () => fixture.sourceAborts++, { once: true });
        return Promise.resolve().then(() => fixture.holdSource ? new Promise<void>(done => fixture.sourcePending.push(done)) : undefined)
          .then(() => ({ data: fixture.sourceDenied ? [] : [fixture.sourceRows[id]].filter(Boolean), error: null })).then(resolve, reject);
      },
    };
    return query;
  }, rpc(name: string, args: any) {
    return { async abortSignal(signal: AbortSignal) {
      fixture.sourceReads.push({ rpc: name, args, memberId });
      signal.addEventListener("abort", () => fixture.sourceAborts++, { once: true });
      if (fixture.holdSource || fixture.holdRpc === name) await new Promise<void>(done => fixture.sourcePending.push(done));
      if (fixture.sourceDenied) return { data: [], error: null };
      if (name === "beta_synthetic_public_activities") return { data: [{ activity: fixture.aiActivity }], error: null };
      if (name === "beta_synthetic_activity_engagement") return { data: args.activity_ids.map((id: string) => ({ activity_id: id, hidden: fixture.sourceHidden })), error: null };
      if (name === "beta_message_shared_entities") return { data: [{ type: "post", id: fixture.aiActivity.id.slice(3), routeId: fixture.aiActivity.id,
        isSynthetic: true, title: fixture.shareMismatch ? "AI test: Old content" : Array.from("AI test: " + fixture.aiActivity.caption).slice(0, 300).join("") }], error: null };
      throw Error("Unexpected synthetic source RPC");
    } };
  } } });
}
