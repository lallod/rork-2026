"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getSupabaseClient } from "../../lib/supabase/client";

type AdminSupabaseClient = ReturnType<typeof getSupabaseClient>;
type UserRole = "member" | "service_provider" | "event_organizer" | "admin" | "super_admin";

type RoleUser = {
  user_id: string;
  email: string | null;
  display_name: string | null;
  role: UserRole | null;
  status: string | null;
  deleted_at?: string | null;
  is_synthetic_user?: boolean | null;
};

type PermissionRow = {
  role_key: "admin" | "super_admin";
  permission_key: string;
  active: boolean;
};

type AdminRolesProps = {
  client: AdminSupabaseClient;
  adminRole: string;
  adminUserId: string;
  onChanged: () => void;
};

const roleOptions: Array<{ value: UserRole; label: string; description: string }> = [
  { value: "member", label: "Member", description: "Normal dating and community account." },
  { value: "service_provider", label: "Service provider", description: "Can own and manage a service profile." },
  { value: "event_organizer", label: "Event organizer", description: "Can organize and manage events." },
  { value: "admin", label: "Admin", description: "Can operate moderation, users, services, payments, and launch review." },
  { value: "super_admin", label: "Super admin", description: "Full administrative control, including roles and release settings." },
];

const permissionLabels: Record<string, string> = {
  "dashboard.read": "View command dashboard",
  "users.read": "Inspect users",
  "moderation.manage": "Moderate reports and content",
  "verification.manage": "Review profile verification",
  "services.manage": "Review services",
  "payments.read": "Inspect payment state",
  "launch.read": "View launch center",
  "push.read": "Inspect push delivery",
  "audit.read": "View audit history",
  "roles.manage": "Assign and remove roles",
  "release.manage": "Manage release settings",
  "master_data.manage": "Manage product options",
  "feature_flags.manage": "Manage feature controls",
  "operations.manage": "Manage operational controls",
};

function roleLabel(role: string | null) {
  return roleOptions.find((option) => option.value === role)?.label ?? role ?? "No role";
}

function userName(user: RoleUser) {
  return user.display_name?.trim() || user.email?.trim() || user.user_id;
}

export default function AdminRoles({ client, adminRole, adminUserId, onChanged }: AdminRolesProps) {
  const [users, setUsers] = useState<RoleUser[]>([]);
  const [permissions, setPermissions] = useState<PermissionRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nextRole, setNextRole] = useState<UserRole>("member");
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [search, setSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canManage = adminRole === "super_admin";

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [usersResult, permissionsResult] = await Promise.all([
        client.rpc("admin_profiles", { target_user_id: null, row_limit: 1000 }),
        client
          .from("admin_role_permissions")
          .select("role_key,permission_key,active")
          .eq("active", true)
          .order("role_key")
          .order("permission_key"),
      ]);

      if (usersResult.error) throw usersResult.error;
      if (permissionsResult.error) throw permissionsResult.error;

      const realUsers = ((usersResult.data ?? []) as RoleUser[])
        .filter((user) => !user.deleted_at && user.status !== "deleted" && user.is_synthetic_user !== true)
        .sort((a, b) => {
          const roleOrder = Number(["super_admin", "admin"].includes(b.role ?? "")) - Number(["super_admin", "admin"].includes(a.role ?? ""));
          return roleOrder || userName(a).localeCompare(userName(b));
        });
      setUsers(realUsers);
      setPermissions((permissionsResult.data ?? []) as PermissionRow[]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load role management.");
    } finally {
      setIsLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedUser = useMemo(
    () => users.find((user) => user.user_id === selectedId) ?? null,
    [selectedId, users],
  );

  const visibleUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return users;
    return users.filter((user) => [user.display_name, user.email, user.role, user.status, user.user_id]
      .some((value) => String(value ?? "").toLowerCase().includes(query)));
  }, [search, users]);

  const adminCount = users.filter((user) => user.role === "admin").length;
  const superAdminCount = users.filter((user) => user.role === "super_admin").length;

  function selectUser(user: RoleUser) {
    setSelectedId(user.user_id);
    setNextRole(user.role ?? "member");
    setReason("");
    setConfirmed(false);
    setMessage(null);
    setError(null);
  }

  async function saveRole() {
    if (!selectedUser || !canManage || isSaving) return;
    setMessage(null);
    setError(null);
    setIsSaving(true);
    try {
      const { error: mutationError } = await client.rpc("admin_assign_profile_role", {
        target_user_id: selectedUser.user_id,
        next_role: nextRole,
        change_reason: reason.trim(),
      });
      if (mutationError) throw mutationError;

      setMessage(`${userName(selectedUser)} is now ${roleLabel(nextRole)}. The change was added to the audit log.`);
      setReason("");
      setConfirmed(false);
      await load();
      onChanged();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The role could not be changed.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="admin-role-management" aria-label="Roles and access management">
      <div className="admin-role-summary" aria-label="Role totals">
        <div><span>Super admins</span><strong>{superAdminCount}</strong><small>Full control</small></div>
        <div><span>Admins</span><strong>{adminCount}</strong><small>Daily operations</small></div>
        <div><span>Real profiles</span><strong>{users.length}</strong><small>Eligible for assignment</small></div>
        <div><span>Your access</span><strong>{roleLabel(adminRole)}</strong><small>{canManage ? "Can assign roles" : "Read only"}</small></div>
      </div>

      <div className="admin-role-alert" role="note">
        <strong>Protected role distribution</strong>
        <span>Only a super admin can save role changes. Every change needs a reason, is written to the audit log, and the final active super admin cannot be removed.</span>
      </div>

      <div className="admin-role-permissions" aria-label="Administrative permission templates">
        {(["admin", "super_admin"] as const).map((role) => (
          <section key={role}>
            <div className="admin-role-panel-head">
              <div><span>{role === "admin" ? "Daily operations" : "Platform ownership"}</span><h2>{roleLabel(role)}</h2></div>
              <em>{permissions.filter((permission) => permission.role_key === role).length} permissions</em>
            </div>
            <ul>
              {permissions.filter((permission) => permission.role_key === role).map((permission) => (
                <li key={`${role}-${permission.permission_key}`}><i aria-hidden="true">OK</i>{permissionLabels[permission.permission_key] ?? permission.permission_key}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <div className="admin-role-workspace">
        <section className="admin-role-directory">
          <div className="admin-role-panel-head">
            <div><span>Directory</span><h2>Select a real profile</h2></div>
            <button type="button" onClick={() => void load()} disabled={isLoading}>{isLoading ? "Loading..." : "Refresh"}</button>
          </div>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, email, role, or ID"
            aria-label="Search profiles for role assignment"
          />
          <div className="admin-role-user-list">
            {visibleUsers.map((user) => (
              <button
                type="button"
                key={user.user_id}
                className={selectedId === user.user_id ? "active" : ""}
                onClick={() => selectUser(user)}
              >
                <span><strong>{userName(user)}</strong><small>{user.email || user.user_id}</small></span>
                <em className={`admin-role-badge role-${user.role ?? "member"}`}>{roleLabel(user.role)}</em>
              </button>
            ))}
            {!isLoading && !visibleUsers.length ? <p>No real profiles match this search.</p> : null}
          </div>
        </section>

        <section className="admin-role-editor">
          <div className="admin-role-panel-head">
            <div><span>Assignment</span><h2>{selectedUser ? userName(selectedUser) : "Choose a profile"}</h2></div>
            {selectedUser ? <em>{selectedUser.status ?? "unknown"}</em> : null}
          </div>

          {!selectedUser ? (
            <p className="admin-role-empty">Select a profile from the directory to review or change its role.</p>
          ) : (
            <>
              <div className="admin-role-current">
                <span>Current role</span>
                <strong>{roleLabel(selectedUser.role)}</strong>
                {selectedUser.user_id === adminUserId ? <small>This is your own account. Self-demotion is blocked.</small> : null}
              </div>

              <fieldset disabled={!canManage || isSaving}>
                <legend>New role</legend>
                <div className="admin-role-options">
                  {roleOptions.map((option) => (
                    <label key={option.value} className={nextRole === option.value ? "active" : ""}>
                      <input type="radio" name="next-admin-role" value={option.value} checked={nextRole === option.value} onChange={() => { setNextRole(option.value); setConfirmed(false); }} />
                      <span><strong>{option.label}</strong><small>{option.description}</small></span>
                    </label>
                  ))}
                </div>

                <label className="admin-role-reason">
                  <span>Reason for the change</span>
                  <textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} rows={4} placeholder="Explain why this person needs this role. Minimum 10 characters." />
                  <small>{reason.trim().length}/500 characters</small>
                </label>

                <label className="admin-role-confirm">
                  <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
                  <span>I reviewed this person, the selected access, and the reason.</span>
                </label>
              </fieldset>

              {!canManage ? <p className="admin-role-readonly">Your admin role can inspect assignments. A super admin must approve and save changes.</p> : null}
              {error ? <p className="admin-role-message error" role="alert">{error}</p> : null}
              {message ? <p className="admin-role-message success" role="status">{message}</p> : null}
              <button
                type="button"
                className="admin-role-save"
                disabled={!canManage || isSaving || !confirmed || reason.trim().length < 10 || nextRole === selectedUser.role}
                onClick={() => void saveRole()}
              >
                {isSaving ? "Saving role..." : "Save role assignment"}
              </button>
            </>
          )}
        </section>
      </div>

      {error && !selectedUser ? <p className="admin-role-message error" role="alert">{error}</p> : null}
    </section>
  );
}
