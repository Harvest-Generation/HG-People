# SPEC.md — People (HarvestGen Church OS / Multi-Tenant SaaS)

## Overview

**People** is a multi-tenant Church Relationship Management (CRM) SaaS. It serves as the central source of truth for all church member data across multiple churches. Systems like Shepherd (LMS) and Drip & Brew (Café POS) act as satellite integrations that push events and read profiles via the API.

**Mental model:** People is a multi-tenant backbone. Each church is an isolated tenant. Satellites connect via API keys bound to a specific tenant.

**Domain:** `people.harvestgen.org` (Vercel deployment)
**Repo:** `harvestgen-people`

---

## Tech Stack

| Layer | Choice | Notes |
|---|---|---|
| Framework | Next.js 16 (App Router) | TypeScript strict mode, SSR routing |
| Styling | Tailwind CSS + shadcn/ui | Clean, data-dense admin aesthetic |
| Database | Supabase (PostgreSQL) | **Row-Level Security (RLS)** for multi-tenancy per church |
| Auth | Supabase Auth (or Clerk) | Multi-org auth supporting per-church roles |
| File Storage | Supabase Storage | Scoped by tenant |
| API | Next.js Route Handlers (`/api/v1/...`) | REST, API-key authenticated (keys bound to tenant) |
| Deployment | Vercel | |

---

## Database Schema (Multi-Tenant)

All core tables include a `church_id` to ensure strict tenant isolation via Row-Level Security (RLS).

Internal UUID primary keys and tenant UUIDs are database-only identifiers. Any
human-facing UI, URL, CSV export, webhook payload, or `/api/v1/` response must
use a separate `display_id` such as `CHR-...`, `PER-...`, `EVT-...`, or
`LST-...`. Route handlers may accept legacy UUIDs for compatibility, but new
links and external responses must prefer `display_id`.

### Churches (Tenants)

```sql
CREATE TABLE churches (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  display_id  TEXT NOT NULL UNIQUE,
  slug        TEXT NOT NULL UNIQUE,       -- e.g. "harvestgen"
  name        TEXT NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);
```

### Church Memberships & Invitations

<!-- AGENT: ARCHITECT -->

`church_memberships` is the authorization source of truth connecting Supabase
users to tenants. The `church_slug` value in auth user metadata may be retained
temporarily for display or routing compatibility, but it must not grant access.

```sql
CREATE TABLE church_memberships (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id   UUID NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (church_id, user_id)
);
```

Dashboard accounts are invitation-only. Invitations are tenant-bound, expire,
are single-use, and store a SHA-256 token hash rather than the raw invitation
token. Only platform administrators may invite owners. Church owners may invite
administrators, while owners and administrators may invite staff members.

<!-- AGENT: ARCHITECT -->

Platform administrators are stored in `platform_admins`, outside tenant
membership roles. They may create churches, issue owner invitations, and manage
any selected tenant. Privileged platform actions are written to
`platform_audit_log`.

Tenant administrative users are distinct from portal users. Portal access is
represented by `person_user_links` and does not grant dashboard access.
Developer and integration tools are restricted to `owner` and `admin` tenant
roles only. Pastoral, workflow, staff, viewer, legacy member, portal, anonymous,
and API-key actors must not access API-key management, webhook management,
delivery logs, integration diagnostics, or in-app developer documentation.

Imported people may opt into verified-email self-claiming through
`people.allow_self_claim`. A successful claim creates a `person_user_links`
record, not a `church_memberships` record. Portal accounts can therefore read
their linked profile only and never inherit church-wide dashboard access.
Ambiguous or disabled claims create manager-reviewable
`person_claim_requests`.

RLS resolves access through `church_memberships`:

- Owners and administrators can read and mutate ordinary tenant data.
- Members can read ordinary tenant data but cannot mutate it.
- API keys, webhooks, and webhook deliveries are manager-only.
- Invitation rows are service-role-only so token hashes are never exposed.
- Church and membership creation remain service-mediated operations.

### Core People

```sql
CREATE TABLE households (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id   UUID NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  address     TEXT,
  city        TEXT,
  state       TEXT,
  postcode    TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE people (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id       UUID NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  first_name      TEXT NOT NULL,
  last_name       TEXT NOT NULL,
  email           TEXT,                   -- Unique per church (enforced via unique constraint)
  phone           TEXT,
  email_normalized TEXT GENERATED ALWAYS AS (normalize_person_email(email)) STORED,
  phone_normalized TEXT GENERATED ALWAYS AS (normalize_person_phone(phone)) STORED,
  gender          TEXT CHECK (gender IN ('male', 'female', 'other', 'prefer_not_to_say')),
  birthdate       DATE,
  marital_status  TEXT CHECK (marital_status IN ('single', 'married', 'divorced', 'widowed')),
  anniversary     DATE,
  photo_url       TEXT,                   -- Legacy reference only; do not write new people photos here.
  photo_path      TEXT,                   -- Private people-photos object path: {church_id}/{person_id}/{filename}
  status          TEXT NOT NULL DEFAULT 'visitor'
                  CHECK (status IN ('active', 'visitor', 'inactive', 'child')),
  campus          TEXT,                   -- E.g. "Bandar Sunway"
  household_id    UUID REFERENCES households(id) ON DELETE SET NULL,
  metadata        JSONB DEFAULT '{}',     -- For unstructured CSV imports & API payloads
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (church_id, email)
);

CREATE INDEX idx_people_tenant_email ON people(church_id, email);
CREATE INDEX idx_people_tenant_status ON people(church_id, status);
CREATE UNIQUE INDEX people_church_email_normalized_key
  ON people(church_id, email_normalized)
  WHERE email_normalized IS NOT NULL;
CREATE INDEX idx_people_church_phone_normalized
  ON people(church_id, phone_normalized)
  WHERE phone_normalized IS NOT NULL;
```

Email identity is trimmed and case-insensitive. Malaysian local phone numbers
beginning with `0` normalize to `+60`; punctuation and spacing are ignored.
Phones are indexed but not unique because multiple people may legitimately
share one number.

People photos are private CRM data. New uploads are processed server-side,
re-encoded to WebP, stored in the private `people-photos` bucket under a
tenant/person-scoped path, and exposed only through authorized short-lived
signed URLs. API-key responses do not expose legacy public `photo_url` values.
Portal users may access only their linked person photo until a secure household
permission model is implemented.

### Custom Fields & Tags

```sql
CREATE TABLE field_definitions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id   UUID NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  slug        TEXT NOT NULL,
  field_type  TEXT NOT NULL CHECK (field_type IN ('text', 'number', 'date', 'boolean', 'select')),
  options     JSONB,
  is_required BOOLEAN DEFAULT FALSE,
  position    INTEGER DEFAULT 0,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (church_id, slug)
);

CREATE TABLE tags (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id   UUID NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  color       TEXT NOT NULL DEFAULT '#6B7280',
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (church_id, name)
);
```

### Roles & Scheduling (For Axiom / Planning Center Sync)

```sql
CREATE TABLE roles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id   UUID NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  category    TEXT, -- e.g., 'Worship', 'Production', 'Host Team'
  description TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (church_id, name)
);

CREATE TABLE person_roles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id   UUID NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  person_id   UUID NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  role_id     UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  status      TEXT DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'pending')),
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (church_id, person_id, role_id)
);
```

*(Note: `person_field_values`, `person_tags`, `notes`, `workflows`, `lists`, `person_events`, etc., all receive `church_id` columns and compound constraints to isolate data per tenant.)*

### API Keys (Tenant Bound)

```sql
CREATE TABLE api_keys (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id     UUID NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  key_hash      TEXT NOT NULL,
  key_prefix    TEXT NOT NULL,
  scopes        TEXT[] NOT NULL DEFAULT '{}',
  last_used_at  TIMESTAMPTZ,
  expires_at    TIMESTAMPTZ,
  is_active     BOOLEAN DEFAULT TRUE,
  created_by    UUID REFERENCES auth.users(id),
  created_at    TIMESTAMPTZ DEFAULT NOW()
);
```

---

## API Design (`/api/v1/`)

All endpoints require `Authorization: Bearer <api_key>`. The API Key resolution intrinsically determines the internal tenant context. Integrations never need to pass `church_id` directly in payloads, and API responses must not expose raw database UUIDs.

`POST /people/lookup` is atomic and concurrency-safe. It returns an existing
person when email or phone has one unambiguous match, creates a visitor when no
match exists, and returns HTTP `409` with code `identity_conflict` when a phone
matches multiple people or email and phone identify different people.

Public event registration stores `event_registrations.guests` as an additional
guest count excluding the primary registrant. Claimed capacity and payment are
calculated as `1 + guests`. New clients should send
`additional_guest_count`; the legacy `guests` request field remains accepted as
the same additional-guest value. The same family email may register multiple
different attendees for one event.

Connect-form submissions must resolve identity through the canonical lookup
path. They may fill empty profile fields, but unauthenticated submissions must
not overwrite populated staff-maintained values.

### Admin tenant resolution

<!-- AGENT: BACKEND -->

Authenticated admin routes and Server Components resolve tenant context through
`src/lib/tenant-context.ts`. The resolver validates the Supabase session, then
verifies `church_memberships` using the service client. It never grants access
from auth user metadata.

For users with multiple memberships, the optional `people_church_id` cookie
selects an active church only after membership verification. Without a valid
selection, the resolver uses the user's earliest membership. Every service-role
query must still include the resolved `church_id`.

All mutation handlers must validate referenced IDs before writing. People,
households, tags, custom fields, lists, workflows, workflow steps, cards, and
assignees must belong to the resolved church. A request containing any missing
or cross-tenant reference is rejected as a whole with HTTP `400`.

---

## Design Language

Calm, clear and physical. Content comes first, the chrome steps back, and there is one brand green. All values live in `src/app/globals.css`; admin layout classes (`workspace-*`, `directory-*`) live in `src/app/(admin)/workspace.css`. Change a token there rather than overriding it on a page.

**Palette**

| Role | Token | Value |
| --- | --- | --- |
| Page | `--background` | `#f3f6f2` |
| Surface | `--card` | `#ffffff` |
| Text | `--foreground` | `#0f1f17` |
| Secondary text | `--muted-foreground` | `#55635b` |
| Brand / primary action | `--primary` | `#047857` (hover `#065f46`) |
| Brand tint | `--accent` | `#def1e7` |
| Hairline | `--border` | `#dfe5df` |
| Field edge (3:1 on white) | `--input` | `#87948c` |
| Needs attention | `--attention` on `--attention-bg` | `#9a3412` on `#fff3e6` |
| Destructive | `--destructive` | `#b42318` |
| Sidebar | `--sidebar` | `#e8ede7` |

Tailwind's `slate` and `emerald` scales are retuned to this palette, so those classes stay on brand. `slate-400` is the lightest step allowed for text. The app has a light theme only.

**Typography.** Headings, the wordmark and large numbers use Outfit (`font-heading`). Body text uses the device's own font (`font-sans`). Page titles are 28–34px semibold, panel titles 18px semibold, body 14–16px, and nothing is smaller than 12px. Tracking tightens as text grows; it is built into the `text-*` sizes, so do not add `tracking-*`. Labels are sentence case, never all capitals.

**Radius.** Controls 12px (`rounded-xl`), panels 16px (`rounded-2xl`), dialogs and sheets 20px (`rounded-3xl`), status pills fully round.

**Depth.** Panels rest on the page with `--surface-shadow`, not a border. Bars that content scrolls under use `hg-chrome` (frosted). Do not stack one frosted surface on another.

**Layout.** Every admin page is a `WorkspacePage` with a `PageHeader` (use `back` for the page one level up) followed by `workspace-panel` sections with a `PanelHeader`. Form controls sit in a `Field`, which ties the label, hint and error to the control. Long forms end in a `workspace-savebar`. Section tabs are a row of pills (`workspace-tabs`).

**Phones.** The main sections live in a floating pill at the bottom, with the current one in its own tinted pill; everything else is behind More. Buttons, search and the save bar are pill-shaped, dialogs open as a sheet from the bottom edge, wide tables become cards or scroll inside their panel, and text fields are 16px so the page does not zoom.

**Motion.** Presses respond on pointer-down (`hg-press`). Popups, dialogs and sheets are transitions on `--ease-spring`, so they can be reversed half way, and they leave the way they came in: menus grow from their trigger, the profile preview slides from the right edge, and dialogs rise from the bottom edge on phones. No bounce, and nothing loops except loading states.

**Accessibility.** One focus ring for every control (2px `--ring`, 2px offset). Touch devices get targets of at least 44px. Text meets 4.5:1. `prefers-reduced-motion` keeps fades and drops movement; `prefers-reduced-transparency` and `prefers-contrast` make the frosted bars solid.

---

## HG Link

<!-- AGENT: ARCHITECT -->

HG Link is an editable public connection hub, replacing the standalone static
preview. Migration 051 stores versioned, data-only page snapshots in
`hg_link_revisions`: banner image, title, introduction, layout, and ordered cards
with descriptions and form or external destinations. The public page and admin
preview use one renderer. Owner/admin users edit drafts and publish; public
reads select only the published revision for the resolved church. Form lookups
always use church and slug together.

Migration 052 closes the gap between route validation and publication: publish
must compare the locked draft with the exact JSON snapshot validated by the
server, returning `draft_changed` if another editor saved meanwhile. Publish and
restore also verify visible internal destinations against active forms belonging
to that church inside the transaction, returning `form_not_found` without
changing the live revision. This changes the service-only publish RPC contract
to require `p_expected_content JSONB`; it adds no tables or content fields.

## Room Booking

<!-- AGENT: ARCHITECT -->

Full rules: `docs/ROOM_BOOKING.md`. Migration 060 adds `rooms` (seeded: Foyer, Main
Hall, KidsGen Hall, Hospitality Room), `room_bookings` (public, event, admin and
closure bookings with statuses held/pending/confirmed/declined/cancelled) and
`room_booking_rooms` (one row per booked room). An exclusion constraint on
`room_booking_rooms` makes double bookings impossible, including a 30-minute cleanup
gap. Public holds last 15 minutes. All writes go through the service-only RPCs
`create_room_booking` and `change_room_booking_slot`. Events gain `venue_type`
(onsite/offsite); onsite events own one confirmed booking. Confirmed bookings and
published events carry one-way Google Calendar sync state (`google_sync_needed`).
Migration 061 adds `create_room_booking_series` (all dates or none), makes bookings of
one church queue on an advisory lock instead of deadlocking, and adds rooms that are
created or reactivated to upcoming Whole church bookings.

---

## Single-church deployment

<!-- AGENT: ARCHITECT -->

The HarvestGen installation uses server-only `PEOPLE_CHURCH_SLUG` to select its
church. Vercel deployments default to `harvestgen` when the variable is unset;
an explicit value overrides that default. In this mode, this is the sole church
available through the application: dashboard and portal resolution, invitation
handling, and public church routes must resolve to that church. An unavailable
configured church denies access rather than falling back to another church.
Selection cookies cannot override it, and explicit references to another church
are rejected. Church creation and switching are disabled, and platform
administrators enter the configured church's dashboard without a selection step.

This deployment configuration preserves existing churches, memberships, data,
tenant columns, and row-level security; no migration or deletion is required.
Leaving `PEOPLE_CHURCH_SLUG` unset outside Vercel deployments retains the existing
multi-tenant behavior for development and tests. Membership roles and platform-administrator records
remain the authorization sources of truth. Self-signup and verified-email
profile claiming never grant administrative access; any administrator assignment
is an explicit, audited operation against an authenticated account.
The existing verified `developer@harvestgen.org` account already has HarvestGen
owner and platform-administrator records; it requires no source-code bootstrap
or email-based privilege rule.

---

## The Multi-Tenant Pivot

1. **Schema Migration:** Introduce the `churches` table. Add `church_id` to all existing tables (`people`, `households`, `api_keys`, etc.).
2. **Row-Level Security (RLS):** Enable RLS on all tables and resolve tenant access through `church_memberships` and `auth.uid()`.
3. **API Auth Update:** Update `src/lib/api-auth.ts` to return the `church_id` associated with the API key, and pass it downstream to all database mutations.
4. **Middleware Update:** Inject tenant resolution via URL subdomains (e.g. `churchslug.people.harvestgen.org`) or user org selection.

---

## Key Rules & Constraints

1. **Multi-Tenant First:** No query is ever executed without filtering by `church_id`.
2. **API keys are never stored in plaintext.**
3. **`person_events` is append-only.**
4. **All monetary/numeric values in metadata** stored as strings.
