import type { TextStyle } from "react-native";
import type { AppLanguage } from "@/lib/i18n";

export const SORANI_FONTS = {
  SoraniRegular: require("../../assets/fonts/NotoSansArabic-Regular.ttf"),
  SoraniBold: require("../../assets/fonts/NotoSansArabic-Bold.ttf"),
};

export function containsSoraniScript(value: unknown): boolean {
  return typeof value === "string" && /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]/u.test(value);
}

export function localizedFontStyle(
  language: AppLanguage,
  fontsReady: boolean,
  weight: TextStyle["fontWeight"],
  hasSoraniText = false,
): TextStyle | undefined {
  if (!fontsReady || (language !== "ckb" && !hasSoraniText)) return undefined;
  const bold = weight === "bold" || Number(weight) >= 600;
  return {
    fontFamily: bold ? "SoraniBold" : "SoraniRegular",
    // Each native family is loaded from its own face; avoid requesting a missing weight.
    fontWeight: "normal",
    letterSpacing: 0,
  };
}
