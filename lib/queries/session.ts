import "server-only";

import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";

import type { Permission, StaffRole, StaffViewer, Viewer } from "@/lib/queries/types";
import { createClient } from "@/lib/supabase/server";

// Who is asking (3.3). Every staff page and every server action starts here:
//   const staff = await requirePermission("finance");
// The database checks again on every query (RLS), so a missed check here can't leak data.

export type SignInStep =
  | "signed_out" // no session
  | "disabled" // signed in, but the account is off, archived, or not staff
  | "mfa" // has the two-step code set up and hasn't entered it this session
  | "mfa_setup" // must use the code (manager, D-26) and hasn't set it up yet
  | "in";

const STEP_PAGE: Record<Exclude<SignInStep, "in">, string> = {
  signed_out: "/login",
  disabled: "/logout?reason=disabled",
  mfa: "/login/verify",
  mfa_setup: "/login/setup",
};

// Once per request, however many components ask.
const readSession = cache(async (): Promise<{ step: SignInStep; viewer: StaffViewer | null }> => {
  // Always per request: checking the token reads the clock, which Next.js won't prerender.
  await connection();
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) return { step: "signed_out", viewer: null };

  const { data: rows } = await supabase.rpc("my_sign_in_state");
  const me = rows?.[0];
  if (!me || !me.can_sign_in) return { step: "disabled", viewer: null };

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") return { step: "mfa", viewer: null };
  if (me.mfa_required && aal?.currentLevel !== "aal2") return { step: "mfa_setup", viewer: null };

  const { data: permissions } = await supabase.rpc("my_permissions");
  return {
    step: "in",
    viewer: {
      kind: "staff",
      staffId: me.staff_id,
      name: me.name,
      role: me.role as StaffRole,
      permissions: (permissions ?? []) as Permission[],
    },
  };
});

/** Where the person stands in signing in. */
export async function getSignInStep(): Promise<SignInStep> {
  return (await readSession()).step;
}

/** The signed-in staff member, or a guest. (Customers from a portal link come with 9.1.) */
export async function getViewer(): Promise<Viewer> {
  return (await readSession()).viewer ?? { kind: "guest" };
}

/** The signed-in staff member, or a redirect to the right sign-in step. */
export async function requireStaff(): Promise<StaffViewer> {
  const { step, viewer } = await readSession();
  if (viewer) return viewer;
  redirect(STEP_PAGE[step as Exclude<SignInStep, "in">]);
}

/** The signed-in staff member with this permission, or the "no access" page. */
export async function requirePermission(permission: Permission): Promise<StaffViewer> {
  const viewer = await requireStaff();
  if (!viewer.permissions.includes(permission)) redirect(`/no-access?need=${permission}`);
  return viewer;
}
