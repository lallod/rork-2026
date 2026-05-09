import * as ImagePicker from "expo-image-picker";

// Centralized media selection keeps permission flow consistent across profile and posting.
export async function pickImageFromLibrary() {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    return null;
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    allowsEditing: true,
    quality: 0.8
  });

  if (result.canceled || !result.assets.length) {
    return null;
  }

  return result.assets[0];
}
