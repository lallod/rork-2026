import * as ImagePicker from "expo-image-picker";
import { SaveFormat } from "expo-image-manipulator";
import { manipulateImageAsync as manipulateAsync } from "./manipulateImage";

import { showAppAlert } from "@/lib/ui/alerts";
import { releaseSanitizedImage } from "./releaseSanitizedImage";
import { createMediaActivity, type MediaActivity } from "./mediaActivity";
import type { PickedImageLease } from "./pickedImageLease";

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
  isCurrent?: () => boolean;
  activity?: MediaActivity;
  lease?: PickedImageLease;
};

type TakeImageOptions = Omit<PickImageOptions, "allowsMultipleSelection" | "selectionLimit">;

const MAX_UPLOAD_IMAGE_EDGE = 2048;
const UPLOAD_IMAGE_QUALITY = 0.78;

export type ProfilePhotoVariantKind = "full" | "card" | "avatar" | "blur";

export type PreparedProfilePhotoVariant = {
  kind: ProfilePhotoVariantKind;
  uri: string;
  width: number;
  height: number;
  mimeType: "image/jpeg";
};

const PROFILE_PHOTO_VARIANT_SPECS: readonly {
  kind: ProfilePhotoVariantKind;
  maxEdge: number;
  quality: number;
}[] = [
  { kind: "full", maxEdge: 1440, quality: 0.78 },
  { kind: "card", maxEdge: 720, quality: 0.74 },
  { kind: "avatar", maxEdge: 256, quality: 0.7 },
  { kind: "blur", maxEdge: 48, quality: 0.45 },
];

function resizeForLongestEdge(width: number, height: number, maxEdge: number) {
  if (Math.max(width, height) <= maxEdge) return [];
  return [{ resize: width >= height ? { width: maxEdge } : { height: maxEdge } }];
}

function assertImageDimensions(width: number, height: number, maxEdge = 8192) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0
    || Math.max(width, height) > maxEdge || width * height > 24_000_000) {
    throw new Error("Image dimensions are too large");
  }
}

export async function prepareProfilePhotoVariants(uri: string): Promise<PreparedProfilePhotoVariant[]> {
  const probe = await manipulateAsync(uri, [], { compress: 0.95, format: SaveFormat.JPEG });
  const variants: PreparedProfilePhotoVariant[] = [];
  let transferred = false;
  try {
    assertImageDimensions(probe.width, probe.height);
    if (Math.max(probe.width, probe.height) < 320) {
      throw new Error("Profile photos must be at least 320 pixels on the longest edge.");
    }
    // Bound native memory and avoid unfinished conversions after a sibling fails.
    for (const spec of PROFILE_PHOTO_VARIANT_SPECS) {
      const prepared = await manipulateAsync(
        probe.uri,
        resizeForLongestEdge(probe.width, probe.height, spec.maxEdge),
        { compress: spec.quality, format: SaveFormat.JPEG },
      );
      variants.push({ kind: spec.kind, uri: prepared.uri, width: prepared.width,
        height: prepared.height, mimeType: "image/jpeg" });
      assertImageDimensions(prepared.width, prepared.height, spec.maxEdge);
    }
    transferred = true;
    return variants;
  } finally {
    if (!transferred) for (const variant of variants) releaseSanitizedImage(variant.uri, uri);
    if (!transferred || !variants.some(variant => variant.uri === probe.uri)) {
      releaseSanitizedImage(probe.uri, uri);
    }
  }
}

async function preparePickedImage(asset: ImagePicker.ImagePickerAsset) {
  const longestEdge = Math.max(asset.width ?? 0, asset.height ?? 0);
  const actions = longestEdge > MAX_UPLOAD_IMAGE_EDGE
    ? [{ resize: asset.width >= asset.height ? { width: MAX_UPLOAD_IMAGE_EDGE } : { height: MAX_UPLOAD_IMAGE_EDGE } }]
    : [];
  const prepared = await manipulateAsync(asset.uri, actions, {
    compress: UPLOAD_IMAGE_QUALITY,
    format: SaveFormat.JPEG,
  });
  try {
    assertImageDimensions(prepared.width, prepared.height, MAX_UPLOAD_IMAGE_EDGE);
  } catch (error) {
    releaseSanitizedImage(prepared.uri, asset.uri);
    throw error;
  }
  return prepared.uri;
}

function releasePickedImages(uris: string[], assets: ImagePicker.ImagePickerAsset[]) {
  for (const uri of uris) {
    if (!assets.some(asset => asset.uri === uri)) releaseSanitizedImage(uri, assets[0]?.uri ?? "");
  }
}

async function preparePickedImages(assets: ImagePicker.ImagePickerAsset[], isCurrent: () => boolean) {
  const prepared: { uri: string; source: string }[] = [];
  let transferred = false;
  try {
    for (const asset of assets) {
      if (!isCurrent()) return [];
      prepared.push({ uri: await preparePickedImage(asset), source: asset.uri });
      if (!isCurrent()) return [];
    }
    transferred = true;
    return Array.from(new Set(prepared.map(image => image.uri).filter(Boolean)));
  } finally {
    if (!transferred) for (const image of prepared) {
      if (!assets.some(asset => asset.uri === image.uri)) releaseSanitizedImage(image.uri, image.source);
    }
  }
}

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
  isCurrent: isOwnerCurrent = () => true,
  activity: suppliedActivity,
  lease,
}: PickImageOptions = {}) {
  const activity = suppliedActivity ?? createMediaActivity(isOwnerCurrent);
  const isCurrent = () => !lease?.released && isOwnerCurrent() && activity.isCurrent();
  try {
    if (!isCurrent()) return [];
    const permission = await activity.dialog(() => ImagePicker.requestMediaLibraryPermissionsAsync());
    if (!isCurrent()) return [];
    if (!permission) return [];
    if (!permission.granted) {
      showAppAlert(permissionTitle, permissionMessage);
      return [];
    }

    const result = await activity.dialog(() => ImagePicker.launchImageLibraryAsync({
      allowsEditing: allowsMultipleSelection ? false : allowsEditing,
      allowsMultipleSelection,
      aspect,
      mediaTypes: ["images"],
      quality,
      ...(selectionLimit === undefined ? {} : { selectionLimit }),
    }));

    if (!isCurrent() || !result || result.canceled) {
      return [];
    }

    const images = await preparePickedImages(result.assets, isCurrent);
    if (!isCurrent()) {
      releasePickedImages(images, result.assets);
      return [];
    }
    if (lease && !lease.adopt(images, result.assets.map(asset => asset.uri))) return [];
    return images;
  } catch {
    if (isCurrent()) showAppAlert(errorTitle, errorMessage);
    return [];
  } finally {
    if (!suppliedActivity) activity.dispose();
  }
}

export async function takeImageUri({
  allowsEditing = false,
  aspect,
  errorMessage = "Could not open your camera. Choose a photo from your device instead.",
  errorTitle = "Could not take photo",
  permissionMessage = "Allow camera access to take a photo for your story.",
  permissionTitle = "Camera access needed",
  quality = 0.86,
  isCurrent: isOwnerCurrent = () => true,
  activity: suppliedActivity,
  lease,
}: TakeImageOptions = {}) {
  const activity = suppliedActivity ?? createMediaActivity(isOwnerCurrent);
  const isCurrent = () => !lease?.released && isOwnerCurrent() && activity.isCurrent();
  try {
    if (!isCurrent()) return null;
    const permission = await activity.dialog(() => ImagePicker.requestCameraPermissionsAsync());
    if (!isCurrent()) return null;
    if (!permission) return null;
    if (!permission.granted) {
      showAppAlert(permissionTitle, permissionMessage);
      return null;
    }

    const result = await activity.dialog(() => ImagePicker.launchCameraAsync({
      allowsEditing,
      aspect,
      mediaTypes: ["images"],
      quality,
    }));

    if (!isCurrent() || !result || result.canceled) {
      return null;
    }

    const asset = result.assets[0];
    if (!asset) return null;
    const images = await preparePickedImages([asset], isCurrent);
    if (!isCurrent()) {
      releasePickedImages(images, [asset]);
      return null;
    }
    if (lease && !lease.adopt(images, [asset.uri])) return null;
    return images[0] ?? null;
  } catch {
    if (isCurrent()) showAppAlert(errorTitle, errorMessage);
    return null;
  } finally {
    if (!suppliedActivity) activity.dispose();
  }
}
