import { appContentWorkbookBytes, readAppContentSourceFile, reviewAppContentWorkbook } from "./appContentWorkbook";

let busy = false;
self.onmessage = async (event: MessageEvent<{ mode: "source" | "export" | "review"; source?: unknown;
  locale: "en-US" | "ckb-IQ"; buffer?: ArrayBuffer; filename?: string }>) => {
  if (busy) return;
  busy = true;
  try {
    const { mode, source, locale, buffer, filename } = event.data;
    if (mode === "source" && buffer instanceof ArrayBuffer && typeof filename === "string") {
      const loaded = await readAppContentSourceFile(buffer, filename, locale);
      self.postMessage({ status: "ready", mode, loaded });
    } else if (mode === "export") {
      const result = await appContentWorkbookBytes(source, locale);
      self.postMessage({ status: "ready", mode, ...result }, { transfer: [result.buffer] });
    } else if (mode === "review" && buffer instanceof ArrayBuffer && typeof filename === "string") {
      const review = await reviewAppContentWorkbook(source, buffer, filename, locale);
      self.postMessage({ status: "ready", mode, review });
    } else throw new Error("Unsupported app-content workbook request.");
  } catch {
    self.postMessage({ status: "error" });
  }
  self.close();
};
