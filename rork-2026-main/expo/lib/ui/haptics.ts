import { Platform } from "react-native";
import * as ExpoHaptics from "expo-haptics";

export { ImpactFeedbackStyle, NotificationFeedbackType } from "expo-haptics";

export async function impactAsync(style: ExpoHaptics.ImpactFeedbackStyle) {
  if (Platform.OS === "web") {
    return;
  }

  try {
    await ExpoHaptics.impactAsync(style);
  } catch {
    // Haptics are optional feedback; unsupported devices should not surface runtime errors.
  }
}

export async function notificationAsync(type: ExpoHaptics.NotificationFeedbackType) {
  if (Platform.OS === "web") {
    return;
  }

  try {
    await ExpoHaptics.notificationAsync(type);
  } catch {
    // Haptics are optional feedback; unsupported devices should not surface runtime errors.
  }
}

export async function selectionAsync() {
  if (Platform.OS === "web") {
    return;
  }

  try {
    await ExpoHaptics.selectionAsync();
  } catch {
    // Haptics are optional feedback; unsupported devices should not surface runtime errors.
  }
}
