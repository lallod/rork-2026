import { Alert, Platform } from "react-native";

function getWebConfirm() {
  return (globalThis as typeof globalThis & { confirm?: (message: string) => boolean }).confirm;
}

export function confirmAppAction(
  title: string,
  message: string,
  confirmLabel: string,
  onConfirm: () => void,
) {
  if (Platform.OS === "web") {
    const confirmFn = getWebConfirm();
    if (confirmFn ? confirmFn(`${title}\n\n${message}`) : true) {
      onConfirm();
    }
    return;
  }

  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: confirmLabel, style: "destructive", onPress: onConfirm },
  ]);
}
