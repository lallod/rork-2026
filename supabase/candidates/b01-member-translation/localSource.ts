/// <reference path="./fasttext.d.ts" />
import createFastText from "@echogarden/fasttext-wasm/fasttext_wasm.cjs";
import { translationField } from "./contentFields.ts";
import type { TranslationDocument } from "./supabaseAccess.ts";

export const LOCAL_SOURCE_VERSION = "b01-fasttext-lid176-v1";
export const LOCAL_SOURCE_MEMORY_BYTES = 64 * 1024 * 1024;
const modelHash = "8f3472cfe8738a7b6099e8e999c3cbfae0dcd15696aac7d7738a8039db603e83";
const wasmHash = "b670788a65dd0f7d1ecbec5107269b1013d0a879d39f1d0269148436656863ab";
const invalidControls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069\ufeff]/u;
type Language = "en" | "ckb" | "nb";
type Model = InstanceType<Awaited<ReturnType<typeof createFastText>>["FastText"]>;

async function fingerprint(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function literals(text: string, known: readonly string[]) {
  if (!Array.isArray(known) || known.length > 32) return null;
  const automatic = text.match(/https?:\/\/[^\s<>"{}]+|www\.[^\s<>"{}]+|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}|[@#][\p{L}\p{N}_]+|[+\-\u2212]?\p{Nd}+(?:[.,:/\-\u066b\u066c]\p{Nd}+)*(?:[%\u066a])?/gu) ?? [];
  const values = [...known, ...automatic];
  if (values.some((value) => typeof value !== "string" || !value.trim() || value.length > 256
    || invalidControls.test(value) || !text.includes(value))) return null;
  const unique = [...new Set(values)].sort((a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0));
  return unique.length <= 32 ? unique : null;
}

function classify(model: Model, text: string): Language | null {
  // Predict across all 176 languages; never force an unsupported language into our allowlist.
  const predictions = model.predict(text.replace(/\s+/gu, " ").trim() + "\n", 3, 0);
  try {
    if (predictions.size() < 2) return null;
    const [score, label] = predictions.get(0), [runnerUp] = predictions.get(1);
    if (!Number.isFinite(score) || !Number.isFinite(runnerUp) || score < 0.9
      || score > 1.0001 || runnerUp < 0 || score - runnerUp < 0.25) return null;
    const language = label === "__label__en" ? "en" : label === "__label__ckb" ? "ckb" : label === "__label__no" ? "nb" : null;
    if (!language) return null;
    const letters = text.match(/\p{L}/gu) ?? [];
    const script = language === "ckb" ? /\p{Script_Extensions=Arabic}/u : /\p{Script_Extensions=Latin}/u;
    return letters.every((letter) => script.test(letter)) ? language : null;
  } finally { predictions.delete(); }
}

/** Inactive, local-only detector. The host supplies pinned package bytes, never a download URL. */
export async function createLocalTranslationSource(resources: { model: Uint8Array; wasm: Uint8Array }) {
  if (!(resources?.model instanceof Uint8Array) || resources.model.byteLength !== 938013
    || !(resources.wasm instanceof Uint8Array) || resources.wasm.byteLength !== 875075) throw new Error("SOURCE_MODEL_UNAVAILABLE");
  const modelBytes = new Uint8Array(resources.model), wasmBytes = new Uint8Array(resources.wasm);
  if (await fingerprint(modelBytes) !== modelHash || await fingerprint(wasmBytes) !== wasmHash) throw new Error("SOURCE_MODEL_UNAVAILABLE");
  const engine = await createFastText({ wasmBinary: wasmBytes,
    wasmMemory: new WebAssembly.Memory({ initial: 256, maximum: LOCAL_SOURCE_MEMORY_BYTES / 65536 }),
    print() {}, printErr() {},
    // Emscripten resolves this name even with wasmBinary. An empty data URI cannot fetch a remote fallback.
    locateFile() { return "data:application/wasm;base64,"; } });
  let model: Model | null = new engine.FastText();
  let fileWritten = false;
  try {
    engine.FS.writeFile("/source-language.ftz", modelBytes);
    fileWritten = true;
    model.loadModel("/source-language.ftz");
  } catch {
    model.delete(); model = null;
    throw new Error("SOURCE_MODEL_UNAVAILABLE");
  } finally {
    if (fileWritten) engine.FS.unlink("/source-language.ftz");
    modelBytes.fill(0);
  }
  const sentences = new Intl.Segmenter("en", { granularity: "sentence" });
  return Object.freeze({
    resolve(document: TranslationDocument, knownLiterals: readonly string[] = []) {
      try {
        if (!model || !document || !translationField(document.kind, document.field)
          || typeof document.text !== "string" || !document.text.trim() || document.text.length > 2000
          || invalidControls.test(document.text) || !document.fields
          || Object.keys(document.fields).length !== 1 || document.fields[document.field] !== document.text) return null;
        const fromDocument = document.knownLiterals === undefined ? [] : document.knownLiterals;
        if (!Array.isArray(fromDocument) || fromDocument.length > 32 || !Array.isArray(knownLiterals) || knownLiterals.length > 32) return null;
        const preserve = literals(document.text, [...new Set([...fromDocument, ...knownLiterals])]);
        if (!preserve) return null;
        let sample = document.text;
        for (const literal of preserve) sample = sample.split(literal).join(" ");
        const letterCount = (sample.match(/\p{L}/gu) ?? []).length;
        if (letterCount < 40) return null;
        const source = classify(model, sample);
        if (!source) return null;
        // Reject identifiable mixed-language sentences. Short fragments remain an explicit test limit.
        for (const { segment } of sentences.segment(sample)) {
          if ((segment.match(/\p{L}/gu) ?? []).length >= 24 && classify(model, segment) !== source) return null;
        }
        return Object.freeze({ source, preserve: Object.freeze(preserve) });
      } catch { return null; }
    },
    dispose() { const current = model; model = null; current?.delete(); },
  });
}
