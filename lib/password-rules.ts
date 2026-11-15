// Staff password rules (D-25): checked live on the activation screen and again on the server,
// from this one file, so both say the same thing. Plain functions, no secrets: safe in the browser.

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 72; // bcrypt's limit

// The ones people reach for first; a match is refused whatever the rules say.
const COMMON = [
  "password", "passw0rd", "qwerty", "123456", "1234567890", "abc123", "111111", "iloveyou",
  "admin", "welcome", "letmein", "wafaa", "alwafaa", "palestine", "falastin",
];

export type PasswordRule = { key: string; label: string; ok: boolean };

/** Each rule with whether the password meets it (for the live checklist). */
export function passwordRules(password: string, username = ""): PasswordRule[] {
  const lower = password.toLowerCase();
  const user = username.trim().toLowerCase();
  return [
    { key: "length", label: `${PASSWORD_MIN} أحرف على الأقل`, ok: password.length >= PASSWORD_MIN && password.length <= PASSWORD_MAX },
    { key: "letters", label: "حرف كبير وحرف صغير بالإنجليزي (A و a)", ok: /[A-Z]/.test(password) && /[a-z]/.test(password) },
    { key: "digit", label: "رقم واحد على الأقل", ok: /\d/.test(password) },
    { key: "symbol", label: "رمز واحد على الأقل، مثل ! @ # $ %", ok: /[^A-Za-z0-9\s]/.test(password) },
    {
      key: "personal",
      label: "ما فيها اسم المستخدم، وما هي كلمة سر مشهورة",
      ok: password.length > 0 && !(user.length >= 3 && lower.includes(user)) && !COMMON.some((c) => lower.includes(c)),
    },
  ];
}

/** The first rule the password breaks, as a sentence for the error, or null if it's fine. */
export function passwordProblem(password: string, username = ""): string | null {
  const broken = passwordRules(password, username).find((r) => !r.ok);
  return broken ? `كلمة السر لازم يكون فيها: ${broken.label}.` : null;
}
