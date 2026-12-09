type PushNavigationState = {
  userId: string | null;
  verifiedAuthUserId: string | null;
  dataSourceMode: string;
  hasLoadedStoredAccess: boolean;
  hasLiveAuthSession: boolean;
  hasSessionRestoreError: boolean;
  requiresLegalConsent: boolean;
  pathname: string;
  navigationKey?: string;
};

export function pushNavigationAccount(state: PushNavigationState): string | null {
  if (!state.navigationKey || !state.userId || state.verifiedAuthUserId !== state.userId || state.dataSourceMode !== "live"
    || !state.hasLoadedStoredAccess || !state.hasLiveAuthSession
    || state.hasSessionRestoreError || state.requiresLegalConsent) return null;
  const path = state.pathname.replace(/\/$/, "") || "/";
  if (["/auth", "/welcome", "/legal-consent", "/onboarding-profile"].includes(path)
    || path === "/admin" || path.startsWith("/admin/")) return null;
  return state.userId;
}
