import { useCallback, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import createContextHook from '@nkzw/create-context-hook';
import { AppRole, DataSourceMode, ROLE_DEFINITIONS, ROLE_LABELS } from '@/constants/access-control';

const ACCESS_STORAGE_KEY = 'kurdlove.app-access';

interface AccessState {
  role: AppRole;
  dataSourceMode: DataSourceMode;
  hasCompletedOnboarding: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  availableRoles: { id: AppRole; label: string; description: string }[];
  setRole: (nextRole: AppRole) => void;
  setDataSourceMode: (nextMode: DataSourceMode) => void;
  completeOnboarding: () => void;
  cycleAdminRole: () => void;
}

export const [AppAccessProvider, useAppAccess] = createContextHook<AccessState>(() => {
  const [role, setRoleState] = useState<AppRole>('super_admin');
  const [dataSourceMode, setDataSourceModeState] = useState<DataSourceMode>('demo');
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let mounted = true;
    const hydrate = async () => {
      try {
        const raw = await AsyncStorage.getItem(ACCESS_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as Partial<{ role: AppRole; dataSourceMode: DataSourceMode; hasCompletedOnboarding: boolean }>;
        if (parsed.role) setRoleState(parsed.role);
        if (parsed.dataSourceMode) setDataSourceModeState(parsed.dataSourceMode);
        if (typeof parsed.hasCompletedOnboarding === "boolean") setHasCompletedOnboarding(parsed.hasCompletedOnboarding);
      } catch (error) {
        console.warn('[AppAccess] hydrate failed', error);
      } finally {
        if (mounted) setHydrated(true);
      }
    };
    void hydrate();
    return () => {
      mounted = false;
    };
  }, []);

  const isAdmin = role === 'admin' || role === 'super_admin';
  const isSuperAdmin = role === 'super_admin';

  const setRole = useCallback((nextRole: AppRole) => {
    console.log('[AppAccess] setRole', { previousRole: role, nextRole });
    setRoleState(nextRole);
  }, [role]);

  const setDataSourceMode = useCallback((nextMode: DataSourceMode) => {
    console.log('[AppAccess] setDataSourceMode', { previousMode: dataSourceMode, nextMode });
    setDataSourceModeState(nextMode);
  }, [dataSourceMode]);

  const completeOnboarding = useCallback(() => {
    setHasCompletedOnboarding(true);
  }, []);

  const cycleAdminRole = useCallback(() => {
    const roleOrder: AppRole[] = ['member', 'editor', 'admin', 'super_admin'];
    const currentIndex = roleOrder.indexOf(role);
    const nextRole = roleOrder[(currentIndex + 1) % roleOrder.length] ?? 'member';
    console.log('[AppAccess] cycleAdminRole', { previousRole: role, nextRole, nextLabel: ROLE_LABELS[nextRole] });
    setRoleState(nextRole);
  }, [role]);

  useEffect(() => {
    if (!hydrated) return;
    void AsyncStorage.setItem(ACCESS_STORAGE_KEY, JSON.stringify({ role, dataSourceMode, hasCompletedOnboarding }));
  }, [dataSourceMode, hasCompletedOnboarding, hydrated, role]);

  return useMemo(() => ({
    role,
    dataSourceMode,
    hasCompletedOnboarding,
    isAdmin,
    isSuperAdmin,
    availableRoles: ROLE_DEFINITIONS,
    setRole,
    setDataSourceMode,
    completeOnboarding,
    cycleAdminRole,
  }), [role, dataSourceMode, hasCompletedOnboarding, isAdmin, isSuperAdmin, setRole, setDataSourceMode, completeOnboarding, cycleAdminRole]);
});
