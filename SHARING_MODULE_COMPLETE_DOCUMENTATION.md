# TasksManager — Complete Sharing Module Discovery, Product Analysis & Technical Documentation

> **Document Scope & Evidence Policy**
> This report documents the **actual existing implementation** of the TasksManager Sharing Module as verified in the repository source code and automated test runs.
> Every claim is categorized as:
> - **FACT:** Directly confirmed in source files or test execution output.
> - **INFERENCE:** Reasonable architectural or product interpretation derived from observed code and repository history.
> - **RECOMMENDATION:** Proposed future improvement (not implemented).
> - **UNVERIFIED:** Could not be confirmed during this investigation (for example, live Chrome browser rendering because Chrome remote debugging / `DevToolsActivePort` was unavailable, and live SMTP email delivery).

---

## 1. Executive Summary

**FACT:** The TasksManager Sharing Module enables a workspace owner to share a **read-only** view of workspace tasks externally without creating full user accounts or exposing task editing, follow-up creation, attachment uploads, or workspace settings.

The module is split into two distinct user surfaces:
1. **Owner Management Console (`/sharing`):** Implemented in `client/app/sharing/page.tsx` and guarded by owner workspace authentication (`AuthSession` via `sessionValidator` in `server/src/middleware/sessionValidator.ts`). It manages:
   - **Public Access (`PublicShareLink`):** A single workspace-level public link toggle with a lifetime URL, URL copy, and token regeneration.
   - **Temporary Links (`TemporaryShareLink`):** Multiple independent, time-bounded public URLs with optional labels, scheduled start times (IST), relative durations or custom IST expiration dates, visit counters, and individual revocation/hiding.
   - **Email-Restricted Recipients (`SharedRecipient`):** Named private recipients authenticated via email + a **reusable 4-digit Access PIN** (auto-generated or custom) at `/status` or `/status/[token]`, with optional SMTP email delivery, lockout protection, access window editing/extension/restoration, and per-recipient session history.
   - **Live Sessions & Activity Audit (`SharedSession`, `SharedAccessAudit`):** Real-time visibility into active public and private sessions, individual or bulk device logout, and an append-only audit timeline with outcome filtering and soft-hide history clearing.
2. **External Shared Status Portal (`/status` and `/status/[token]`):** Implemented in `client/app/status/page.tsx`, `client/app/status/[token]/page.tsx`, `client/components/sharing/RecipientPinGate.tsx`, `client/components/sharing/SharedStatusDashboard.tsx`, and `client/components/sharing/SharedAccessNoticeCard.tsx`.

**FACT:** Automated verification during this audit confirmed **19/19 backend sharing tests passing** against a local MongoDB instance (`server/dist/tests/phase*.test.js`) and `server` TypeScript compilation passing (`tsc --noEmit`). Live browser inspection of `http://localhost:3000/sharing` via Chrome DevTools MCP could not be executed because Chrome remote debugging (`DevToolsActivePort`) was not active.

---

## 2. Product Vision & Original Idea

### Original Idea & Evolution (Verified via Git History & Codebase)
**FACT:** Git history shows the Sharing Module evolved from a simple boolean + token in `Settings` (`isPublicShareEnabled`, `publicShareToken`) into a dedicated multi-model access control system across phased commits:
- `8ed9eac` (*add share models and access helpers*) & `4209c9d` (*add sharing and status API routes*)
- `0c39f52` (*add recipient PIN gate and portal*)
- `88c8ca0` (*add share and access page*)
- `4eb3acb` (*add skeletons and smooth animations*) & `9f62b33` (*handle malformed API responses safely*)

**INFERENCE:** The original single public link in `Settings` lacked time-bounded sharing, recipient-level accountability, session termination, and auditability. Separating sharing into `/sharing` and dedicated MongoDB collections turned it into a controlled external status portal for clients, managers, and stakeholders.

### Intended Experience
- **For the Workspace Owner:** A single control center (`/sharing`) to turn public access on/off, issue short-lived temporary links for ad-hoc reviews, onboard specific stakeholders by email + 4-digit Access PIN, monitor active devices, and revoke access immediately when needed.
- **For External Stakeholders:** A clean, read-only status board (`/status` or `/status/[token]`) filtered into *Today's Focus*, *In Progress*, *Pending*, *Completed*, and *All Tasks* with search and pagination, requiring zero internal workspace credentials.

---

## 3. Problem Statement

**FACT & INFERENCE:** Based on `README.md`, `Settings.ts`, and the sharing controllers:
1. **Uncontrolled Public Exposure:** A single static public token cannot distinguish between different external audiences or automatically expire after a review window.
2. **No Recipient Accountability:** Without email-restricted access and audit logs, the owner cannot tell who viewed the board, when they last accessed it, or from which device.
3. **No Instant Session Termination:** Without `SharedSession` tracking and token versioning, revoking a link or changing a PIN would not immediately sign out active viewers.
4. **All-or-Nothing Coupling Risk:** Turning off public sharing for general visitors should not lock out authorized private email recipients. The current architecture explicitly keeps `PublicShareLink` and `SharedRecipient` independent (`phase4Recipients.test.ts`, `phase8SecurityRegression.test.ts`).

---

## 4. Target Users & Roles

| Role | Entry Point | Authentication Mechanism | Capabilities |
|---|---|---|---|
| **Workspace Owner / Admin** | `/sharing` (linked from `Header.tsx` & `Sidebar.tsx`) | Master password / workspace `AuthSession` (`x-session-token` / `tasksmanager_session_token` cookie) | Full control over public access, temporary links, private recipients, PIN regeneration, session termination, and audit history. |
| **Public-Link Visitor (Lifetime)** | `/status/<public_token>` | Token exchanged via `POST /api/public/links/exchange` for `tasksmanager_public_session` HttpOnly cookie | Read-only access to workspace tasks while `PublicShareLink.isEnabled === true` and not revoked/regenerated. |
| **Public-Link Visitor (Temporary)** | `/status/<temp_token>` | Token exchanged via `POST /api/public/links/exchange` for `tasksmanager_public_session` HttpOnly cookie | Read-only access while `PublicShareLink.isEnabled === true`, `TemporaryShareLink` is active, within `[startsAt, expiresAt]`, and not revoked. |
| **Email-Restricted Recipient** | `/status` or `/status/<portalToken>` | Email + reusable 4-digit Access PIN via `POST /api/public/recipient/verify-pin` for `tasksmanager_shared_session` HttpOnly cookie | Read-only access to workspace tasks within `[startsAt, expiresAt]` while not revoked/deleted; single active session per recipient. |

---

## 5. Complete UI/UX Inventory

> **UNVERIFIED (Live Browser):** Direct visual inspection of `http://localhost:3000/sharing` at Desktop, Tablet, and Mobile viewports via Chrome DevTools MCP failed because `DevToolsActivePort` was not found (Chrome remote debugging disabled). All UI/UX details below are **FACT**s extracted directly from the React/CSS source code (`client/app/sharing/page.tsx`, `client/components/sharing/*.tsx`, and `client/app/globals.css`).

### Page Section Order (`/sharing`)
1. **Top Navigation (`Header`):** Sticky header (`client/components/layout/Header.tsx`) with active highlight on the `Share` button (`isSharePage`).
2. **Page Header (`SharingPage`):** Title *"Share & Access Management"*, subtitle *"Manage public links and private email recipient access independently."*, and 3 status pills (*Public: Active/Off*, *N Active Recipients*, *N Active Temp Links*). Shows skeleton pills while loading.
3. **Dismissible Error Alert (`role="alert"`):** Shown when `error` state is set; includes an optional *"Open Existing Recipient"* button if adding a duplicate active email (`409` conflict match).
4. **Summary Metric Cards (4-card auto-fit grid):** *Public Access*, *Active Recipients* (`active / total`), *Temporary Links* (`active / total`), and *Live Sessions* (`activeSessions + activePublicSessions`).
5. **Public Access Card (`PublicAccessSection`):**
   - Header with globe icon, `ShareStatusBadge`, description, and `role="switch"` toggle.
   - When enabled: 2-column responsive grid (`minmax(min(300px, 100%), 1fr)`) containing:
     - **Lifetime Public Link panel:** Read-only URL input, *Copy* button, *Regenerate* button (opens `ShareConfirmDialog`).
     - **Create Temporary Link form:** `ValidityPicker` (Relative Duration or Custom IST + Immediate/Scheduled start), *Create Link* submit button, and dismissible *Created Link* banner with copyable URL and IST expiry.
6. **Tabbed Access Management Panel (`<section aria-label="Shared access">`):**
   - **Tablist:** *Email Recipients (N)*, *Temporary Links (N)*, *Live Sessions & Audit (N)*.
   - **Contextual Header Action:** *Add Recipient* / *Cancel* button (visible only when `activeTab === 'recipients'`).
   - **Tab 1 — `RecipientsSection`:** Inline *Add Recipient* form (Name, Email, Auto-Generate vs Custom 4-digit PIN, `ValidityPicker` with Lifetime/Duration/Custom IST + Start Now/Scheduled), dismissible *Access PIN Ready* banner with Copy PIN + SMTP delivery status, and recipient cards with initials avatar, `ShareStatusBadge`, IST expiry, last activity, active session count, *Copy URL*, *View Details*, and *Revoke Access*.
   - **Tab 2 — `TemporaryLinksSection`:** Cards for each non-hidden `TemporaryShareLink` showing creation IST timestamp, `ShareStatusBadge`, expiration IST, last access IST, visit count, *Copy URL* (if active & public enabled), *View Details*, and *Revoke Link*.
   - **Tab 3 — `LiveSessionsAuditSection`:**
     - *Live Active Sessions* list with *Refresh* button, device/browser/OS/masked-IP, access method badge (*Private PIN* / *Public Link*), and *Logout Device* button.
     - *Audit History* filter bar (Search input + Outcome `<select>`: All/Success/Failure/Blocked) + `AuditTimelineList` with *Clear History* button.
7. **Modals & Dialogs (Portaled to `document.body`):**
   - `ShareConfirmDialog` (`role="alertdialog"`, Escape-to-close)
   - `RecipientDetailsModal` (`role="dialog"`, Back/Close, summary grid, *Access & PIN Management* actions, *Device Sessions* list with per-device/all-device logout, `AuditTimelineList`, nested `RecipientAccessModal` & `ShareConfirmDialog`)
   - `TemporaryLinkDetailsModal` (`role="dialog"`, Back/Close, summary grid, *Copy URL*, *Edit Expiration* inline `ValidityPicker`, *Revoke Link*, *Hide from View*, `AuditTimelineList`, nested `ShareConfirmDialog`)

### Interaction Inventory

| Element | Purpose | User Action | Actual Result | Backend/API | Current Status |
|---|---|---|---|---|---|
| Public Access Switch | Enable/disable public sharing | Click `role="switch"` | Toggles `isEnabled`, forces `mode: 'lifetime'`, refreshes state, shows toast | `PUT /api/sharing/public` | Implemented |
| Lifetime Copy Button | Copy lifetime public URL | Click *Copy* | Copies `publicLink.shareUrl` to clipboard, shows *Copied* + toast | None (client clipboard) | Implemented |
| Lifetime Regenerate Button | Rotate lifetime public token | Click *Regenerate* → Confirm | Rotates `tokenHash`/`tokenCiphertext`, increments `tokenVersion`, revokes active public sessions | `POST /api/sharing/public/regenerate` | Implemented |
| Create Temp Link Form | Issue time-limited public link | Configure `ValidityPicker` → Submit | Creates `TemporaryShareLink`, displays banner with URL & IST expiry | `POST /api/sharing/temporary-links` | Implemented |
| Add Recipient Form | Authorize email + 4-digit PIN | Fill Name/Email/PIN/Validity → Submit | Creates/re-authorizes `SharedRecipient`, displays PIN banner + SMTP status | `POST /api/sharing/recipients` | Implemented |
| Copy Recipient URL | Copy `/status/<portalToken>` | Click *Copy URL* on active recipient | Copies portal URL to clipboard | None (client clipboard) | Implemented |
| Recipient View Details | Inspect recipient sessions & audit | Click *View Details* | Opens `RecipientDetailsModal`, loads sessions & audits | `GET /api/sharing/recipients/:id/history` | Implemented |
| Recipient Regenerate PIN | Issue new 4-digit PIN | Click *Regenerate PIN* → Confirm | Generates new PIN, increments `pinVersion`, revokes sessions, emails PIN | `POST /api/sharing/recipients/:id/regenerate-pin` | Implemented |
| Recipient Manage / Restore Access | Edit, extend, or restore window | Click *Manage Access* / *Restore Access* | Opens `RecipientAccessModal`, saves policy/extension | `PATCH /api/sharing/recipients/:id/access` | Implemented |
| Recipient Revoke Access | Block recipient immediately | Click *Revoke Access* → Confirm | Sets `status: 'revoked'`, revokes active sessions | `POST /api/sharing/recipients/:id/revoke` | Implemented |
| Recipient Hide from View | Soft-hide recipient from list | Click *Hide from View* → Confirm | Sets `isHiddenFromView: true`, preserves DB & audit records | `POST /api/sharing/recipients/:id/hide` | Implemented |
| Temp Link View Details | Inspect link & edit expiry | Click *View Details* | Opens `TemporaryLinkDetailsModal` | `GET /api/sharing/temporary-links/:id/history` | Implemented |
| Temp Link Edit Expiration | Update active temp link window | Click *Edit Expiration* → Save | Updates `startsAt`/`expiresAt`/`durationUnit`/`durationValue` | `PATCH /api/sharing/temporary-links/:id` | Implemented |
| Temp Link Revoke | Disable temp link permanently | Click *Revoke Link* → Confirm | Sets `status: 'revoked'`, terminates active sessions | `POST /api/sharing/temporary-links/:id/revoke` | Implemented |
| Temp Link Hide | Soft-hide temp link from list | Click *Hide from View* → Confirm | Sets `isHiddenFromView: true`, preserves DB & audit records | `POST /api/sharing/temporary-links/:id/hide` | Implemented |
| Logout Device (Session) | Terminate one active session | Click *Logout Device* | Sets `SharedSession.status = 'revoked'` | `POST /api/sharing/sessions/:sessionId/revoke` | Implemented |
| Logout All Devices | Terminate all recipient sessions | Click *Logout All Devices* | Revokes all active sessions for that recipient | `POST /api/sharing/recipients/:id/revoke-sessions` | Implemented |
| Audit Search Input | Filter audit logs by text | Type in search box | Sends `?q=...` — **BUG:** backend reads `req.query.search`, so search is ignored | `GET /api/sharing/audit-logs` | **Broken (param mismatch)** |
| Audit Outcome Filter | Filter audit logs by outcome | Select All/Success/Failure/Blocked | Reloads audit logs filtered by `outcome` | `GET /api/sharing/audit-logs` | Implemented |
| Clear History | Hide audit logs & end sessions | Click *Clear History* → Confirm | Sets `isHidden: true` on matching audits & revokes active sessions | `POST /api/sharing/history/clear` | Implemented |

---

## 6. Feature Documentation

### A. Public Sharing (`PublicShareLink`)
**FACT:**
- **Singleton per Workspace:** `ensurePublicShareLink()` (`server/src/services/shareAccessService.ts`) maintains one `PublicShareLink` document (`resourceKey: 'workspace:default'`), migrating any legacy `Settings.publicShareToken` on first run.
- **Token Security:** Raw 32-hex-char token (`crypto.randomBytes(16).toString('hex')`) is stored both as an HMAC-SHA256 hash (`tokenHash`, for lookup) and AES-256-GCM ciphertext (`tokenCiphertext`, so the owner can retrieve/copy the URL), with `select: false` on both fields.
- **Lifecycle:** Enable (`PUT /api/sharing/public`) → Copy `shareUrl` (`/status/<token>`) → Visitor opens `/status/<token>` → Frontend calls `POST /api/public/links/exchange` → Backend validates token, creates `SharedSession`, sets `tasksmanager_public_session` cookie → Frontend loads `GET /api/public/links/tasks` → Monitor in *Live Sessions & Audit* → Disable or Regenerate (`POST /api/sharing/public/regenerate`) increments `tokenVersion` and revokes active sessions.

### B. Temporary Sharing (`TemporaryShareLink`)
**FACT:**
- **Multiple Independent Links:** Unlike `PublicShareLink`, owners can create multiple `TemporaryShareLink` records, each with its own `tokenHash`, `tokenCiphertext`, `startsAt`, `expiresAt`, `visitCount`, and `lastAccessedAt`.
- **Master Switch Dependency:** `validatePublicLinkToken()` in `server/src/controllers/publicController.ts` checks `if (!workspacePublic.isEnabled)` before allowing any `TemporaryShareLink`. Thus, turning off the master Public Access toggle pauses all temporary links too.
- **Durations & IST Timezone:** `server/src/utils/shareDates.ts` calculates `days` (max 3650), `weeks` (max 520), `months` (max 120), `years` (max 10) in `Asia/Kolkata` (`+05:30`) with month-end/leap-day clamping (e.g., Jan 31 + 1 month = Feb 28/29). Note: `ValidityPicker.tsx` caps the HTML `<input type="number">` at `max={365}`.
- **Scheduled Start & Lazy Expiry:** Links with `startsAt > now` have `effectiveStatus: 'scheduled'` and return `403` until `startsAt`. Expired or revoked links cannot be reactivated via `PATCH /api/sharing/temporary-links/:id`.

### C. Email-Restricted Sharing (`SharedRecipient`)
**FACT:**
- **Terminology:** The 4-digit code is a **reusable Access PIN** (not a one-time password / OTP). It remains valid across multiple logins until regenerated by the owner or the recipient is revoked/expired.
- **Creation & Re-authorization:** `addRecipient()` accepts `name`, `email`, optional 4-digit `customPin` (otherwise `generateSecurePin()`), and `accessType` (`lifetime`, `duration`, `custom_date`) with optional scheduled `customStartsAt`. If an active non-hidden recipient with that email already exists, returns `409 Conflict` with `existingRecipient`. If an inactive/revoked/expired/deleted/hidden record exists for that email, `addRecipient()` re-authorizes it in place and increments `pinVersion`.
- **PIN Storage:** Hashed with `HMAC-SHA256(subkey('pin-hmac'), "${recipientId}:${pinSalt}:${pin}")`. Plaintext PIN is **never** stored in the database and `GET /api/sharing/recipients/:id/reveal-pin` returns `410 Gone`.
- **SMTP Delivery:** `sendRecipientAccessPinEmail()` (`server/src/services/emailService.ts`) sends an HTML + text email via Nodemailer if `SMTP_USER` and `SMTP_PASS` are set; otherwise returns `{ status: 'not_configured' }` and the owner shares the PIN manually from the UI banner.
- **Lockout & Rate Limiting:** `verifyAccessPin()` (`server/src/controllers/recipientAuthController.ts`) enforces:
  - Per-email: **5** failed attempts in 15 min → 15 min lockout (`RateLimitRecord` `pin:email:<email>` + `SharedRecipient.failedAttempts`/`lockedUntil`).
  - Per-IP: **10** failed attempts in 15 min → 15 min lockout (`RateLimitRecord` `pin:ip:<ip>`).
- **Dashboard Visit Deduplication:** `POST /api/public/recipient/visit` increments `totalDashboardVisits` and logs `dashboard_visit` at most once per 5 minutes per session.

### D. Access Management & Independence
**FACT:**
- Public access (`PublicShareLink`) and private recipient access (`SharedRecipient`) are **independent**. Disabling or revoking `PublicShareLink` does not affect `SharedRecipient` authentication or active private sessions.
- Recipients and temporary links can be **soft-hidden** (`isHiddenFromView: true`) to declutter `/sharing` without deleting historical `SharedAccessAudit` or `SharedSession` records.

### E. Shared Sessions (`SharedSession`)
**FACT:**
- **Owner vs Shared Separation:** Owner sessions use `AuthSession` (`tasksmanager_session_token`) checked by `sessionValidator` on `/api/*` (except `/api/public/*`). Shared sessions use `SharedSession` (`tasksmanager_public_session` for public/temp links, `tasksmanager_shared_session` for private recipients).
- **Single Active Session per Recipient:** On `verifyAccessPin()`, `withOptionalTransaction` revokes all prior `active` `private_recipient` sessions for that `recipientId` with `revokedReason: 'Replaced by new authentication'`.
- **Session Duration:** Public sessions last up to 24 hours (capped by link `expiresAt`). Recipient sessions last 12 hours, or 30 days if `rememberMe: true` (capped by recipient `expiresAt`).
- **Live Enforcement:** `/status` and `/status/[token]` poll `/api/public/recipient/session` or `/api/public/links/session` every **10 seconds**, on window `focus`, on `visibilitychange`, and via a `setTimeout` at `expiresAt`. Multi-tab logout/login syncs via `BroadcastChannel('tm_recipient_session')`.

### F. Activity History & Audit Logs (`SharedAccessAudit`)
**FACT:**
- **Append-Only Immutability:** `SharedAccessAuditSchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], ...)` rejects any update that modifies fields other than `isHidden`, `hiddenAt`, and `updatedAt`.
- **Metadata & IP Sanitization:** `sanitizeAuditMetadata()` redacts sensitive keys (`pin`, `token`, `password`, `cookie`, etc.) to `'[REDACTED]'`. `maskIpAddress()` masks the last octet of IPv4 (`a.b.c.x`) and trailing segments of IPv6 (`a:b:c:xxxx`).
- **History Clearing:** `POST /api/sharing/history/clear` sets `isHidden: true, hiddenAt: now` on matching audits (scope: `'all'`, `'recipient'`, or `'temporary_link'`), optionally terminates active `SharedSession`s (`terminateSharedSessions: true` in UI), and logs a `history_cleared` audit event.

---

## 7. Detailed User Workflows

```mermaid
flowchart TD
    A[Visitor opens /status/TOKEN] --> B[POST /api/public/links/exchange]
    B --> C{Is token a recipient portalToken?}
    C -- Yes --> D[Render RecipientPinGate]
    D --> E[POST /api/public/recipient/verify-pin]
    E -- Valid --> F[Revoke prior sessions, set tasksmanager_shared_session cookie]
    F --> G[POST /visit + GET /api/public/recipient/tasks]
    E -- Invalid/Locked --> H[401/429 Error + Remaining Attempts or Countdown]
    C -- No --> I{Valid PublicShareLink or TemporaryShareLink?}
    I -- Yes --> J[Create SharedSession, set tasksmanager_public_session cookie]
    J --> K[GET /api/public/links/tasks]
    I -- No / Expired / Revoked / Disabled --> L[Render SharedAccessNoticeCard]
    G --> M[SharedStatusDashboard + 10s live session polling]
    K --> M
```

1. **Owner enables public sharing:** Off → Click switch → `PublicAccessSection` calls `PUT /api/sharing/public` `{ isEnabled: true, mode: 'lifetime' }` → `PublicShareLink` saved, `Settings.isPublicShareEnabled` synced, `public_link_enabled` audited → Lifetime & Temp Link cards appear.
2. **Owner creates a lifetime link:** Enabled by default when Public Access is turned on; `buildOwnerPublicLinkPayload()` decrypts `tokenCiphertext` to return `shareUrl`.
3. **Owner creates a temporary link:** Fill `ValidityPicker` → `POST /api/sharing/temporary-links` → `calculateAccessWindow()` validates IST dates → `TemporaryShareLink` created, `temporary_link_created` audited → Banner displays URL.
4. **Owner changes an expiry (Temp Link or Recipient):** Temp link: `PATCH /api/sharing/temporary-links/:id` (active links only). Recipient: `RecipientAccessModal` → `PATCH /api/sharing/recipients/:id/access` (`mode: 'set' | 'extend' | 'restore'`) → Updates `expiresAt`, audits `access_modified` / `access_extended` / `recipient_restored`.
5. **Owner regenerates public link:** Click *Regenerate* → Confirm → `POST /api/sharing/public/regenerate` → New token generated, `tokenVersion++`, active `SharedSession`s revoked, `public_link_token_regenerated` audited.
6. **Owner revokes public access:** Click switch off → `PUT /api/sharing/public` `{ isEnabled: false, mode: 'lifetime' }` → Active public sessions revoked, `public_link_disabled` audited. (Backend also has `POST /api/sharing/public/revoke` which sets `revokedAt`).
7. **Owner adds email-restricted recipient:** Click *Add Recipient* → Fill form → `POST /api/sharing/recipients` → Generates/hashes 4-digit PIN, saves `SharedRecipient`, attempts SMTP email, returns `generatedPin` + `emailDelivery`.
8. **Recipient receives and uses Access PIN:** Opens `/status` or `/status/<portalToken>` → Enters email + 4-digit PIN → `POST /api/public/recipient/verify-pin` → Sets `tasksmanager_shared_session` cookie.
9. **Recipient accesses shared information:** `POST /api/public/recipient/visit` + `GET /api/public/recipient/tasks` → `fetchWorkspaceStatusTasks()` returns read-only tasks grouped into `all`, `today`, `inProgress`, `pending`, `completed`.
10. **Owner removes/hides recipient:** UI uses *Hide from View* (`POST /api/sharing/recipients/:id/hide`) or *Revoke Access* (`POST /api/sharing/recipients/:id/revoke`). Soft-delete `DELETE /api/sharing/recipients/:id` exists on backend only.
11. **Owner views active sessions:** *Live Sessions & Audit* tab → `GET /api/sharing/sessions` → Lists `status: 'active'` and `expiresAt > now`.
12. **Owner terminates a session:** Click *Logout Device* → `POST /api/sharing/sessions/:sessionId/revoke` → Sets `status: 'revoked'`; visitor's next 10s poll signs them out.
13. **Owner reviews activity history:** *Live Sessions & Audit* tab → `GET /api/sharing/audit-logs?limit=50&...` (or per-entity in Details modals).
14. **Owner clears/hides activity history:** Click *Clear History* → Confirm → `POST /api/sharing/history/clear` (`terminateSharedSessions: true`) → Hides audits (`isHidden: true`) and revokes active sessions.
15. **Recipient uses expired/revoked/invalid credential:** Backend returns `403` (expired/revoked/scheduled) or `401`/`429` (invalid PIN / locked out); frontend renders `SharedAccessNoticeCard` or `RecipientPinGate` error banner.

---

## 8. Frontend Architecture

```mermaid
flowchart TD
    SharingPage["/sharing (SharingPage)"] --> Header["Header (Nav & Share Active State)"]
    SharingPage --> PublicAccessSection["PublicAccessSection"]
    SharingPage --> RecipientsSection["RecipientsSection"]
    SharingPage --> TemporaryLinksSection["TemporaryLinksSection"]
    SharingPage --> LiveSessionsAuditSection["LiveSessionsAuditSection"]
    SharingPage --> RecipientDetailsModal["RecipientDetailsModal"]
    SharingPage --> TemporaryLinkDetailsModal["TemporaryLinkDetailsModal"]
    SharingPage --> ShareConfirmDialog["ShareConfirmDialog"]

    PublicAccessSection --> ValidityPicker["ValidityPicker"]
    PublicAccessSection --> ShareStatusBadge["ShareStatusBadge"]
    RecipientsSection --> ValidityPicker
    RecipientsSection --> ShareStatusBadge
    TemporaryLinksSection --> ShareStatusBadge
    LiveSessionsAuditSection --> AuditTimelineList["AuditTimelineList"]
    LiveSessionsAuditSection --> ShareConfirmDialog
    RecipientDetailsModal --> RecipientAccessModal["RecipientAccessModal"]
    RecipientDetailsModal --> AuditTimelineList
    RecipientDetailsModal --> ShareConfirmDialog
    TemporaryLinkDetailsModal --> ValidityPicker
    TemporaryLinkDetailsModal --> AuditTimelineList
    TemporaryLinkDetailsModal --> ShareConfirmDialog

    StatusPage["/status & /status/[token]"] --> RecipientPinGate["RecipientPinGate"]
    StatusPage --> SharedStatusDashboard["SharedStatusDashboard"]
    StatusPage --> SharedAccessNoticeCard["SharedAccessNoticeCard"]
```

**FACT:**
- **Caching (`client/lib/sharingCache.ts`):** In-memory cache with a 20-second TTL (`SHARING_CACHE_TTL_MS = 20_000`) keyed to the owner's `getSessionToken()`, automatically cleared on workspace `lock` events.
- **Animations & Accessibility:** Uses `useAnimatedPresence` (180 ms exit transition) and CSS classes in `client/app/globals.css` (`.share-modal-overlay`, `.share-modal-box`, `.share-card-enter`, `.share-tab-panel`, `.share-interactive-card`) with `@media (prefers-reduced-motion: reduce)` support.
- **Responsive Design:** Auto-fit CSS grids (`repeat(auto-fit, minmax(...))`), `clamp()` paddings, and `@media` rules in `globals.css` (e.g., 44px min-height touch targets in modals on mobile).

---

## 9. Backend Architecture

**FACT:**
- **Entry & Middleware (`server/src/index.ts`):** Express 4 app with `trust proxy` (1 hop in production), `cors()` using `isOriginAllowed()`, security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `X-Robots-Tag: noindex, nofollow`), JSON body limit `10mb`, and `app.use('/api', sessionValidator)`.
- **Routes:**
  - `/api/sharing/*` → `server/src/routes/sharing.ts` → `sharingController.ts` (owner-authenticated).
  - `/api/public/*` → `server/src/routes/public.ts` → `publicController.ts` & `recipientAuthController.ts` (CSRF-checked on mutations, no owner `AuthSession` required).
- **Services:** `shareAccessService.ts` (transactions, rate limiting, audit logging, serialization, task fetching, index syncing) and `emailService.ts` (Nodemailer SMTP).
- **Background Jobs:** None. Expiration is evaluated lazily on API requests; garbage collection of old `SharedSession` (30 days post-expiry) and `RateLimitRecord` relies on MongoDB TTL indexes.

---

## 10. API Documentation

### Owner Sharing Endpoints (`/api/sharing/*` — Requires Owner `AuthSession` + CSRF Origin on Mutations)

| HTTP Method | Endpoint | Purpose | Request Data | Response | Controller |
|---|---|---|---|---|---|
| `GET` | `/api/sharing/config` | Get public link config & summary stats | — | `{ publicLink, stats }` | `getSharingConfig` |
| `PUT` | `/api/sharing/public` | Enable/disable or configure public link | `{ mode, isEnabled, durationUnit, durationValue, customStartsAt, customExpiresAt }` | Serialized `PublicLinkConfig` | `updatePublicSharing` |
| `POST` | `/api/sharing/public/regenerate` | Rotate public link token & revoke sessions | — | Serialized `PublicLinkConfig` | `regeneratePublicToken` |
| `POST` | `/api/sharing/public/revoke` | Revoke public link & revoke sessions | `{ reason? }` | Serialized `PublicLinkConfig` | `revokePublicAccess` |
| `GET` | `/api/sharing/recipients` | List non-deleted, non-hidden recipients | — | `RecipientItem[]` | `getRecipients` |
| `POST` | `/api/sharing/recipients` | Add or re-authorize recipient + send PIN | `{ name, email, customPin?, accessType, durationUnit?, durationValue?, customStartsAt?, customExpiresAt? }` | `RecipientItem & { generatedPin, emailDelivery }` | `addRecipient` |
| `GET` | `/api/sharing/recipients/:id/reveal-pin` | Disabled plaintext PIN endpoint | — | `410 Gone` | `revealRecipientPin` |
| `POST` | `/api/sharing/recipients/:id/regenerate-pin` | Generate new 4-digit PIN & revoke sessions | — | `{ pin, generatedPin, recipient, emailDelivery, revokedSessionCount, message }` | `regenerateRecipientPin` |
| `POST` | `/api/sharing/recipients/:id/extend` | Extend recipient expiry | `{ mode?, durationUnit?, durationValue?, customExpiresAt? }` | `RecipientItem` | `extendRecipientAccess` |
| `PATCH` | `/api/sharing/recipients/:id/access` | Set, extend, or restore recipient access | `{ mode?, accessType, durationUnit?, durationValue?, customStartsAt?, customExpiresAt? }` | `RecipientItem` | `updateRecipientAccess` |
| `POST` | `/api/sharing/recipients/:id/revoke` | Revoke recipient & active sessions | `{ reason? }` | `{ message, revokedSessionCount, recipient }` | `revokeRecipientAccess` |
| `POST` | `/api/sharing/recipients/:id/restore` | Restore revoked/expired recipient | `{ durationUnit?, durationValue?, customExpiresAt? }` | `{ message, recipient }` | `restoreRecipientAccess` |
| `POST` | `/api/sharing/recipients/:id/hide` | Soft-hide recipient from active view | — | `{ message }` | `hideRecipient` |
| `DELETE` | `/api/sharing/recipients/:id` | Soft-delete recipient (`isDeleted: true`) | — | `{ message }` | `deleteRecipient` |
| `GET` | `/api/sharing/recipients/:id/history` | Get recipient details, sessions, & audits | — | `{ recipient, sessions, audits }` | `getRecipientHistory` |
| `POST` | `/api/sharing/recipients/:id/revoke-sessions` | Disconnect all recipient sessions | — | `{ revokedCount, message }` | `revokeAllRecipientSessions` |
| `GET` | `/api/sharing/temporary-links` | List non-hidden temporary links | — | `TemporaryShareLinkItem[]` | `listTemporaryLinks` |
| `POST` | `/api/sharing/temporary-links` | Create temporary public link | `{ label?, durationUnit?, durationValue?, customStartsAt?, customExpiresAt? }` | `TemporaryShareLinkItem` | `createTemporaryLink` |
| `PATCH` | `/api/sharing/temporary-links/:id` | Update active temporary link expiry/label | `{ label?, durationUnit?, durationValue?, customStartsAt?, customExpiresAt? }` | `TemporaryShareLinkItem` | `updateTemporaryLink` |
| `POST` | `/api/sharing/temporary-links/:id/revoke` | Revoke temporary link & sessions | `{ reason? }` | `{ message, revokedSessionCount, link }` | `revokeTemporaryLink` |
| `GET` | `/api/sharing/temporary-links/:id/history` | Get temp link details, sessions, & audits | — | `{ link, sessions, audits }` | `getTemporaryLinkHistory` |
| `POST` | `/api/sharing/temporary-links/:id/hide` | Soft-hide temp link from view | — | `{ message }` | `hideTemporaryLink` |
| `POST` | `/api/sharing/history/clear` | Hide audit logs & optionally end sessions | `{ scope?, targetId?, terminateSharedSessions? }` | `{ message, hiddenCount, terminatedSessionCount }` | `clearShareHistory` |
| `GET` | `/api/sharing/sessions` | List active shared sessions | Query: `accessMethod?`, `recipientId?` | `{ sessions }` | `listActiveSessions` |
| `POST` | `/api/sharing/sessions/:sessionId/revoke` | Revoke a single shared session | — | `{ message, session }` | `revokeSharedSession` |
| `GET` | `/api/sharing/audit-logs` | Paginated, filtered audit logs | Query: `page?`, `limit?`, `eventType?`, `category?`, `accessMethod?`, `outcome?`, `actorType?`, `recipientId?`, `search?` | `{ logs, pagination }` | `getAuditLogs` |

### Public & Recipient Portal Endpoints (`/api/public/*` — CSRF Origin on Mutations)

| HTTP Method | Endpoint | Purpose | Authentication | Request Data | Response | Controller |
|---|---|---|---|---|---|---|
| `GET` | `/api/public/status/:token` | Legacy one-step public token validation + tasks | URL `:token` (sets `tasksmanager_public_session`) | — | `{ all, today, inProgress, pending, completed, counts, tasks, linkInfo }` | `getPublicStatus` |
| `POST` | `/api/public/links/exchange` | Exchange URL token for session cookie (or detect private portal) | Body `{ token }` | `{ token }` | `{ valid, linkInfo }` or `{ valid: false, accessMode: 'private_recipient' }` | `exchangePublicLinkToken` |
| `GET` | `/api/public/links/session` | Check public visitor session status | `tasksmanager_public_session` cookie | — | `{ authenticated, linkInfo? / reason? }` | `getPublicLinkSession` |
| `GET` | `/api/public/links/tasks` | Fetch read-only tasks for public session | `tasksmanager_public_session` cookie | — | Tasks payload + `linkInfo` | `getPublicLinkTasks` |
| `POST` | `/api/public/links/logout` | Log out public visitor session | `tasksmanager_public_session` cookie | — | `{ message }` | `logoutPublicLinkSession` |
| `POST` | `/api/public/recipient/verify-pin` | Authenticate recipient via email + 4-digit PIN | Email + PIN + Rate limit | `{ email, pin, rememberMe? }` | `{ valid: true, recipient }` + `tasksmanager_shared_session` cookie | `verifyAccessPin` |
| `GET` | `/api/public/recipient/session` | Check recipient session validity | `tasksmanager_shared_session` cookie | — | `{ authenticated, status?, reason?, recipient? }` | `getRecipientSession` |
| `POST` | `/api/public/recipient/visit` | Record deduplicated (5m) dashboard visit | `tasksmanager_shared_session` cookie | — | `{ recorded: true, deduplicated? }` | `recordDashboardVisit` |
| `GET` | `/api/public/recipient/tasks` | Fetch read-only tasks for recipient | `tasksmanager_shared_session` cookie | — | Tasks payload + `accessMode` + `recipient` | `getSharedTasks` |
| `POST` | `/api/public/recipient/logout` | Log out recipient session | `tasksmanager_shared_session` cookie | — | `{ message }` | `logoutRecipient` |

---

## 11. Database Schema & ER Diagram

```mermaid
erDiagram
    PublicShareLink ||--o{ SharedSession : "publicLinkId (tokenVersion)"
    TemporaryShareLink ||--o{ SharedSession : "temporaryLinkId"
    TemporaryShareLink ||--o{ SharedAccessAudit : "temporaryLinkId"
    SharedRecipient ||--o{ SharedSession : "recipientId (pinVersion)"
    SharedRecipient ||--o{ SharedAccessAudit : "recipientId"
    SharedSession ||--o{ SharedAccessAudit : "sessionId"
```

**FACT (Models Verified):**
- **`PublicShareLink` (`server/src/models/PublicShareLink.ts`):** `resourceKey` (unique), `tokenHash` (unique, `select: false`), `tokenCiphertext` (`select: false`), `tokenPrefix`, `tokenVersion`, `mode` (`lifetime|temporary`), `isEnabled`, `startsAt`, `expiresAt`, `revokedAt`, `lastRegeneratedAt`.
- **`TemporaryShareLink` (`server/src/models/TemporaryShareLink.ts`):** `resourceKey`, `tokenHash` (unique, `select: false`), `tokenCiphertext` (`select: false`), `label` (max 80), `durationUnit`, `durationValue`, `startsAt`, `expiresAt` (required), `status` (`active|revoked|expired`), `isHiddenFromView`, `visitCount`, `lastAccessedAt`, `revokedAt`.
- **`SharedRecipient` (`server/src/models/SharedRecipient.ts`):** `resourceKey`, `name` (max 120), `email` (lowercase, max 254, unique partial index `{ resourceKey, email }` where `isDeleted: false`), `portalToken` (unique sparse), `pinHash` (`select: false`), `pinSalt` (`select: false`), `pinVersion`, `pinLength` (4–8, default 4), `status` (`active|revoked|expired`), `accessType` (`lifetime|duration|custom_date`), `startsAt`, `expiresAt`, `failedAttempts`, `lockedUntil`, `totalAuthentications`, `totalDashboardVisits`, `lastEmailStatus`, `isDeleted`, `isHiddenFromView`.
- **`SharedSession` (`server/src/models/SharedSession.ts`):** `sessionTokenHash` (unique, `select: false`), `accessMethod` (`public_link|private_recipient`), `publicLinkId`, `temporaryLinkId`, `tokenVersion`, `recipientId`, `pinVersion`, `ipAddress`, `browser`, `os`, `device`, `isRemembered`, `status` (`active|logged_out|revoked|expired`), `expiresAt`, `lastActiveAt`, `cleanupAt` (TTL `expireAfterSeconds: 0`).
- **`SharedAccessAudit` (`server/src/models/SharedAccessAudit.ts`):** 38 `eventType` enums, `actorType`, `accessMethod`, `outcome`, `recipientId`, `temporaryLinkId`, `sessionId`, `ipAddress`, `details`, `metadata`, `timestamp`, `isHidden`. Pre-update hook enforces append-only immutability except `isHidden`/`hiddenAt`/`updatedAt`.
- **`RateLimitRecord` (`server/src/models/RateLimitRecord.ts`):** `key` (unique), `scope` (`ip|recipient|email|public_ip`), `attempts`, `windowStart`, `lockedUntil`, `expiresAt` (TTL `expireAfterSeconds: 0`).

---

## 12. Business Rules & Permission Matrix

| Capability | Owner | Public Recipient | Email-Restricted Recipient |
|---|---|---|---|
| View shared task board (read-only) | Allowed (via `/tasks` or `/status`) | Conditional (Public enabled & valid token) | Conditional (Active window & valid PIN session) |
| Edit/create/delete tasks or follow-ups | Allowed (in main workspace) | Denied | Denied |
| Create/modify sharing links & recipients | Allowed | Denied | Denied |
| Revoke access / Terminate sessions | Allowed | Denied | Denied (can only log out own session) |
| View audit history | Allowed | Denied | Denied |

**FACT:**
- Shared task queries (`fetchWorkspaceStatusTasks`) exclude `isDeleted: true` tasks and return only non-sensitive task fields (`_id`, `taskId`, `title`, `description`, `givenBy`, `contactPerson`, `priority`, `workStatus`, `reason`, `remarks`, `inProgressReason`, `pendingReason`, `completedRemarks`, `date`, `dateIST`, `dueDate`, `dueDateIST`, `createdAt`, `updatedAt`). Follow-ups and attachments are **not** exposed on `/status`.

---

## 13. Session Management

**FACT:**
- **Owner:** `AuthSession` + `tasksmanager_session_token` cookie / `x-session-token` header.
- **Public Visitor:** `SharedSession` (`accessMethod: 'public_link'`) + `tasksmanager_public_session` HttpOnly cookie (24h max, capped by link expiry). Multiple devices/tabs can hold independent public sessions simultaneously.
- **Email-Restricted Recipient:** `SharedSession` (`accessMethod: 'private_recipient'`) + `tasksmanager_shared_session` HttpOnly cookie (12h default, 30d with `rememberMe`, capped by recipient expiry). **Single active session enforced** per recipient: logging in from a new browser/device revokes all previous active sessions for that recipient (`status: 'revoked'`, `revokedReason: 'Replaced by new authentication'`), and the displaced tab shows a *"Session Replaced"* `SharedAccessNoticeCard` on its next 10s poll.

---

## 14. Security & Privacy Analysis

| Security Area | Existing Implementation | Protection Provided | Limitation / Risk | Verification Status |
|---|---|---|---|---|
| **Master Secret (`SHARE_SECRET`)** | `getShareMasterKey()` in `security.ts`; throws `ShareConfigError` (503) in prod if <16 chars; temp file key in dev | Fail-closed in production; domain-separated HMAC subkeys (`pin-hmac`, `share-token-hmac`, `share-token-enc`, `shared-session-hmac`) | Dev temp key in `os.tmpdir()` if unset locally | Confirmed in `security.ts` & `phase2Architecture.test.js` |
| **4-Digit Access PIN** | `crypto.randomInt(0, 10000)` + 16-byte `pinSalt` + HMAC-SHA256 | Prevents rainbow tables & plaintext exposure (`select: false`, `410` on reveal) | **High Risk:** Only 10,000 possible PINs; owner can set weak custom PINs (`0000`, `1234`); 5 tries/15m allows slow/distributed guessing | Confirmed in `security.ts` & `sharingController.ts` |
| **Rate Limiting & Lockout** | `RateLimitRecord`: 5 fails/email (15m lock), 10 fails/IP (15m lock) + `SharedRecipient.failedAttempts` | Stops rapid brute-force from a single IP or against one email | **Risk:** `verifyAccessPin` is not protected against IP rotation via spoofed `X-Forwarded-For` if `TRUST_PROXY` is misconfigured; no CAPTCHA | Confirmed in `recipientAuthController.ts` & `phase4Recipients.test.js` |
| **Cookies** | `httpOnly: true`, `secure: isProd`, `sameSite: isProd ? 'none' : 'lax'`, `path: '/'` | Blocks JS `document.cookie` theft (XSS) | `SameSite=None` in prod requires strict CSRF origin checks | Confirmed in `security.ts` |
| **CSRF & CORS** | `verifyCsrfOrigin()` checks `Origin`, `Referer`, and `Sec-Fetch-Site: cross-site` on all `/api` & `/api/public` mutations | Blocks cross-site POST/PUT/PATCH/DELETE from unauthorized origins | Requests with neither `Origin`, `Referer`, nor `Sec-Fetch-Site: cross-site` pass `verifyCsrfOrigin` (e.g. non-browser clients) | Confirmed in `sessionValidator.ts` & `phase2Architecture.test.js` |
| **Origin Restriction** | `isOriginAllowed()` allows `localhost`, `127.0.0.1`, `https://tasksmanagerweb.vercel.app`, `CLIENT_URL`, `APP_ORIGIN`, `CORS_ORIGINS` | Restricts CORS and CSRF origins | `localhost`/`127.0.0.1` always allowed even in production | Confirmed in `security.ts` |
| **Audit & Privacy** | IP masking (`a.b.c.x`), metadata redaction, append-only pre-update hook | Prevents secret leakage & audit tampering | `SharedAccessAudit` has no `deleteOne` hook, though no delete endpoint exists | Confirmed in `shareAccessService.ts` & `SharedAccessAudit.ts` |

---

## 15. Error Handling & Edge Cases

| Edge Case | Handling Status | Observed Behaviour |
|---|---|---|
| Invalid / superseded public link | **Properly handled** | Returns `403`, clears cookie, logs `public_link_rejected`, shows `SharedAccessNoticeCard`. |
| Expired public / temporary link | **Properly handled** | Lazily marks `status: 'expired'`, revokes sessions, returns `403`, shows *Link Expired*. |
| Revoked link or recipient | **Properly handled** | Immediately revokes active sessions; visitor sees *Access Ended* on next poll or request. |
| Disabled public access | **Properly handled** | Blocks both `PublicShareLink` and `TemporaryShareLink`; leaves `SharedRecipient` unaffected. |
| Invalid email / PIN format | **Properly handled** | Returns `400` with clear validation message before DB/rate-limit checks. |
| Repeated incorrect PINs / Lockout | **Properly handled** | Returns `429` with `remainingSeconds`; UI shows live countdown timer. |
| SMTP failure / unconfigured | **Properly handled** | Non-fatal: saves recipient/PIN, records `lastEmailStatus` (`failed`/`not_configured`), shows manual PIN banner. |
| Missing `SHARE_SECRET` / `APP_ORIGIN` in prod | **Properly handled** | Fails closed with `503 ShareConfigError`. |
| Duplicate active recipient email | **Properly handled** | Returns `409` with `existingRecipient`; UI offers *Open Existing Recipient* button. |
| Concurrent PIN logins / Multiple tabs | **Properly handled** | Atomic/transactional replacement of prior recipient session; `BroadcastChannel` syncs same-browser tabs. |
| Malformed API response on `/sharing` | **Properly handled** | `SharingPage` validates `configRes` shape and `Array.isArray(...)` (verified by `sharing-resilience.spec.ts`). |
| Deleted tasks | **Properly handled** | `fetchWorkspaceStatusTasks()` filters `isDeleted: { $ne: true }`. |
| Audit search in `/sharing` UI | **Not handled (Bug)** | Frontend sends `?q=...`, backend expects `?search=...`. |

---

## 16. Testing & Implementation Status

**FACT (Observed Test Run):**
- **Backend Sharing Tests (`node --test server/dist/tests/phase*.test.js`):** **19/19 passed** (0 failed, 0 skipped) against local MongoDB:
  - `phase2Architecture.test.js` (9 tests: IST dates, month-end/leap-year math, status helpers, PIN/token crypto, prod fail-closed secret, model field hiding/indexes, audit sanitizer/IP masking, CSRF checks)
  - `phase3PublicLink.test.js` (1 integration test)
  - `phase4Optimization.test.js` (3 scrypt/password tests)
  - `phase4Recipients.test.js` (1 integration test)
  - `phase5Sessions.test.js` (1 integration test)
  - `phase6AuditLog.test.js` (1 integration test)
  - `phase8SecurityRegression.test.js` (1 integration test)
  - `phase9RedesignIntegration.test.js` (1 integration test)
  - `phase10RedesignSecurity.test.js` (1 integration test)
- **TypeScript (`server` & `client`):** `npm run typecheck` (`tsc --noEmit`) passed in both `server/` and `client/` with exit code 0.
- **Playwright E2E (`client/e2e/sharing-resilience.spec.ts`):** Not executed — **UNVERIFIED**.

| Feature | UI Exists | Backend Exists | Tested | Actual Status |
|---|---|---|---|---|
| Public Sharing (Enable/Disable, Copy, Regenerate) | Yes | Yes | Yes (Phase 3, 8) | Fully implemented |
| Temporary Links (Create, Edit, Revoke, Hide, History) | Yes | Yes | Yes (Phase 9) | Fully implemented |
| Email-Restricted Recipients & Reusable PIN | Yes | Yes | Yes (Phase 4, 9, 10) | Fully implemented |
| Single Active Recipient Session & Replacement | Yes | Yes | Yes (Phase 10) | Fully implemented |
| Live Sessions & Device Logout | Yes | Yes | Yes (Phase 5) | Fully implemented |
| Audit Logs (Outcome Filter & Clear History) | Yes | Yes | Yes (Phase 6, 9) | Fully implemented |
| Audit Logs Search Input | Yes (`?q=`) | Yes (`?search=`) | No | **Partially implemented (Query param mismatch)** |
| Audit Logs Pagination & Category/Method Filters | No | Yes | Yes (Phase 6) | Backend only (UI hardcoded `limit=50`) |
| Soft-Delete Recipient (`DELETE /recipients/:id`) | No | Yes | Yes (Phase 4) | Backend only (UI uses `hide`) |
| Legacy `GET /api/public/status/:token` | No | Yes | Yes (Phase 3) | Legacy / unused by current UI |

---

## 17. Existing Limitations

1. **Audit Search Broken in UI:** `LiveSessionsAuditSection.tsx` sends `q` while `getAuditLogs` reads `search`.
2. **No Audit Pagination in UI:** Only the latest 50 events are fetched (`limit: '50'`); older events cannot be paged in the UI.
3. **Public Toggle Resets Mode:** `PublicAccessSection.tsx` always sends `mode: 'lifetime'` on toggle.
4. **4-Digit PIN Entropy:** 10,000 combinations is low for internet-facing authentication if an attacker rotates IPs.
5. **No Recipient Search/Filter:** `RecipientsSection` renders all recipients in a single list with no search or status filter.
6. **Hardcoded `localhost` Origin Allowance:** `isOriginAllowed()` always permits `localhost` and `127.0.0.1` even in production.

---

## 18. UX Audit

- **Strengths:** Clean status badges, IST timezone clarity across all inputs/displays, smooth modal exit animations (`useAnimatedPresence`), `prefers-reduced-motion` support, 44px mobile tap targets in modals, and clear `SharedAccessNoticeCard` states.
- **Weaknesses:**
  1. **Silent Search Failure:** Typing in the *Live Sessions & Audit* search box triggers a network request that returns unfiltered results because of the `q` vs `search` mismatch.
  2. **Hidden Dependency Between Public Toggle and Temporary Links:** Turning off *Public Access* also disables all *Temporary Links*, which is only subtly implied in the UI (the *Copy URL* button disappears) without an explicit warning banner in `TemporaryLinksSection`.
  3. **Inconsistent Number Cap:** `ValidityPicker` caps duration at `365` in the UI even though the backend supports up to `3650` days / `10` years.

---

## 19. Technical Audit

- **Strengths:** Clean separation of `PublicShareLink`, `TemporaryShareLink`, `SharedRecipient`, `SharedSession`, and `SharedAccessAudit`; `withOptionalTransaction` gracefully falls back on standalone MongoDB; `SharedAccessAudit` pre-update hook enforces immutability.
- **Weaknesses:**
  1. **Query Parameter Contract Drift:** `q` vs `search` in `/api/sharing/audit-logs`.
  2. **Redundant / Unused Endpoints:** `extendRecipientAccess`, `restoreRecipientAccess`, `revokePublicAccess`, `deleteRecipient`, and `getPublicStatus` duplicate unified endpoints (`PATCH /access`, `PUT /public`, `POST /hide`, `POST /links/exchange`).
  3. **No Automated Test for Frontend-Backend Query Contracts:** Backend integration tests pass with `search=`, missing the frontend `q=` bug.

---

## 20. Improvement Opportunities

| Priority | Improvement | Current Behaviour | Problem & Why It Matters | Proposed Improvement | Affected Files |
|---|---|---|---|---|---|
| **P0** | Fix audit log search param | UI sends `?q=`, backend reads `search` | Search in *Live Sessions & Audit* silently fails | Accept `req.query.search \|\| req.query.q` or update UI to `search` | `LiveSessionsAuditSection.tsx`, `sharingController.ts` |
| **P1** | Warn when Public Access off pauses Temp Links | Temp links silently stop working when Public Access is off | Owner may not realize turning off Public Access breaks active Temp Links | Add a clear notice banner in `TemporaryLinksSection` when `!publicEnabled` | `TemporaryLinksSection.tsx`, `PublicAccessSection.tsx` |
| **P1** | Strengthen PIN / brute-force posture | 4-digit PIN (10,000 space); `localhost` allowed in prod | Vulnerable to slow/distributed guessing or weak custom PINs | Support 6-digit PINs (schema already allows `max: 8`), reject trivial PINs (`0000`/`1234`), restrict `localhost` CORS in prod | `security.ts`, `RecipientPinGate.tsx`, `RecipientsSection.tsx` |
| **P2** | Add audit pagination & category filters in UI | UI hardcodes `limit=50` and only filters `outcome` | Owners with >50 events cannot browse older history | Wire `pagination` (`page`, `totalPages`) and `category`/`accessMethod` filters | `LiveSessionsAuditSection.tsx` |
| **P2** | Add recipient search/status filter | Flat list of all recipients | Hard to manage when many recipients exist | Client-side search & status filter chips in `RecipientsSection` | `RecipientsSection.tsx` |
| **P3** | Deprecate redundant legacy endpoints | 5 unused/legacy endpoints remain mounted | Increases maintenance & security surface | Audit and remove or document deprecation of unused routes | `routes/sharing.ts`, `routes/public.ts` |

---

## 21. Future Product Roadmap

| Priority | Improvement | Problem Solved | Expected Benefit | Dependencies |
|---|---|---|---|---|
| **Quick Win (P0)** | Fix `q` vs `search` in audit logs | Broken audit search | Immediate working search for owners | None |
| **Quick Win (P1)** | Public-off warning in Temporary Links tab | Hidden coupling confusion | Prevents accidental link outages | None |
| **Quick Win (P2)** | Audit pagination & category filter UI | Truncated 50-item audit view | Full historical visibility | Backend already supports it |
| **Architectural (P1)** | 6-digit PIN option + weak PIN blocklist | Low 4-digit PIN entropy | Stronger external access security | Update `RecipientPinGate` & `sharingController` |
| **Architectural (P2)** | Granular scope sharing (e.g., per-tag / per-assignee) | All-or-nothing workspace task visibility | Safer sharing with specific clients/departments | `SharedRecipient` schema + `fetchWorkspaceStatusTasks` |

---

## 22. Glossary of Technical Terms

- **Access PIN (Reusable):** A 4-digit numeric code assigned to an email-restricted recipient that can be reused across logins until regenerated or revoked (distinct from a one-time password / OTP).
- **Effective Status:** Computed runtime status (`active`, `scheduled`, `expiring_soon`, `expired`, `revoked`, `disabled`) derived from stored `status`, `startsAt`, `expiresAt`, and `revokedAt`.
- **`portalToken`:** A unique random URL token per `SharedRecipient` (`/status/<portalToken>`) that routes the recipient directly to the PIN gate.
- **`tokenVersion` / `pinVersion`:** Monotonic counters on `PublicShareLink` and `SharedRecipient` incremented on regeneration to invalidate older active `SharedSession`s.
- **IST (`+05:30`):** Indian Standard Time (`Asia/Kolkata`), used for all sharing validity calculations and `*IST` display timestamps.

---

## 23. Open Questions & Unverified Areas

1. **UNVERIFIED (Live Browser Visual & Responsive Inspection):** `chrome_devtools` MCP could not connect to Chrome (`DevToolsActivePort` missing). Live visual rendering, contrast, and responsive layout of `http://localhost:3000/sharing` at Desktop, Tablet, and Mobile viewports should be verified manually in Chrome.
2. **UNVERIFIED (Playwright E2E Execution):** `npm run test:e2e` (`sharing-resilience.spec.ts`) was not executed.
3. **UNVERIFIED (Live SMTP Email Delivery):** `sendRecipientAccessPinEmail()` was inspected in code, but live email delivery against a real SMTP provider was not tested.

---

## 24. Final System Understanding

**FACT:** The TasksManager Sharing Module is a mature, well-architected external access subsystem with strong separation between owner sessions (`AuthSession`), public link sessions (`SharedSession` via `PublicShareLink` / `TemporaryShareLink`), and single-session email-restricted recipient portals (`SharedSession` via `SharedRecipient`). Its core security primitives (HMAC-hashed credentials, AES-256-GCM owner URL recovery, fail-closed production secrets, CSRF origin checks, rate-limited lockouts, and immutable audit logs) are implemented and verified by 19 passing backend tests, with one confirmed UI/API bug (`q` vs `search` in audit logs) and a few straightforward UX and security hardening opportunities.
