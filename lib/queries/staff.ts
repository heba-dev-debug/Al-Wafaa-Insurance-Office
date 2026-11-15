import "server-only";

import { ROLES } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/queries/session";
import type { Permission, StaffMember, StaffRole } from "@/lib/queries/types";

// Staff and permissions (A, 3.5): reading. Writing is in lib/actions/staff.ts.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Everyone on the staff, managers first, with what they can do and when they last signed in. */
export async function getStaffMembers(): Promise<StaffMember[]> {
  await requirePermission("staff");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_list");
  if (error) throw new Error(`staff_list: ${error.message}`);
  return data.map((s) => ({
    id: s.id,
    username: s.username,
    name: s.name,
    phone: s.phone,
    email: s.email,
    role: s.role as StaffRole,
    extraPermissions: (s.extra_permissions ?? []) as Permission[],
    revokedPermissions: (s.revoked_permissions ?? []) as Permission[],
    permissions: (s.permissions ?? []) as Permission[],
    access: s.access as StaffMember["access"],
    mfaRequired: s.mfa_required,
    isActive: s.is_active,
    activated: s.activated,
    inviteExpiresAt: s.invite_expires_at,
    lastLoginAt: s.last_login_at,
  }));
}

export async function getStaffMember(id: string): Promise<StaffMember | null> {
  if (!UUID.test(id)) return null;
  return (await getStaffMembers()).find((s) => s.id === id) ?? null;
}

/** What each role gives, from the database (role_permissions), for the matrix on the staff screen. */
export async function getRolePermissions(): Promise<Record<StaffRole, Permission[]>> {
  await requirePermission("staff");
  const supabase = await createClient();
  const entries = await Promise.all(
    ROLES.map(async (role) => {
      const { data, error } = await supabase.rpc("role_permissions", { p_role: role });
      if (error) throw new Error(`role_permissions: ${error.message}`);
      return [role, (data ?? []) as Permission[]] as const;
    }),
  );
  return Object.fromEntries(entries) as Record<StaffRole, Permission[]>;
}

/**
 * Whose activation link is this, if it still works (the public /activate page, no sign-in).
 * The server asks with the secret key; the token is only ever compared as a hash.
 */
export async function getInvite(
  token: string,
): Promise<{ kind: "activate" | "reset"; name: string; username: string; expiresAt: string } | null> {
  if (!/^[0-9a-f]{48}$/.test(token)) return null;
  const admin = createAdminClient();
  // The first link (activation), or the manager's new-password link: the same page serves both.
  const { data } = await admin.rpc("invite_lookup", { p_token: token });
  if (data?.[0]) return { kind: "activate", name: data[0].name, username: data[0].username, expiresAt: data[0].expires_at };
  const { data: reset } = await admin.rpc("reset_lookup", { p_token: token });
  if (reset?.[0]) return { kind: "reset", name: reset[0].name, username: reset[0].username, expiresAt: reset[0].expires_at };
  return null;
}
