export * from "./member-translation-service-secondary-ports";
export async function withPublicationAccount(memberId: string, run: (account: any) => Promise<unknown>) {
  const fixture = (window as any).storyFixture;
  return run({ userId: memberId, assertCurrent: () => {
    if (fixture.memberId !== memberId) throw Error("Synthetic account changed");
  }, client: { from: (table: string) => query({ table }), rpc: (rpc: string, args: unknown) => query({ rpc, args }) } });
  function query(call: any) {
    let signal: AbortSignal;
    const q = { select: () => q, eq: () => q, is: () => q, gt: () => q, limit: () => q,
      abortSignal: (value: AbortSignal) => { signal = value; return q; }, then: (resolve: any, reject: any) => {
        fixture.sourceReads.push(call);
        signal.addEventListener("abort", () => fixture.sourceAborts++, { once: true });
        return Promise.resolve().then(() => fixture.holdSource ? new Promise<void>(done => fixture.sourcePending.push(done)) : undefined)
          .then(() => ({ data: fixture.sourceDenied ? call.table || call.rpc === "beta_synthetic_public_activities" ? [] : false
            : call.table ? [fixture.row] : call.rpc === "beta_synthetic_public_activities" ? [{ activity: fixture.activity }] : true, error: null }))
          .then(resolve, reject);
      } };
    return q;
  }
}
