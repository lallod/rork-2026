const POLICY_VERSION = "2026-08-02";

function cleanValue(value: string | undefined) {
  return value?.trim() ?? "";
}
function cleanOrigin(value: string | undefined) {
  const candidate = cleanValue(value);
  if (!candidate) return "";

  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return "";
    return url.origin;
  } catch {
    return "";
  }
}

function cleanEmail(value: string | undefined) {
  const candidate = cleanValue(value).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate) ? candidate : "";
}

export const publicSiteConfig = {
  policyVersion: POLICY_VERSION,
  publicOrigin: cleanOrigin(process.env.NEXT_PUBLIC_KURDLOVE_PUBLIC_ORIGIN),
  supportEmail: cleanEmail(process.env.NEXT_PUBLIC_KURDLOVE_SUPPORT_EMAIL),
  legalEntity: cleanValue(process.env.NEXT_PUBLIC_KURDLOVE_LEGAL_ENTITY),
  legalCountry: cleanValue(process.env.NEXT_PUBLIC_KURDLOVE_LEGAL_COUNTRY),
};

export const publicSiteIsReleaseConfigured = Boolean(
  publicSiteConfig.publicOrigin
    && publicSiteConfig.supportEmail
    && publicSiteConfig.legalEntity
    && publicSiteConfig.legalCountry,
);

export function publicPageUrl(pathname: string) {
  if (!publicSiteConfig.publicOrigin) return pathname;
  return new URL(pathname, publicSiteConfig.publicOrigin).toString();
}
