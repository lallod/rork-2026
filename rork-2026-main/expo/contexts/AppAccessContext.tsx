import { useCallback, useMemo, useState } from 'react';
import createContextHook from '@nkzw/create-context-hook';
import { AppRole, DataSourceMode, ROLE_DEFINITIONS, ROLE_LABELS } from '@/constants/access-control';

interface AccessState {
  role: AppRole;
  dataSourceMode: DataSourceMode;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  availableRoles: { id: AppRole; label: string; description: string }[];
  setRole: (nextRole: AppRole) => void;
  setDataSourceMode: (nextMode: DataSourceMode) => void;
  cycleAdminRole: () => void;
}

export const [AppAccessProvider, useAppAccess] = createContextHook<AccessState>(() => {
  const [role, setRoleState] = useState<AppRole>('super_admin');
  const [dataSourceMode, setDataSourceModeState] = useState<DataSourceMode>('demo');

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

  const cycleAdminRole = useCallback(() => {
    const roleOrder: AppRole[] = ['member', 'editor', 'admin', 'super_admin'];
    const currentIndex = roleOrder.indexOf(role);
    const nextRole = roleOrder[(currentIndex + 1) % roleOrder.length] ?? 'member';
    console.log('[AppAccess] cycleAdminRole', { previousRole: role, nextRole, nextLabel: ROLE_LABELS[nextRole] });
    setRoleState(nextRole);
  }, [role]);

  return useMemo(() => ({
    role,
    dataSourceMode,
    isAdmin,
    isSuperAdmin,
    availableRoles: ROLE_DEFINITIONS,
    setRole,
    setDataSourceMode,
    cycleAdminRole,
  }), [role, dataSourceMode, isAdmin, isSuperAdmin, setRole, setDataSourceMode, cycleAdminRole]);
});
