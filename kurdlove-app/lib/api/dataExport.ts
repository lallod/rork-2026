import { Platform } from "react-native";
import * as Sharing from "expo-sharing";
import { supabase } from "@/lib/supabase/client";
import { sharePersonalDataExportFile } from "@/lib/privacy/personalDataExportCache";

type PersonalDataExport = Record<string, unknown> & {
  exportId?: string;
  generatedAt?: string;
};

function exportFileName(payload: PersonalDataExport) {
  const date = typeof payload.generatedAt === "string" && /^\d{4}-\d{2}-\d{2}T/u.test(payload.generatedAt)
    ? payload.generatedAt.slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  return `kurdlove-personal-data-${date}.json`;
}

export async function requestLivePersonalDataExport(): Promise<PersonalDataExport> {
  const { data, error } = await supabase.rpc("export_my_data");
  if (error) {
    // PostgREST failures are plain objects, not Error instances in every runtime.
    if (error.code === "P0001" && error.message === "Please wait 15 minutes before creating another export") {
      throw new Error("Please wait 15 minutes before creating another export.");
    }
    throw new Error("Could not create your data export.");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("The account service returned an invalid data export.");
  }
  return data as PersonalDataExport;
}

export async function savePersonalDataExport(payload: PersonalDataExport, assertCurrentAccount: () => void = () => {}): Promise<void> {
  const fileName = exportFileName(payload);
  const json = `${JSON.stringify(payload, null, 2)}\n`;
  assertCurrentAccount();

  if (Platform.OS === "web") {
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    try {
      document.body.appendChild(link);
      link.click();
    } finally {
      link.remove();
      URL.revokeObjectURL(url);
    }
    return;
  }

  if (!await Sharing.isAvailableAsync()) {
    throw new Error("File sharing is not available on this device.");
  }

  assertCurrentAccount();
  await sharePersonalDataExportFile(fileName, json, (uri) => Sharing.shareAsync(uri, {
    dialogTitle: "Save your KurdLove data",
    mimeType: "application/json",
    UTI: "public.json",
  }));
}

export async function exportAndSaveLivePersonalData(): Promise<PersonalDataExport> {
  const { data, error } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (error || !userId) throw new Error("Could not create your data export.");

  let accountChanged = false;
  const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
    if (session?.user.id !== userId) accountChanged = true;
  });
  const assertCurrentAccount = () => {
    if (accountChanged) throw new Error("Could not create your data export.");
  };
  try {
    const payload = await requestLivePersonalDataExport();
    const current = await supabase.auth.getSession();
    if (current.error || current.data.session?.user.id !== userId) accountChanged = true;
    assertCurrentAccount();
    await savePersonalDataExport(payload, assertCurrentAccount);
    return payload;
  } finally {
    listener.subscription.unsubscribe();
  }
}
