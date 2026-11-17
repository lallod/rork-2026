import { Platform, type ViewStyle } from "react-native";

type ShadowOptions = {
  color: string;
  offsetX?: number;
  offsetY: number;
  radius: number;
  opacity?: number;
  elevation?: number;
  spread?: number;
};

type WebShadowStyle = ViewStyle & { boxShadow: string };

function withOpacity(color: string, opacity: number) {
  const normalized = color.trim();
  const hexMatch = normalized.match(/^#([0-9a-f]{6})$/i);
  if (hexMatch) {
    const value = hexMatch[1];
    const r = Number.parseInt(value.slice(0, 2), 16);
    const g = Number.parseInt(value.slice(2, 4), 16);
    const b = Number.parseInt(value.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${opacity})`;
  }

  const rgbMatch = normalized.match(/^rgb\(([^)]+)\)$/i);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]},${opacity})`;
  }

  if (normalized.startsWith("rgba(")) {
    return normalized;
  }

  return normalized;
}

export function platformShadow(options: ShadowOptions): ViewStyle {
  const offsetX = options.offsetX ?? 0;
  const opacity = options.opacity ?? 0.12;

  if (Platform.OS === "web") {
    const spread = options.spread ?? 0;
    return {
      boxShadow: `${offsetX}px ${options.offsetY}px ${options.radius}px ${spread}px ${withOpacity(options.color, opacity)}`,
    } as WebShadowStyle;
  }

  return {
    shadowColor: options.color,
    shadowOffset: { width: offsetX, height: options.offsetY },
    shadowOpacity: opacity,
    shadowRadius: options.radius,
    elevation: options.elevation,
  };
}
