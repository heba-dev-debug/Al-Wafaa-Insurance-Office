// The demo site's manager account (.github/workflows/demo.yml), without questions: the username
// and password come from the environment. Run again, it only resets the password.
// Never for the office's real project: demo.yml checks the address before running this.
//
//   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY   the demo project
//   DEMO_USERNAME (default "demo"), DEMO_PASSWORD   the login to show in videos

import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
const username = (process.env.DEMO_USERNAME || "demo").trim().toLowerCase();
const password = process.env.DEMO_PASSWORD ?? "";
if (!url || !secret) throw new Error("NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY is missing.");
if (password.length < 10) throw new Error("DEMO_PASSWORD needs at least 10 characters.");

const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: found, error: findError } = await db.from("staff").select("id, user_id").eq("username", username).maybeSingle();
if (findError) throw new Error(findError.message);

if (found?.user_id) {
  const { error } = await db.auth.admin.updateUserById(found.user_id, { password });
  if (error) throw new Error(error.message);
  console.log(`The demo login "${username}" is there; its password is set again.`);
} else {
  const staff =
    found ??
    (await db
      .from("staff")
      .insert({ username, name: "حساب العرض التجريبي", role: "owner", mfa_required: false })
      .select("id")
      .single()
      .then(({ data, error }) => {
        if (error) throw new Error(error.message);
        return data;
      }));
  const { data: email, error: emailError } = await db.rpc("staff_auth_email", { p_staff: staff.id });
  if (emailError) throw new Error(emailError.message);
  const { data: created, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { staff_id: staff.id },
  });
  if (error) throw new Error(error.message);
  const { error: linkError } = await db
    .from("staff")
    .update({ user_id: created.user.id, activated_at: new Date().toISOString() })
    .eq("id", staff.id);
  if (linkError) throw new Error(linkError.message);
  console.log(`The demo login "${username}" is made.`);
}
