export * from "./member-translation-lists-ports";
export { default } from "./member-translation-lists-ports";

export async function withPublicationAccount(memberId: string, run: (account: any) => Promise<unknown>) {
  const f = (window as any).eventsFixture;
  return run({ assertCurrent() { if (f.memberId !== memberId) throw Error("Synthetic account changed"); }, client: {
    rpc(name: string, args: any) {
      return { async abortSignal(signal: AbortSignal) {
        f.sourceReads.push({ name, args, memberId });
        signal.addEventListener("abort", () => f.sourceAborts++, { once: true });
        if (f.holdSource) await new Promise<void>(done => f.sourcePending.push(done));
        if (f.sourceDenied) return { data: [], error: null };
        const item = f.activity;
        if (name === "beta_synthetic_public_activities") return { data: [{ activity: item }], error: null };
        if (name === "beta_synthetic_activity_engagement") return { data: [{ activity_id: item.id.slice(3), hidden: f.sourceHidden }], error: null };
        if (name === "beta_message_shared_entities") return { data: [{ type: "event", id: item.id.slice(3), routeId: item.id,
          isSynthetic: true, title: f.shareMismatch ? "AI test: old title" : Array.from("AI test: " + item.title).slice(0, 300).join("") }], error: null };
        throw Error("Unexpected event source RPC");
      } };
    },
  } });
}
