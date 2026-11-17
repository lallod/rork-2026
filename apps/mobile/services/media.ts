import * as ImagePicker from "expo-image-picker";

import { showAppAlert } from "@/lib/ui-alerts";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function inferImageMimeType(uri: string) {
  const dataUrlMatch = uri.match(/^data:([^;,]+)[;,]/i);
  if (dataUrlMatch?.[1]?.startsWith("image/")) {
    return dataUrlMatch[1].toLowerCase();
  }

  const cleanUri = uri.split("?")[0]?.split("#")[0]?.toLowerCase() ?? "";
  if (cleanUri.endsWith(".png")) return "image/png";
  if (cleanUri.endsWith(".webp")) return "image/webp";
  if (cleanUri.endsWith(".gif")) return "image/gif";
  return "image/jpeg";
}

function getBase64ByteLength(value?: string | null) {
  const normalized = value?.replace(/\s/g, "") ?? "";
  if (!normalized) {
    return 0;
  }

  const padding = normalized.endsWith("==") ? 2 : normalized.endsWith("=") ? 1 : 0;
  return Math.floor((normalized.length * 3) / 4) - padding;
}

// Centralized media selection keeps permission flow consistent across profile and posting.
export async function pickImageFromLibrary() {
  let permission;
  try {
    permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  } catch (error) {
    showAppAlert("Could not open photos", error instanceof Error && error.message.trim() ? error.message : "Photo access is not available on this device.");
    return null;
  }

  if (!permission.granted) {
    showAppAlert("Photo access needed", "Allow photo library access in device settings to choose an image.");
    return null;
  }

  let result;
  try {
    result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      quality: 0.8,
      base64: true
    });
  } catch (error) {
    showAppAlert("Could not open photos", error instanceof Error && error.message.trim() ? error.message : "Try again or paste an image URL instead.");
    return null;
  }

  if (result.canceled || !result.assets.length) {
    return null;
  }

  const asset = result.assets[0];
  const selectedBytes = asset.fileSize ?? getBase64ByteLength(asset.base64);
  if (selectedBytes > MAX_IMAGE_BYTES) {
    showAppAlert("Image is too large", "Choose an image smaller than 5 MB.");
    return null;
  }

  return {
    ...asset,
    mimeType: asset.mimeType ?? inferImageMimeType(asset.uri)
  };
}
