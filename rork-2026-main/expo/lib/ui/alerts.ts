import { Alert, Platform } from "react-native";

export type AppAlertRequest = {
  id: number;
  kind: "alert" | "confirm";
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm?: () => void;
};

type AppAlertListener = (request: AppAlertRequest) => void;

let webAlertListener: AppAlertListener | null = null;
let alertId = 0;

function getWebAlert() {
  return (globalThis as typeof globalThis & { alert?: (message: string) => void }).alert;
}

function getWebConfirm() {
  return (globalThis as typeof globalThis & { confirm?: (message: string) => boolean }).confirm;
}

function nextAlertId() {
  alertId += 1;
  return alertId;
}

export function subscribeAppAlerts(listener: AppAlertListener) {
  webAlertListener = listener;
  return () => {
    if (webAlertListener === listener) {
      webAlertListener = null;
    }
  };
}

export function showAppAlert(title: string, message?: string) {
  if (Platform.OS === "web") {
    if (webAlertListener) {
      webAlertListener({ id: nextAlertId(), kind: "alert", title, message });
      return;
    }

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
    if (webAlertListener) {
      webAlertListener({
        id: nextAlertId(),
        kind: "confirm",
        title,
        message,
        confirmLabel,
        cancelLabel: "Cancel",
        onConfirm,
      });
      return;
    }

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
