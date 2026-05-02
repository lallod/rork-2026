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
  { id: 'admin', label: 'Admin', description: 'Can monitor data health and moderate platform data' },
  { id: 'super_admin', label: 'Super Admin', description: 'Can assign roles and switch global data source mode' },
];

export const ROLE_LABELS: Record<AppRole, string> = {
  member: 'Member',
  editor: 'Editor',
  admin: 'Admin',
  super_admin: 'Super Admin',
};

export const DATA_SOURCE_LABELS: Record<DataSourceMode, string> = {
  demo: 'Demo data',
  live: 'Live database',
};
