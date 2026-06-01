import * as ImagePicker from "expo-image-picker";

import { showAppAlert } from "@/lib/ui/alerts";

type PickImageOptions = {
  allowsEditing?: boolean;
  allowsMultipleSelection?: boolean;
  aspect?: [number, number];
  errorMessage?: string;
  errorTitle?: string;
  permissionMessage?: string;
  permissionTitle?: string;
  quality?: number;
  selectionLimit?: number;
};

export async function pickImageUris({
  allowsEditing = false,
  allowsMultipleSelection = false,
  aspect,
  errorMessage = "Could not open your photo library. You can still paste an image URL.",
  errorTitle = "Could not choose photo",
  permissionMessage = "Allow photo access to choose an image from your device. You can still paste an image URL.",
  permissionTitle = "Photo access needed",
  quality = 0.86,
  selectionLimit,
}: PickImageOptions = {}) {
  try {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      showAppAlert(permissionTitle, permissionMessage);
      return [];
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      allowsEditing: allowsMultipleSelection ? false : allowsEditing,
      allowsMultipleSelection,
      aspect,
      mediaTypes: ["images"],
      quality,
      selectionLimit,
    });

    if (result.canceled) {
      return [];
    }

    return Array.from(new Set(result.assets.map((asset) => asset.uri).filter(Boolean)));
  } catch {
    showAppAlert(errorTitle, errorMessage);
    return [];
  }
}
