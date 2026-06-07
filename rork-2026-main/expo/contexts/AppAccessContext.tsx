import { useCallback, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import createContextHook from '@nkzw/create-context-hook';
import { AppRole, DataSourceMode, ROLE_DEFINITIONS } from '@/constants/access-control';
import { subscribeToAuthSessionExpired } from '@/lib/api/authSessionEvents';
import { fetchStoredApiAuthUser, getApiAuthToken, setApiAccessRole, setApiAuthToken } from '@/lib/api/client';

const ACCESS_STATE_STORAGE_KEY = 'kurdlove_access_state';
const ALLOW_DEMO_ACCESS = process.env.EXPO_PUBLIC_ALLOW_DEMO_ACCESS === "true";
const CAN_PERSIST_PREVIEW_ACCESS = process.env.NODE_ENV !== 'production' || ALLOW_DEMO_ACCESS;
const APP_ROLES: AppRole[] = ['member', 'editor', 'admin', 'super_admin'];
const DATA_SOURCE_MODES: DataSourceMode[] = ['demo', 'live'];

interface AccessState {
  role: AppRole;
  dataSourceMode: DataSourceMode;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  hasLoadedStoredAccess: boolean;
  availableRoles: { id: AppRole; label: string; description: string }[];
  setRole: (nextRole: AppRole) => void;
  setDataSourceMode: (nextMode: DataSourceMode) => void;
  cycleAdminRole: () => void;
}

function parseStoredAccessState(rawValue: string | null): Partial<{ role: unknown; dataSourceMode: unknown }> {
  if (!CAN_PERSIST_PREVIEW_ACCESS || !rawValue) {
    return {};
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Partial<{ role: unknown; dataSourceMode: unknown }>
      : {};
  } catch {
    return {};
  }
}

function isAppRole(value: unknown): value is AppRole {
  return typeof value === 'string' && APP_ROLES.includes(value as AppRole);
}

function isDataSourceMode(value: unknown): value is DataSourceMode {
  return typeof value === 'string' && DATA_SOURCE_MODES.includes(value as DataSourceMode);
}

function appRoleFromApiRole(role?: string | null): AppRole {
  return String(role ?? "").toLowerCase() === "admin" ? "admin" : "member";
}

export const [AppAccessProvider, useAppAccess] = createContextHook<AccessState>(() => {
  const [role, setRoleState] = useState<AppRole>('member');
  const [dataSourceMode, setDataSourceModeState] = useState<DataSourceMode>('demo');
  const [hasLoadedStoredAccess, setHasLoadedStoredAccess] = useState(false);

  useEffect(() => {
    let isMounted = true;

    Promise.all([AsyncStorage.getItem(ACCESS_STATE_STORAGE_KEY), getApiAuthToken()])
      .then(async ([rawValue, authToken]) => {
        if (!isMounted) {
          return;
        }

        const parsed = parseStoredAccessState(rawValue);

        const storedMode = isDataSourceMode(parsed.dataSourceMode) ? parsed.dataSourceMode : null;
        const requestedMode = storedMode ?? (authToken ? "live" : "demo");
        if (requestedMode !== "live" && isAppRole(parsed.role)) {
          setRoleState(parsed.role);
        } else {
          setRoleState("member");
        }

        if (requestedMode !== "live" || !authToken) {
          setDataSourceModeState("demo");
          return;
        }

        const authUser = await fetchStoredApiAuthUser();
        if (isMounted && authUser) {
          setRoleState(appRoleFromApiRole(authUser.role));
          setDataSourceModeState("live");
          return;
        }

        if (isMounted) {
          setDataSourceModeState("demo");
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (isMounted) {
          setHasLoadedStoredAccess(true);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    setApiAccessRole(role);
  }, [role]);

  useEffect(() => {
    return subscribeToAuthSessionExpired(() => {
      setRoleState("member");
      setDataSourceModeState("demo");
    });
  }, []);

  useEffect(() => {
    if (!CAN_PERSIST_PREVIEW_ACCESS || !hasLoadedStoredAccess) {
      return;
    }

    void AsyncStorage.setItem(ACCESS_STATE_STORAGE_KEY, JSON.stringify({ role, dataSourceMode }));
  }, [dataSourceMode, hasLoadedStoredAccess, role]);

  const isAdmin = role === 'admin' || role === 'super_admin';
  const isSuperAdmin = role === 'super_admin';

  const setRole = useCallback((nextRole: AppRole) => {
    setRoleState(nextRole);
  }, []);

  const setDataSourceMode = useCallback((nextMode: DataSourceMode) => {
    if (nextMode === 'demo') {
      void setApiAuthToken(null);
    }
    if (nextMode === 'live') {
      setRoleState('member');
    }
    setDataSourceModeState(nextMode);
  }, []);

  const cycleAdminRole = useCallback(() => {
    const roleOrder: AppRole[] = ['member', 'editor', 'admin', 'super_admin'];
    const currentIndex = roleOrder.indexOf(role);
    const nextRole = roleOrder[(currentIndex + 1) % roleOrder.length] ?? 'member';
    setRoleState(nextRole);
  }, [role]);

  return useMemo(() => ({
    role,
    dataSourceMode,
    isAdmin,
    isSuperAdmin,
    hasLoadedStoredAccess,
    availableRoles: ROLE_DEFINITIONS,
    setRole,
    setDataSourceMode,
    cycleAdminRole,
  }), [role, dataSourceMode, isAdmin, isSuperAdmin, hasLoadedStoredAccess, setRole, setDataSourceMode, cycleAdminRole]);
});
