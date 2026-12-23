# Poojary Prefab – Business App

A web app for running Poojary Prefab Pvt. Ltd.: from the first client enquiry, through the quotation, to the project on site
(progress, attendance, expenses) and the monthly payroll.

| Module | ☰ Menu | Who can use it | What it does |
|---|---|---|---|
| Overview | Overview | Admin (with money); roles given *Company overview* (no money) | The whole company on one page: what needs attention, money in / out and owed, project delivery, factory, sales, people, stores; monthly targets and a printable report |
| Sales dashboard | Sales dashboard | Admin (with money); roles given *Sales dashboard* (no money) | The sales team on one page: enquiries to chase, enquiries received, quotations sent, orders won and lost, win rate, response time, pipeline by stage, 12-month trend, team table, lead sources, lost reasons, what we sell, new and repeat clients |
| Quotation Maker | Quotation Maker | Admin, Staff | Step-by-step quotation form with live preview and PDF on the letterhead |
| CRM | Enquiries, Clients | Admin, Staff | Clients with contacts; enquiries from first call to Finalised / Declined |
| Projects | Projects, My tasks | Admin, Staff (own team) | Auto-created from Finalised enquiries; details, money, progress, timeline |
| Dashboards | Factory dashboard, Site dashboard | Admin, roles given these pages | All projects' factory work by priority, and every factory task to update from one list; every site's progress, delays, crews and daily updates (no money) |
| Design | Design | Admin, roles given this page | Drawing team: every open project, its missing documents, and uploads of drawings and other documents (no money) |
| Attendance | Attendance (+ project / employee tabs) | Admin, supervisors, site managers | Daily attendance at sites, factory and office; casual workers |
| Expenses | Expenses (+ project tab) | Admin, Accountant, site managers | Request → accept → pay (UPI *Pay now*: app link on phones, QR code on computers); budget vs actual |
| Inventory | Inventory (+ project tab) | Admin, roles given this page (project tab: the team) | Company tools by place (factory, office, sites, repair) with return dates; material store: purchases, sales, issues to projects, returns; full timeline |
| Vendors | Vendors | Admin, roles given this page (bank details and money: roles with *Expenses*); picking / quick-adding a vendor: also Inventory and Expenses roles | Every supplier once: categories, contacts, GSTIN / PAN, bank, credit days, rating, documents; purchase history, spend, unpaid and overdue bills, projects supplied; import of names typed in the past |
| Payroll | Payroll (+ employee tab) | Admin, Accountant | Salary from attendance, advances, close month, settle all, salary slips |
| Employees | Employees | Admin | Employee records, logins, salaries, documents |
| Settings | Settings | Admin | Task templates, lists, attendance and payroll settings |

> **Storage:** with Supabase configured (see [Connect Supabase](#connect-supabase)) all data, logins and files are kept
> in the Supabase project and shared by every user and device. Without it the app falls back to this browser
> (localStorage, files in IndexedDB): each browser has its own data, and clearing browser data or **Reset demo data**
> starts again from the demo data. See [Architecture & data](#architecture--data).

## Contents

1. [Run it](#run-it) – [Connect Supabase](#connect-supabase)
2. [Demo accounts & demo data](#demo-accounts--demo-data)
3. [Roles & permissions](#roles--permissions)
4. [Modules](#modules) – [Sign-in](#1-sign-in-navigation--my-account) · [Quotations](#2-quotation-maker) ·
   [CRM](#3-crm--clients--enquiries) · [Projects](#4-projects) · [Attendance](#5-attendance) ·
   [Expenses](#6-expenses) · [Payroll](#7-payroll) · [Employees](#8-employees) · [Settings](#9-settings) ·
   [Notifications](#10-notifications-) · [Files](#11-files) · [Inventory](#12-inventory) · [Overview](#13-overview-owner-dashboard) ·
   [Vendors](#14-vendors) · [Sales dashboard](#15-sales-dashboard)
5. [Sanity test flows](#sanity-test-flows) – step-by-step test cases for every module
6. [Architecture & data](#architecture--data)
7. [Where to change things](#where-to-change-things)
8. [Automated checks](#automated-checks)

---

## Run it

```bash
npm install --legacy-peer-deps   # vitest 5 and @types/node 20 disagree on a peer range
npm run dev          # http://localhost:3000
```

Production build: `npm run build && npm start`. To build while `npm run dev` is running, use a separate folder:
`NEXT_DIST_DIR=.next-build npm run build && NEXT_DIST_DIR=.next-build npm start`.

After pulling new code, restart `npm run dev` (new pages) and use **Reset demo data** if the demo data has changed.

### Connect Supabase

1. Create a project at [supabase.com](https://supabase.com) (region close to India, e.g. Mumbai).
2. **Create the tables:** Supabase dashboard → *SQL Editor* → paste and run
   [`supabase/migrations/20261124000000_init.sql`](supabase/migrations/20261124000000_init.sql), then
   [`supabase/migrations/20261124000001_grants.sql`](supabase/migrations/20261124000001_grants.sql), then
   [`supabase/migrations/20261128000000_custom_roles.sql`](supabase/migrations/20261128000000_custom_roles.sql), then
   [`supabase/migrations/20261129000000_files_50mb.sql`](supabase/migrations/20261129000000_files_50mb.sql), then
   [`supabase/migrations/20261223000000_share_links.sql`](supabase/migrations/20261223000000_share_links.sql) (or `supabase db push`
   with the Supabase CLI). They create `app_records`, `file_meta`, the table privileges, the row level security
   policies, realtime and the private Storage bucket `files`. *permission denied for table app_records* means the
   second file has not been run. The `files_50mb` file raises the Storage limit to 50 MB per file for project documents; also
   check that *Storage → Settings → Upload file size limit* for the whole project is at least 50 MB. The `share_links`
   file only adds a table for client links; until it is run, everything else works and *Client links* says what is missing.
3. **Keys:** copy `.env.example` to `.env.local` and fill in from *Project Settings → API*: the project URL, the
   publishable / anon key and the service-role / secret key. The service-role key is used only by the server (API routes
   and the seed script) – never give it a `NEXT_PUBLIC_` name.
4. **Starting data** (replaces everything; add `--force` if the database already has data):

   ```bash
   npm run db:seed -- --demo                                          # demo data + demo logins (below)
   npm run db:seed -- --starter --username admin@poojary.net --password '<first password>'   # real use: one admin, no demo records
   ```

   With `--starter` the admin is the demo director's employee record (edit it in Employees) and must choose a new
   password at first sign-in.
5. Restart `npm run dev`. The Quotation Maker footer shows *Storage: Supabase cloud database*.

For a demo project you can also set `NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS=true` (demo logins on the login page) and
`ALLOW_DEMO_RESET=true` (lets an admin use **Reset demo data**, which then replaces **all** data in Supabase). Leave both
off for the real database. When deploying (e.g. Vercel), set the same variables in the host's environment settings.

---

## Demo accounts & demo data

Sign in at `/login` with the **username** (or the employee's mobile number) and password:

| Username | Password | Person | Role / what it shows |
|---|---|---|---|
| admin@poojary.net | Admin@123 | Naresh S Poojary (Director) | **Admin** – everything |
| staff@poojary.net | Staff@123 | Vaishali Joshi | **Staff**; office attendance supervisor |
| priya@poojary.net | Staff@123 | Priya Deshmukh | **Staff**; project manager of the Nagpur project |
| rahul@poojary.net | Staff@123 | Rahul Jadhav | **Staff**; site engineer at Nagpur, PM of Sanaswadi, factory attendance supervisor |
| accounts@poojary.net | Staff@123 | Meera Kulkarni | **Accountant** – Payroll and Expenses only |
| sneha@poojary.net | Staff@123 | Sneha Kale | Staff – must choose a new password at first sign-in |
| kavita@poojary.net | Staff@123 | Kavita Shinde | Disabled login (shows the "disabled" message) |

**Reset demo data:** Quotation Maker list (`/quotations`) → **Reset demo data**. It reloads every module's demo data
(quotations, clients, enquiries, employees, projects, attendance, expenses, payroll, settings, notifications) and
clears stored files. Do this before a sanity run so the steps below match. With Supabase it works only when the server
has `ALLOW_DEMO_RESET=true`, replaces the data for **every** user and resets the demo logins' passwords
(`npm run db:seed -- --demo --force` does the same from the command line).

What the demo data contains (dates are relative to today):

| Area | Demo data |
|---|---|
| Quotations | 3 real quotations (Agartala, Poly houses, Stairs) + 7 made-up ones, Draft and Final, BOQ and area-based |
| Clients | 10 clients (Thermax, DRA Infracon, Kalyani Steels, Mahindra Logistics, L&T, Bharat Forge, Afcons, Tata Projects, Green Valley Agro, Sunrise Cold Chain – inactive) |
| Enquiries | ~11 enquiries in every status: Finalised (Agartala, Poly houses), Quotation Sent (Stairs), Revision Sent (Warehouse at Chakan – Kalyani), On hold (Mahindra), Revision Requested (Bharat Forge canteen), Declined (Sunrise), plain Enquiry … |
| Employees | 10 employees (EMP-0001 … EMP-0010) incl. Ganesh Pawar (welder, **daily wage**), Sunil More (erection supervisor), Amit Kulkarni (left in June) |
| Projects | **PRJ-2026-001 Poly houses at RIL, Nagpur** (erection, attendance on), **PRJ-2026-002 Godown at Sanaswadi** (factory, casual crew), **PRJ-2026-003 Factory shed – Talegaon**, **PRJ-2026-004 Cold storage – Nashik** (on hold), **PRJ-2025-001 Agartala** (completed) |
| Attendance | From the 1st of last month: office, factory and both sites. Nagpur is deliberately **not logged yesterday** and 10 days ago (to show reminders / red rows); Sundays are site holidays; one festival company holiday; 12 casual workers |
| Expenses | ~60 expenses on the projects: purchases, crane hire, casual labour per site day. Nagpur has a **pending paint request** (accepting it takes Factory work over 80 % → budget alert), a rejected duplicate, a deleted entry, and 3 site days with casual workers but no labour expense. Agartala's Transportation is over budget |
| Payroll | Last month: advances (Sunil ₹10,000, Kavita ₹40,000), closed and settled in one batch for most employees; **Sunil partly paid**, **Priya still open**. Kavita's advance: ₹18,000 recovered (50 % cap), ₹22,000 carried. This month: advances to Vaishali and Rahul |

---

## Roles & permissions

**Custom roles.** Admins manage roles in **Settings → Roles and access**: add, rename or delete a role and tick the
pages it can open (Company overview, Sales dashboard, Enquiries, Clients, Quotation Maker, Projects, Factory dashboard, Site dashboard,
Design, My tasks, Attendance, Payroll, Expenses, Inventory, Vendors). Give a
person a role on their employee page → **Application login → Role**.

- **Admin** is built in: every page, and the only role that manages Employees, Settings and roles. It can't be edited
  or deleted.
- **Staff** and **Accountant** are the starting roles (the columns below); they can be edited like any other role.
- Inside a page, every non-Admin role works like the Staff column below, except:
  a role with **Payroll** does what the Accountant column shows for payroll (including an employee's Payroll tab);
  a role with **Expenses** sees all expenses and marks accepted ones as paid;
  a role with **Attendance** marks factory and office attendance like a supervisor of both (last 7 days);
  a role with **Design** sees every active and on-hold project on the Design page and uploads documents to them
  (any type except *Quotation*), also to projects whose team it is not on. It does not open those projects' other
  pages unless it also has Projects and is on the team. For a drawing team, create a role such as "Design" with the
  Design page (plus Projects and My tasks if they also work on project tasks);
  a role with **Inventory** records every inventory entry (purchases, sales, issues, returns, adjustments, tool
  additions, moves and write-offs) for every project; only Admin cancels an entry. For a store keeper, create a role
  with the Inventory page;
  a role with **Factory dashboard** may also update **factory-stage tasks** of every active project from the
  dashboard's *All factory tasks* tab (post progress, mark complete, block / unblock, assign to a team member, set the
  total), also on projects whose team it is not on. Other stages, names, weights and dates stay with the project's
  team. For a factory manager, create a role such as "Factory head" with the Factory dashboard page;
  a role with **Company overview** sees the Overview without any money (no ₹ figures, payroll or expenses) and lands
  on it after sign-in – for a general manager;
  a role with **Sales dashboard** sees the Sales dashboard with counts only (no ₹ figures) – for a sales head. New
  setups give it to Admin only.
- Everything marked Admin-only below stays Admin-only for every custom role.
- A role still given to a login can't be deleted; change those people's role first.

The starting roles:

| Action | Admin | Staff | Accountant |
|---|---|---|---|
| Quotations, Clients, Enquiries | ✔ | ✔ | ✘ |
| Projects | All | Only projects whose team they are on (PM always) | ✘ |
| Project money (value, payments, budget) | ✔ | ✘ | ✘ |
| Project progress, tasks, notes | ✔ | ✔ (team) | ✘ |
| Site attendance (log / edit last 7 days) | ✔ (any date) | Site managers of the project | ✘ |
| Attendance page | ✔ | Factory / office supervisors (their location only) | ✘ |
| Progress reports: make / delete | ✔ / ✔ | Site managers of the project / project manager | ✘ |
| Client links | ✔ | Project manager | ✘ |
| Project expenses: see / request | ✔ | Site managers of the project | ✘ |
| Expenses: accept, reject, edit, delete, budget vs actual | ✔ | ✘ | ✘ |
| Expenses: mark Accepted as Paid, Expenses page | ✔ | ✘ | ✔ |
| Payroll page, employee Payroll tab, advances, close month, settle all | ✔ | ✘ | ✔ |
| Reopen a closed month, edit / delete payroll payments, reverse a settlement | ✔ | ✘ | ✘ |
| Employees, logins, salaries | ✔ | ✘ | ✘ (Payroll tab only) |
| Settings | ✔ | ✘ | ✘ |

*Site manager* = the project manager, or a team member with the role **Site engineer / Erection supervisor**
(between their team from / to dates). *Supervisors* are chosen in Settings → Attendance.

Permission checks run in the app. With Supabase the database also enforces the coarse rules (row level security):
only enabled logins can read or change anything; logins, employees, lookups and settings only admins; payroll only
admins and roles with the Payroll page (needs `20261128000000_custom_roles.sql`). The finer rules (team membership, the 7-day window, …) are not yet enforced by the database
– see [Architecture & data](#architecture--data).

---

## Modules

### 1. Sign-in, navigation & My account

- `/login` – username or mobile number + password. No sign-up / forgot password: admins create logins in Employees.
- Passwords are stored only as hashes (Supabase Auth; PBKDF2 in browser-only mode). **5 wrong passwords lock the
  login for 15 minutes** (checked by the server route `/api/auth/login`).
- A login with a temporary password must choose a new one at `/change-password` before anything else.
- Every page except login requires sign-in; opening a link while signed out goes to login and then back to the link.
- The session lasts 8 hours or until the tab is closed (each tab signs in separately). It is re-checked on every page
  change, on focus and every 30 s – a disabled login or reset password signs the user out at once; a role change
  applies straight away.
- After sign-in: Admin (and roles with *Company overview*) land on the **Overview**; Staff land on **Quotations**; the
  Accountant lands on **Payroll**.
- **☰** (top-left) opens the module menu (only the modules the user may open). Overview and My tasks sit at the top;
  the rest are in sections – **Sales** (Sales dashboard, Enquiries, Clients, Quotation Maker), **Projects** (Projects,
  Design, Factory dashboard, Site dashboard), **People** (Employees, Attendance, Payroll), **Purchase & accounts**
  (Expenses, Vendors, Inventory) and **Admin** (Settings). Sections with nothing the user may open are left out. Click
  a section heading to open or close it; the section of the page you are on starts open, and the browser remembers
  what you opened or closed (`nav.openGroups` in localStorage). The top bar shows the current module,
  the 🔔 bell and the avatar menu (**My account**, **Log out**). Opening a page you can't use shows *No access*.
- **My account** (`/account`): your details, previous sign-in, change password.

### 2. Quotation Maker

- **List** (`/quotations`): every quotation with search (offer no., client, contact, subject, site), filters
  (Draft / Final, BOQ / Area, linked / unlinked to an enquiry), sorting (last updated, date, offer no., amount) and
  paging. Click a row to edit. **⋮** per row: Edit, Duplicate, New revision, Download PDF, Link to enquiry…, Delete.
- **+ New quotation** → choose a starting point (blank BOQ, blank area-based, or a copy of an earlier quotation). The
  next offer number is filled in automatically.
- **Wizard** (8 steps, `/quotations/new` then `/quotations/<id>`):
  1. **Client & Offer** – client (or *Pick from Client List*), contact, offer no., date, revision, subject, project, site.
  2. **Cover Letter** – salutation, one rich-text editor for the letter body, signatory.
  3. **Pricing** – BOQ table (item library, quantities, rates) or area-based pricing; GST, totals and amount in words
     are calculated automatically.
  4. **Scope & Specs** – scope blocks / specifications.
  5. **Terms & Conditions** – payment terms (advance / inspection / balance %), delivery, validity, etc.
  6. **Scope Matrix** – who does what (tick marks or Client / PPPL text).
  7. **Annexures** – photos and extra pages.
  8. **Review & Download** – summary, checks (missing fields), file name and **Download PDF**.
- **Autosave** about 1.5 s after typing stops (status in the header); **Save** saves at once.
- **Draft / Final** status in the header; editing a Final quotation suggests creating a new revision.
- **Validity:** a Final quotation's last valid day is its date + the validity days (Terms step). In the list and on the
  enquiry page it shows **Expires in n days** (amber, 7 days or less) or **Expired** (red); quotations that became a
  project don't.
- **Live preview** (wide screens) updates as you type and scrolls to the section of the step you open.
- **PDF**: A4 on the company letterhead – header, footer band flush with the page bottom and watermark on every page.
- **Link to an enquiry**: from the Review step, the enquiry page, or the list. Each enquiry numbers its quotations
  R0, R1, R2… (the quotation's Revision becomes 00, 01, 02). When a linked quotation becomes **Final**, the enquiry
  moves to *Quotation Created* (R0) or *Revision Created* (R1+).

### 3. CRM – Clients & Enquiries

- **Clients** (`/clients`): name, contact persons (one primary), lead source (*Referral* needs "Referred by"),
  address, state, GSTIN, notes, active / inactive. Duplicate phone / email and similar names are flagged before saving.
  A client with enquiries can't be deleted (mark it inactive). The client page lists its contacts, enquiries,
  quotations and projects.
- **Enquiries** (`/enquiries`): **+ New enquiry** picks (or creates) the client, then the requirement (project, site,
  building type, scope, size, expected decision, assigned to, attachments). Numbered `ENQ-<year>-<nnnn>`.
  The list has status chips with counts, filters (status, client, dates, lead source, assignee, *Needs follow-up*),
  search and sorting. Links can preselect filters: `?status=quotation_sent,revision_sent`, `?assignedTo=<employee id>`,
  `?followUp=1` (used by the dashboards).
- **Response time:** the enquiry form has **Received at** (time the enquiry came in; a new enquiry fills in the time
  now) and **First contacted** (date and time of the first call or reply; can't be before it came in). On an open
  enquiry without it, *Contacted the client? Record it now* stamps the current time. The Sales dashboard averages the
  hours between the two and flags new enquiries not contacted within 24 hours.
- **Owner changes are logged:** setting or changing *Assigned to* (on the form, or when reassigning a leaving
  employee's enquiries) adds *Assigned to X (was Y)* to the timeline, so orders and losses are credited to whoever
  owned the enquiry on that day. Changes made before this log existed aren't known; those enquiries count for their
  current owner.
- **Statuses:** Enquiry → Quotation Created → Quotation Sent → Revision Requested → Revision Created → Revision Sent,
  plus Follow-up and On hold (with a follow-up date), and the closed statuses:
  - **Finalised** – needs the accepted quotation and the PO / LOI number and date; creates the project.
  - **Declined** – needs a reason; can be reopened with a comment.
  Closed enquiries are read-only except notes. Admins can reopen a Finalised enquiry (comment required); its project
  then shows a warning.
- **Enquiry page:** details (editable, with attachments), the linked quotations with *Create quotation*,
  *Revision from latest*, *Link existing quotation*, the status control, notes and the full activity timeline.
- **Follow-ups (🔔):** open enquiries with no update for 7 days, and On-hold enquiries whose follow-up date has come.

### 4. Projects

- **Automatic creation:** saving an enquiry as **Finalised** creates exactly one project `PRJ-<year>-<nnn>`, pre-filled
  with client, contact, site, building details, value (before / with GST), payment milestones from the quotation's
  payment terms, PM = the enquiry's assignee, and the 6 stages with their task templates. Admins get a 🔔. Admins can
  also create a project by hand (**+ New project**).
- **List** (`/projects`): search, filters (status – Active and On hold by default, current stage, PM, client, start
  dates, 🚩 behind schedule), sorting; value / received for admins; cards on phones.
- **Header:** overall %, current stage, planned vs **expected** completion (forecast after 10 % progress); for admins
  value, received % and **budget used**. Admins change the status (On hold / Cancelled need a reason; Completed when
  Handover reaches 100 %).
- **Details tab**
  - A. Information – enquiry / quotation links, map pin (*Use my current location*, *Open in Google Maps*), steel MT
    (*Fill MT totals*), planned completion with baseline (later changes need a reason).
  - B. Client contacts. C. Internal team (role, from / to) and external parties.
  - D. **Money** (admin only) – value and GST, variations → revised value, payment milestones (received / overdue),
    payments received, totals, and the **budget by work stage**: Design, Factory work, Transportation, Site work
    (erection, quality, handover) and **Labour** (fabrication, erection, casual). Each line shows budget, % of budget
    and **actual** spend from Expenses (% used, red when over); planned and actual margin; casual labour from
    attendance; employee labour on site (man-days × salary ÷ 30, information only).
  - E. **Documents** – grouped by type ("Anchor bolt plan · 2 files"), in the order of Settings → Lists → *Document
    types*, with a **Required** checklist (missing types in red; also shown on the Factory and Site dashboards).
    *Upload* (or *+ Add* on a group) takes several files at once – PDF, photos (JPG, PNG, WebP, HEIC) and CAD drawings
    (DWG, DXF), 50 MB each after compression (see [Files](#11-files); tick *Keep original quality* to upload a
    drawing exactly as is) – with drag-and-drop on desktop, a status per file (failed files can be tried again without
    sending the others twice), an optional revision (the next one is suggested: R2 → R3, A → B; a new drawing starts at R0) and *Replaces*
    (suggested when the name matches): the older file stays, greyed, under "older versions". Admin, the project
    manager and site engineers on the team, and roles with the **Design** page can upload while the project is active
    or on hold; only Admin removes. Each upload adds a timeline entry, and the project manager and site engineers get
    one notification per batch. The **linked quotation** is added automatically as *Quotation* ("Offer 15/01 (R1)":
    *Open*, or *PDF* made at that moment), also for projects created before this; the enquiry's attachments are added
    as *Client documents*.
  - F. **Timeline** – every automatic entry plus notes with tags, photos / files and @mentions; filter by type, tag,
    person and dates; click an entry to jump to its task, payment or expense.
- **Drawings tab** – every document of a type ticked *Drawing* in Settings → Lists → *Document types* (at first
  Approved drawings, Shop drawings, Anchor bolt plan), with its revisions. **Build from** = the newest *approved*
  revision; a newer upload only shows a warning until Admin or the project manager approves it (for fabrication or for
  erection). Approving adds a timeline entry and notifies the project manager, site engineers and the uploader. Drawings
  uploaded before this start as *Approval not recorded*.
  - **Viewer** (`/projects/:id/drawings/:document`) – full screen; drag, pinch or mouse wheel, arrow keys, + / – / 0;
    sheet list with small pictures, sheet numbers read from the title block (editable, and kept for the next revision),
    revision picker. PDFs and photos (JPG, PNG, WebP) open; DWG / DXF are download-only. The first opening reads the
    sheets once on that device and saves them for everyone.
  - **Measure** – set each sheet's scale from a dimension written on it (or the printed 1:N, PDFs only); the app warns when the
    result is not a usual drawing scale. Then distance, area (m² and sq ft), roof slope and angle. Taps snap to grid crossings,
    corners and bolt centres; a magnifier shows the exact point, and points can be dragged or moved with arrows. Saved
    measurements store only their points, so they follow the scale. Scans and photos have no lines to snap to.
  - **New revision:** scale and measurements are copied to the matching sheet (same number, else same page) when it is first
    opened, and again on approval for anything added meanwhile. They are marked *To check* unless the sheet is drawn exactly
    the same. Another page size needs its scale set again.
  - Site engineers, the design team, the project manager and Admin set the scale. Everyone on the team can save measurements
    while the project is active or on hold; others' measurements are changed only by the project manager and Admin.
  - **Pins** – *Add photo, note or snag*, then tap the place: photos, a note, the stage, people to tell, and the grid point, frame or bay.
    When the building grid is set, the app reads the grid bubbles of a PDF sheet and suggests the place. A pin's notes are
    ordinary timeline notes (F. Timeline, with *Show the place*), so mentions, editing and deleting work the same; a pin goes
    when its last note is deleted, unless it has a snag. A snag's pin shows its number and turns green when closed. Pins are copied to a new revision like measurements. Everyone on the team adds pins while the
    project is active or on hold; the author, site engineers, the design team, the project manager and Admin move them. The
    design team does not see pins on projects it is not on the team of.
  - Team members and Admin can open drawings, roles with the **Design** page those of active and on-hold projects. Site
    engineers and the design team can name sheets but not approve.
  - Code: `lib/drawings/` (rules, storage; `measure/` has the maths and snapping), `lib/building/` (grid and places), `components/drawings/` (screens). PDF.js loads its fonts and decoders from
    `public/pdfjs`, copied by `scripts/copy-pdfjs.mjs` after `npm install` and before a build.
- **Photos tab** – all site photos of the project by day (when taken, else when added): from pins, timeline notes and progress
  updates, filtered by stage, bay and drawing; and the list of pins. Photos and notes can also be added here without a drawing.
  **Building grid**: length and width (from the building size in B. Details) with bay and end wall column spacings, equal
  (`7.5`) or in order (`1@6, 6@7.5, 1@6`). Frames are numbered along the length and rows lettered across the width, without I and
  O. Set by the same people as the scale. Code: `components/site/`.
- **Site work tab** – every piece from the factory to the erected building. Changes only while the project is active or on hold.
  - **Members** – the register of piece marks: type, section, length, pieces, weight, dispatch lot. *Import list* reads Excel
    (.xlsx) or CSV: the app guesses the columns, and shows the total weight and the rows it leaves out before anything is saved.
    Importing a newer list updates marks with the same name and keeps the others; a type or lot set in the app is not lost.
    A quantity can't go below what was already sent. Up to 5,000 marks. Changed by site engineers, the design team, the project
    manager and Admin.
  - **Deliveries** – delivery challans that carry piece marks (*Add piece marks* in the challan editor). These lines do not touch
    the inventory stock, and a challan can't send more pieces than the register has. The site confirms each challan:
    received, short, damaged (too damaged to use), remarks and photos. For short or damaged pieces a *Replacement* can be sent. It
    is not counted as dispatched a second time. A challan that was received keeps its piece marks, and can't be deleted, until its receipt is deleted.
  - **Erection** – pieces erected per day, by mark. Only pieces that were received and are usable.
  - **Sheeting** – how much of each bay is done, on the roof and on the walls (the two end walls count by their width). Needs the building grid.
  - **Automatic progress** – **off until the project manager or an Admin switches it on for the project**, after a preview of old and new
    percentages. The chosen tasks are then worked out: *Material dispatched*, *Trucks dispatched* (vehicles per day on all
    delivery challans of the project), *Material received*, *Columns*, *Rafters*, *Purlins / girts*, *Bracing*, *Roof sheeting*
    and *Wall cladding*. They take no updates by hand, and all but trucks and sheeting get their total from the register. Work is placed on the day it was done, so
    the S-curve stays right; a task that already had updates keeps them and continues from the day of switching on. If two people save the project at the same moment, the tab can say
    *Progress no longer matches these records*; *Update progress* puts that right. Switching off keeps the
    worked-out figures and totals; the earlier ones do not come back.
  - Everyone on the team adds receipts, erection and sheeting. Receipts and erection entries are deleted by who added them, site engineers, the project manager
    and Admin. Code: `lib/members/` (rules, import, storage), `components/sitework/`, `components/challans/PiecePicker.tsx`.
- **Quality tab** – for the project's team and Admin; changes only while the project is active or on hold.
  - **Snags** – what is wrong, photos, place, priority, a team member or external party to fix it, and a due date. Raise one
    here, on a drawing, at an existing pin, or from a *Not OK* checklist answer. Status: open, in progress, closed. Anyone on
    the team may change the status; opening a snag again needs a reason. The person who raised it, the project manager, site engineers and
    Admin edit and delete. Photos added when closing are the *After* photos. Snags given to you are in *My tasks* and the bell.
    External parties get no message from the app.
  - **Checklists** – six to start with (anchor bolts, frame erection, bolt tightening, sheeting, gutters, safety), for the whole
    building or one place. OK / Not OK / N/A and a remark; each answer is saved at once as its own record, so two phones do not
    overwrite each other's answers to different questions. Extra questions can be added on site. *Download PDF* puts it on the letterhead with room to sign. A
    started checklist keeps its questions when Settings change.
  - **Handover** – the quality gate, **off until an Admin switches it on for the project**. While a high-priority snag is open, or
    a required checklist is not started, not finished or has a *Not OK*, nobody can add progress to Handover tasks or set the
    project to Completed. If a required checklist was started several times, all of them must pass. An Admin can allow the
    handover with a reason; this covers only what was open then, so a new problem blocks again.
  - Code: `lib/quality/` (rules, storage, default checklists), `components/quality/`, `components/pdf/ChecklistDocument.tsx`.
- **Progress tab** – 6 stage cards (weights 10 / 40 / 10 / 30 / 5 / 5, admin-editable, total 100; *Not applicable*
  rescales the others); planned stage dates (*Suggest dates*); tasks (Quantity with unit + total, or Percent); phone
  friendly **+ Update** (backdating allowed, no future dates, never above the total, negative corrections admin-only
  with a note, site photos); delay reason required once a task or stage is late; S-curve (planned vs actual); site
  labour for the last 7 days and productivity per task.
- **Reports tab** – for the project's team and Admin.
  - **Progress reports:** Admin, the project manager and site engineers choose a period, marked sheets (up to 12, approved
    revisions only) and photos (up to 60). The PDF on the letterhead shows overall and stage progress *on the day it is made*,
    the work done in the period, steel and sheeting, and open snags if ticked. It never holds money, notes, photo captions or
    names of people. It is made on the device, stored once and never made again; Admin and the project manager can delete it.
    Photos of notes, site receipts and snags start unticked: look at them before you add them.
  - **Client links** (Admin and the project manager): a page without a login at `/s/<token>`. Either *live progress*
    (always: progress, planned completion, steel, sheeting; by choice: approved drawings, progress photos without captions,
    open snags with photos of snags and receipts) or *one report*. Works 7, 30, 90 or 180 days, with an optional password
    (5 wrong tries lock it for 15 minutes), and can be stopped at any time. The address is shown once: only its hash is
    stored. Drawings that are not approved never show. Snag titles and the project name are shown as typed.
- **Expenses tab** and **Attendance tab** – see below.
- **Inventory tab** – company tools at this site (count, due-back date, overdue / project-closed warnings), material
  for this project (received, returned, used) and this project's inventory timeline. The team can read it; roles with
  the Inventory page also get *Send tools*, *Return to factory* and *Issue material*. See [Inventory](#12-inventory).
- **My tasks** (`/my-tasks`): your open snags, and your open tasks, behind-schedule first, with *+ Update*.

#### Factory dashboard (`/factory`) and Site dashboard (`/sites`)

Overviews across **all** active (and on-hold) projects for anyone whose role has the page (Settings → Roles and
access). Neither shows money. The Site dashboard is read-only; the Factory dashboard's *All factory tasks* tab can
update factory tasks. Calculations live in `lib/dashboards/` (pure functions, unit-tested).

- **Factory dashboard** – projects whose factory stage is below 100%, as a **priority queue**: pinned projects first
  (*Pin to top* with a reason, visible to all), then blocked, behind, at risk, then the least spare time before the
  **dispatch-by** date (transport planned start, else factory planned end). Each project shows factory % against the
  planned % for today, steel to finish (MT, averaged over the MT processes because the same steel passes through
  each), MT/week achieved (last 4 weeks) vs needed, spare days at that rate, last update and last delay reason, and
  its factory tasks. Side panels: pending work per process (where work piles up), steel finished per week (6 weeks)
  against the rate needed, factory tasks due in 14 days, and factory delay reasons (90 days) by days lost.
  *At risk* = 7 days or less to spare, needing over 25% more than the current rate, or nothing produced for 4 weeks
  with dispatch within 3 weeks.
- **Factory dashboard → All factory tasks** (`/factory?tab=tasks`) – every factory-stage task of every active and
  on-hold project in one list, sorted by the **task's own due date** (its planned end, else the factory stage's end;
  undated last). Each row: due ("3 days late", "in 5 days"), task and status (Not started / In progress / Blocked /
  Completed, *Behind*), project and process, progress bar with done / total, who it's assigned to and the last
  update.
  - Tiles: open tasks, behind, blocked, due in 7 days, missing total. Filters: search (task, project, client), state
    (all open, behind, blocked, due in 7 days, missing total, not started, done, everything), project, process,
    person (or unassigned), *My projects*.
  - Actions per task: **+ Update** (the same form as the Progress tab: date, quantity, delay reason when late,
    photos), **Mark complete** (the same form with everything remaining filled in), **Mark blocked / Unblock** with a
    reason, **Assign** (to a current team member; add people to the project's team first), **Set / change total**
    (tasks without a total can't take progress). Click a task for its **history**: dates, done, assignee, block
    reason, latest delay reason, every update with photos, and *Open in the project*.
  - **Daily entry**: one sheet for a work date listing the open tasks of the current filters (not blocked, with a
    total) – type what each did that day, pick a delay reason where a task is late, one note for all, *Save*. Each
    row is saved on its own; refused rows stay open with the reason.
  - **CSV** downloads the filtered list; **Print** prints it as the day's work plan.
  - Every change is the same project change as on the Progress tab: the task, the Progress tab, the S-curve, the
    project timeline and both dashboard tabs show it at once. On-hold projects are listed but locked (progress
    can only be posted on active projects).
- **Site dashboard** – **Daily updates**: for each active site with attendance on, today's *attendance* and
  *progress* (at least one update) and a 7-day strip (both / one / neither / still time / holiday), with *Log
  attendance* / *Post progress* links. **Site cards**, most behind first: overall % vs planned % today, each stage's
  % vs plan, planned vs expected finish, % per day achieved (7 days) vs needed, people on site today vs 7-day average
  (flagged when a behind site has fewer people than usual), progress per man-day, late or blocked tasks, open delay
  reasons, open snags and a handover blocked by the quality gate. Side panels: crew today, site tasks due in 14 days, site delay reasons (90 days), stages late without a
  delay reason. *My sites only* is on by default for people on a site's team (off for Admin).

#### Design (`/design`)

For the people who make shop drawings, structural drawings, anchor bolt plans and the like. Anyone whose role has the
**Design** page sees every **active and on-hold** project (completed and cancelled ones are left out). No money is
shown. Rows are built in `lib/dashboards/design.ts` (pure, unit-tested); the screen is
`components/design/DesignScreen.tsx`.

- **Tiles:** open projects (and how many are on hold), projects missing required documents, files uploaded in the
  last 7 days.
- **Project cards**, most missing first, then the longest without an upload: code, name, client, PM, *On hold* badge,
  Design stage progress, the **missing required document types** as red chips (click one to upload that type), the
  last upload ("Shop drawings R2 · 2 days ago · Sneha"), *Documents (n)* and *Upload*. Search by code, project or
  client; filter *Active / On hold*; *Missing only*.
- **Project panel** (beside the list on desktop, full screen on a phone): the project's documents grouped by type,
  older versions folded away, *Upload* and *+ Add* per type. *Open project* shows only for people who can open it.
- **Upload:** choose the document type (all active types from Settings → Lists except *Quotation*), drop or choose
  several files, check the revision (R0 for a new drawing or a type with no documents yet, otherwise the next one), and optionally
  pick the version it replaces (one file at a time). The files land in the project's E. Documents, exactly as if
  uploaded there.

### 5. Attendance

One record per person per day (status + location), shown in three places that always agree: the project's
**Attendance** tab, the employee's **Attendance** tab and the **Attendance** page.

- **Statuses:** Present (1 day), Half day (0.5), Absent, Holiday; no record = *Not logged*. **Locations:** Site (a
  project), Factory, Office – per day. Location is required for Present / Half day.
- **Rules:** no future dates; site managers and supervisors can change today and the last 7 days (older: Admins);
  nobody before joining or after leaving; every change keeps history; a person already marked elsewhere that day gives
  a conflict (*Keep existing* / *Replace*).
- **Project → Attendance:** one row per day (employees, casual workers, man-days, logged by, *edited*), Not-logged
  days in red with **Log now** (today only after its reminder time). **Log attendance** popup (phone-first): search
  employees and casual workers, add a new casual worker, Present / Half / Absent / Holiday buttons, notes, *Copy
  previous day*, *Mark all present*, **required group photo** (location checked – warning beyond 1 km from the site
  pin), *Mark site holiday*, confirmation summary. Each save adds a timeline entry. Admins switch site attendance on /
  off and set the project's reminder time.
- **Photo date check:** the date the group photo was taken is read from the photo itself (EXIF, on the phone, before
  it is compressed) and compared with the **day being logged** (not today – site managers may log up to 7 days back).
  Each new photo shows "Taken 29 Nov, 9:14 am" or "No date in photo". A photo from another day gives an amber warning
  ("taken on Wed 25 Nov, but you are logging Sat 28 Nov") and a photo without a date (forwarded on WhatsApp, edited,
  screenshots) a softer note. **Saving is never blocked**: the day is flagged – *Photo from 25 Nov* / *Photo date not
  verified* – on the project's Attendance rows and day details, on the Site dashboard's daily updates and in the
  timeline entry. Days saved before this check have no flag.
- **Employee → Attendance:** the month day by day with a summary (Present, Half, Absent, Holiday, Not logged,
  Days worked).
- **Attendance page** (☰): **Employees** daily sheet (summary chips, filters, inline and bulk marking, *Mark day as
  holiday*, remarks, *Sites not logged* strip), **Casual workers** (that day + register with edit / merge) and the
  **Monthly register** (muster roll, CSV).
- **Reminders:** at the reminder time (default 18:00) to site managers; at 10:00 next morning again, also to Admins.
  Browser pop-ups can be turned on from the bell.

### 6. Expenses

All amounts are exact to the paisa (stored in paise, never floating point).

- **Project → Expenses** (Admins and the project's site managers): newest first; search (description, paid to, bill
  no., requested by); filters (work stage, status, requested by, project stage, dates, *Show deleted* for admins);
  totals (Accepted, Paid, Pending, Rejected, Spend). Tap a row for all fields, the bill, the history and the actions.
- **Expense fields:** date (up to 7 days ahead), **work stage** (Design, Factory work, Transportation, Site work,
  Labour – the budget line it counts against), description, amount incl. GST, GST part, **paid to** (search the
  [Vendors](#14-vendors) list or *+ Add new vendor*, or type a one-off payee such as "Casual workers (cash)"), quantity + unit,
  project stage, bill photo / PDF (optional), bill number, **pay to UPI ID** (optional, see below); payment mode, date
  and reference (optional) when paid. Codes `EXP-<year>-<nnnn>`.
- **Flow:** site managers **request** (Requested; admins notified; they can't edit or withdraw). Admins add directly
  as Requested / Accepted / Paid, **accept**, **mark paid**, **reject** (reason), **edit** (reason when the amount or
  work stage of an accepted / paid expense changes) and **delete** (soft, reason; visible with *Show deleted*).
  Only **Accepted + Paid** count as spend. Every step is a timeline entry (Admins + site managers); the requester is
  notified when it is accepted, paid or rejected.
- **Pay now (UPI):** the money goes to the **requester** (the site manager), who then pays the vendor. On an Accepted
  expense, admins and roles with *Expenses* get **Pay now** next to *Mark paid*:
  - **UPI ID used:** the one typed on the expense (the request form's *Pay me at (UPI ID)* or the admin's edit), else
    the requester's **UPI ID from Employees** at the time of paying (so saving it on the profile later also covers
    older requests). Only when neither exists does Pay now ask for one; it is then saved on that expense.
  - **Phone:** a button opens GPay / PhonePe / Paytm (standard `upi://pay` link) with payee, amount and note
    (`EXP-… description`) filled in. **Computer:** the same link as a **QR code** to scan with the phone; phones can
    also show the QR. *Copy* buttons for the UPI ID and amount as a fallback.
  - Back in the app, **I've paid – mark as paid** opens *Mark paid* with mode UPI; paste the UTR (optional). The UPI
    ID paid to is kept on the expense even if the profile changes later.
  - UPI apps sometimes decline a pre-filled payment to a personal (non-merchant) UPI ID; scanning the QR usually
    works, otherwise pay by hand with the copied UPI ID and amount.
- **Budget vs actual** (admins): per work stage – budget, spent, remaining, % used, red when over. 📊 alerts at 80 %
  and 100 % of a stage's budget.
- **Duplicate warning** (doesn't block): same bill number, or same paid to (or the same vendor, whatever the
  spelling) + amount within a day.
- **Casual labour:** *Fill from attendance* lists the day's casual workers at the site with their daily rate
  (present = full, half day = half), editable; one request per site day. A strip lists site days with casual workers
  but no labour expense yet; each opens a pre-filled request.
- **Expenses page** (☰, Admin and Accountant): every project; tabs *To approve* (admins), *To pay*, *All*; filters;
  select + bulk *Accept* / *Mark paid*; CSV export. The Accountant can only mark Accepted expenses as Paid.

### 7. Payroll

Only employees with a **monthly** salary are in payroll; daily-wage employees and casual workers are not.

- **Salary rule:** daily rate = monthly salary ÷ **30** (every month). Loss-of-pay (LOP) days = Absent + ½ × Half days
  + days outside employment (before joining / after leaving). Gross = daily rate × max(0, 30 − LOP days), **rounded
  once** to the nearest rupee. Holidays are paid. A salary change in the month is weighted by calendar days. No
  Present / Half / Holiday day at all → ₹0. A month with no LOP pays the full salary whatever its length.
- **Advances** are recovered when the month is closed: at most the lower of the advance outstanding and **50 % of
  gross** (Code on Wages, rounded down); the rest carries forward. The Admin can recover less.
- **Employee → Payroll tab** (Admin, Accountant):
  - **Month card** – live estimate while open, frozen once closed: monthly salary, daily rate, days (P / ½ / A / H /
    Not logged / still to come), deductions, gross, advances, recovery, adjustments, net payable, paid, balance,
    advance outstanding. **Tap any line** for its working (day grid, formulas). Warnings for Not-logged days.
  - Checks shown under the card (days add up; net = gross − recovery ± …; balance = net − paid).
  - **Give advance**, **Pay salary** (balance or a part payment), **Other payment** (bonus, reimbursement – not part of
    net), **Close month** (from the 1st of next month; blocked while a day is Not logged, the previous month is open or
    a check fails; recovery pre-filled with the maximum; one-off additions / deductions with a reason),
    **Reopen** (admin; latest closed month with nothing paid), **⬇ Salary slip** (PDF on the letterhead).
  - Attendance edited after closing doesn't change the closed month; the difference is shown and added to the next
    month closed as an adjustment.
  - **Year view** (one row per month) and the **payments list** (date, type, for month, amount, mode + reference, paid
    by, remarks; admins edit / delete with a reason, history kept).
- **Payroll page** (☰): month selector; summary (total monthly salary, gross, advances, recovery, net, paid,
  balance); chips (*Not logged days*, *advance outstanding*) that filter; list with totals row equal to the summary;
  search and filters; per row *Advance*, *Pay*, *View*; **Export CSV**; **Settle all…**; settlements with **Reverse…**
  (admin, reason); **Payroll activity log**.
- **Settle all:** choose a finished month → review (closes ready employees, lists who is left out and why; recovery
  can be lowered) → payment date, mode, batch reference (per-employee references optional) → **type the exact total**
  to confirm → one salary payment per employee for exactly the balance, in one batch. Running it again, or paying
  someone afterwards, finds nothing left – a payment can never exceed the balance.
- **Reminder:** from the 3rd of each month, Admins and the Accountant get 💰 while last month isn't fully paid
  (wages are due by the 7th).

### 8. Employees

Admin only (the Accountant sees just the Payroll tab).

- **List** (`/employees`): search, filters (department, designation, employment type, status, has login), sorting,
  **Export CSV** (never includes salary); ⋮ View, Edit, Manage login, Deactivate / Reactivate.
- **Add / Edit:** tabs Basic · Job · Salary · Emergency contact · Documents (red dot on tabs with errors). Codes
  `EMP-0001…`, never reused. Checks: unique valid mobile, age 18+, joining after birth, salary > 0, UPI ID format
  (`name@bank`, optional). Salary is monthly or daily with an effective date (history kept). The **UPI ID** (Basic
  tab) is where expense *Pay now* sends money for that person's requests.
- **Detail tabs:** Details (salary current / upcoming / history, login, documents, change history), **Attendance**,
  **Payroll**.
- **Logins:** create (Staff, Accountant or Admin; a temporary password is shown once with *Copy* / *Copy WhatsApp
  message*), reset password, change role, disable / enable. The last active admin can't be demoted, disabled or
  deactivated; admins can't disable themselves.
- **Deactivate** (leaving date + reason; login disabled; hand open enquiries to someone), **Reactivate**, **Delete
  permanently** (only with no linked records – enquiries, quotations, attendance, expenses, payroll…; type the full
  name to confirm).

### 9. Settings

Admin only (`/settings`). Changes apply to new data; list entries are archived rather than deleted.

- **Project task templates** – the default tasks of each stage.
- **Checklists** (`/settings?tab=checklists`) – the site checklists and their questions. Checklists already started do not change.
- **Lists** – project document types (order = order of groups; tick *Required*; *Quotation* and *Client documents*
  are built in and can be renamed, not archived), delay reasons, project roles, external party types, note tags,
  units, trades (casual workers).
- **Attendance** – default reminder time; factory and office supervisors.
- **Targets** (`/settings?tab=targets`) – monthly targets for orders booked (₹ before GST), collections (₹) and steel
  finished (MT), shown on the Overview; quarter / year targets are the monthly figure × months. Empty = no target.
- **Payroll** – first payroll month (empty = month of the first attendance record).

### 10. Notifications 🔔

The bell shows stored notifications (unread dot, *Mark all read*) plus enquiry follow-ups. Clicking one opens the
related page.

| Icon | Notification | Who gets it |
|---|---|---|
| 🏗️ | Project created from a Finalised enquiry | Admins |
| 💬 | @mention in a project note | The person mentioned |
| ☑️ | Task assigned | The assignee |
| 💰 | Payment milestone overdue | Admins |
| ⚠️ | Finalised enquiry reopened | Admins |
| 🗓️ | Site attendance not logged (reminder time / 10:00 next day) | Site managers (+ Admins next day) |
| ☑️ | No progress posted on a site day (same timing; site and company holidays skipped) | Site managers (+ Admins next day) |
| 💸 | Expense requested | Admins |
| 🧾 | Expense accepted / paid / rejected | The requester |
| 📊 | Work stage spend reached 80 % / 100 % of budget | Admins |
| 💰 | Last month's salaries not fully paid (from the 3rd) | Admins, Accountant |
| 📤 | Documents uploaded to a project (one per batch: type, revision, number of files, who) | Project manager and site engineers on the team, except the uploader |
| 📐 | Drawing approved, or its approval withdrawn | Project manager, site engineers on the team and the uploader, except who did it |
| ⚠️ | Snag given to you | The team member it is given to |
| ⚠️ | Snag closed or opened again | Who raised it and the team member it is given to, except who did it |
| ⚠️ | Snag overdue (once per due date) | The team member it is given to; for an external party or nobody, who raised it and the project manager |
| 📦 | A challan arrived at site short or damaged | Admins and the project manager, except who confirmed it |
| 📦 | Low stock: an entry took a material below its minimum (once per drop) | Admins and roles with Inventory |
| 🔧 | Tools past their return date, or still at a completed / cancelled project's site | Admins, roles with Inventory, and the project manager |
| – | Enquiry needs follow-up (separate *Enquiry follow-ups* list in the bell) | Assignee (or creator) |

### 11. Files

Uploads (enquiry attachments, employee documents, project documents, progress / note / attendance photos, expense
bills) are kept in the private Supabase Storage bucket `files` (browser-only mode: **IndexedDB**); records keep only a
file id.

**Compression on the device** (`lib/files/compress.ts`) – nothing is sent before it, nothing runs on a server:
- **Photos** (JPG, PNG, WebP) are resized and saved as JPEG: *photo* profile (attendance, progress, note and factory
  photos) 1600 px on the longest side, quality 0.8 – a 4 MB phone photo becomes a few hundred KB; *document* profile
  (project documents, expense / inventory bills, employee documents, enquiry and note attachments) 3000 px, quality
  0.85, so drawing text stays readable. If compression saves less than 20% the original is kept.
- **iPhone photos (HEIC / HEIF)** are converted to JPEG so they open in every browser: Safari's own decoder, else a
  decoder (`heic-to`, LGPL, about 1 MB) that is downloaded only when a HEIC file is picked. If that fails the original is
  stored with a note that it may only open on an iPhone / Mac.
- **PDFs** (over 300 KB):
  - *Scanned PDFs* (every page an image with no text and hardly any lines) are redrawn with pdf.js at about 170 dpi as
    one JPEG per page – typically 70–90% smaller – with "Compressing page 3 of 12…" (up to 60 pages).
  - *All other PDFs* – reports and bills with photos, phone-scanner PDFs with a text layer – keep their text, lines
    and layout exactly; only the large photos inside (JPEG, or 8-bit grey / RGB pictures) are resized to 2000 px and
    stored again as JPEG 0.75 ("Compressing image 2 of 5…", `@cantoo/pdf-lib`, MIT, loaded only for PDFs). A report
    with two photos went from 4.6 MB to 0.55 MB. CMYK images, masks, JPEG 2000 and black-and-white fax-style scans
    are left as they are.
  - PDFs without big photos (AutoCAD exports, typed bills, quotations) come out unchanged, and so do encrypted or broken
    PDFs.
- **Other files** (DWG, DXF, Excel, Word, CSV) are stored as they are.
- **Keep original quality** (project documents, enquiry attachments) stores the file exactly as picked. It is on by
  default for drawing types: at 2000 px an A1 scan is only about 60 dpi, too coarse to read dimensions. iPhone photos are
  still converted unless you tick it yourself.
- When a photo was taken is read from the original before compressing (JPEG, WebP, PNG, HEIC) and kept with the photo.
- Each upload shows the saving ("11.6 MB → 3.6 MB"); photos keep their original size, shown in the large view.

Limits are checked **after** compression – 10 MB per file, project documents 50 MB (`MAX_PROJECT_DOC_BYTES`; the
Supabase bucket limit is set by `20261129000000_files_50mb.sql`) – so a large phone photo or scan is accepted once
smaller. Files over 200 MB are refused before any work. Quotation photos live inside the quotation (*annexure*
profile, 1400 px) because they are drawn into the PDF.

### 12. Inventory

`/inventory`, for Admin and roles with the **Inventory** page. Two kinds of item, two tabs:

- **Permanent** – things the company owns that go out and must come back: drilling machines, welding machines,
  chain pulley blocks, safety vests, harnesses. They are **counted per place**: Factory, Office, Under repair, or a
  project's site.
  - Header: *New item*, *Add units* (new units arrive at a place), *Move* (from → to; going to a site takes an
    optional **expected back** date – without one the tools are never flagged overdue), and *Write off* (lost / damaged / scrapped, with a reason).
  - Each item shows its total and a chip per place: "Factory 20 · PRJ-2026-001 10 · due 18 Dec". Chips turn red when
    the return date has passed or the site's project is completed / cancelled.
  - Tiles: tool types, units in all, units at sites, overdue. Filters: place, *Overdue only*, archived.
- **Variable** – material that is bought, then sold or used: PUF panels, cement boards, steel, electrical fittings,
  screws, primer. There is **one store** (the factory).
  - **Purchase**: date, *Into store* or *Straight to a project* (it is then counted as used by that project and does not
    enter the store), **vendor** (required: search the [Vendors](#14-vendors) list or *+ Add new vendor* without
    leaving the purchase), bill number, bill photo / PDF, purpose, several item lines; *New item* adds a material on
    the spot. Timeline rows link the vendor's name to its page.
  - **Adjust stock** with the reason *Returned to vendor* asks which vendor it went back to (shown on the vendor's
    purchase history).
  - **Sell**: buyer (a CRM client or any name), invoice number, reason, item lines; each line shows what the store
    has, and the sale is refused if there isn't enough.
  - **Issue to project** (store → site, used there), **Return to store** (leftovers back from a site) and **Adjust
    stock** (+ / − with a reason such as *Damaged* or *Count correction*) and **New material** are buttons next to
    *Sell* / *Purchase* (Permanent tab: *New item*, *Add units*, *Move*, *Write off*).
  - Each material shows its store quantity, minimum and a red **Low** badge below the minimum, with when it was last
    bought and last issued or sold. Tiles: items in stock, below minimum, purchases and issues / sales this month.
- **Search** (name, code, size / model, category) works on the open tab. Click an item for where its units are (or
  its store quantity), its history, and the matching actions; *Edit* changes its name, size, category, unit and
  minimum, or archives it.
- **Timeline** beside the list: every entry of that tab, newest first (code `INV-YYYY-NNNN`), with where it went, the
  vendor or buyer, bill / invoice number, purpose, who and when, and a link to the project. Filter by type and project.
  Nothing is edited or deleted: **Admin** can *Cancel* an entry with a reason – it stays, struck through, and stops
  counting. A cancel that would leave a balance below zero is refused.
- **Rules:** quantities only (no prices). Balances are never typed in – they are always worked out from the entries.
  No future dates; a backdated entry can't take stock that only arrived later. Issues, returns and moves to a site
  need an active or on-hold project (tools can always come back from a closed site). Entries for a project also
  appear on its timeline.
- **Lists** in Settings → Lists: *Inventory categories*, *Inventory units* (Nos, Sheets, MT, kg, Rmt, sq ft, Box,
  Set, Ltr) and *Inventory reasons* (write-offs and adjustments).
- **Alerts:** 📦 when an entry takes a material below its minimum; 🔧 for tools past their return date or still at a
  closed project's site (see [Notifications](#10-notifications-)).

### 13. Overview (owner dashboard)

`/overview` – the first page for Admin. It answers, on one page: am I getting paid, am I making money, will we
deliver on time, is new work coming in, are people and material in place, and what needs my decision today. Every
block links into the module where you act. Calculations are pure and unit-tested in `lib/overview/`.

- **Period** (top right): *This month* (default), *Last month*, *This quarter*, *This financial year* (April–March),
  *Last financial year*. Flow figures (booked, collected, spent, steel, won / lost, joiners) use the period and show
  ▲ / ▼ against the previous period of the same length; position figures (owed, order book, people today) are as of
  today. *Targets* opens Settings → Targets; *Print report* prints the page as an A4 monthly report (company name and
  period on top, sections on their own pages, buttons hidden).
- **Needs your attention** – only what is non-zero, worst first, each linking to where to act: payment milestones
  overdue (amount, worst project and days), last month's salaries not fully paid (from the 3rd), expense approvals
  waiting (amount, oldest), projects behind (worst one, days past finish or forecast slip), blocked tasks, late stages
  without a delay reason, sites not updated today, enquiry follow-ups due, material below minimum, tools overdue at
  sites, projects missing required documents, high-priority snags, handovers blocked by the quality gate. "All clear" when nothing.
- **Headline numbers** – *Orders booked* (basic value of projects whose PO date falls in the period; target bar),
  *Collected* (client payments dated in the period), *Owed to us* (outstanding on all projects, overdue part in red),
  *Order book* (work still to do: revised basic × (100 − % complete)), *Spent on projects* (accepted + paid expenses),
  *Salaries this month* (net payroll estimate; last month's unpaid balance in red), *Steel finished* (MT through the
  factory, as on the Factory dashboard; target bar), *People at work today* (staff + casual, not logged).
- **Money** (Admin) – *Cash in and out*: 12 months of client payments against paid expenses + salaries / advances,
  with the net line (hover a month). *What clients owe*: unpaid milestone amounts by age (not due, 1–30, 31–60, 61–90,
  90+ days) and the five projects owing most. *Projects: money and margin*: value, received, **done / billed** ("bill
  now" when work is more than 15 points ahead of money received), overdue, spent / budget, **margin so far** (value
  before GST − accepted / paid expenses) against the planned margin; sortable; completed projects of the year on a
  toggle.
- **Projects and delivery** – projects per current stage and on hold; open projects most late first (done vs planned %
  for today, planned → forecast finish, last delay reason); the next 14 days (payments due, dispatches, handovers);
  why we are late (90 days, by days lost).
- **Factory and sites** – steel finished per week vs the rate needed, pending work per process, and the site counts
  (behind, not updated, people on site, late with no reason).
- **Sales pipeline** – open enquiries by stage with the latest quoted value; won / lost in the period, win rate, days
  from enquiry to order, why we lost; where enquiries come from (and what they won); follow-ups due. The full picture
  is on the [Sales dashboard](#15-sales-dashboard).
- **People** – attendance today (present, absent, not logged, holiday, casual; per place), % of staff present over
  30 days, headcount by department, joiners / leavers; payroll this month, last month paid / due, advances to recover.
- **Stores** – material below minimum and tools to bring back.
- **Company overview (no money)** – give a role the *Company overview* page (e.g. a general manager): the same page
  without any ₹ figure, payroll or expenses; orders show as counts. Links to pages the role can't open are shown as
  plain text.

### 14. Vendors

`/vendors` – suppliers, transporters, crane owners, contractors and consultants, each once (`VN-0001`), so purchases
and expenses add up per vendor instead of per spelling.

- **List:** *Add vendor*; search (name, code, contact, phone, GSTIN, city, what they supply); filters – category, city,
  rating (4★ and up…), active / inactive / all. Columns: vendor with categories, primary contact and phone, city,
  supplies, rating, last purchase, and – for people who pay vendors – **spent this financial year** and **unpaid**
  (overdue in red). Row ⋮: Open, Edit, Mark inactive / active, Delete (only while nothing is linked to it).
- **Add / edit** (full page): name, **categories** (Settings → Lists → *Vendor categories*), what they supply, contact
  persons (sales / accounts / owner, one primary), address, city, state, **GSTIN**, **PAN** (checked against the
  GSTIN), **credit days**, **bank details** (account name, bank, account number, IFSC – validated), **rating** 1–5 with
  a reason, notes. A possible duplicate (same GSTIN or phone, or a similar name) is shown while typing; the same GSTIN
  twice is refused.
- **Vendor page:** tiles (purchases, expenses, spent this FY, unpaid bills with the overdue part); contacts, details,
  bank, **documents** (GST certificate, PAN card, cancelled cheque, MSME certificate, rate contract – compressed like
  every upload); **purchase history** (inventory purchases and returns to the vendor), **expenses** paid to them with
  each accepted bill's due date (bill date + credit days; overdue in red), and **projects supplied** with the spend on
  each.
- **Picking a vendor:** Inventory *Purchase* and *Returned to vendor* need one; Expenses *Paid to* can be a vendor or a
  typed one-off payee. *+ Add new vendor* (name, categories, mobile, GSTIN, city) works from inside those dialogs for
  anyone who can record purchases or expenses. Inactive vendors aren't offered. Each purchase / expense keeps the name
  it was entered with.
- **Who sees what:** the Vendors page – Admin and roles given *Vendors* (new setups: Staff and Accountant too; on an
  existing setup add *Vendors* to those roles in Settings → Roles). PAN,
  bank details, spend and unpaid figures – only Admin and roles with *Expenses* (the people who pay); for everyone
  else they are left out of the data, not just hidden.
- **Import from past entries** (Admin): lists the names typed as the vendor of purchases and as *Paid to* of expenses
  that aren't linked yet (casual labour left out), groups similar spellings ("JSW Steel Ltd." / "JSW steel"), proposes
  the existing vendor they match, or a new one (category *Other*; editable name). Untick people and one-off payees;
  *Import* creates the vendors and links those entries.

### 15. Sales dashboard

`/sales` (☰ → Sales → *Sales dashboard*) – how the sales team is doing and which enquiries need chasing today. Built
only from Enquiries, Clients and the Quotation Maker; calculations are pure and unit-tested in `lib/sales/`.

- **Controls:** *Period* (as on the Overview: this / last month, this quarter, this / last financial year), *Salesperson*
  (whole team, one person, or Unassigned), *Targets* (Admin), *Print report*. Period and person are kept in the link
  (`/sales?period=this_fy&owner=u_priya`), so a view can be shared.
- **Who gets the credit:** enquiries received, the open pipeline and the reminders follow the **current** owner;
  quotations sent and orders won or lost go to whoever **owned the enquiry on that day** (from the owner-change log).
- **Values** (Admin only) are **before GST**: the accepted quotation for orders, otherwise the latest revision – the
  same basis as project order values. Other roles see counts only. Projects created by hand (no enquiry) are not
  counted as orders here.
- **Needs chasing** – each group lists the enquiries themselves (first 4, linked): new enquiries **not contacted**
  within 24 hours (only enquiries saved with a received time), quotations **expired or expiring** within 7 days,
  **follow-ups due** (7 days without an update, or the on-hold date has come), **waiting for a quotation** 3+ days,
  **quotation sent, no reply** for 7+ days, **decision date passed**, **unassigned**.
- **Headline numbers** (each ▲ / ▼ against the previous period): *Enquiries received*, *Quotations sent* (each send
  of a quotation or revision), *Orders won* (value and count; bar against Settings → Targets → orders per month ×
  months), *Lost*, *Win rate* (won ÷ (won + lost), decided in the period), *Open pipeline* (today), *Avg first
  response* (hours from received to first contact), *New clients*. Each opens the matching Enquiries list.
- **From enquiry to order** – what happened to the period's enquiries: received → quotation sent → won / lost / still
  open, with the % of each; average days from enquiry to the first quotation and to the order.
- **Open pipeline** – today's open enquiries by stage (New enquiry, Quotation ready, Quotation sent, Revision asked,
  On hold) with the quoted value and how many are **stuck** (no status change for 30+ days); each stage opens the list.
- **Last 12 months** – enquiries received and orders won per month.
- **Team** – per salesperson: open now, received, quotations sent, won (and value), lost, win rate, follow-ups due,
  average first response, average days to the first quotation. Click a name to filter the page to that person.
- **Where enquiries come from** (lead source: received, won, win rate, value), **Why we lose** (reasons, and the
  competitors named), **What we sell** (building type and scope: received, won, value; area won in ft²),
  **Clients** (new clients and who added them, orders from new vs repeat clients, top 5 clients by orders won), and
  the **last 10 wins and losses**.
- **Access:** Admin by default. Give other roles the *Sales dashboard* page in Settings → Roles (they see no ₹).

---

## Sanity test flows

Use these to check the whole app after a change. **Before starting:** sign in as Admin, open Quotation Maker →
**Reset demo data**, and use a desktop browser window (the phone checks are at the end). Each case lists who to sign
in as, the steps and the expected result (✅). To switch user: avatar → **Log out**.

### A. Sign-in, navigation & access

| # | As | Steps | ✅ Expected |
|---|---|---|---|
| A1 | – | Open `/projects` while signed out | Redirected to `/login`; after signing in as Admin you land back on `/projects` |
| A2 | – | Sign in with a wrong password 5 times for `priya@poojary.net` | Error each time; then "locked until hh:mm" (15 min). (Use another user afterwards) |
| A3 | – | Sign in as `kavita@poojary.net` / Staff@123 | "This login is disabled…" message |
| A4 | – | Sign in as `sneha@poojary.net` / Staff@123 | Forced to *Change password*; after a valid new password → Quotations |
| A5 | Admin | Open ☰ | Overview and My tasks on top, then sections Sales, Projects, People, Purchase & accounts, Admin; the section of the current page is open; clicking a heading opens / closes it and it stays so after a reload |
| A6 | Staff (`priya@`) | Open ☰; then open `/employees`, `/settings`, `/payroll` | Menu without Attendance / Payroll / Expenses / Employees / Settings; each URL shows *No access* |
| A7 | Staff (`staff@`) | Open ☰ | Includes **Attendance** (she is the office supervisor) |
| A8 | Accountant | Sign in as `accounts@poojary.net` | Lands on **Payroll**; ☰ shows only Payroll and Expenses; `/quotations` and `/projects` show *No access* |
| A9 | Any | Avatar → **My account** → change password; log out and sign in with the new one | Works; the old password fails |
| A10 | Admin + Staff | In tab 1 as Admin disable Priya's login (Employees → Priya → Login); in tab 2 Priya is signed in | Priya is signed out within ~30 s / on next click |

### B. Quotation Maker

| # | As | Steps | ✅ Expected |
|---|---|---|---|
| B1 | Admin | Open Quotation Maker | List with 10 quotations; search "Agartala" finds it; filters Draft / Final and BOQ / Area work; sorting changes the order |
| B2 | Admin | **+ New quotation** → blank BOQ | Wizard opens at step 1 with the next offer number |
| B3 | Admin | Fill client (try *Pick from Client List* → Thermax), subject, site; go through every step with **Next →** | Header shows *Saving… / Saved*; the preview updates and jumps to the section of each step |
| B4 | Admin | Pricing: add 2 BOQ items with quantities and rates | Amounts, GST, grand total and amount in words calculate; preview matches |
| B5 | Admin | Cover Letter: edit the letter body | One editor; text shows in the preview |
| B6 | Admin | Review & Download → **Download PDF** | PDF downloads; every page has the letterhead header, footer at the very bottom, watermark |
| B7 | Admin | Set status to **Final**, then edit a field | Suggests creating a new revision |
| B8 | Admin | List → ⋮ on a quotation → **Duplicate**, **New revision**, **Download PDF**, **Delete** (confirm) | Copy with new offer no.; revision +1; PDF downloads; deleted row disappears |
| B9 | Admin | Reload the browser on an open quotation | Data is still there (autosaved) |

### C. CRM – Clients & Enquiries

| # | As | Steps | ✅ Expected |
|---|---|---|---|
| C1 | Staff | Clients → **+ New client** with a phone already used by Thermax | Duplicate warning before saving |
| C2 | Staff | Create a client with 2 contacts (one primary), lead source *Referral* without "Referred by" | Validation asks for "Referred by"; after filling it saves; client page shows contacts |
| C3 | Staff | Try to delete a client that has enquiries | Not allowed – suggests marking inactive |
| C4 | Staff | Enquiries → **+ New enquiry** for the new client, assign to Rahul, attach a PDF | Gets `ENQ-<year>-nnnn`, status *Enquiry*; attachment opens from the enquiry page |
| C5 | Staff | On the enquiry → **Create quotation**, fill and set it **Final** | Enquiry moves to *Quotation Created* automatically; quotation shows R0 / revision 00 |
| C6 | Staff | Change the enquiry status to *Quotation Sent*, then *Revision Requested* → **Revision from latest** → Final | Status becomes *Revision Created*; new quotation is R1 / revision 01 |
| C7 | Staff | Set *On hold* with a follow-up date of today | Enquiry appears under *Needs follow-up* and in the 🔔 |
| C8 | Staff | Set *Declined* without a reason, then with a reason; reopen it | Reason required; reopen asks for a comment; timeline lists every change |
| C9 | Admin | Open *Warehouse at Chakan* (Kalyani, Revision Sent) → status **Finalised**: choose the accepted quotation, PO number and date | Saved; a project **PRJ-2026-005** is created; Admin 🔔 "project created"; the enquiry links to it |
| C10 | Admin | Reopen that Finalised enquiry (comment) | The project shows "Linked enquiry is no longer Finalised" with **Keep project** / **Cancel project** |
| C11 | Staff | Quotation Maker list → filter *Unlinked* → ⋮ **Link to enquiry…** | Quotation linked; appears on the enquiry |

### D. Projects – details, money, timeline

| # | As | Steps | ✅ Expected |
|---|---|---|---|
| D1 | Admin | Projects | Active and On-hold projects; filters (status, stage, PM, 🚩 behind) work; value / received columns |
| D2 | Admin | Open the project from C9 | Pre-filled client, site, value with GST, milestones from the quotation terms, PM = assignee, 6 stages with tasks |
| D3 | Admin | Details → A. *Use my current location* (allow), *Fill MT totals*, change planned completion | Pin saved; MT filled; changing the planned date asks for a reason; baseline kept |
| D4 | Admin | C. add a team member (role *Site engineer / Erection supervisor*) and an external party | Shown in the lists; the member now sees the project |
| D5 | Admin | D. Money: **Edit value**, **+ Add variation**, **Edit milestones**, **+ Record payment** | Revised value, received %, outstanding and overdue milestones update; header tiles update |
| D6 | Admin | D. Money → **Edit budget**: enter all 5 lines incl. **Labour** | Budget table shows Design, Factory work, Transportation, Site work, Labour with % of budget; planned margin updates |
| D7 | Admin | Open Nagpur (PRJ-2026-001) → Money | *Actual* per work stage with % used; actual margin; casual labour line; *Employee labour on site* (expand) |
| D8 | Admin | E. Documents: upload a PO PDF | Listed under *PO / LOI · 1 file*; opens / downloads; PO ticked in the Required checklist |
| D9 | Admin | Nagpur → E. Documents | *Quotation · 1 file* with the linked offer; *Open* and *PDF* work |
| D10 | Priya (PM) | Anchor bolt plan → *+ Add* a file with R1, then the same file name again with R2 | *Replaces* is suggested; R2 current, R1 under "1 older version"; no *Remove* for Priya |
| D11 | Admin | Settings → Lists → Document types: rename one, add "Site photos" with *Required*, move it up | The project's groups and checklist follow; dashboards show "Missing documents: Site photos" |
| D9 | Admin | F. Timeline: add a note with a tag, a photo and @Rahul | Note appears; Rahul gets 🔔 *mention* |
| D10 | Admin | Timeline filters (type *Expenses*, person, dates); click an expense entry | Filtered list; clicking opens the Expenses tab with that expense expanded |
| D11 | Staff (`priya@`) | Open Nagpur (she is PM) | No Money section, no value / budget tiles, no payment entries in the timeline |
| D12 | Staff (`priya@`) | Open Talegaon by URL | "You are not on this project's team." |
| D13 | Admin | **Change status** → On hold without a reason | Reason required; with a reason the banner shows it |

### E. Projects – progress & tasks

| # | As | Steps | ✅ Expected |
|---|---|---|---|
| E1 | Admin | Nagpur → Progress | 6 stage cards with weights, %, behind flags; S-curve chart; *Site labour (last 7 days)* card |
| E2 | Admin | Stage weights → change so they don't total 100 | Error; total must be 100 |
| E3 | Admin | Mark *Quality check* **Not applicable** | Other weights rescale; overall % changes |
| E4 | Admin | **+ Add task** (Quantity, unit MT, total 10, assigned to Rahul) | Task listed; Rahul gets 🔔 *task assigned* |
| E5 | Staff (`rahul@`) | My tasks → **+ Update** on that task: 4 MT, yesterday, a photo | Progress 40 %; future dates refused; more than the total refused |
| E6 | Staff (`rahul@`) | Post a negative correction | Refused (admin-only); as Admin it needs a note |
| E7 | Admin | Set a task's planned end in the past and post an update | Delay reason required |
| E8 | Admin | Planned stage dates → **Suggest dates** | Dates spread over the project schedule |
| E9 | Admin | Talegaon (Handover not done) vs a project at 100 % | *Mark completed* banner only when Handover is 100 % |

#### Quality

| # | As | Steps | ✅ Expected |
|---|---|---|---|
| EQ1 | Priya | Nagpur → Quality → **Raise snag**: High, Rahul, due yesterday, a photo | Listed as overdue; Rahul's 🔔 and My tasks show it |
| EQ2 | Priya | Drawings → open a PDF → *Add photo, note or snag* → *Snag* → tap the sheet → save | The pin carries the snag number and opens the snag |
| EQ3 | Staff (`rahul@`) | Open the snag → *Close snag* with a photo | Before and After photos side by side; Priya gets 🔔; *Open again* asks for a reason |
| EQ4 | Staff (`rahul@`) | Checklists → start *Gutters and downpipes*, answer one *Not OK* → *Raise a snag*; *Download PDF* | Answers stay after a reload; the snag is filled in from the question; PDF on the letterhead |
| EQ5 | Admin | Raise a High snag → Quality → Handover → switch the gate on | Progress tab shows *Blocked by the quality gate*; an update on a Handover task is refused; Overview and Site dashboard show it |
| EQ6 | Admin | *Allow handover anyway* with a reason, then raise another High snag | Allowed at first; blocked again by the new snag only |

#### Reports and client links

| # | As | Steps | ✅ Expected |
|---|---|---|---|
| ER1 | Site engineer | A project → Reports → **Make report** → *Make PDF* | Listed as Report 1; the PDF shows stages, work of the period, marked sheets and photos; no ₹, notes or names; no *Client links* card |
| ER2 | Admin | Client links → **New client link**, password, *Make link* → copy it → open it signed out | Asks for the password; then progress, approved drawings and photos, no menu |
| ER3 | – | Type a wrong password 5 times | *Try again in 15 minutes*; the right one is refused too until then |
| ER4 | Admin | Upload a new revision without approving it, reload the client page | The client still gets the approved revision |
| ER5 | Admin | *Stop* the link, reload the client page | *This link does not work*, the same as for a made-up address |
| ER6 | Admin | Report → *Client link*, open it; then delete the report | Only this PDF opens; after the deletion the link does not work |

In browser-only mode a link opens only in the browser that made it.

#### Site work

Needs a member list in Excel or CSV with piece mark, length, quantity and weight.

| # | As | Steps | ✅ Expected |
|---|---|---|---|
| ES1 | Admin | A project → Site work → **Import list**, choose the file | Columns filled in; the total weight equals the list's; rows that can't be used are named with the reason |
| ES2 | Admin | Delivery challans → New → the project → **Add piece marks**, 4 columns → Save | *No stock items* in the list; Inventory unchanged; Deliveries shows it *On the way*; the PDF lists the marks |
| ES3 | Site engineer | Deliveries → **Confirm receipt**: 1 short, 1 damaged, a photo | *Short or damaged*; the project manager gets 🔔; the photo is in Photos |
| ES4 | Admin | New challan → Add piece marks | The mark is offered as *Replacement*, 2 left |
| ES5 | Site engineer | Erection → **Add erected pieces** → more than arrived | Refused, with the number at site |
| ES6 | Admin | Site work → **Preview and switch on** | Old and new % per task, stage and project; after *Switch on* these tasks show *Automatic* in Progress and have no *Update* button |
| ES7 | Site engineer | Sheeting → 50% → tap two bays → **Save sheeting** | The map fills; Roof sheeting changes in Progress |

### F. Attendance

| # | As | Steps | ✅ Expected |
|---|---|---|---|
| F1 | Staff (`rahul@`) | 🔔 | "PRJ-2026-001: attendance for <yesterday> still not logged" (after 10:00) – click opens the log popup for yesterday |
| F2 | Admin | Nagpur → Attendance | One row per day; yesterday and 10 days ago **Not logged** in red; Sundays *Holiday*; click a logged day → people + photo |
| F3 | Staff (`rahul@`) | **Log now** on yesterday → *Copy previous day* | People from the last logged day are added |
| F4 | Staff (`rahul@`) | Search "Ganesh" and add him; search a casual worker "Zz Test" → *+ Add new casual worker* (trade required) | Both added to the list |
| F5 | Staff (`rahul@`) | Try **Save…** without a photo | Disabled until a group photo is added |
| F6 | Staff (`rahul@`) | Add a photo → **Save…** → **Confirm and save** | Conflict panel: Ganesh is at the Factory – choose **Replace**; save succeeds; summary showed counts; timeline entry added |
| F7 | Staff (`rahul@`) | Expand the day → **Edit** → change a person to Absent → save | Row shows *edited*; history kept |
| F8 | Staff (`rahul@`) | Open `?log=` with a date 20 days ago / in the future | Date picker limited to the last 7 days and today |
| F9 | Admin | Sanaswadi → Attendance → *+ Log attendance* → **🏖️ Mark site holiday** | Day shows *Holiday*; no reminder for it |
| F10 | Admin | Employees → Ganesh → Attendance | Month view with daily rows and summary (Present / Half / Absent / Holiday / Not logged / Days worked) |
| F11 | Admin | ☰ Attendance (Employees tab) | Summary chips; *Sites not logged* strip; click *Not logged* chip filters; search filters |
| F12 | Admin | Mark one person Present at Office inline; select all Not-logged → bulk *Factory* → **Mark selected** | Toasts "saved" / "n marked"; chips update |
| F13 | Admin | **Mark day as holiday** | Everyone without a record becomes Holiday |
| F14 | Admin | Casual workers tab → edit a worker's daily rate; **Merge** a duplicate | Saved; merged days moved |
| F15 | Admin | Monthly register → **Export CSV** | `attendance-register-<yyyy-mm>.csv` downloads |
| F16 | Staff (`staff@`, office supervisor) | Attendance page | Can mark only *Office*; days older than 7 are read-only; no Monthly register / not-logged strip |
| F17 | Staff (`priya@`) | `/attendance` | *No access* (not a supervisor) |
| F18 | Staff (`rahul@`) | Nagpur → *Log now* on yesterday → *Take group photo* with a photo taken 3 days ago (gallery) | "Taken …" chip in amber and the warning "taken on …, but you are logging …"; the confirm step repeats it; saving works; the row shows **Photo from …** and the day details explain it |
| F19 | Staff (`rahul@`) | Log today with a photo forwarded on WhatsApp (no date in it) | "No date in photo" and the not-verified note; saves; row and Site dashboard show **Photo date not verified** |
| F20 | Staff (`rahul@`) | Log today with *Take group photo* (camera) | "Taken <today>, <time>" in green; no warning, no flag |

### G. Expenses

| # | As | Steps | ✅ Expected |
|---|---|---|---|
| G1 | Admin | Nagpur → Expenses | List newest first; totals chips; **Budget vs actual** card; deleted entries hidden; *Show deleted* reveals them |
| G2 | Admin | Search "crane"; filter status *Requested*; filter work stage; dates | Each filter narrows the list |
| G3 | Admin | Expand "Paint for touch-up" (Requested) → **Accept** | Status Accepted; Factory work goes to ~80 %; 🔔 📊 "Factory work spend reached 80% of budget"; Rahul gets 🧾 "accepted" |
| G4 | Admin | Expand a Requested expense → **Reject** | Reason required; status Rejected; requester notified |
| G5 | Admin | Expand an Accepted expense → **Edit** → change the amount → Save | "Reason" required; history shows old → new; timeline "edited: amount ₹… → ₹…" |
| G6 | Admin | **+ Add expense**: Work stage *Factory work*, description, amount `18500.50`, GST, paid to, bill number already used (e.g. `UF/2231`) | Duplicate warning (still allowed). Change the bill no., add a bill photo, *Save as* **Paid** with no reference → saved as Paid, amount shows ₹18,500.50 |
| G7 | Admin | Check the work stage choices | Exactly: Design, Factory work, Transportation, Site work, Labour |
| G8 | Admin | Expand the new expense → **Delete** with a reason | Hidden from the list; visible with *Show deleted*; timeline "deleted: …" |
| G9 | Admin | Yellow strip *Casual labour not requested yet* → click a day | Dialog pre-filled from attendance (workers, rates, total; work stage Labour) → Save; the day disappears from the strip |
| G10 | Admin | Accepted expense → **Mark paid** without a reference | Saved as Paid (reference optional) |
| G11 | Admin | Agartala → Expenses | Transportation row red (over budget) |
| G12 | Admin | Nagpur → Details → Money / header | Actual column and *Budget used* % reflect the changes above |
| G13 | Staff (`rahul@`) | Nagpur → Expenses → **+ Request expense** → Send | Status Requested; no budget card; expanded row has no Accept / Edit / Delete / Mark paid; admin-added expenses visible |
| G14 | Staff (`rahul@`) | Try *Fill from attendance* for a day already requested | "Already requested (EXP-…)" – can't save |
| G15 | Staff (`sneha@` – after A4; design member on Talegaon) | Talegaon → Expenses | "Only the project's site managers and admins can see its expenses." |
| G16 | Admin | ☰ Expenses → *To approve* → select 2 → **Accept selected** | Moved to *To pay* |
| G17 | Accountant | ☰ Expenses | Tabs *To pay*, *All* only; select one → **Mark selected paid** (no reference needed) → it leaves *To pay*; expanded row has no Accept / Edit / Delete; **Export CSV** downloads |
| G18 | Admin | Employees → Rahul Jadhav → Edit → Basic → UPI ID `rahul@okaxis` → Save; then `abc` | Saved and shown on Details; change history lists the UPI ID change; `abc` is refused ("Enter a valid UPI ID…") |
| G19 | Staff (`rahul@`) | Nagpur → Expenses → **+ Request expense** | *Pay me at (UPI ID)* already shows `rahul@okaxis`; send the request |
| G20 | Admin | Accept the request from G19 → **Pay now** (desktop width) | QR code; Pay to Rahul Jadhav, his UPI ID, amount and `EXP-… description`; *Copy* buttons work. Scanning it in GPay shows the same payee, amount and note |
| G21 | Admin | Same dialog on a phone (or 375 px wide) | **Pay ₹… in UPI app** button (opens the UPI app chooser on a phone); *Show QR code instead* toggles the QR |
| G22 | Admin | **I've paid – mark as paid** → paste a UTR → Mark paid | Mode is UPI; status Paid; detail shows *Payment UPI, ref. …* and *Pay to UPI*; Rahul gets 🧾 "paid" |
| G23 | Admin | Pay now on an older Accepted request of Rahul's (e.g. a casual labour day) | Goes straight to the QR with his profile UPI ID – no prompt |
| G24 | Admin | Pay now on an Accepted expense added by the admin (no UPI ID on the admin's profile) | Asks for a UPI ID; *Save UPI ID* then shows the QR; history "Pay to UPI: – → …" |

### H. Payroll

| # | As | Steps | ✅ Expected |
|---|---|---|---|
| H1 | Accountant | ☰ Payroll (this month) | Summary tiles; *live estimate*; Ganesh listed as *Not in payroll (daily wage)*; totals row = summary; Balance = Net − Paid |
| H2 | Accountant | Click the chips *with Not logged days* / *with advance outstanding*; search; department / status filters | List filters; a *Filtered* subtotal row appears |
| H3 | Accountant | Row *Advance* for Kavita → 20000 | Shows outstanding ₹22,000 and estimated salary; warns it is more than the salary; after saving, *Advances given this month* rises by ₹20,000 |
| H4 | Accountant | **‹** to last month | Most rows *Paid*, Sunil *Partly paid*, Priya *Open*; *Settlements* card shows `SAL-<month>-1` |
| H5 | Accountant | **Settle all…** (last month) | Ready: Priya (closes now) and Sunil (balance); recovery editable for Priya; left-out list if any |
| H6 | Accountant | Next → batch reference → Next → type a wrong total | **Record payments** stays disabled |
| H7 | Accountant | Type the exact total → **Record payments** | Result lists who was paid; balance tile ₹0; every row *Paid* |
| H8 | Accountant | **Settle all…** again; look for *Pay* buttons | Nothing to pay; no *Pay* buttons |
| H9 | Accountant | Row *View* for Kavita (last month) | Payroll tab with only the Payroll tab in the header; month card frozen: salary ₹36,000, recovery ₹18,000, net ₹18,000; payments list shows the advance and salary |
| H10 | Accountant | Tap *Days*, *Deductions*, *Gross* lines | Each opens its working (day grid / formula) |
| H11 | Accountant | `/employees/e_kavita/details` | *No access* |
| H12 | Admin | Employees → Vaishali → Payroll (this month) | *live estimate*; no *Close month* (month not ended); *Give advance* available |
| H13 | Admin | Employees → Ganesh → Payroll | "Daily-wage worker – not in payroll" |
| H14 | Admin | Kavita → Payroll → last month → **⬇ Salary slip** | PDF on the letterhead with days, rates, gross, recovery, net, payments |
| H15 | Admin | Payroll (last month) → Settlements → **Reverse…** on `SAL-…-1` with a reason | Those employees go back to *Closed* (balance due again); the activity log shows the reversal |
| H16 | Admin | Kavita → last month → payments → **Edit** a salary payment to more than the balance | Refused ("At most ₹… can be paid"); a smaller change needs a reason and is kept in history |
| H17 | Admin | A closed month with no salary paid → **Reopen** (reason) | Month is *Open* again; close it again with a lower recovery and a one-off bonus (reason required) → net reflects both |
| H18 | Admin | Edit attendance of a closed month (Attendance page → previous date → change a Present to Absent), then open that employee's Payroll for that month | Closed figures unchanged; amber note "Attendance changed after closing: −₹…"; the current month shows it under *Adjustments* |
| H19 | Admin | Employees → Rahul → Payroll (this month) | Red warning that past days are Not logged (Nagpur yesterday / 10 days ago); the estimate doesn't deduct them. After F6 logs yesterday, the count drops |
| H20 | Admin / Accountant | 🔔 (from the 3rd of the month) | 💰 "Salaries for <last month> not fully paid" (until everyone is paid) |

### I. Employees

| # | As | Steps | ✅ Expected |
|---|---|---|---|
| I1 | Admin | Employees list: search, filters, sort, **Export CSV** | CSV without salary |
| I2 | Admin | **+ Add employee** with missing fields | Red dots on tabs with errors; messages listed |
| I3 | Admin | Add a valid employee (monthly salary) → **Create login** as Staff | Next code `EMP-0011`; temporary password shown once with *Copy WhatsApp message* |
| I4 | – | Sign in with that temporary password | Forced password change |
| I5 | Admin | Edit the employee's designation; add an upcoming salary | Change history shows old → new; salary history lists the upcoming entry |
| I6 | Admin | Login card → **Reset password**, change role to **Accountant**, disable / enable | Each works; as Accountant the user sees only Payroll / Expenses |
| I7 | Admin | Try to demote / disable yourself (the only admin) | Refused |
| I8 | Admin | **Deactivate** Sneha (leaving date, reason, hand over enquiries to Priya) | Login disabled; her open enquiries reassigned; status Inactive; **Reactivate** brings her back with login still disabled |
| I9 | Admin | **Delete permanently** an employee with records (e.g. Rahul) | Refused – lists linked records (attendance, expenses, payroll…); a brand-new employee can be deleted after typing the full name |

### J. Settings

| # | As | Steps | ✅ Expected |
|---|---|---|---|
| J1 | Admin | Settings → Project task templates → add a task to *Factory work* → save | New projects get it; existing ones don't |
| J2 | Admin | Lists → add a delay reason; archive a note tag | Appears in dropdowns; archived one hidden for new entries but still shown on old ones |
| J3 | Admin | Attendance → change reminder time; add Priya as office supervisor | Priya now sees ☰ Attendance (Office only) |
| J4 | Admin | Payroll → set *Payroll starts from* to this month | Payroll page for last month says "Payroll starts from …"; clear it again afterwards |

### K. Notifications

| # | As | Steps | ✅ Expected |
|---|---|---|---|
| K1 | Admin | Open 🔔 | Unread dots; clicking an item opens its page and marks it read; *Mark all read* clears the count |
| K2 | Any site manager | 🔔 → *Turn on pop-up reminders* → allow | Attendance reminders also pop up as browser notifications |
| K3 | Admin | ☰ → *Factory dashboard* | Godown at Sanaswadi first (Behind, raw-material / plant-capacity delays); *Pin to top* Talegaon with a reason → it moves to 01; *Unpin* → back |
| K4 | Admin | ☰ → *Site dashboard* | Nagpur and Sanaswadi in *Daily updates* with a 7-day strip; post a progress update on Nagpur → *Progress posted* for today |
| K5 | Admin, then Accountant | Settings → Roles → tick *Factory dashboard* for Accountant → sign in as accounts@poojary.net | Menu shows Factory dashboard; no ₹ anywhere; `/sites` shows *No access* |
| K6 | Admin | ☰ → *Design* | Only active and on-hold projects; Nagpur shows *Missing: PO / LOI, Approved drawings, Anchor bolt plan* |
| K7 | Admin | Design → Nagpur chip *Anchor bolt plan* → drop 2 PDFs and 1 DWG → *Upload 3 files* | Revision R0 suggested; "3 documents added"; the chip turns into a tick; the project's E. Documents and Timeline show the 3 files |
| K8 | Admin, then Priya | Settings → Roles → add role "Design" with only *Design* → give it to Sneha → as Sneha upload *Shop drawings* to Nagpur (not on its team) → sign in as Priya | Sneha's menu shows Design only; upload works; Priya's 🔔 has one *Documents uploaded · PRJ-…* notice that opens the documents |
| K9 | Design role | Upload a DWG over 50 MB, or choose *Quotation* | The file is refused with the size message (photos and scanned PDFs are compressed first, so a large scan may fit); *Quotation* is not in the type list |
| K10 | Admin | ☰ → *Inventory* → Permanent | Drilling machine shows Factory, Nagpur (due in a few weeks) and Sanaswadi (**overdue**); Chain pulley block shows the closed Agartala site; 🔔 has the overdue / closed-site notices |
| K11 | Admin | Variable → *Purchase* → *Straight to a project* Nagpur, vendor, MS pipe 1.5 MT + PUF panel 24 Sheets → Save | Store quantities unchanged; timeline shows the purchase; Nagpur → Inventory tab lists both under *Material for this project*; Nagpur's timeline has "Material bought for this project…" |
| K12 | Admin | *Purchase* into store 10 cement boards → *Issue to project* Sanaswadi 5 → *Sell* 2 to Thermax | Store goes 25 → 35 → 30 → 28; the three entries are on the timeline |
| K13 | Admin | *Sell* 100 cement boards | The line shows "… available" in red; saving says *Not enough stock* |
| K14 | Admin | *Sell* enough PUF panels to go below 40 | Red *Low* badge; 🔔 *Low stock: PUF panel* |
| K15 | Admin | Permanent → *Move* 5 safety vests Factory → Nagpur with a return date → Nagpur → Inventory → *Return to factory* | Vests appear at Nagpur with the due date, then back at the factory; both moves on the timeline |
| K16 | Admin | Timeline → *Cancel* the latest sale with a reason | Struck through with the reason; the store quantity goes back up. Cancelling a purchase whose stock was already used is refused |
| K17 | Admin, then Priya | Settings → Roles → add "Store" with only *Inventory* → give it to Sneha → sign in as Priya (PM of Nagpur) | Sneha's menu shows Inventory only. Priya has no Inventory menu, but Nagpur → Inventory tab shows tools and material, read-only |
| K18 | Admin | ☰ → *Factory dashboard* → *All factory tasks* | Tasks sorted by due date (Sanaswadi's late ones first); *Missing total* shows Talegaon's tasks; Nashik rows show *On hold* and no Update button |
| K19 | Admin | Sanaswadi *Built-up welding* → *+ Update* 2 MT with a delay reason | The row shows +2 MT and "updated today"; Sanaswadi → Progress shows the same total; the timeline has "Built-up welding +2 MT …" |
| K20 | Admin | *Daily entry* → Cutting 3, Shot blasting 1.5, reason only for Cutting → Save | "1 update saved, 1 refused"; Shot blasting stays open asking for a reason; choose it and save → both totals go up |
| K21 | Admin | Welding ⋮ → *Mark blocked* with a reason → *Unblock*; Talegaon task → *Set total* 210 | Row turns *Blocked* with the reason, then back; the total is set and *Missing total* drops by one; both on the project timeline |
| K22 | Admin, then Priya | Settings → Roles → add "Factory head" with only *Factory dashboard* → give it to Priya → as Priya update a Sanaswadi factory task (not on its team) | Works; Priya can't open Sanaswadi's project page; trying a non-factory task is refused |
| K23 | Admin | Sign in | Lands on the **Overview**; *Needs your attention* lists the overdue milestones, salary balance, expense approvals, projects behind, low cement boards and overdue tools |
| K24 | Admin | Compare the headline numbers with Projects (money), Expenses and Payroll for the same month | Collected, owed, spent and salaries match; switching the period to *This financial year* changes the flow figures and the ▲ / ▼ comparison |
| K25 | Admin | Settings → Targets: orders ₹80,00,000, steel 100 MT → back to Overview | Target bars on *Orders booked* and *Steel finished*; for the financial year the targets are × 12 |
| K26 | Admin | Overview → *Print report* | A4 preview with the company name and month on top, no buttons or menu, sections on their own pages |
| K27 | Admin, then Priya | Settings → Roles → add "General manager" with only *Company overview* → give it to Priya → sign in as Priya | Lands on the Overview; no ₹ anywhere, no Money or Payroll blocks; attention items she can't open aren't links |
| K28 | Admin | Nagpur → E. Documents → *Upload* → type *Contract* → a 12 MB phone photo and a 15 MB scanned PDF | Status shows "Compressing…" / "Compressing page 1 of 2…", then "12 MB → … " for each; both stored and open normally |
| K29 | Admin | Upload a typed PDF (e.g. a downloaded quotation); then tick *Keep original quality* (already on for drawing types) and upload a photo | Both stored with exactly their original size |
| K29a | Admin | Upload a PDF report with photos (e.g. a site report exported from Word with phone photos) | "Compressing image 1 of n…", then a smaller size; the PDF opens with the same pages, its text can still be selected / searched and the photos look the same at normal zoom |
| K30 | Admin | Employees → Vaishali → Documents → upload a 12 MB photo of an ID | Accepted ("Compressed 12 MB → …"); before, it was refused for being over 10 MB |
| K31 | Admin (Chrome / Android) | Upload an iPhone `.HEIC` photo to progress photos | Converted to JPEG (thumbnail shows); the HEIC decoder is downloaded only at that moment |
| K32 | Admin | ☰ → *Vendors* | 8 demo vendors (JSW Steel, Tata BlueScope, Lloyd, Mahalaxmi, Sai Krupa Cranes, VRL, Shree Structural, Unbrako); JSW shows spend this FY and an overdue unpaid bill (Talegaon steel) |
| K33 | Admin | *Import from past entries* | Names like Jindal Steel, SAIL, Shree Building Materials, Tata BlueScope dealer, Raju Mukadam listed as *New vendor*; untick Raju Mukadam → *Import* → "n vendors added, n past entries linked"; they now appear on the list with their expenses / purchases |
| K34 | Admin | *Add vendor* → name "JSW Steels", GSTIN of JSW Steel Ltd. | "May already be on the list: JSW Steel Ltd. · same GSTIN"; saving refuses the same GSTIN; with another GSTIN, PAN, bank (IFSC HDFC0001234) and 4★ it saves |
| K35 | Admin | Inventory → *Purchase* → Vendor: type "lloyd" → pick; then type "Om Sai Hardware" → *+ Add … as a new vendor* → category, mobile → *Add vendor* → save the purchase | The new vendor is selected straight away; the purchase is saved and its row links "from Om Sai Hardware"; the vendor's page shows it under Purchase history |
| K36 | Admin | Inventory → *Adjust stock* → reason *Returned to vendor*, −2 screws, no vendor → save | "Choose the vendor the material went back to."; with a vendor it saves and shows on the vendor's history as *Returned to vendor* |
| K37 | Admin | Nagpur → Expenses → *+ Add expense* → Paid to: type "Tea stall" → *Use "Tea stall" as a one-off payee*; *Change* → pick Sai Krupa Cranes; save as Accepted | Both work; Sai Krupa's page lists the expense with its due date (7 days credit) and adds it to Unpaid |
| K38 | Admin, then Priya | Settings → Roles → give *Staff* the *Vendors* page → sign in as Priya → Vendors and a vendor page | No ₹ figures, no Spent / Unpaid columns, no PAN or bank details, no Import button; Add vendor works |
| K39 | Admin | ☰ → Sales → *Sales dashboard*; period *This financial year* | *Needs chasing* lists enquiries (follow-ups due, waiting for a quotation, expired quotations…); 8 headline numbers with ▲ / ▼; funnel, pipeline, 12-month chart, team table and the breakdowns are filled |
| K40 | Admin | Salesperson → *Priya Deshmukh* | Link becomes `/sales?…owner=u_priya`; the numbers match Priya's row in the Team table; *Needs chasing* shows only her enquiries |
| K41 | Admin | Click a pipeline stage, then the *Orders won* tile | Enquiries list opens with those statuses (and the person) already filtered |
| K42 | Admin | + New enquiry (Received at filled in, First contacted empty) with the enquiry date 2 days ago → Sales dashboard | It is under *New enquiries not contacted*; on the enquiry → *Record it now* → it leaves that group and *Avg first response* shows hours |
| K43 | Admin | Edit an open enquiry of Priya's → Assigned to *Rahul Jadhav* → save | Timeline shows *Assigned to Rahul Jadhav (was Priya Deshmukh)*; on the Sales dashboard it moves to Rahul's *Open now* |
| K44 | Admin | Quotation Maker list | Final quotations past their validity show *Expired*, those ending within 7 days *Expires in n days*; ones that became a project show neither |
| K45 | Admin, then Priya | Settings → Roles → tick *Sales dashboard* for Staff → sign in as Priya → `/sales` | Opens; counts only, no ₹ figures or top clients |
| K46 | Admin | Sales dashboard → *Print report* | A4 preview with the company name, period and person on top, no buttons or menu |

### L. Phone checks (narrow window ≈ 390 px or a real phone)

| # | As | Steps | ✅ Expected |
|---|---|---|---|
| L1 | Staff (`rahul@`) | Projects list | Cards instead of a table |
| L2 | Staff (`rahul@`) | Nagpur → Attendance → *+ Log attendance* | Popup fits the screen; big status buttons; *Take group photo* opens the camera |
| L3 | Staff (`rahul@`) | Progress → **+ Update** | Form fits; *Add site photos* opens the camera / gallery |
| L4 | Admin | Nagpur → Expenses → **+ Add expense** | Dialog fits; bill photo button opens the camera |

### M. End-to-end business flow (one pass through everything)

1. **Staff** creates a client and an enquiry (C2, C4) → creates the quotation and sets it Final (C5) → marks *Quotation Sent*.
2. **Admin** finalises the enquiry with PO details (C9) → the project is created (D2) → sets the budget incl. Labour (D6)
   and adds Rahul to the team as *Site engineer / Erection supervisor* (D4).
3. **Rahul** logs today's site attendance with casual workers and a photo (F3–F6), posts a progress update (E5) and
   requests a casual-labour expense with *Fill from attendance* (G9) and a crane expense (G13).
4. **Admin** accepts both and sees Labour / Site work actuals in Money (G3, G12); the **Accountant** marks them paid (G17).
5. At month end: **Accountant** closes the month and settles everyone (H5–H7), downloads a salary slip (H14).
6. Check that the timeline of the project lists the enquiry finalisation, attendance, progress and every expense step.

---

## Architecture & data

Every module talks to storage through a **repository interface**; screens use React Query hooks (`hooks.ts`) and
never touch storage directly. The repositories (with all business rules) work on `lib/storage.ts`, which is either
the **Supabase database** or this browser's localStorage – chosen by whether `NEXT_PUBLIC_SUPABASE_URL` /
`NEXT_PUBLIC_SUPABASE_ANON_KEY` are set.

### Supabase mode

| Part | Where | How |
|---|---|---|
| Data | table `app_records` | One row per record: `collection` (the storage key, e.g. `pppl.projects.v1`), `id`, `data` (JSONB), `pos` (list order). Counters, lookups and settings are one row with id `$value`. Key → id field map: `lib/supabase/collections.ts` |
| Sync | `lib/supabase/sync-storage.ts` | After sign-in all rows are loaded into memory; a change writes only the rows that changed; every repository is wrapped (`withCloudSync`) so a save resolves only once the database accepted it – if it refuses, the list is re-read and the error is shown. Other users' changes arrive by Supabase Realtime and the screens refresh |
| Sign-in | Supabase Auth + `app/api/auth/*` | Each login is a Supabase Auth user (internal e-mail `<employee id>@users.poojary-prefab.app`, `app_metadata.employee_id`). `/api/auth/login` finds the login by username / mobile, applies the lockout and the disabled check, then returns the Supabase session. `/api/auth/change-password` changes the user's own password. Role, enabled, must-change and session version stay in the login record |
| Login admin | `app/api/admin/logins` | Create login / reset password set the temporary password in Supabase Auth (admins only, service-role key on the server) |
| Files | Storage bucket `files`, table `file_meta` | `lib/files/supabase-store.ts` |
| Client links | table `share_links`, `app/api/share-links`, `app/api/share/[token]` | Closed to browsers (no RLS policy, no table rights). The server checks that the caller is Admin or the project's manager. The public routes find a link by the SHA-256 of its token, read only that project's records, build the page with `lib/share/view.ts` and hand out 60-second file addresses for the files on that page only |
| Starting data | `npm run db:seed`, `app/api/admin/reset-demo` | `lib/supabase/demo-data.ts` builds the data with the same repositories and seeds |
| Security | `supabase/migrations/…_init.sql` | RLS: enabled logins read everything; logins / employees / lookups / settings writable by admins only; payroll by admins and the Accountant; everything else by any enabled login. A disabled login loses database access at once |

**Known limits (next steps):** the finer permission rules (staff see only their projects, no money for staff, the
7-day attendance window, …) still run only in the app – a signed-in user calling the Supabase API directly could
read all data (including salaries) and change records outside the admin/payroll lists. Codes and counters (EXP, PRJ,
ENQ numbers) are handed out by the browser, so two users creating at the same second could collide. Moving those rules
into Postgres functions / per-table RLS, or into server routes, is the way to close this. Data saved earlier in a
browser's localStorage is not copied to Supabase automatically.

### Browser-only mode (no Supabase settings)

The table below shows each module's switch file and implementations; the `api-repo.ts` files are an alternative REST
implementation kept for reference.

| Module | Switch | Browser implementation | API implementation | Rules (reuse on the server) |
|---|---|---|---|---|
| Sign-in | `lib/auth/index.ts` | `mock-service.ts`, `crypto.ts` | `api-service.ts` | – |
| Quotations | `lib/data/index.ts` | `session-repo.ts`, `seed.ts` | `api-repo.ts` | `lib/calc.ts`, `lib/money.ts`, `lib/validate.ts` |
| CRM | `lib/crm/index.ts` | `session-repo.ts`, `seed.ts` | `api-repo.ts` | `lib/crm/rules.ts` |
| Employees | `lib/employees/index.ts` | `local-repo.ts`, `store.ts`, `seed.ts` | `api-repo.ts` | `lib/employees/rules.ts` |
| Projects | `lib/projects/index.ts` | `local-repo.ts`, `build.ts`, `seed.ts` | `api-repo.ts` | `lib/projects/rules.ts` |
| Attendance | `lib/attendance/index.ts` | `local-repo.ts`, `seed.ts` | `api-repo.ts` | `lib/attendance/rules.ts` |
| Expenses | `lib/expenses/index.ts` | `local-repo.ts`, `seed.ts` | `api-repo.ts` | `lib/expenses/rules.ts` |
| Payroll | `lib/payroll/index.ts` | `local-repo.ts` | `api-repo.ts` | `lib/payroll/calc.ts`, `lib/paise.ts` |
| Quality | `lib/quality/index.ts` | `local-repo.ts` | – | `lib/quality/rules.ts` |
| Members and site work | `lib/members/index.ts` | `local-repo.ts` | – | `lib/members/rules.ts`, `lib/members/import.ts` |
| Reports | `lib/reports/index.ts` | `local-repo.ts` | – | `lib/reports/rules.ts` |
| Client links | `lib/share/index.ts` | `local.ts` | `cloud.ts`, `server.ts` | `lib/share/service.ts`, `lib/share/view.ts` |
| Settings | `lib/settings/index.ts` | `local-repo.ts`, `store.ts` | – | – |
| Notifications | `lib/notifications/index.ts` | `store.ts` | (server creates them) | – |
| Files | `lib/files/index.ts` | `indexeddb-store.ts` | `api-store.ts` | `image.ts`, `exif.ts` |

**Browser storage keys** (localStorage): `pppl.quotations.v2`, `pppl.clients.v1`, `pppl.enquiries.v1`,
`pppl.employees.v1`, `pppl.logins.v1`, `pppl.lookups.v1`, `pppl.projects.v1`, `pppl.project-events.v1`,
`pppl.project-updates.v1`, `pppl.project-delays.v1`, `pppl.project-counters.v1`, `pppl.attendance.v1`,
`pppl.site-days.v1`, `pppl.casual-workers.v1`, `pppl.attendance-holidays.v1`, `pppl.expenses.v1`,
`pppl.expense-counter.v1`, `pppl.payroll-months.v1`, `pppl.payroll-payments.v1`, `pppl.payroll-batches.v1`,
`pppl.payroll-log.v1`, `pppl.inventory-items.v1`, `pppl.inventory-txns.v1`, `pppl.inventory-counters.v1`,
`pppl.settings.v1`, `pppl.notifications.v1`; the sign-in session is in sessionStorage
(`pppl.session.v1`). Files are in IndexedDB. In Supabase mode the same keys are the `collection` values in
`app_records`, and the Supabase session is in sessionStorage (`pppl.supabase-auth`).

**Full server-side rules – what is still to move to the database / server** (partly done with Supabase, see above)

- **Sign-in:** hash passwords, enforce the lockout and session version; add `proxy.ts` for server-side route checks
  with an httpOnly cookie (see the Next.js authentication guide in `node_modules/next/dist/docs`).
- **Permissions:** enforce every rule in [Roles & permissions](#roles--permissions) (today they run in the browser).
- **Quotations / CRM:** search, filter and paging server-side; enquiry numbering and the automatic status change
  inside transactions; the 7-day follow-up as a daily job.
- **Employees:** admin-only access, salaries hidden from others, last-admin rule.
- **Projects:** create the project in the same transaction that finalises the enquiry (one per enquiry); filter by
  team and strip money for Staff; recompute task totals from updates; overdue-milestone alerts as a job.
- **Attendance:** unique key on (person, date); 7-day window and site-manager / supervisor scope; reminders (18:00 /
  10:00) as a scheduled job with push notifications.
- **Expenses:** amounts as integers (paise) or exact decimals; EXP codes; status flow; timeline entries; budget alerts.
- **Payroll:** run `lib/payroll/calc.ts`; write closed months once (frozen with the day snapshot); "never more than the
  balance" inside a transaction; the 3rd-of-month reminder as a job.

Suggested tables: `quotations`, `clients`, `client_contacts`, `enquiries`, `enquiry_events`, `enquiry_attachments`,
`employees`, `employee_salaries`, `employee_documents`, `employee_events`, `logins`, `lookup_values`, `projects`,
`project_team`, `project_contacts`, `project_parties`, `project_variations`, `project_milestones`, `project_payments`,
`project_budget`, `project_documents`, `project_stages`, `project_tasks`, `progress_updates`, `progress_photos`,
`project_events`, `project_delays`, `attendance_records`, `attendance_history`, `site_days`, `site_day_photos`,
`casual_workers`, `attendance_holidays`, `expenses`, `expense_history`, `payroll_months`, `payroll_payments`,
`payroll_payment_history`, `payroll_settlements`, `payroll_log`, `notifications`, `settings_lists`, `task_templates`.

---

## Where to change things

| What | File |
|---|---|
| Company details (name, CIN, address, phones, signatory, image paths) | `config/company.ts` |
| Standard quotation wording (cover letter, BOQ item library, scope blocks, T&C, scope matrix) | `lib/templates.ts` |
| Defaults for new quotations and the example presets | `lib/defaults.ts` |
| Quotation calculations / Indian number format / amount in words | `lib/calc.ts`, `lib/money.ts` |
| PDF letterhead (header, footer band, watermark) and layout | `components/pdf/` |
| Logo, watermark, signature, stamp, standard photos | `public/brand/` |
| ☰ menu entries and who sees them | `lib/navigation.ts` |
| CRM lists (lead sources, decline reasons, building types) and the follow-up days | `lib/crm/config.ts` |
| Project stages, weights, budget work stages, default task templates and lists | `lib/projects/config.ts` |
| Project document file types and size limit (`PROJECT_DOC_EXTENSIONS`, `MAX_PROJECT_DOC_BYTES`) | `lib/projects/config.ts` (+ the bucket limit in `supabase/migrations/`) |
| Design screen (project cards, missing documents, order) | `components/design/DesignScreen.tsx`, `lib/dashboards/design.ts` |
| Inventory rules (balances, checks, overdue, low stock), demo data | `lib/inventory/rules.ts`, `lib/inventory/local-repo.ts`, `lib/inventory/seed.ts` |
| Inventory screens | `components/inventory/` (page, dialogs, project tab) |
| Overview figures, periods (financial year), attention rules, billing-lag threshold | `lib/overview/build.ts`, `lib/overview/periods.ts` |
| Overview screen and its charts | `components/overview/` (page, sections, charts) |
| Monthly targets | Settings → Targets (`settings.targets`) |
| Sales dashboard figures, attention rules and thresholds (stuck 30 days, quote wait 3 days, no reply 7 days, contact 24 h) | `lib/sales/build.ts` (view types in `lib/sales/types.ts`) |
| Sales dashboard screen | `components/dashboards/SalesDashboard.tsx` |
| Data the Sales dashboard reads (enquiries, clients, linked quotations with values before GST) | `salesData()` in `lib/crm/session-repo.ts` |
| Status dates, owner on a given day, response time | `statusReachedOn`, `ownerAt`, `responseHours` in `lib/crm/rules.ts` |
| Quotation validity end date and the Expired badge | `validUntil` in `lib/data/summary.ts`, `ValidityBadge` in `components/crm/ClientDetail.tsx` |
| ☰ menu sections (names, order) | `NAV_GROUPS` and `group` on each item in `lib/navigation.ts` |
| Vendor rules (codes, PAN / IFSC / GSTIN checks, duplicates, due dates, grouping of past names) | `lib/vendors/rules.ts` |
| Who can see / edit vendors, bank details and money; vendor figures and import | `lib/vendors/local-repo.ts` |
| Vendor screens and the vendor picker used by Inventory and Expenses | `components/vendors/` (`bits.tsx` has `VendorPicker`) |
| Vendor categories and document types (defaults) | `DEFAULT_LISTS` in `lib/projects/config.ts` (edit in Settings → Lists) |
| Demo vendors (and which demo purchases / expenses are linked) | `lib/vendors/seed.ts` |
| Factory dashboard task list (order, flags, due-soon days) and its screen | `buildFactoryTaskList` in `lib/dashboards/factory.ts`, `components/dashboards/FactoryTasks.tsx` |
| What the Factory dashboard role may change on a project | `factoryOnly`, `setFactoryTask` in `lib/projects/local-repo.ts` |
| Inventory categories, units and reasons (defaults) | `DEFAULT_LISTS` in `lib/projects/config.ts` (edit in Settings → Lists) |
| Snag, checklist and quality gate rules; default checklists | `lib/quality/rules.ts`, `lib/quality/local-repo.ts`, `lib/quality/templates.ts` (edit in Settings → Checklists) |
| Member import (headings it knows), piece counts, automatic progress | `lib/members/import.ts`, `lib/members/rules.ts` |
| What a client sees behind a link (every field is named there) | `lib/share/view.ts` |
| Client link days, password length, tries and lock time | `lib/share/rules.ts` |
| Progress report contents and layout; sheet and photo sizes in it | `lib/reports/rules.ts`, `components/pdf/ReportDocument.tsx`, `components/reports/pictures.ts` |
| Project / employee tabs | `lib/projects/tabs.ts`, `lib/employees/tabs.ts` |
| Attendance statuses, edit window (7 days), reminder times, photo distance | `lib/attendance/config.ts` |
| Attendance photo date check (rule and labels) | `photoDateCheck`, `photoCheckLabel` in `lib/attendance/rules.ts` |
| Upload compression: photo / document / annexure sizes and quality, 20% rule, PDF minimum size, scanned-PDF dpi / quality / page limit, size and quality of photos inside PDFs, 200 MB cap | `lib/files/config.ts` |
| Which images inside a PDF are re-compressed | `imagePlan` in `lib/files/pdf-image-rules.ts` (the work: `lib/files/pdf-images.ts`) |
| How a page is judged "scanned"; reading the photo date (EXIF) | `lib/files/compress-rules.ts`, `lib/files/exif.ts` |
| Expense statuses, payment modes, future-date limit, budget alert levels | `lib/expenses/config.ts` |
| Payroll divisor (30), payment modes, due day | `lib/payroll/calc.ts`, `lib/payroll/config.ts` |
| Supabase tables, row level security, Storage bucket | `supabase/migrations/` |
| Supabase keys and options | `.env.local` (see `.env.example`), `lib/supabase/config.ts` |
| Which role may change which collection in Supabase | `app_can_write()` in `supabase/migrations/…_init.sql` |

Quotation template text can use `{{placeholders}}` filled from form values (full list in `templateVars()` in
`lib/template.ts`, e.g. `{{gstRate}}`, `{{advancePct}}`, `{{validUntil}}`). A line starting with `- ` becomes a bullet,
`1. ` a numbered point.

---

## Automated checks

```bash
npm test                        # unit tests: calculations, rules and every repository (incl. the 7 payroll worked examples)
npm run lint
npx tsc --noEmit                # type check
npm run render:samples -- out   # renders every quotation preset to out/*.pdf for visual checks
```
