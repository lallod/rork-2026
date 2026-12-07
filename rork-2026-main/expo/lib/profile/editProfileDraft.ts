import type { UserProfile } from "@/types/domain";
import { isImageReference } from "@/lib/validation/urls";

function signedProfilePhotoIdentity(uri: string) {
  try {
    const url = new URL(uri);
    const prefix = "/storage/v1/object/sign/profile-photos/";
    return url.protocol === "https:" && url.pathname.startsWith(prefix) && url.pathname.length > prefix.length
      ? `${url.origin}${url.pathname}` : null;
  } catch {
    return null;
  }
}

export async function renewEditableProfilePhoto(
  uri: string,
  userId: string,
  isCurrent: () => boolean,
  loadProfile: () => Promise<UserProfile>,
): Promise<string | null> {
  const identity = signedProfilePhotoIdentity(uri);
  if (!identity || !isCurrent()) return null;
  const profile = await loadProfile();
  if (!isCurrent() || profile.id !== userId) return null;
  return getEditablePhotos(profile).find((photo) => photo !== uri && signedProfilePhotoIdentity(photo) === identity) ?? null;
}

export function getEditablePhotos(user: UserProfile) {
  const photos = Array.from(new Set(user.photos.map((photo) => photo.trim()).filter(isImageReference)));
  return photos.length ? photos : isImageReference(user.avatar) ? [user.avatar.trim()] : [];
}

export function getEditProfileDraft(user: UserProfile) {
  const culture = user.kurdishCulture;
  const dating = user.dating;
  const list = (values: string[] | undefined) => (values ?? []).join(", ");
  return {
    bio: user.bio, aboutMe: user.aboutMe ?? "", occupation: user.occupation, education: user.education,
    region: user.region, hometown: user.hometown ?? "", interests: user.interests,
    dialect: culture.dialect, motherTongueLevel: culture.motherTongueLevel, tribe: culture.tribe ?? "",
    traditionalDance: list(culture.traditionalDance), favoriteKurdishMusic: list(culture.favoriteKurdishMusic),
    kurdishValues: list(culture.kurdishValues), otherLanguages: list(culture.otherLanguages),
    newrozCelebration: culture.newrozCelebration ?? "", connectionToHomeland: culture.connectionToHomeland ?? "",
    lookingFor: dating.lookingFor, relationshipStatus: dating.relationshipStatus, height: dating.height ?? "",
    bodyType: dating.bodyType ?? "", religion: dating.religion, loveLanguage: dating.loveLanguage,
    wantsChildren: dating.wantsChildren, idealDate: dating.idealDate ?? "",
    greenFlags: list(dating.greenFlags), dealbreakers: list(dating.dealbreakers), photos: getEditablePhotos(user),
  };
}

export function editProfileDraftKey(draft: Record<string, unknown>) {
  return JSON.stringify(Object.keys(draft).sort().map((key) => [key, draft[key]]));
}
