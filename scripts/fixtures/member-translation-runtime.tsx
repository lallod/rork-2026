import React, { StrictMode, useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemberTranslationProvider, useMemberTranslation, useMemberTranslationField } from "../../rork-2026-main/expo/contexts/MemberTranslationContext";
import { controls, stats, syntheticFetch, uid } from "./member-translation-runtime-ports";

window.fetch = syntheticFetch;
const query = new QueryClient();
const blank = Object.freeze({ phase: "absent", text: "", canTranslate: false });
const emptySubscribe = () => () => {};
const emptySnapshot = () => blank;
const api = { ...controls, stats, query, runtime: null as any, field: null as any, previous: null as any,
  edit: (_text: string) => {}, unmount: () => {} };
(window as any).runtimeFixture = api;
function Content() {
  const runtime = useMemberTranslation();
  const [original, setOriginal] = useState("A synthetic original selected for the mounted field.");
  const field = useMemberTranslationField({ kind: "post", id: uid(10), field: "body", target: "ckb", original, accessKey: original }, () => true);
  const snapshot = useSyncExternalStore(field?.subscribe ?? emptySubscribe, field?.getSnapshot ?? emptySnapshot, emptySnapshot);
  useEffect(() => { api.previous = api.field; api.field = field; api.runtime = runtime; api.edit = setOriginal; }, [field, runtime]);
  return <main><h1>Local lifecycle fixture</h1><output data-testid="state">{snapshot.phase}</output>
    <p data-testid="text">{snapshot.text}</p><output data-testid="available">{String(snapshot.canTranslate)}</output></main>;
}
const root = createRoot(document.getElementById("root")!);
api.unmount = () => root.unmount();
root.render(<StrictMode><QueryClientProvider client={query}><MemberTranslationProvider><Content /></MemberTranslationProvider></QueryClientProvider></StrictMode>);
