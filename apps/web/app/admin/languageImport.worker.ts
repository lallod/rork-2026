import { reviewLanguageWorkbook, WorkbookRejected } from "./languageImport";

self.onmessage = async (event: MessageEvent<{ buffer: ArrayBuffer; filename: string; locale: string }>) => {
  try {
    const { buffer, filename, locale } = event.data;
    if (!(buffer instanceof ArrayBuffer) || !["ckb", "en"].includes(locale) || typeof filename !== "string") throw new Error("Invalid request");
    self.postMessage({ status: "ready", review: await reviewLanguageWorkbook(buffer, filename, locale) });
  } catch (error) {
    self.postMessage({ status: "error", message: error instanceof WorkbookRejected ? error.message : "Could not validate this workbook. Nothing was changed." });
  }
};
