import { OAuth2Client } from "google-auth-library";
import { env } from "./env.js";

const googleClient = new OAuth2Client();

export type VerifiedGoogleUser = {
  providerUserId: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  avatarUrl?: string;
};

function getAllowedGoogleAudiences() {
  return [
    env.googleWebClientId,
    env.googleIosClientId,
    env.googleAndroidClientId
  ].map((value) => value.trim()).filter(Boolean);
}

export function isGoogleAuthConfigured() {
  return getAllowedGoogleAudiences().length > 0;
}

export async function verifyGoogleIdToken(idToken: string): Promise<VerifiedGoogleUser> {
  const audiences = getAllowedGoogleAudiences();
  if (audiences.length === 0) {
    throw new Error("Google sign-in is not configured");
  }

  const ticket = await googleClient.verifyIdToken({
    idToken,
    audience: audiences
  });
  const payload = ticket.getPayload();
  if (!payload?.sub || !payload.email) {
    throw new Error("Invalid Google account payload");
  }

  return {
    providerUserId: payload.sub,
    email: payload.email.trim().toLowerCase(),
    emailVerified: payload.email_verified === true,
    displayName: (payload.name || payload.email.split("@")[0] || "KurdLove member").trim(),
    avatarUrl: payload.picture
  };
}
