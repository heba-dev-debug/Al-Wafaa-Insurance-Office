# Project notes for AI coding agents

This is the management system of Al-Wafaa Insurance Office (Palestine, Arabic RTL): customers, vehicles and properties, insurance policies of every type, vehicle and personal licenses, receivables and payments tied to paper ledgers and receipts, an Excel import of the office's existing data, reminders before anything expires (WhatsApp only), a daily follow-up queue for staff, reports, a full audit log, and a read-only portal for customers. The full scope is in `docs/REQUIREMENTS.md`; the office's original brief is `docs/ORIGINAL-SPEC.md`. Team, split by module, each owning her modules end to end (database, permissions, tests, `lib/`, screens; D-43): **A = Heba** (`heba-dev-debug`: setup and deploy, staff/permissions/audit, money (receivables, payments, statement, cashbox), archive and files, Excel import, backup and security; new to backend, so explain simply in Palestinian Arabic, step by step), **B = Dana** (`dana-mariam`: design system and login, customers and vehicles, policies and licenses, reminders/follow-up/WhatsApp, search/dashboards/reports, customer portal). Whoever finishes her modules picks up the other's next task. The approved look is `design/wafaa-prototype.html` (tokens in `design/base.css`, D-10). Modules talk to each other only through `lib/queries` and `lib/actions` (one file per module), with one Issue and one small PR per task.

## Read first
1. `README.md`, then `docs/REQUIREMENTS.md`, `docs/DECISIONS.md`, `docs/CONTRIBUTING.md`, `docs/PLAN.md`.
2. `docs/BUILD.md` (how every module is built), then the plan for the person you are helping: `docs/PLAN-A.md` (A) or `docs/PLAN-B.md` (B). Data work: `docs/DATABASE.md` and `docs/DATA-IMPORT.md`. Accounts and secrets: `docs/ACCOUNTS.md`.
3. After task 0.4, this Next.js version has breaking changes: read `node_modules/next/dist/docs/` before writing Next.js code.

## Rules
- This project is only about the insurance office. Don't reference or copy from other projects in docs or code.
- The plans are written for roles A and B, not addressed to named people.
- Never add AI attribution (Co-Authored-By, "Generated with …") to commits or PRs.
- One branch and one small PR per task from `docs/PLAN.md`. Conventional commits in English. Update `docs/PLAN.md` last, after `git pull`.
- Work in your own modules' files. When a module needs something from the other person's module, use her `lib/` function; if it is missing, write a typed mock in `lib/mocks/` and open an Issue, or write it and ask her to review.
- A and B have the same rights on everything (D-44): both are admins on every service, either can merge, deploy, run migrations or change settings; modules only say who is responsible for the work. Never leave a step waiting on one specific person. Passwords and keys are shared through the shared vault, but secrets never go into any file in the repository, an Issue or a PR: only the vault, GitHub Secrets, Worker secrets and the local `.env.local`.
- Accuracy before features. Money is `numeric(14,2)` in the database and never a JS float for arithmetic; balances are always computed, never typed in (D-15).
- Financial rows are never updated or deleted: a correction is a reversal with a reason and the user (D-15). Nothing is hard-deleted; records are archived (D-16). Every change lands in `audit_log` (D-17).
- The server decides: money, statuses, reminders and permissions are computed in the database or server actions, never in the browser (D-36).
- Permissions are checked in the database (RLS) and in every server action, not just by hiding buttons (D-24). Identity and license numbers live in `customer_identities`, masked unless the user has `sensitive` (D-28).
- Customer contact is WhatsApp only (message or call). SMS exists in code but stays disabled (D-22).
- All times in `Asia/Hebron` (D-12). Phone fields use `PhoneInput` with the country code (D-13).
- No real customer data outside production: no Excel files, `data/` or `private/` on GitHub, no real names in mocks or seeds (D-32).
- Sync both ways, always (the owner's standing instruction): `git pull` before starting any work and read what changed (the other person's commits, docs, design), then build on it. After every change, commit and push without waiting to be asked. Docs and design go straight to `main`; once code starts (task 0.4), code follows the branch and PR flow in `docs/CONTRIBUTING.md`, and the push is to the branch.
- User-facing text in Palestinian Arabic (screens may use clear Modern Standard Arabic); code, names and comments in English.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
