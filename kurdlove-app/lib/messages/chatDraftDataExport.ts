import { Platform } from "react-native";
import * as Sharing from "expo-sharing";
import { sharePersonalDataExportFile } from "@/lib/privacy/personalDataExportCache";

export async function saveChatDraftDataExport(readData: () => Promise<string>, assertCurrent: () => void, dialogTitle: string, kind: "draft" | "message" = "draft"): Promise<void> {
  assertCurrent();
  if (Platform.OS !== "web" && !await Sharing.isAvailableAsync()) throw new Error("File sharing is not available on this device.");
  assertCurrent();
  const json = await readData();
  assertCurrent();
  if (typeof json !== "string" || !json || json.length > 6100000) throw new Error("Could not create your data export.");
  const fileName = `kurdlove-${kind}-recovery-${new Date().toISOString().slice(0, 10)}.json`;
  if (Platform.OS === "web") {
    const url = URL.createObjectURL(new Blob([json], { type: "application/json;charset=utf-8" }));
    const link = document.createElement("a");
    try {
      link.href = url; link.download = fileName;
      document.body.appendChild(link);
      assertCurrent();
      link.click();
    } finally { link.remove(); URL.revokeObjectURL(url); }
    return;
  }
  await sharePersonalDataExportFile(fileName, json, async uri => {
    assertCurrent();
    await Sharing.shareAsync(uri, { dialogTitle, mimeType: "application/json", UTI: "public.json" });
  });
}
