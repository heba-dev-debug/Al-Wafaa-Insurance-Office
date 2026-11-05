// npm run staff:owner — the first manager account (3.4, D-25). Run once, on your own machine.
// Asks for the manager's username, name, phone and password in the terminal (the password is
// never shown or saved anywhere but Supabase Auth). The manager then signs in at /login with the
// password; the two-step code is optional since D-26 changed (mfa_required can turn it back on).
//
// Every other staff member is added from the system by the manager (3.5).
// Settings come from .env.local (NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY).

import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
if (!url || !secret) {
  console.error("NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY is missing from .env.local.");
  process.exit(1);
}

const supabase = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const another = process.argv.includes("--another");

const rl = createInterface({ input: stdin, output: stdout });

async function ask(question, check) {
  for (;;) {
    const answer = (await rl.question(question)).trim();
    const problem = check(answer);
    if (!problem) return answer;
    console.log(`  ${problem}`);
  }
}

/** Reads a line without echoing it. */
async function askHidden(question) {
  rl.pause();
  stdout.write(question);
  return new Promise((resolve) => {
    let value = "";
    stdin.setRawMode?.(true);
    stdin.resume();
    const onData = (chunk) => {
      for (const ch of chunk.toString("utf8")) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode?.(false);
          stdin.off("data", onData);
          stdout.write("\n");
          rl.resume();
          resolve(value);
          return;
        }
        if (ch === "\u0003") process.exit(130);
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

const { data: owners, error: ownersError } = await supabase
  .from("staff")
  .select("username")
  .eq("role", "owner")
  .eq("is_active", true)
  .is("archived_at", null);
if (ownersError) {
  console.error(`Couldn't read the staff table: ${ownersError.message}`);
  process.exit(1);
}
if (owners.length > 0 && !another) {
  console.log(`There is already a manager: ${owners.map((o) => o.username).join(", ")}.`);
  console.log("Other staff are added from the system (الموظفين ← إضافة موظف). To add a second manager anyway: npm run staff:owner -- --another");
  process.exit(0);
}

console.log("\nحساب المدير الأول · First manager account\n");

const username = (
  await ask("Username (English letters/numbers, e.g. samar): ", (v) =>
    /^[a-z0-9._-]{3,32}$/i.test(v) ? null : "3 to 32 characters: a-z, 0-9, dot, dash or underscore.",
  )
).toLowerCase();

const name = await ask("Full name (as shown in the system): ", (v) =>
  v.length >= 2 && v.length <= 100 ? null : "2 to 100 characters.",
);

const phone = await ask("WhatsApp number with country code, e.g. +970599123456 (Enter to skip): ", (v) =>
  v === "" || /^\+[1-9][0-9]{7,14}$/.test(v) ? null : "Start with + and the country code, digits only.",
);

let password = "";
for (;;) {
  password = await askHidden("Password (at least 10 characters, hidden): ");
  if (password.length < 10) {
    console.log("  At least 10 characters.");
    continue;
  }
  const again = await askHidden("Password again: ");
  if (again !== password) {
    console.log("  The two don't match.");
    continue;
  }
  break;
}
rl.close();

// The staff row first (its id names the internal sign-in address), then the login.
const { data: staff, error: staffError } = await supabase
  .from("staff")
  .insert({ username, name, phone: phone || null, role: "owner", mfa_required: false })
  .select("id")
  .single();
if (staffError) {
  console.error(`Couldn't add the staff row: ${staffError.message}`);
  process.exit(1);
}

const { data: email } = await supabase.rpc("staff_auth_email", { p_staff: staff.id });
const { data: created, error: authError } = await supabase.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
  user_metadata: { staff_id: staff.id },
});
if (authError) {
  console.error(`Couldn't create the login: ${authError.message}`);
  await supabase.rpc("archive_record", { p_table: "public.staff", p_id: staff.id, p_reason: "إنشاء الحساب ما كمل" });
  process.exit(1);
}

const { error: linkError } = await supabase
  .from("staff")
  .update({ user_id: created.user.id, activated_at: new Date().toISOString() })
  .eq("id", staff.id);
if (linkError) {
  console.error(`Couldn't link the login to the staff row: ${linkError.message}`);
  process.exit(1);
}

console.log(`\nDone. ${name} can sign in at /login as "${username}".`);
console.log("Use a strong password: since D-26 changed, it is the only thing between the manager account and everything.");
