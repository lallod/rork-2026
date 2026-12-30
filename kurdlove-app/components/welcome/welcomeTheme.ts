import type { TextStyle } from "react-native";

// Colors used only on the welcome screen.
export const WELCOME_LIGHT = {
  canvas: "#FAF8F5", glow: "#F8E3DF", ink: "#1B1717", accent: "#C92F45", muted: "#5F5753", pill: "#EEE9E4",
  button: "#1B1717", buttonText: "#FFFFFF", sheet: "#FFFFFF",
};
export type WelcomePalette = typeof WELCOME_LIGHT;
export const WELCOME_DARK: WelcomePalette = {
  canvas: "#171211", glow: "#35191C", ink: "#FAF5F0", accent: "#FF8492", muted: "#C2B7B0", pill: "#2B2422",
  button: "#FAF5F0", buttonText: "#1B1717", sheet: "#211A18",
};
export const WELCOME_TILE = { green: "#1F5B45", saffron: "#F4B740", ink: "#1B1717", pomegranate: "#C92F45" };

/** The Sorani fonts are taller than their size suggests; a fixed line height cuts off the letters. */
export function welcomeType(isSorani: boolean, fontSize: number, lineHeight: number, fontWeight: TextStyle["fontWeight"], soraniSize = fontSize): TextStyle {
  return isSorani ? { fontSize: soraniSize, fontWeight } : { fontSize, lineHeight, fontWeight };
}
