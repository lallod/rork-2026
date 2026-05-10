import { Alert, Platform } from "react-native";

function getWebAlert() {
  return (globalThis as typeof globalThis & { alert?: (message: string) => void }).alert;
}

function getWebConfirm() {
  return (globalThis as typeof globalThis & { confirm?: (message: string) => boolean }).confirm;
}

export function showAppAlert(title: string, message?: string) {
  if (Platform.OS === "web") {
    const alertFn = getWebAlert();
    alertFn?.(message ? `${title}\n\n${message}` : title);
    return;
  }

  Alert.alert(title, message);
}

export function confirmAppAction(
  title: string,
  message: string,
  confirmLabel: string,
  onConfirm: () => void,
) {
  if (Platform.OS === "web") {
    const confirmFn = getWebConfirm();
    if (confirmFn?.(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }

  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: confirmLabel, style: "destructive", onPress: onConfirm },
  ]);
}
