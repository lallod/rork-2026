/// <reference path="./fasttext.d.ts" />
import model from "@echogarden/fasttext-wasm/lid.176.ftz";
import wasm from "@echogarden/fasttext-wasm/fasttext_wasm.wasm";
import { createTranslationSourceHost } from "./sourceHost.ts";

export { LOCAL_SOURCE_VERSION, LOCAL_SOURCE_MEMORY_BYTES } from "./localSource.ts";
export { SOURCE_STARTUP_BUDGET_MS, SOURCE_RESOLVE_BUDGET_MS } from "./sourceHost.ts";

const host = createTranslationSourceHost(async () => ({ model, wasm }));

/** Build-only entry: one lazy detector for this private server module/isolate. */
export function getPackagedTranslationSource() { return host; }
