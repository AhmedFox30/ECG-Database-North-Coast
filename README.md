# North Coast Database Portal - Project Structure Documentation

## Project Overview
North Coast Database Portal - 20 North Coast District projects with Arabic names mapped to database codes. Cloudflare Workers + Pages deployment.

**Live URLs:**
- Dashboard: https://ecg-north-coast-district-database.pages.dev/#dash
- API: https://ecg-north-coast-api.ahmedmhawa.workers.dev/
- GitHub: https://github.com/AhmedFox30/ECG-Database-North-Coast (master branch)

---

## 📁 PROJECT FOLDER STRUCTURE

```
F:\AI Projects\North Coast Database Portal\
├── .gitignore                  # Cloudflare Workers exclusion rules
├── README.md                   # THIS FILE - Project structure documentation
├── worker_src/                 # Worker source code (Backend API)
│   └── src/
│       └── index.mjs           # MAIN WORKER CODE - All API logic
│           ├── PROJECT_CODE_DISPLAY_MAP  # NEW: Codes → Arabic names from Excel
│   └── shared/
│       └── engine.mjs          # Engine functions (canonicalize, diff, etc.)
├── pages/                      # Cloudflare Pages frontend (UI Dashboard)
│   ├── dashboard_live.html     # Main dashboard (RTL Arabic, Leaflet maps, PWA)
│   ├── dashboard_index.html    # Dashboard entry point
│   ├── dashboard_follow.html   # Follow-up page
│   ├── app.js                  # Main JavaScript logic
│   ├── styles.css              # Stylesheet
│   ├── data.js                 # Project data dataset
│   ├── ai_dataset.js           # AI chat dataset
│   ├── project_media.js        # Project photos and media
│   ├── config.js               # Configuration settings
│   ├── bootstrap.js            # Bootstrap components
│   └── assets/                 # Images, icons, CSS, JS libraries
│       ├── leaflet/            # Leaflet map library CSS/JS
│       ├── icons/              # Favicons (apple-touch-icon, icon-192, icon-512)
│       ├── ECG_logo.png        # Organization logo
│       └── project_photos/     # Project images organized by code folders
│           ├── 01_New_Alamein_Towers/
│           ├── 09_North_Coast_Marassi/
│           └── ... (20 project folders)
├── admin/                      # Admin panel (Auth - 3 roles: admin/gm/viewer)
│   ├── admin.js                # Admin panel logic (161KB)
│   └── index.html              # Admin login page
├── scripts/                    # Dataset baselines and workflow data
│   ├── baseline_dataset.json
│   ├── baseline_summary.json
│   ├── baseline_payload.json
│   └── workbook_raw.json
└── PROJECT_NAME_CODE_MAP       # Project name→code mapping (20 projects)
    # Maps short Arabic names → database codes
    # Used for user input filtering
```

---

## 🔗 WORKING STRUCTURE - What Goes to What

### **DATA FLOW DIAGRAM**

```
USER ACTION
    │
    ▼
CLOUDFLARE PAGES (Frontend UI)
    │                       │
    │                       ▼
    │                HTML + JS Files
    │                       │
    │                       ▼
    │              SENDS REQUEST TO
    │                       │
    ▼                       ▼
WORKER API (Backend)        CLOUDFLARE PAGES (Static Assets)
    │                       │
    │                       ▼
    │              QUERIES D1 DATABASE
    │                       │
    │              RETURNS DATA
    │                       │
    ▼                       ▼
RESPONSE → DISPLAY ON UI    Assets served (images, CSS, JS)
```

---

### **CODE FILES RESPONSIBILITY MAP**

| Feature | Frontend (Pages) | Worker (API) | Database (D1) |
|---------|------------------|--------------|---------------|
| **Dashboard UI** | `dashboard_live.html` | - | - |
| **Authentication (3 roles)** | - | `index.mjs` login logic | User table in D1 |
| **Project Filters** | UI sends code → Worker reads `PROJECT_CODE_DISPLAY_MAP` | ✅ `getProjectCode()` uses code field | `WHERE projectCode = ?` |
| **AI Chat Assistant** | UI input → Worker | ✅ Connected to D1 + KV rate limiting | Project data, employee names |
| **Project Photos** | `project_media.js` → `assets/project_photos/[code]/` | - | - |
| **Employee Distribution** | UI filter | ✅ Worker queries by `projectCode` | Employee names per project |
| **Analysis Button** | UI click → Worker | ✅ Dynamic - queries current active dataset from D1 | Real KPI data |
| **Map Display** | `leaflet.js` + `data.js` | - | Project coordinates/locations |
| **Routing (#dash, #projects, #team)** | `dashboard_live.html` hash routing | - | - |

---

### **MAP STRUCTURE - PROJECT CODES**

| Map Name | Purpose | Contains | Location |
|----------|---------|----------|----------|
| `PROJECT_NAME_CODE_MAP` | Arabic name → Code (user input) | 20 projects: short Arabic names → codes | `PROJECT_NAME_CODE_MAP` file |
| `PROJECT_CODE_DISPLAY_MAP` | Code → Full Arabic name (display/AI) | 20 projects: exact names from Excel | `worker_src/src/index.mjs` lines ~48-96 |

**Relationship:**
- User filters by Arabic name → System reads `PROJECT_NAME_CODE_MAP` → Gets code
- System uses code → Queries database `WHERE projectCode = ?`
- System returns data → Displays using `PROJECT_CODE_DISPLAY_MAP` exact names

**Example:**
```
User selects: "مشروع القرية اليونانية"
↓ reads PROJECT_NAME_CODE_MAP
Gets code: "09_North_Coast_Marassi"
↓ Worker queries DB: WHERE projectCode = "09_North_Coast_Marassi"
↓ Returns: Project data, employee names, KPIs
↓ Displays using: PROJECT_CODE_DISPLAY_MAP → "Full Arabic name"
↓ Photos load from: assets/project_photos/09_North_Coast_Marassi/
```

---

### **20 PROJECT CODES LIST** (from database)

| Code | Description |
|------|-------------|
| `01_New_Alamein_Towers` | New Alamein Towers |
| `02_...` | ... |
| `09_North_Coast_Marassi` | North Coast Marassi |
| ... | ... |
| `pending_approval_1` | Pending approval entries |
| `pending_approval_2` | ... |

*(Full list in `PROJECT_NAME_CODE_MAP` and `PROJECT_CODE_DISPLAY_MAP`)*

---

### **3 USER ROLES (AUTHENTICATION)**

| Role | Permissions | Access |
|------|-------------|--------|
| **admin** | Full access | All features, user management, system settings |
| **gm** (General Manager) | Project management | Filters, AI, analysis, employee data |
| **viewer** | Read-only | Dashboard view, basic filters |

**Admin Panel:** `https://ecg-north-coast-district-database.pages.dev/` → Login
- Login page: `admin/index.html`
- Admin logic: `admin/admin.js`
- Credentials stored in D1 Database

---

### **DEPLOYMENT METHOD**

**Since command-line tools are blocked, use Cloudflare Dashboard:**

```
Step 1: Go to https://dash.cloudflare.com/?to=/:account/workers-and-pages
Step 2: Select Worker: ecg-north-coast-api
Step 3: Left menu: Deployments → Click "Deploy"
Step 4: Click "Deploy from Git"
Step 5: Select: AhmedFox30/ECG-Database-North-Coast
Step 6: Branch: master
Step 7: Click "Save and Deploy"
Step 8: Wait 1-2 minutes
Step 9: Test live URLs
```

**After deployment, URLs update automatically:**
- Dashboard: `https://ecg-north-coast-district-database.pages.dev/#dash`
- API: `https://ecg-north-coast-api.ahmedmhawa.workers.dev/`

---

### **WORKFLOW: Making Changes & Redeploying**

**When you need to develop or fix something:**

1. **Edit the relevant file(s)** in the project folder
2. **Commit and push to GitHub:**
   ```
   git add .
   git commit -m "Description of changes"
   git push origin master
   ```
3. **Redeploy via Cloudflare Dashboard** (Steps 1-8 above)
4. **Test the changes** on live URLs
5. **Verify all 6 critical functions** work:
   - Filter by project name
   - AI chat questions
   - Project photos display
   - Analysis button
   - Employee distribution
   - Routing between pages

---

### **NEVER MODIFY THESE** (Critical)

| Item | Reason |
|------|--------|
| **Excel master database** | "ONLY source of truth" - untouched |
| **`PROJECT_NAME_CODE_MAP`** keys | Don't change code values (they map to database `code` field) |
| **D1 Database structure** | Don't change tables/fields arbitrarily |
| **GitHub master branch** | This is the source of truth for deployed code |
| **Cloudflare bindings** | Don't remove AI, Assets, KV, D1 bindings |

---

### **TROUBLESHOOTING QUICK REFERENCE**

| Issue | Likely Cause | Quick Fix |
|-------|--------------|-----------|
| Filters show wrong project | Arabic name matching instead of code | Use `PROJECT_CODE_DISPLAY_MAP` + `getProjectCode()` |
| AI chat says "Not online" | Rate limit or DB connection | Check KV cache, free tier allowance |
| Photos not loading | Wrong folder path | Photos in `assets/project_photos/[code]/` |
| Dashboard blank/broken | Corrupted JS files | Re-deploy from GitHub |
| Employee filter empty | Wrong code in DB query | Use `projectCode` field, not Arabic name |
| Analysis button static | Not reading active dataset | Function must query D1 `active_state` |
| Can't login to admin | Wrong credentials or session | Check D1 user table, clear cookies |

---

### **RECENT FIXES APPLIED**

| Fix | Location | Status |
|-----|----------|--------|
| `PROJECT_CODE_DISPLAY_MAP` added | `worker_src/src/index.mjs` | ✅ Included in deployment |
| `getProjectCode()` updated | `worker_src/src/index.mjs` | ✅ Uses code field directly |
| Filter functionality fixed | Worker code | ✅ Uses database `code` field |
| AI chat improvements | Worker code | ✅ Rate-limited with local fallback |
| All 35 essential files | GitHub master | ✅ Pushed and deployed |
| Excel database untouched | `ECG` original | ✅ Completely unmodified |

---

**Last Updated:** 2026-12-30
**Next Review:** After any deployment or code changes
