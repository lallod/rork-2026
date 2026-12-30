import type { TextStyle } from "react-native";
import { KurdLoveBrand } from "@/constants/brand";
import { KurdLoveLight, MidnightRose } from "@/constants/colors";

// The start page draws its colors from the shared themes.
export const WELCOME_LIGHT: WelcomePalette = {
  canvas: KurdLoveLight.background, glow: KurdLoveBrand.greenSoft, ink: KurdLoveLight.foreground, accent: KurdLoveLight.accent, muted: KurdLoveLight.mutedForeground, pill: KurdLoveBrand.greenSoft,
  button: KurdLoveLight.primary, buttonText: KurdLoveLight.primaryButtonText, sheet: KurdLoveLight.card,
};
export interface WelcomePalette { canvas: string; glow: string; ink: string; accent: string; muted: string; pill: string; button: string; buttonText: string; sheet: string }
export const WELCOME_DARK: WelcomePalette = {
  canvas: MidnightRose.background, glow: MidnightRose.secondary, ink: MidnightRose.foreground, accent: MidnightRose.accent, muted: MidnightRose.mutedForeground, pill: MidnightRose.secondary,
  button: MidnightRose.primary, buttonText: MidnightRose.primaryButtonText, sheet: MidnightRose.card,
};
export const WELCOME_TILE = { green: KurdLoveBrand.greenDeep, saffron: KurdLoveBrand.sun, ink: KurdLoveBrand.ink, pomegranate: KurdLoveBrand.redDeep };

/** The Sorani fonts are taller than their size suggests; a fixed line height cuts off the letters. */
export function welcomeType(isSorani: boolean, fontSize: number, lineHeight: number, fontWeight: TextStyle["fontWeight"], soraniSize = fontSize): TextStyle {
  return isSorani ? { fontSize: soraniSize, fontWeight } : { fontSize, lineHeight, fontWeight };
}
