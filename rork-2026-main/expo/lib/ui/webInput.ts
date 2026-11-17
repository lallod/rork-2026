import { Platform } from "react-native";

export const WEB_TEXT_INPUT_RESET = Platform.OS === "web"
  ? ({ outlineStyle: "none" } as never)
  : undefined;
