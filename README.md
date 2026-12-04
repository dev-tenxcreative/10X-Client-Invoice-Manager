# 10X Creative Client Portal

A portal for 10X Creative (Pvt) Ltd. Admins manage clients, companies, proposals, invoices, payments, monthly recurring billing and reminder emails. Clients sign in to see and pay their invoices, accept proposals and download statements.

**Stack:** Next.js 16 (App Router, TypeScript strict), Tailwind CSS 4, Zod, MongoDB Atlas (official driver 7), deployed on Vercel, pdf-lib for PDFs and Gmail SMTP through Nodemailer. File storage is not configured yet.

---

## 1. Setup

```bash
npm install
# create .env with the values listed in section 2
npm run seed                # indexes, settings, super admin, demo data
npm run dev                 # http://localhost:3000
```

`npm run seed` prints the super admin's activation link and also emails it. Open it, set a password and you are signed in.

Demo data (two companies, one proposal, three invoices) is marked `isDemo`. Remove it with:

```bash
npm run seed:remove-demo
```

Use `npm run seed -- --no-demo` to skip demo data.

> **npm 11 note:** install scripts are blocked by default. If `tsx` complains about missing binaries, run `npm install-scripts approve esbuild` and then `npm rebuild esbuild`.

## 2. Environment variables

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | Atlas connection string. Keep the literal `<password>`; the app replaces it with `MONGODB_PASSWORD` (URL-encoded). |
| `MONGODB_PASSWORD` | Password of the Atlas database user `dev_db_user`. |
| `MONGODB_DB` | Database name (default `tenx_portal`). |
| `APP_URL` | Public URL used in email links, for example `https://portal.tenxcreative.com`. |
| `SESSION_SECRET` | Random secret (32+ bytes). Already generated in `.env`. |
| `CRON_SECRET` | Protects `/api/cron/daily` and `/api/health`. Already generated in `.env`. |
| `SUPER_ADMIN_EMAIL` | `dev@tenxcreative.com`. This account cannot be deleted, deactivated, demoted or renamed. |
| `EMAIL_PROVIDER` | `smtp` (Gmail) or `console` (development: logs emails instead of sending). |
| `SMTP_HOST` / `SMTP_PORT` | `smtp.gmail.com` / `465`. |
| `SMTP_USER` | The Gmail or Google Workspace mailbox that sends. |
| `SMTP_PASS` | That mailbox's **App Password** (16 characters). |
| `EMAIL_FROM` | For example `10X Creative <billing@tenxcreative.com>`. Must be the mailbox or a verified "Send mail as" alias. |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile. It is shown after the second failed sign-in. If these are empty, Turnstile is off. |

### Gmail App Password

1. Sign in to the sending mailbox. Turn on **2-Step Verification** (Google Account → Security).
2. Open **Google Account → Security → App passwords** and create one called "10X Portal".
3. Put the 16 characters in `SMTP_PASS`. Spaces are ignored.
4. To send as `billing@tenxcreative.com` from another mailbox, add it under Gmail → Settings → Accounts → *Send mail as*.
5. Gmail limits how many emails a day each account can send. Set **Settings → Tax, currency & numbering → Daily email limit** below that limit. Emails over the limit are queued for the next day.

### Atlas network access

Vercel functions do not have fixed outgoing IP addresses. In Atlas → Network Access, allow `0.0.0.0/0` and rely on a strong password plus a least-privilege user. `dev_db_user` only needs **readWrite on `tenx_portal`**. If your Atlas tier supports Private Endpoints or the Atlas Data API with IP allow-listing through a proxy, you can use that instead.

## 3. Local development

* `npm run dev` runs Next.js.
* PDFs are drawn with **pdf-lib**: A4, "Page x of y", same data as the on-screen preview.
* Set `EMAIL_PROVIDER=console` to see emails in the terminal and the Email log without sending.
* Run the daily job by hand: `npm run cron:local` (or `npm run cron:local -- https://your-app-url`).

## 4. Tests

```bash
npm test          # money, numbering, dates/time zone, recurring rules, reminders, permissions,
                  # plus MongoDB integration tests (in-memory replica set):
                  # client A cannot read client B's invoice, atomic client creation,
                  # super admin protection, one invoice per plan per month, reminders once
npm run typecheck
```

Playwright end-to-end tests are **not written yet**. See "Known gaps" below.

## 5. Daily job (cron)

The daily job runs when something calls `POST /api/cron/daily` with `Authorization: Bearer CRON_SECRET`, ideally at 02:30 UTC (08:00 in Colombo). No scheduler is set up in the repo. Each run does the following:

1. **Recurring plans**: for every active plan, creates any month whose billing day has arrived (and catches up missed days). A unique index on `{planId, period}` guarantees one invoice per month. Auto-mode plans email the client. Review-mode plans email admins that a draft is waiting.
2. **Proposals**: marks proposals past their valid-until date as Expired.
3. **Reminders**: sends 3 days before, on the due date, and 3, 7 and 14 days overdue (editable). Each step is sent once (unique `{invoiceId, step}`) and never for Draft, Paid or Void invoices. After the last step, the invoice is flagged and admins are emailed.
4. **Monday digest** of overdue invoices to admins (once per Monday).
5. **Email retries**: failed sends are retried up to 3 times, and queued sends go out after the daily limit resets.

Every step can safely run twice.

## 6. Deployment (Vercel)

Import the repository in Vercel (framework preset: Next.js, no extra config). Add the environment variables from section 2 under Project → Settings → Environment Variables, with `APP_URL` set to the real URL.

Then check the platform. The health check verifies MongoDB, password hashing time, PDF rendering and file storage. Adding `?email=` also sends one test email.

```bash
curl -H "Authorization: Bearer $CRON_SECRET" "https://<app-url>/api/health?email=you@tenxcreative.com"
```

Finally, run `npm run seed` once against production, with `.env` pointing at the production Atlas database.

### Production checklist

- [ ] `APP_URL` is the real HTTPS URL.
- [ ] Atlas user is least-privilege and Network Access is configured.
- [ ] Bank details are filled in under Settings → Bank details. They are empty on purpose; the portal never makes up bank details.
- [ ] Registration and tax numbers are filled in, if they should print on invoices.
- [ ] Default terms in proposals have been reviewed by a lawyer. They are marked as a draft.
- [ ] SPF, DKIM and DMARC are set up (below).
- [ ] `/api/health` shows MongoDB and PDF OK, and the test email arrives.
- [ ] The daily job is scheduled to call `/api/cron/daily` (or trigger it with `npm run cron:local -- <url>`).

## 7. Email deliverability (tenxcreative.com)

* **SPF**: one TXT record on `tenxcreative.com` that includes Google, for example `v=spf1 include:_spf.google.com ~all`. Merge it with any existing SPF record; never publish two.
* **DKIM**: Google Workspace Admin → Apps → Gmail → Authenticate email → generate a 2048-bit key. Add the TXT record (`google._domainkey`), then click *Start authentication*.
* **DMARC**: start with `_dmarc.tenxcreative.com TXT "v=DMARC1; p=none; rua=mailto:dmarc@tenxcreative.com"`. Move to `p=quarantine` once reports look clean.
* Send from the same domain as the authenticated mailbox (`billing@tenxcreative.com`).

## 8. Backup and restore

**Atlas.** Turn on Cloud Backup (M10+) or scheduled snapshots. For a manual export:

```bash
mongodump --uri "mongodb+srv://dev_db_user:PASSWORD@clientmanager.de7bfbd.mongodb.net/tenx_portal" --out backup-$(date +%F)
mongorestore --uri "..." --nsInclude "tenx_portal.*" backup-YYYY-MM-DD/
```

**R2.** Objects are referenced from the `files` collection by key. Copy the bucket with `rclone` (S3-compatible R2 endpoint) on a schedule, for example `rclone sync r2:tenx-portal-files backup:tenx-portal-files`. Restore the database and the bucket from the same point in time.

## 9. How it is organised

```
src/
  app/                     routes (admin/*, portal/*, auth pages, api/*)
  app/actions/             server actions (auth, admin, portal); all validate with Zod on the server
  components/              UI (server components) and components/client (interactive)
  lib/
    services/              business logic: users, companies, invoices, payments, plans,
                           reminders, proposals, reports, jobs, audit, counters, settings
    documents/             invoice and proposal HTML templates (screen preview + PDF)
    pdf/                   pdf-lib renderer
    email/                 sendEmail(), provider switch, templates and the branded layout
    auth/                  sessions, scrypt hashing, password policy, rate limits, Turnstile
    money.ts dates.ts schedule.ts   pure rules (unit-tested)
    i18n.ts                interface text in one place (for Sinhala and Tamil later)
scripts/                   seed, remove-demo, run-cron
```

### Rules worth knowing

* **Money** is stored as integers in minor units (cents), with a currency code on every document. All totals are calculated on the server, and amounts in different currencies are never added together.
* **Dates** are stored as `YYYY-MM-DD` in Asia/Colombo time and displayed like "16 Nov 2026".
* **Numbers** come from atomic counters: invoices `10X-INV-YYYY-NNNN`, proposals `10X-PRO-YYYY-NNN`. Numbers are never reused, and a discarded draft is voided rather than deleted.
* **Access control**: every server action and API route checks the session and role. Client data is always filtered by the company IDs from the user's memberships on the server. Another company's record looks exactly like a missing one.
* **Files** are meant to live in private storage under random keys (no backend configured yet). They are downloaded only through `/api/files/[id]`, after a permission check. Only PDF, JPG and PNG are allowed, checked by file signature, up to 10 MB.
* **Sessions** use an httpOnly, Secure, SameSite=Lax cookie holding an opaque token; only its hash is stored. Clients get 7 days (rolling), admins 12 hours.
* **Audit log** is append-only. Financial records are voided or archived, never deleted.

## 10. Choices and known gaps

* **React Hook Form and shadcn/ui** were not used. Forms are small client components that call server actions, validate with Zod on the server, keep typed data on errors and show inline messages. The UI kit is a small set of Tailwind components in `src/components/ui.tsx`. Either library can be added later without changing the services.
* **Password hashing:** scrypt (N=16384, r=8, p=1) from `node:crypto`. `/api/health` reports the time it takes on the deployment.
* **Not done yet:** Playwright end-to-end tests, a table of contents based on real page count (it is estimated today), and pruning of orphaned stored files after demo removal.
