import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export function createServiceClient() {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function createAuthenticatedClient(request: Request) {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const authorization = request.headers.get("Authorization") ?? "";

  if (!supabaseUrl || !anonKey || !authorization) {
    throw new Error("Missing authenticated Supabase request configuration");
  }

  return createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export async function getUserFromRequest(request: Request) {
  const authHeader = request.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token) {
    return null;
  }

  const supabase = createServiceClient();
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    return null;
  }

  return data.user;
}

type AdminAuthOptions = {
  superAdminOnly?: boolean;
  forbiddenMessage?: string;
};

export async function requireActiveAdmin(request: Request, options: AdminAuthOptions = {}) {
  const user = await getUserFromRequest(request);
  if (!user) {
    return { error: { message: "Unauthorized", status: 401 }, user: null, supabase: null, adminProfile: null };
  }

  const supabase = createServiceClient();
  const { data: adminProfile, error } = await supabase
    .from("profiles")
    .select("role,status,deleted_at,is_synthetic_user")
    .eq("user_id", user.id)
    .maybeSingle();

  const role = typeof adminProfile?.role === "string" ? adminProfile.role : "";
  const hasAllowedRole = options.superAdminOnly
    ? role === "super_admin"
    : ["admin", "super_admin"].includes(role);
  const isActiveRealAdmin =
    !error
    && hasAllowedRole
    && adminProfile?.status === "active"
    && !adminProfile?.deleted_at
    && adminProfile?.is_synthetic_user !== true;

  if (!isActiveRealAdmin) {
    return { error: { message: options.forbiddenMessage ?? "Forbidden", status: 403 }, user: null, supabase: null, adminProfile: null };
  }

  return { error: null, user, supabase, adminProfile };
}
