import { languageWorkbookBytes } from "./languageWorkbook";

self.onmessage = async (event: MessageEvent<{ locale: string }>) => {
  try {
    const result = await languageWorkbookBytes(event.data.locale);
    self.postMessage({ status: "ready", ...result }, { transfer: [result.buffer] });
  } catch {
    self.postMessage({ status: "error" });
  }
};
