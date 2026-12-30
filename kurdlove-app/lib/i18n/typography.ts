import type { TextStyle } from "react-native";
import type { AppLanguage } from "@/lib/i18n";

export const SORANI_FONTS = {
  RudawRegular: require("../../assets/fonts/Rudaw-Regular.ttf"),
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
    // Rudaw Bold's KUR language system omits contextual shaping features.
    fontFamily: bold ? "SoraniBold" : "RudawRegular",
    // Each native family is loaded from its own face; avoid requesting a missing weight.
    fontWeight: "normal",
    letterSpacing: 0,
  };
}
