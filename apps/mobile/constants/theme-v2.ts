import { Platform } from "react-native";

export const v2Palette = {
  ink: "#0B0B12",
  inkSoft: "#141420",
  velvet: "#1B1B2B",
  smoke: "#A6A8B3",
  mist: "#D8DBE8",
  white: "#F8F8FC",
  coral: "#FF6B7A",
  coralStrong: "#FF4D67",
  aurora: "#FF8AD8",
  ice: "#84E4FF",
  mint: "#7BF2C6",
  lime: "#B7FF6A",
  glowBlue: "#5DA9FF",
  danger: "#FF6A81",
  warning: "#FFB86A",
  success: "#66E2AE"
};

export const v2Gradients = {
  appBackground: ["#08080E", "#12131D", "#1A1730"],
  heroGlow: ["rgba(255,107,122,0.34)", "rgba(132,228,255,0.18)", "rgba(123,242,198,0.08)"],
  panelGlow: ["rgba(255,255,255,0.18)", "rgba(255,255,255,0.05)"],
  matchGlow: ["#FF6B7A", "#FF8AD8", "#84E4FF"],
  forumGlow: ["#5DA9FF", "#84E4FF", "#B7FF6A"],
  eventGlow: ["#FFB86A", "#FF6B7A", "#FF8AD8"]
} as const;

export const v2Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 40
};

export const v2Radius = {
  sm: 14,
  md: 20,
  lg: 28,
  xl: 36,
  pill: 999
};

export const v2Typography = {
  display: {
    xl: 42,
    lg: 34,
    md: 28
  },
  title: {
    lg: 22,
    md: 18,
    sm: 15
  },
  body: {
    lg: 16,
    md: 14,
    sm: 12
  },
  meta: {
    md: 12,
    sm: 11
  }
};

export const v2Shadows =
  Platform.OS === "web"
    ? {
        glow: {
          boxShadow: "0px 10px 24px rgba(255, 107, 122, 0.22)"
        },
        soft: {
          boxShadow: "0px 8px 18px rgba(0, 0, 0, 0.16)"
        }
      }
    : {
        glow: {
          shadowColor: "#FF6B7A",
          shadowOpacity: 0.22,
          shadowRadius: 24,
          shadowOffset: {
            width: 0,
            height: 10
          },
          elevation: 10
        },
        soft: {
          shadowColor: "#000000",
          shadowOpacity: 0.16,
          shadowRadius: 18,
          shadowOffset: {
            width: 0,
            height: 8
          },
          elevation: 8
        }
      };
