import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import createContextHook from '@nkzw/create-context-hook';
import { useQueryClient } from '@tanstack/react-query';
import { AppRole, DataSourceMode } from '@/constants/access-control';
import { subscribeToAuthSessionExpired } from '@/lib/api/authSessionEvents';
import { captureApiAuthScope, fetchStoredApiAuthUser, getApiAuthToken, setApiAuthToken } from '@/lib/api/client';
import { fetchSupabaseAuthUser, signOutSupabase } from '@/lib/supabase/auth';
import { captureSupabaseAccount } from '@/lib/supabase/accountScope';
import { runAuthMutation, waitForAuthMutations } from '@/lib/auth/authMutations';
import { isSupabaseAuthEnabled, isSupabasePasswordRecoveryPage, supabase } from '@/lib/supabase/client';
import { authEventAction, classifyAuthRecoveryError } from '@/lib/auth/sessionRecovery';

interface AccessState {
  role: AppRole;
  dataSourceMode: DataSourceMode;
  authUserId: string | null;
  verifiedAuthUserId: string | null;
  hasLiveAuthSession: boolean;
  requiresLegalConsent: boolean;
  hasLoadedStoredAccess: boolean;
  hasSessionRestoreError: boolean;
  setRole: (nextRole: AppRole) => void;
  activateLiveSession: (role?: string | null, requiresLegalConsent?: boolean) => void;
  markLegalConsentComplete: () => void;
  retryStoredAccess: () => Promise<void>;
}

function appRoleFromApiRole(role?: string | null): AppRole {
  return String(role ?? "").toLowerCase() === "admin" ? "admin" : "member";
}

const E2E_AUTH_ENABLED = (process.env.EXPO_PUBLIC_ENABLE_E2E_AUTH ?? "false").toLowerCase() === "true";

export const [AppAccessProvider, useAppAccess] = createContextHook<AccessState>(() => {
  const [role, setRoleState] = useState<AppRole>('member');
  const [dataSourceMode, setDataSourceModeState] = useState<DataSourceMode>('live');
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [verifiedAuthUserId, setVerifiedAuthUserId] = useState<string | null>(null);
  const [hasLiveAuthSession, setHasLiveAuthSession] = useState(false);
  const [requiresLegalConsent, setRequiresLegalConsent] = useState(false);
  const [hasLoadedStoredAccess, setHasLoadedStoredAccess] = useState(false);
  const [hasSessionRestoreError, setHasSessionRestoreError] = useState(false);
  const restoreAttemptRef = useRef(0);
  const activeAuthUserIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const queryClient = useQueryClient();

  const resetAccess = useCallback(() => {
    queryClient.clear();
    activeAuthUserIdRef.current = null;
    setAuthUserId(null);
    setVerifiedAuthUserId(null);
    setRoleState("member");
    setDataSourceModeState("live");
    setHasLiveAuthSession(false);
    setRequiresLegalConsent(false);
    setHasSessionRestoreError(false);
  }, [queryClient]);

  const adoptAuthenticatedUser = useCallback((userId: string) => {
    const previousUserId = activeAuthUserIdRef.current;
    if (previousUserId !== userId) setVerifiedAuthUserId(null);
    if (previousUserId && previousUserId !== userId) {
      queryClient.clear();
    }
    activeAuthUserIdRef.current = userId;
    setAuthUserId(userId);
  }, [queryClient]);

  const restoreStoredAccess = useCallback(async (showLoading = true) => {
    if (!mountedRef.current) return;
    if (isSupabasePasswordRecoveryPage) {
      resetAccess();
      setHasLoadedStoredAccess(true);
      return;
    }
    const attempt = restoreAttemptRef.current + 1;
    restoreAttemptRef.current = attempt;
    const current = () => mountedRef.current && restoreAttemptRef.current === attempt;
    if (showLoading) setHasLoadedStoredAccess(false);
    setHasSessionRestoreError(false);
    try {
      if (isSupabaseAuthEnabled()) {
        await waitForAuthMutations();
        if (!current()) return;
        const { data, error } = await supabase.auth.getSession();
        if (!current()) return;
        if (error) throw error;
        if (!data.session) {
          await runAuthMutation(async () => {
            const latest = await supabase.auth.getSession();
            if (!current()) return;
            if (latest.error) throw latest.error;
            if (latest.data.session) return;
            await setApiAuthToken(null);
            if (current()) resetAccess();
          });
          return;
        }
        const account = await captureSupabaseAccount(data.session.user.id);
        try {
          if (!current()) return;
          const authUser = await fetchSupabaseAuthUser(account.userId);
          if (!current()) return;
          account.assertCurrent();
          if (!authUser) throw new Error("Not signed in");
          const latest = await supabase.auth.getSession();
          if (!current()) return;
          account.assertCurrent();
          if (latest.error) throw latest.error;
          if (latest.data.session?.user.id !== authUser.id) throw new Error("Not signed in");
          await setApiAuthToken(latest.data.session.access_token);
          if (!current()) return;
          account.assertCurrent();
          adoptAuthenticatedUser(authUser.id);
          setRoleState(appRoleFromApiRole(authUser.role));
          setDataSourceModeState("live");
          setHasLiveAuthSession(true);
          setRequiresLegalConsent(authUser.requiresLegalConsent);
          setVerifiedAuthUserId(authUser.id);
        } catch (restoreError) {
          if (!current() || !account.isCurrent()) return;
          if (classifyAuthRecoveryError(restoreError) === "signed_out") {
            const apiScope = await captureApiAuthScope();
            if (!current() || !account.isCurrent()) return;
            const signedOut = await signOutSupabase(account.userId, () => current() && account.isCurrent(), "local");
            if (signedOut && apiScope.token === account.accessToken) await apiScope.clear();
          } else {
            throw restoreError;
          }
        } finally {
          account.dispose();
        }
        return;
      }

      const authToken = await getApiAuthToken();
      if (!current()) return;
      if (!authToken) {
        resetAccess();
        return;
      }
      const authUser = await fetchStoredApiAuthUser();
      if (!current()) return;
      if (!authUser) {
        resetAccess();
        return;
      }
      adoptAuthenticatedUser(authUser.id);
      setRoleState(appRoleFromApiRole(authUser.role));
      setDataSourceModeState("live");
      setHasLiveAuthSession(true);
      setRequiresLegalConsent(false);
      setVerifiedAuthUserId(authUser.id);
    } catch (error) {
      if (!current()) return;
      if (!isSupabaseAuthEnabled() && classifyAuthRecoveryError(error) === "signed_out") {
        resetAccess();
      } else {
        setHasSessionRestoreError(true);
      }
    } finally {
      if (current()) setHasLoadedStoredAccess(true);
    }
  }, [adoptAuthenticatedUser, resetAccess]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      restoreAttemptRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (E2E_AUTH_ENABLED && typeof window !== "undefined") {
      try {
        const stored = JSON.parse(window.localStorage.getItem("kurdlove_access_state") ?? "{}") as {
          role?: string;
          dataSourceMode?: string;
        };
        setRoleState(appRoleFromApiRole(stored.role));
        setDataSourceModeState(stored.dataSourceMode === "local" ? "local" : "live");
        setHasLiveAuthSession(true);
        setRequiresLegalConsent(false);
        setHasLoadedStoredAccess(true);
        return;
      } catch {
        // Fall through to the real session loader when the explicit E2E state is invalid.
      }
    }
    void restoreStoredAccess();
  }, [restoreStoredAccess]);

  useEffect(() => {
    if (!isSupabaseAuthEnabled() || E2E_AUTH_ENABLED || isSupabasePasswordRecoveryPage) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mountedRef.current) return;
      const action = authEventAction(event, Boolean(session));
      if (action !== "signed_out" && action !== "restore") return;
      // Invalidate immediately, before any deferred restoration can run.
      const eventAttempt = ++restoreAttemptRef.current;
      clearTimeout(timer);
      if (action === "signed_out") resetAccess();
      if (action === "restore" && session) {
        adoptAuthenticatedUser(session.user.id);
        void setApiAuthToken(session.access_token).catch(() => {
          if (mountedRef.current && restoreAttemptRef.current === eventAttempt) setHasSessionRestoreError(true);
        });
      }
      timer = setTimeout(() => {
        if (mountedRef.current && restoreAttemptRef.current === eventAttempt) void restoreStoredAccess(false);
      }, 0);
    });
    return () => { clearTimeout(timer); subscription.unsubscribe(); };
  }, [adoptAuthenticatedUser, resetAccess, restoreStoredAccess]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeToAuthSessionExpired(() => {
      const eventAttempt = ++restoreAttemptRef.current;
      clearTimeout(timer);
      if (isSupabaseAuthEnabled()) {
        timer = setTimeout(() => {
          if (mountedRef.current && restoreAttemptRef.current === eventAttempt) void restoreStoredAccess(false);
        }, 0);
        return;
      }
      resetAccess();
      setHasLoadedStoredAccess(true);
    });
    return () => { clearTimeout(timer); unsubscribe(); };
  }, [resetAccess, restoreStoredAccess]);

  const setRole = useCallback((nextRole: AppRole) => {
    setRoleState(nextRole);
  }, []);

  const activateLiveSession = useCallback((nextRole?: string | null, nextRequiresLegalConsent = false) => {
    setRoleState(appRoleFromApiRole(nextRole));
    setDataSourceModeState("live");
    setHasLiveAuthSession(true);
    setRequiresLegalConsent(nextRequiresLegalConsent);
  }, []);

  const markLegalConsentComplete = useCallback(() => {
    setRequiresLegalConsent(false);
  }, []);

  return useMemo(() => ({
    role,
    dataSourceMode,
    authUserId,
    verifiedAuthUserId,
    hasLiveAuthSession,
    requiresLegalConsent,
    hasLoadedStoredAccess,
    hasSessionRestoreError,
    setRole,
    activateLiveSession,
    markLegalConsentComplete,
    retryStoredAccess: () => restoreStoredAccess(true),
  }), [role, dataSourceMode, authUserId, verifiedAuthUserId, hasLiveAuthSession, requiresLegalConsent, hasLoadedStoredAccess, hasSessionRestoreError, setRole, activateLiveSession, markLegalConsentComplete, restoreStoredAccess]);
});
