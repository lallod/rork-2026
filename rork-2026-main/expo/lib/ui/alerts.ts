import { Alert, Platform } from "react-native";
import { translateTextNode } from "@/lib/i18n";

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

export function showAppAlert(title: string, message?: string, confirmLabel?: string) {
  title = translateTextNode(title);
  message = message === undefined ? undefined : translateTextNode(message);
  confirmLabel = confirmLabel === undefined ? undefined : translateTextNode(confirmLabel);

  if (Platform.OS === "web") {
    if (webAlertListener) {
      webAlertListener({ id: nextAlertId(), kind: "alert", title, message, confirmLabel });
      return;
    }

    const alertFn = getWebAlert();
    alertFn?.(message ? `${title}\n\n${message}` : title);
    return;
  }

  if (confirmLabel !== undefined) {
    Alert.alert(title, message, [{ text: confirmLabel }]);
  } else {
    Alert.alert(title, message);
  }
}

export function confirmAppAction(
  title: string,
  message: string,
  confirmLabel: string,
  onConfirm: () => void,
  cancelLabel = "Cancel",
) {
  title = translateTextNode(title);
  message = translateTextNode(message);
  confirmLabel = translateTextNode(confirmLabel);
  cancelLabel = translateTextNode(cancelLabel);

  if (Platform.OS === "web") {
    if (webAlertListener) {
      webAlertListener({
        id: nextAlertId(),
        kind: "confirm",
        title,
        message,
        confirmLabel,
        cancelLabel,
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
    { text: cancelLabel, style: "cancel" },
    { text: confirmLabel, style: "destructive", onPress: onConfirm },
  ]);
}
