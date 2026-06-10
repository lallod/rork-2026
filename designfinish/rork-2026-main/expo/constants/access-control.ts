export type AppRole = 'member' | 'editor' | 'admin' | 'super_admin';

export type DataSourceMode = 'demo' | 'live';

export interface RoleDefinition {
  id: AppRole;
  label: string;
  description: string;
}

export const ROLE_DEFINITIONS: RoleDefinition[] = [
  { id: 'member', label: 'Member', description: 'Regular user with no admin tools' },
  { id: 'editor', label: 'Editor', description: 'Can review and edit profile content quality' },
  { id: 'admin', label: 'Admin', description: 'Can monitor launch health and moderate platform records' },
  { id: 'super_admin', label: 'Super Admin', description: 'Can assign roles and switch admin review mode' },
];

export const ROLE_LABELS: Record<AppRole, string> = {
  member: 'Member',
  editor: 'Editor',
  admin: 'Admin',
  super_admin: 'Super Admin',
};

export const DATA_SOURCE_LABELS: Record<DataSourceMode, string> = {
  demo: 'Review mode',
  live: 'Connected',
};

const explicitAdminPreviewUnlock = process.env.EXPO_PUBLIC_ENABLE_ADMIN_PREVIEW_UNLOCK;
const isProductionBuild = process.env.NODE_ENV === 'production';

export const ADMIN_PREVIEW_UNLOCK_ENABLED = !isProductionBuild && explicitAdminPreviewUnlock !== 'false';
