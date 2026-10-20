# Project notes for AI coding agents

This is the management system of Al-Wafaa Insurance Office (Palestine, Arabic RTL): customers, vehicles and properties, insurance policies of every type, vehicle and personal licenses, receivables and payments tied to paper ledgers and receipts, an Excel import of the office's existing data, reminders before anything expires (WhatsApp only), a daily follow-up queue for staff, reports, a full audit log, and a read-only portal for customers. The full scope is in `docs/REQUIREMENTS.md`; the office's original brief is `docs/ORIGINAL-SPEC.md`. Team: **A = Heba** (`heba-dev-debug`: database, server, permissions, engines, deploy; new to backend, so explain simply in Palestinian Arabic, step by step), **B = Dana** (`dana-mariam`: every screen: components, pages, the customer portal, on mocks until the contract is real). The approved look is `design/wafaa-prototype.html` (tokens in `design/base.css`, D-10). A and B work in parallel through a contract in `lib/` (`queries` + `actions`), with one Issue and one small PR per task.

## Read first
1. `README.md`, then `docs/REQUIREMENTS.md`, `docs/DECISIONS.md`, `docs/CONTRIBUTING.md`, `docs/PLAN.md`.
2. The plan for the person you are helping: `docs/FRONTEND.md` (B) or `docs/BACKEND.md` (A). Data work: `docs/DATABASE.md` and `docs/DATA-IMPORT.md`.
3. After task 0.4, this Next.js version has breaking changes: read `node_modules/next/dist/docs/` before writing Next.js code.

## Rules
- This project is only about the insurance office. Don't reference or copy from other projects in docs or code.
- The plans are written for roles A and B, not addressed to named people.
- Never add AI attribution (Co-Authored-By, "Generated with …") to commits or PRs.
- One branch and one small PR per task from `docs/PLAN.md`. Conventional commits in English. Update `docs/PLAN.md` last, after `git pull`.
- Stay in your role's files (see `docs/CONTRIBUTING.md`). B only writes in `lib/mocks/` inside `lib/`; anything else goes through an Issue.
- Nobody waits: when something is missing, use a typed mock or stub and open a request Issue.
- Accuracy before features. Money is `numeric(14,2)` in the database and never a JS float for arithmetic; balances are always computed, never typed in (D-15).
- Financial rows are never updated or deleted: a correction is a reversal with a reason and the user (D-15). Nothing is hard-deleted; records are archived (D-16). Every change lands in `audit_log` (D-17).
- The server decides: money, statuses, reminders and permissions are computed in the database or server actions, never in the browser (D-36).
- Permissions are checked in the database (RLS) and in every server action, not just by hiding buttons (D-24). Identity and license numbers live in `customer_identities`, masked unless the user has `sensitive` (D-28).
- Customer contact is WhatsApp only (message or call). SMS exists in code but stays disabled (D-22).
- All times in `Asia/Hebron` (D-12). Phone fields use `PhoneInput` with the country code (D-13).
- No real customer data outside production: no Excel files, `data/` or `private/` on GitHub, no real names in mocks or seeds (D-32).
- Sync both ways, always (the owner's standing instruction): `git pull` before starting any work and read what changed (the other person's commits, docs, design), then build on it. After every change, commit and push without waiting to be asked. Docs and design go straight to `main`; once code starts (task 0.4), code follows the branch and PR flow in `docs/CONTRIBUTING.md`, and the push is to the branch.
- User-facing text in Palestinian Arabic (screens may use clear Modern Standard Arabic); code, names and comments in English.
