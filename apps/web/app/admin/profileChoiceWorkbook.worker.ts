import { profileChoiceWorkbookBytes, readProfileChoiceSourceFile, reviewProfileChoiceWorkbook } from "./profileChoiceWorkbook";

let busy = false;
self.onmessage = async (event: MessageEvent<{ mode: "source" | "export" | "review"; source?: unknown;
  locale: "en-US" | "ckb-IQ"; buffer?: ArrayBuffer; filename?: string }>) => {
  if (busy) return;
  busy = true;
  try {
    const { mode, source, locale, buffer, filename } = event.data;
    if (mode === "source" && buffer instanceof ArrayBuffer && typeof filename === "string") {
      const loaded = await readProfileChoiceSourceFile(buffer, filename, locale);
      self.postMessage({ status: "ready", mode, loaded });
    } else if (mode === "export") {
      const result = await profileChoiceWorkbookBytes(source, locale);
      self.postMessage({ status: "ready", mode, ...result }, { transfer: [result.buffer] });
    } else if (mode === "review" && buffer instanceof ArrayBuffer && typeof filename === "string") {
      const review = await reviewProfileChoiceWorkbook(source, buffer, filename, locale);
      self.postMessage({ status: "ready", mode, review });
    } else throw new Error("Unsupported profile-choice workbook request.");
  } catch {
    self.postMessage({ status: "error" });
  }
  self.close();
};
