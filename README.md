# Challenge Air × AIESL — Aircraft Maintenance Dashboard

Responsive (desktop + mobile) web dashboard for Challenge Air's two aircraft undergoing maintenance/repair at **AIESL**.

| A/C Reg. | MSN |
|---|---|
| `2TJEU` | `35160` |
| `2TJET` | `35157` |

### Admin login (from the `User` tab)
The `User` tab in the Google Sheet defines users by **SAP No.** and **Role** (`admin` / `viewer`). The `SAP No.` column is auto-detected from its header; if your header differs, set `USER_SAP_COL` in `Code.gs` to the column number.
- **Viewer (default, no login)**: can view all metrics/tables, print the Work Stoppage report, and copy its shareable link. **Create Additional WO** and all admin add/update controls are hidden.
- **Admin only login**: sign in with your **SAP no.** (from the `User` tab). On the **first login**, enter the one-time password `8888` (`ONE_TIME_PASSWORD` in `Code.gs`) and then set your own permanent password (min 6 characters). The password is stored as a salted SHA-256 hash in Apps Script Properties, not in the sheet.
- Admin login unlocks **Create Additional WO**, Material entry, Maintenance entry, **Update WO Status**, **Enter DRC Record**, and row-level **Edit** in Maintenance Records. Every backend write validates the signed-in admin session token and re-checks the `admin` role in the `User` tab.

> To reset an admin's password to OTP `8888`, delete the `CA_PWD_<SAPNO>` script property in **Extensions → Apps Script → Project Settings → Script properties**, then sign in again with `8888`.

- **Frontend:** static HTML/CSS/JS — deployable on **GitHub Pages**
- **Backend:** Google Sheets (`Challenge Air.XLSX`) via **Google Apps Script** Web App (no OAuth library, no server to host)
- **Printable WO:** reproduces the `AIESL WO.docx` layout in an A4 print view
- **Work Stoppage:** auto-generated `Work Stoppage` tab + printable report + shareable link

---

## Features

### 1. Aircraft dropdown & KPIs
Selecting `2TJEU` or `2TJET` updates the whole dashboard and shows:

| Metric | Source in `Challenge Air.XLSX` |
|---|---|
| Number of WO Issued | `WO` tab: A/C in **column B**, WO count in **column D** |
| WO Closed | `Maintenance` tab: **column D** (status) = `Closed` |
| DRC Open | `Maintenance` tab: **column F** (DRC no.) / **column G** (DRC status) = `Open` |
| DRC Closed | `Maintenance` tab: **column G** = `Closed` |
| Required Consumables (On Order) | `Material Information` tab: **column D** (consumable) + **column G** (order status) = `On Order` |
| Parts Required (On Order) | `Material Information` tab: **column H** (part) + **column J** (order status) = `On Order` |

> If `WO` column D contains a numeric count it is summed; if it contains WO numbers/text, rows for the selected A/C are counted. Adjust `WO_COL` in `apps-script/Code.gs` if your columns differ.

### 2. Tabs
| Tab | What it does |
|---|---|
| **Overview** | 6 KPI cards, status breakdown bars, aircraft identity |
| **Material Information** | Displays the `Material Information` register + optional embedded Google Sheet view. Admin can add: Date, A/C, AIESL WO No., Consumable Req., Qty, Consumable Availability Status, Consumable Order Status, Part Req., Part Availability Status, Part Order Status → saves to the Google Sheet |
| **Create Additional WO** | Form with all fields from `AIESL WO.docx` (WP No., WO No., A/C Reg., Customer, Title/Description, Customer WO Ref., ATA, MSN, ESN, Loc/Position, Referral Manual, Rev. & Date, Skill, Prepared by, Approved by, Date, Special Tool/GSE, Material/Part Details, Work Instruction) with live A4 printable preview and **Print WO** button |
| **Maintenance Records** | Displays the `Maintenance` register + embedded sheet view. Admin can add: A/C, WO No., WO Status (`Open` / `Under Progress` / `Closed`), Date, DRC Status. Selecting `Under Progress` reveals a required **Reason** box. DRC numbers auto-generate per aircraft (`2TJEU/001`, `2TJET/001`, …) into **column F**; the signed-in SAP no. is written to **column L** (Signing off). Admin also gets **Update WO Status** (updates `Maintenance` column D for all rows of a WO), **Enter DRC Record** (creates or updates a DRC record and its status), and an **Edit** button on each row |
| **Work Stoppage** | Auto-saved `Work Stoppage` sheet listing every WO/DRC whose consumable or part order status is `On Order`, with **Print report** (A4) and **Copy shareable link** |

---

## Setup (important — do this once)

The dashboard runs in **Demo mode** out of the box (sample data) so you can preview everything immediately. To connect to your real data:

### Step 1 — Deploy the Apps Script backend
1. Open the Google Sheet **`Challenge Air.XLSX`** in Google Drive.
2. Make sure these tabs exist: `WO`, `Maintenance`, `Material Information`. (The script creates `Work Stoppage` automatically.)
3. Go to **Extensions → Apps Script**.
4. Replace the contents of `Code.gs` with [`apps-script/Code.gs`](apps-script/Code.gs).
5. Confirm the `User` tab has a **SAP No.** column (and `Role` = `admin` for admins). If the SAP column header does not contain "SAP", set `USER_SAP_COL` to its column number. Confirm the column-map constants match your sheet (`WO_COL`, `MAINT_COL`, `MATERIAL_COL`). `SPREADSHEET_ID` is prefilled with the `Challenge Air.XLSX` ID (`1447uALdcC3aiI-DKiDJ9PKLBvjbn1Mnv`) so the script works whether bound or standalone. `ONE_TIME_PASSWORD` defaults to `8888`.
6. Click **Deploy → Manage deployments → Edit → New version** (or **Deploy → New deployment → Web app**) and set:
   - **Execute as:** `Me`
   - **Who has access:** **`Anyone`** (must be `Anyone` — other options redirect anonymous visitors to a Google sign-in page, which breaks the dashboard API)
7. Authorize and copy the **Web App URL** (looks like `https://script.google.com/macros/s/AKfycb.../exec`).

### Step 2 — Configure the frontend
Edit [`config.js`](config.js):

```js
API_BASE_URL: "https://script.google.com/macros/s/AKfycb.../exec",
SHEET_URL:    "https://docs.google.com/spreadsheets/d/<SHEET_ID>/edit",
```

Optional: `SHEET_TABS` for direct tab links, `AUTO_REFRESH_MS` for polling, `SHAREABLE_LINK` for a fixed Work Stoppage link, `DEMO_OTP` for demo-mode first login.

### Step 3 — Publish to GitHub
1. Create a new public/private repository on GitHub (e.g. `challenge-air-aiesl-dashboard`).
2. Push this folder's contents (`index.html`, `styles.css`, `app.js`, `config.js`, `apps-script/`, `README.md`) to the repo:
   ```powershell
   git init
   git add .
   git commit -m "Initial dashboard"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<repo>.git
   git push -u origin main
   ```
3. In the repo: **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`**.
4. Share the GitHub Pages URL with the customer.

> **Security note:** Admin authentication is enforced server-side: SAP no. + role from the `User` tab, one-time password `8888` with mandatory first-login password change, salted SHA-256 password hashes, and short-lived session tokens checked for every write. For stronger protection, also verify Google Workspace identity via `Session.getActiveUser().getEmail()`.

---

## Column layout reference

The backend maps the sheet columns as follows (1-based; change in `Code.gs` to match your actual sheet):

**`WO `** (note the trailing space in the existing tab name)
| A (Sl. No.) | B (A/C) | C (Date) | D (Customer Req. No./Ref.) | E (AIESL WP no.) | F (AIESL WO no.) | G (Subject) | H (Issue Date) | I (Actual work start Date) |
|---|---|---|---|---|---|---|---|---|

**`Maintenance`** — auto-upgraded on first run from the original 7-column layout to the DRC-enabled schema:
| A (A/C) | B (WO No.) | C | D (Status) | E (Date) | F (DRC No.) | G (DRC Status) | H (Reason) | I (Part required) | J (Consumable Req.) | K | L (Signed Off) |
|---|---|---|---|---|---|---|---|---|---|---|---|

**`Material Information`** (matches your Excel file; no A/C column — A/C is inferred from the WO No. in column C)
| A (Sl. No.) | B (Date) | C (AIESL WO. No.) | D (Consumable Req) | E (Qty) | F (Availablity Status) | G (Order Status) | H (Parts Req.) | I (Availablity Status) | J (Order Status) | K (Entered By) |
|---|---|---|---|---|---|---|---|---|---|---|

**Work Stoppage** (auto-created / refreshed on every material save)
| Date | A/C Reg | AIESL WO No. | DRC No. | Item Type | Item / Description | Qty | Order Status | Reason for Stoppage | Last Updated |
|---|---|---|---|---|---|---|---|---|---|

---

## Files

```
.
├── index.html          # Dashboard UI (all tabs, modals, printable templates)
├── styles.css          # Responsive + A4 print styles
├── app.js              # Data fetching, metrics, forms, WO preview, printing
├── config.js           # API_BASE_URL, SHEET_URL, aircraft master, PIN
├── apps-script/
│   └── Code.gs         # Google Apps Script backend (REST-like JSON API)
└── README.md
```
