/* ============================================================
   North Coast Database Center — app.js
   Simple executive HTML dashboard:
   - Calm navy/gold theme, Arabic RTL, readable for all ages
   - Excel import with change preview + Approve/Cancel
   - Local AI assistant grounded in dashboard data + PMP terms
   - Page-level analysis button on every page
   - Project Analysis page (EVM + recommendations)
   - Print
   ============================================================ */
(function () {
    'use strict';

    /* Auto-update: if a newer service worker takes control of an already-open page, reload once
       so an older cached index.html never keeps showing stale UI/assets. */
    if ('serviceWorker' in navigator) {
        const hadSwController = !!navigator.serviceWorker.controller;
        let swReloading = false;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (!hadSwController || swReloading) return;
            swReloading = true;
            location.reload();
        });
    }

    /* ================= Utilities ================= */
    const $ = s => document.querySelector(s);
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const MISSING = 'غير متوفر';
    const N = (v, d = 0) => (v == null || v === '') ? MISSING : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    const P1 = v => (v == null || v === '') ? MISSING : (Number(v) * 100).toFixed(1) + '%';
    const DT = s => s ? String(s).slice(0, 10).split('-').reverse().join('/') : MISSING;
    const T = s => s ? Date.parse(String(s).slice(0, 10) + 'T00:00:00') : null;
    const norm = s => String(s || '').toLowerCase()
        .replace(/[\u064B-\u0652]/g, '')
        .replace(/[أإآ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/\s+/g, ' ')
        .trim();
    const sum = (a, f) => a.reduce((t, x) => t + (f(x) || 0), 0);

    /* ================= Data linking & audit helpers ================= */
    function shortCode(code) {
        const m = String(code || '').trim().match(/^(\d{3,6})(?!\d)/);
        return m ? m[1] : '';
    }
    function isRealExtract(x) { return !!x && x.no != null && String(x.no).trim() !== ''; }
    function parseDMY(s) {
        const m = String(s || '').trim().match(/^(\d{1,2})[-\/\\](\d{1,2})[-\/\\](\d{2,4})$/);
        if (!m) return null;
        let y = +m[3]; if (y < 100) y += 2000;
        const d = new Date(y, +m[2] - 1, +m[1]);
        if (d.getFullYear() !== y || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[1]) return null;
        return d;
    }
    function todayStart() { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }
    function daysFromToday(d) { return Math.round((d - todayStart()) / 864e5); }
    function projectsByShortCode() {
        const map = {};
        (D.projects || []).forEach(p => { const c = shortCode(p.code); if (c) (map[c] = map[c] || []).push(p); });
        return map;
    }
    function carsForProject(p) {
        const c = shortCode(p && p.code);
        if (!c) return [];
        return (D.cars || []).filter(x => String(x.projectCode || '').trim() === c);
    }
    function carGroupAudit() {
        const byCode = projectsByShortCode(), groups = {};
        (D.cars || []).forEach(c => {
            const code = String(c.projectCode || '').trim(), name = String(c.projectName || '').trim();
            const key = code + '|' + name;
            if (!groups[key]) groups[key] = { code, name, rows: [] };
            groups[key].rows.push(c);
        });
        return Object.values(groups).map(g => {
            const matches = g.code ? (byCode[g.code] || []) : [];
            return { code: g.code, name: g.name, rows: g.rows, count: g.rows.length, linked: matches.length === 1 ? matches[0] : null, ambiguous: matches.length > 1 ? matches : null };
        });
    }
    function transportLinkAudit() {
        const H = D.housing || {}, byCode = projectsByShortCode(), out = [];
        const take = (rows, kind) => (rows || []).forEach(r => {
            const m = String(r.project || '').trim().match(/^([A-Za-z]{0,3}\d{2,6})\s*[—\-–]/);
            const code = m ? m[1].toUpperCase() : '';
            const digits = code.replace(/\D/g, '');
            const matches = digits && code === digits ? (byCode[digits] || []) : [];
            out.push({ kind, row: r, code: code || MISSING, linked: matches.length === 1 ? matches[0] : null });
        });
        take(H.ecgTransport, 'ecg');
        take(H.ownerTransport, 'owner');
        return out;
    }
    function approvedLinks() {
        try { const a = JSON.parse(localStorage.getItem('nc_approved_links') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
    }
    function learnedRules() {
        try { const a = JSON.parse(localStorage.getItem('nc_ai_learned') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
    }
    /* ================= Admin-trained AI (Cloudflare D1) =================
       Rules trained from the control panel are served by /api/public/ai-training
       and cached locally so the assistant keeps working offline. */
    let REMOTE_TRAIN = { qa: [], synonyms: [], skills: [] };
    function loadCachedTraining() {
        try {
            const raw = JSON.parse(localStorage.getItem('nc_remote_training_v1') || 'null');
            if (raw && typeof raw === 'object') {
                REMOTE_TRAIN = {
                    qa: Array.isArray(raw.qa) ? raw.qa : [],
                    synonyms: Array.isArray(raw.synonyms) ? raw.synonyms : [],
                    skills: Array.isArray(raw.skills) ? raw.skills : []
                };
            }
        } catch (e) { /* ignore */ }
    }
    async function refreshTraining() {
        const base = apiBaseUrl();
        if (!base) return false;
        try {
            const res = await fetch(base + '/api/public/ai-training', { cache: 'no-store', headers: { Accept: 'application/json' } });
            if (!res.ok) return false;
            const data = await res.json();
            if (!data || !data.ok) return false;
            const next = {
                qa: Array.isArray(data.qa) ? data.qa : [],
                synonyms: Array.isArray(data.synonyms) ? data.synonyms : [],
                skills: Array.isArray(data.skills) ? data.skills : []
            };
            const before = JSON.stringify(REMOTE_TRAIN);
            REMOTE_TRAIN = next;
            try { localStorage.setItem('nc_remote_training_v1', JSON.stringify(next)); } catch (e) { /* ignore */ }
            return before !== JSON.stringify(next);
        } catch (e) { return false; }
    }
    function remoteTrainEntries() {
        return [...(REMOTE_TRAIN.qa || []), ...(REMOTE_TRAIN.skills || [])].filter(x => x && x.title && x.content);
    }
    function matchRemoteTraining(q) {
        const n = norm(q);
        if (!n) return null;
        const pad = ' ' + n + ' ';
        const toks = n.split(' ').filter(w => w.length > 1);
        const stem = w => String(w || '').replace(/^ال/, '');
        const stoks = toks.map(stem);
        let best = null, bestSc = 0;
        for (const it of remoteTrainEntries()) {
            const t = norm(it.title);
            if (!t) continue;
            const tt = t.split(' ').filter(Boolean);
            let sc = 0;
            if (n === t) sc = 1;
            else if (t.length >= 3 && pad.includes(' ' + t + ' ')) sc = 0.96;
            else if (tt.length) {
                const hits = tt.filter(w => { const s = stem(w); return stoks.some(x => x === s || (s.length > 3 && (x.startsWith(s) || s.startsWith(x)))); });
                sc = hits.length / tt.length * (tt.length === 1 ? 0.95 : 1);
            }
            const threshold = tt.length <= 2 ? 0.9 : 0.75;
            if (sc >= threshold && sc > bestSc) { bestSc = sc; best = it; }
        }
        return best;
    }
    /* Data gaps come from the canonical engine report shipped inside the dataset. */
    function dataGaps() {
        const h = D.dataHealth || {};
        return (h.gaps || []).map(g => ({
            id: g.id, area: g.area,
            level: g.severity === 'warn' ? 'warn' : (g.severity === 'info' ? '' : 'bad'),
            title: g.title, text: g.detail
        }));
    }

    /* ================= Fetch data from Worker API ================= */
    const API_BASE = '/api';

    async function fetchFromAPI(endpoint) {
        try {
            const response = await fetch(`${API_BASE}${endpoint}`, {
                cache: 'no-store',
                headers: { 'Accept': 'application/json' }
            });
            if (!response.ok) throw new Error('Network error');
            return await response.json();
        } catch (error) {
            console.error('API fetch error for', endpoint, ':', error);
            return null;
        }
    }

    /* ================= Initialize data from API ================= */
    async function initDataFromAPI() {
        const ds = await fetchFromAPI('/dataset');
        if (ds) {
            window.NC_DATA = ds || window.NC_DATA;
        }
        setTimeout(() => {
            if (typeof renderGrid === 'function') renderGrid(distCurrentRows);
            if (typeof renderBoard === 'function') renderBoard('');
        }, 100);
    }

    /* ================= End API fetch ================= */

    /* ================= State ================= */
    const ORIGINAL = JSON.parse(JSON.stringify(window.NC_DATA || { projects: [], employees: [], dist: [], extracts: [], mgmt: [], lists: [], guide: [], housing: null, cars: [] }));
    if (!Array.isArray(ORIGINAL.customSections)) ORIGINAL.customSections = [];
    if (!Array.isArray(ORIGINAL.dashboard)) ORIGINAL.dashboard = [];
    if (!Array.isArray(ORIGINAL.officials)) ORIGINAL.officials = [];
    if (!ORIGINAL.meta) ORIGINAL.meta = {};
    const MEDIA = window.NC_PROJECT_MEDIA || {};
    const TRAIN = window.NC_AI_TRAINING || { 
    synonyms: {}, 
    stopwords: [], 
    intents: [], 
    glossary: [], 
    suggestions: [], 
    // Arabic glossary for dashboard + PMP terms (added 2026-12-26)
    arabic: {
        // PMP / EVM terms
        evm: 'إدارة القيمة المكتسبة',
        spi: 'معامل الأداء الزمني',
        cpi: 'معامل التكلفة',
        sv: 'التباين الزمني',
        cv: 'التباين المالي',
        eac: 'التقدير النهائي',
        tcpi: 'معامل الأداء المطلوب',
        raci: 'مصفوفة المسؤوليات',
        coq: 'تكلفة الجودة',
        risk_rating: 'تقييم المخاطر',
        // Dashboard project terms
        project_status: 'حالة المشروع',
        project_finance: 'الماليات',
        project_schedule: 'الجدول الزمني',
        project_team: 'فريق المشروع',
        // Common question starters
        ask_meaning: 'معنى',
        ask_about: 'حول',
        list_by: 'بصفه',
        status_text: 'حالة',
        finance_text: 'قيمة',
        schedule_text: 'ميعاد',
    }, 
    visual: {
        // Auto-format answers with chart-data when numeric trends are detected
        chartPattern: /(-?\\d+\\.?\\d*)\\s*[,;\\s]+(-?\\d+\\.?\\d*)/g,
        chartTemplate: (labels, values) => `📊 Chart data: labels=${JSON.stringify(labels)}, values=${JSON.stringify(values)}`,
    }
};
    let D = null;
    let DER = { ext: {}, team: {}, E: {} };
    let LIM = 60;
    let CUR = null;
    let DF = { status: '', timing: '' };
    let currentPage = 'dash';
    let importLog = null;
    let chatLog = [];
    let mapObj = null, mapLayers = {}, mapMarkers = [];
    let mapMode = 'sat', mapSpot = null, projectView = 'cards', lastImportPreview = null;
    let aiCtx = { project: null };
    let pendingRequest = null;
    let recog = null, listening = false, autoSpeak = true;
    const CARD_ACCENTS = ['#f5c451', '#4da3ff', '#34d399', '#ff9f6b', '#a78bfa', '#5ad1e6', '#f472b6', '#facc15'];

    function clone(o) { return JSON.parse(JSON.stringify(o)); }
    function downloadBlob(blob, name) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
    }

    /* The published dataset is the only data state. A copy of the last remote
       dataset is cached for offline use; legacy local-only import state is never read. */
    const DATA_SOURCE = { mode: 'local' };
    function normalizeDataset(d) {
        if (!d.housing) d.housing = clone(ORIGINAL.housing || {});
        if (!Array.isArray(d.cars)) d.cars = clone(ORIGINAL.cars || []);
        if (!Array.isArray(d.customSections)) d.customSections = [];
        if (!Array.isArray(d.dashboard)) d.dashboard = clone(ORIGINAL.dashboard || []);
        if (!d.meta) d.meta = clone(ORIGINAL.meta || {});
        if (!Array.isArray(d.lists)) d.lists = clone(ORIGINAL.lists || []);
        if (!Array.isArray(d.guide)) d.guide = clone(ORIGINAL.guide || []);
        if (!Array.isArray(d.officials)) d.officials = clone(ORIGINAL.officials || []);
        if (!Array.isArray(d.extracts)) d.extracts = [];
        if (!Array.isArray(d.mgmt)) d.mgmt = [];
        if (!Array.isArray(d.dist)) d.dist = [];
        if (!Array.isArray(d.employees)) d.employees = [];
        return d;
    }
    function loadCachedDataset() {
        try {
            const raw = localStorage.getItem('nc_dataset_cache_v1');
            if (!raw) return null;
            const d = JSON.parse(raw);
            if (d && Array.isArray(d.projects) && d.meta) return normalizeDataset(d);
        } catch (e) { /* file:// or private mode */ }
        return null;
    }
    function saveData() { /* canonical data is written only by the server import pipeline */ }
    function importLogFromMeta(meta) {
        if (!meta) return null;
        return { date: meta.importedAt || '', file: meta.sourceFile || '', summaryText: meta.changeSummary || '', admin: true, version: meta.version || '' };
    }
    function loadImportHistory() {
        const meta = D.meta || {};
        if (!meta.version) return [];
        return [{ date: meta.importedAt || '', file: meta.sourceFile || '', summaryText: meta.changeSummary || 'الإصدار ' + meta.version }];
    }

    function buildAiDataset() {
        const H = D.housing || {};
        const C = D.cars || [];
        const P = D.projects || [];
        const X = D.extracts || [];
        const E = D.employees || [];
        const CS = D.customSections || [];
        const ds = {
            version: 4,
            generatedAt: new Date().toISOString(),
            source: 'قاعدة بيانات الساحل الشمالي — محلية بالكامل',
            dataVersion: (D.meta && D.meta.version) || 'baseline',
            sourceFile: (D.meta && D.meta.sourceFile) || '',
            counts: {
                projects: P.length, employees: E.length, dist: (D.dist || []).length,
                extracts: X.length, mgmt: (D.mgmt || []).length, housingLeases: (H.leases || []).length,
                cars: C.length, customSections: CS.length,
                materials: (TRAIN.intents || []).length, glossary: (TRAIN.glossary || []).length
            },
            totals: {
                contractValue: sum(P, p => p.cur), originalValue: sum(P, p => p.val),
                paid: sum(P, p => p.paid), remaining: sum(P, p => p.cur) - sum(P, p => p.paid),
                weightedProgress: sum(P, p => p.cur) ? sum(P, p => (p.prog || 0) * p.cur) / sum(P, p => p.cur) : 0,
                extractsValue: sum(X, x => x.val),
                annualRent: sum(H.kpis || [], k => k.label.includes('الإيجار السنوي') ? k.value : 0),
                ecgTransportCost: sum(H.ecgTransport || [], t => t.cost)
            },
            projects: P.map(p => {
                const m = MEDIA[p.name] || {};
                return {
                    code: p.code, name: p.name, owner: p.owner, location: p.loc, status: p.status,
                    resident: p.resident, manager: p.mgr, progress: p.prog, plan: p.plan, timing: p.timing,
                    delay: p.delay, contractValue: p.cur, paid: p.paid, remaining: p.rem,
                    extractStatus: p.cxSt, extractNo: p.cxNo, teamCount: p.n,
                    pmName: p.resident || null, approxLocation: !!m.approx
                };
            }),
            employees: E.map(e => ({ id: e.id, name: e.name, job: e.job, spec: e.spec, status: e.status, load: e.load })),
            distribution: (D.dist || []).map(d => ({ project: d.project, emp: d.emp, role: d.role, pct: d.loadTotal, notes: d.notes, loadTotal: d.loadTotal })),
            extracts: X.map(x => ({ ...x })),
            mgmt: (D.mgmt || []).map(m => ({ code: m.code, name: m.name, job: m.job, scope: m.scope, co: m.co, cnt: m.cnt, notes: m.notes })),
            housing: H,
            cars: C.map(c => ({ ...c })),
            customSections: CS.map(s => ({ name: s.name, headers: s.headers, rowCount: (s.rows || []).length, addedAt: s.addedAt, source: s.source || '' })),
            dashboard: D.dashboard || [],
            importLog: importLog || null,
            trainingVersion: TRAIN.version || '1.0'
        };
        try { localStorage.setItem('nc_ai_dataset_v3', JSON.stringify(ds)); } catch (e) { /* ignore */ }
        return ds;
    }

    /* ================= Derive computed fields ================= */
    function derive() {
        const ext = {}, team = {}, E = {};
        (D.extracts || []).forEach(x => (ext[x.project] ??= []).push(x));
        (D.dist || []).forEach(d => (team[d.project] ??= []).push(d));
        (D.employees || []).forEach(e => E[e.name] = e);

        // حد التأخير البسيط: يدعم الشكل القديم (صف 1) والجديد (القوائم header في صف 3 والقيمة 60 في العمود 6)
        LIM = 60;
        const LL = D.lists || [];
        let limRow = LL.findIndex(r => (r || []).some(c => norm(c).includes('حد التاخير') || norm(c).includes('حد التأخير')));
        if (limRow < 0 && LL[1] && LL[1][6] != null) limRow = 0;
        if (limRow >= 0) {
            for (let k = limRow; k < Math.min(LL.length, limRow + 4); k++) {
                const v = (LL[k] || [])[6];
                if (v != null && String(v).trim() !== '' && isFinite(Number(v))) { LIM = Number(v); break; }
            }
        }
        const now = Date.now();

        D.projects.forEach(p => {
            const xs = ext[p.name] || [];
            p.hasVal = (p.val != null && p.val !== '') || (p.adj != null && p.adj !== '');
            p.cur = (p.val || 0) + (p.adj || 0);
            // Excel-first: project-level paid column (O) is authoritative; extracts are only a fallback.
            const hasExcelPaid = p.paidX != null && p.paidX !== '';
            const paidExtracts = xs.filter(x => x.paid === 'نعم');
            const extractPaid = paidExtracts.reduce((a, x) => a + (x.val || 0), 0);
            p.paid = hasExcelPaid ? Number(p.paidX) : extractPaid;
            p.paidSource = hasExcelPaid ? 'excel-project' : 'extracts-fallback';
            p.paidKnown = hasExcelPaid || paidExtracts.length > 0;
            p.rem = p.hasVal ? p.cur - p.paid : null;
            p.pp = (p.hasVal && p.paidKnown && p.cur) ? p.paid / p.cur : null;

            const s = T(p.start), e = T(p.end), x = T(p.exp);
            p.dur = s && e ? Math.round((e - s) / 864e5) : null;
            const calcDelay = e && x ? Math.max(0, Math.round((x - e) / 864e5)) : null;
            p.delay = (p.delayX != null && p.delayX !== '') ? Number(p.delayX) : calcDelay;
            const calcTiming = p.delay == null ? '' : p.delay === 0 ? 'في الموعد' : p.delay <= LIM ? 'تأخير بسيط' : 'متأخر';
            p.timingCalc = calcTiming;
            p.timing = (p.timingX && String(p.timingX).trim()) ? String(p.timingX).trim() : (p.delay != null ? calcTiming : '');
            const calcPlan = s && e && e > s ? Math.max(0, Math.min(1, (now - s) / (e - s))) : null;
            p.plan = (p.planX != null && p.planX !== '') ? Number(p.planX) : calcPlan;
            p.dev = (p.prog != null && p.plan != null) ? p.prog - p.plan : null;
            p.n = (team[p.name] || []).length;

            // المستخلص الحالي = أعلى رقم مستخلص حقيقي (السطور بدون رقم مستخلص ليست مستخلصاً — مطابق لعمود «موقف المستخلص» في الداشبورد)
            const realX = xs.filter(x => x.no != null && String(x.no).trim() !== '');
            const c = realX.length ? realX.reduce((a, b) => Number(b.no) > Number(a.no) ? b : a) : null;
            p.cx = c;
            p.cxNo = c ? c.no : 0;
            p.cxSt = c ? (c.paid === 'نعم' ? 'تم صرفه' : c.sub === 'نعم' ? 'تم تقديمه للمالك' : c.prep === 'نعم' ? 'تم إعداده' : 'لم يُعد بعد') : 'لا يوجد مستخلص';
            p.cxVal = c ? xs.filter(y => y.no == c.no).reduce((a, y) => a + (y.val || 0), 0) : 0;
        });

        // Fill missing employee aggregates from distribution rows
        (D.employees || []).forEach(e => {
            const rows = (D.dist || []).filter(d => d.emp === e.name);
            const projs = new Set(rows.map(d => d.project));
            const load = rows.reduce((a, d) => { const v = Number(d.loadTotal); return a + (isFinite(v) ? v : 0); }, 0);
            if (e.load == null) e.load = load;
            if (e.cnt == null) e.cnt = projs.size;
            if (!e.lstat) e.lstat = e.load > 1 ? 'زيادة عن 100%' : e.load === 1 ? 'مكتمل 100%' : 'أقل من 100%';
        });

        DER = { ext, team, E };
        if (!CUR || !D.projects.some(p => p.name === CUR)) CUR = D.projects.length ? D.projects[0].name : null;
    }

    function currentProject() {
        return D.projects.find(x => x.name === CUR) || D.projects[0];
    }

    /* ================= Render helpers ================= */
    const SC = {
        'جاري': 's1', 'متوقف': 's2', 'منتهي': 's3', 'قيد الإعداد': 's4',
        'في الموعد': 's1', 'تأخير بسيط': 's5', 'متأخر': 's2',
        'تم صرفه': 's1', 'تم تقديمه للمالك': 's4', 'تم إعداده': 's5', 'لم يُعد بعد': 's2',
        'مكتمل 100%': 's1', 'أقل من 100%': 's5', 'زيادة عن 100%': 's2',
        'على رأس العمل': 's1', 'إجازة': 's5', 'منتهي خدمته': 's3'
    };
    const chip = t => t ? `<span class="chip ${SC[t] || ''}">${esc(t)}</span>` : `<span class="chip">${MISSING}</span>`;
    const bar = v => (v == null) ? MISSING : `<div class="pb"><i style="width:${Math.min(100, Math.max(0, v * 100))}%"></i><b>${P1(v)}</b></div>`;

    function pageHead(title, pageKey, extra) {
        return `<div class="page-head"><h2>${title}</h2><div class="ph-actions">${extra || ''}<button class="btn small" data-analyze="${pageKey}">📊 تحليل الصفحة</button></div></div>`;
    }

    const KP = a => `<div class="kp">${a.map(k => `<div class="k ${k[3] || ''}"><small>${k[0]}</small><b>${k[1]}</b><span>${k[2] || ''}</span></div>`).join('')}</div>`;
    const PN = (t, b) => `<div class="p"><h3>${t}</h3>${b}</div>`;
    const KV = a => `<div class="kv">${a.map(r => `<span>${r[0]}</span><b class="${/^[\d.,\-—%]+$/.test(String(r[1])) ? 'g' : ''}">${(r[1] == null || r[1] === '') ? MISSING : r[1]}</b>`).join('')}</div>`;

    function hb(items, mx, fmt, names) {
        const legend = `<div class="lg">${names.map((n, j) => `<span><u style="background:var(--c${j})"></u>${n}</span>`).join('')}</div>`;
        const rows = items.map(it => {
            const go = it.go ? ` data-go="${esc(it.go)}"` : '';
            const tip = esc(it.l + '\n' + it.v.map((v, j) => names[j] + ': ' + fmt(v)).join('\n'));
            return `<div class="hr"${go} title="${tip}"><span class="hl">${esc(it.l)}</span><div class="hbars">${it.v.map((v, j) => `<div class="hbar"><i style="width:${mx ? Math.max(0, v / mx * 100) * .78 : 0}%;background:var(--c${j})"></i><b>${fmt(v)}</b></div>`).join('')}</div></div>`;
        }).join('');
        return legend + rows;
    }

    function dn(items) {
        const total = items.reduce((t, x) => t + x.v, 0);
        if (!total) return '<div class="em">لا توجد بيانات</div>';
        let a = -Math.PI / 2;
        const R = 60, r = 38;
        const P = (q, g) => [(70 + q * Math.cos(g)).toFixed(2), (70 + q * Math.sin(g)).toFixed(2)];
        const sl = items.map(x => {
            if (!x.v) return '';
            const ang = x.v / total * 2 * Math.PI, s = a;
            a += ang;
            const e = ang >= 2 * Math.PI - 1e-6 ? s + 2 * Math.PI - 1e-4 : s + ang;
            const [x1, y1] = P(R, s), [x2, y2] = P(R, e), [x3, y3] = P(r, e), [x4, y4] = P(r, s), lg = ang > Math.PI ? 1 : 0;
            const ttl = esc(x.l + ': ' + N(x.v, x.d || 0) + ' (' + (x.v / total * 100).toFixed(1) + '%)');
            return `<path d="M${x1} ${y1}A${R} ${R} 0 ${lg} 1 ${x2} ${y2}L${x3} ${y3}A${r} ${r} 0 ${lg} 0 ${x4} ${y4}Z" fill="${x.c}" class="sl"><title>${ttl}</title></path>`;
        }).join('');
        return `<div class="dn"><div><svg viewBox="0 0 140 140" width="140" height="140" style="border-radius:50%">${sl}<text x="70" y="68" text-anchor="middle" class="ct">${total >= 1e6 ? N(total / 1e6, 1) + ' م' : N(total)}</text><text x="70" y="84" text-anchor="middle" class="cs">الإجمالي</text></svg></div><ul>${items.map(x => `<li><u style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${x.c}"></u> ${x.l}: <b>${N(x.v, x.d || 0)}</b></li>`).join('')}</ul></div>`;
    }

    /* ================= Table grid (search / filter / sort) ================= */
    function grid(el, cols, rows, o = {}) {
        if (!el) return;
        const F = o.filters || [];
        let q = '', sk = -1, sd = 1, fv = {};

        el.innerHTML = `<div class="tools"><input type="search" placeholder="🔍 بحث..."> ${F.map((f, i) => `<select data-i="${i}"><option value="">${f.t}: الكل</option>${[...new Set(rows.map(f.g).filter(Boolean))].sort().map(v => `<option>${esc(v)}</option>`).join('')}</select>`).join('')}<span class="cnt"></span></div><div class="tw"><table><thead><tr>${cols.map((c, i) => `<th data-i="${i}">${c.t}</th>`).join('')}</tr></thead><tbody></tbody>${o.foot ? `<tfoot>${o.foot}</tfoot>` : ''}</table></div>`;

        const tb = el.querySelector('tbody'), cn = el.querySelector('.cnt');
        const draw = () => {
            let r = rows.filter(x => (!q || cols.some(c => String(c.v(x) ?? '').toLowerCase().includes(q))) && F.every((f, i) => !fv[i] || f.g(x) == fv[i]));
            if (sk >= 0) {
                const c = cols[sk];
                r = [...r].sort((a, b) => { const A = c.v(a) ?? -1e18, B = c.v(b) ?? -1e18; return A > B ? sd : A < B ? -sd : 0; });
            }
            tb.innerHTML = r.map(x => `<tr>${cols.map(c => { const raw = c.v(x); const shown = c.h ? c.h(x) : esc(c.f ? c.f(raw) : (raw == null || raw === '' ? MISSING : raw)); return `<td class="${c.c || ''}${typeof raw === 'number' && !/كود|رقم الشركة|سنة|التليفون/.test(c.t) ? ' num' : ''}">${shown}</td>`; }).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}" class="em">${o.empty || 'لا توجد بيانات'}</td></tr>`;
            cn.textContent = r.length + ' من ' + rows.length;
        };

        el.querySelector('input').oninput = e => { q = e.target.value.toLowerCase(); draw(); };
        el.querySelectorAll('select').forEach(s => { s.onchange = e => { fv[s.dataset.i] = e.target.value; draw(); const f = F[+s.dataset.i]; if (f && f.onChange) f.onChange(e.target.value); }; });
        el.querySelectorAll('th').forEach(h => h.onclick = () => { const i = +h.dataset.i; sd = sk == i ? -sd : 1; sk = i; draw(); });
        draw();
    }

    const C = (t, v, f, c) => ({ t, v, f, c });
    const H = (t, v, h, c) => ({ t, v, h, c });

    /* ================= Modal / Toast ================= */
    function openModal(html) {
        $('#modalRoot').innerHTML = `<div class="modal-back"><div class="modal">${html}</div></div>`;
    }
    function closeModal() { $('#modalRoot').innerHTML = ''; }

    function toast(msg, type) {
        const el = document.createElement('div');
        el.className = 'toast ' + (type || '');
        el.textContent = msg;
        $('#toastWrap').appendChild(el);
        setTimeout(() => el.remove(), 3400);
    }

    /* === Schedule Analysis Helper (ECG Consulting — no cost/CPI) === */
    function getScheduleInfo(p) {
        const actualProg = p.prog !== undefined && p.prog !== null ? p.prog : 0;
        const plannedProg = p.plan !== undefined && p.plan !== null ? p.plan : 0;
        const progDiff = actualProg - plannedProg;
        const delayDays = p.delay != null ? p.delay : null;
        const timing = p.timing || MISSING;
        let delayReason = '';
        if (p.timing === 'متأخر') delayReason = 'المشروع متأخر عن الموعد التعاقدي';
        else if (p.timing === 'تأخير بسيط') delayReason = 'داخل نطاق التأخير البسيط المسموح';
        else if (p.timing === 'في الموعد') delayReason = 'سير حسب الخطة الزمنية المعتمدة';
        else if (p.timing === 'متوقف') delayReason = 'المشروع متوقف';
        return { actualProg, plannedProg, progDiff, delayDays, timing, delayReason };
    }

    /* ================= Analysis engine (page-level) ================= */
    function analyze(page) {
        const P = D.projects || [];
        const F = [];
        const add = (level, title, text) => F.push({ level, title, text });
        const pct = v => (v * 100).toFixed(1) + '%';

        if (page === 'dash' || page === 'projects') {
            const st = s => P.filter(p => p.status === s).length;
            const tm = s => P.filter(p => p.timing === s).length;
            const tot = sum(P, p => p.cur); // total contract value only
            const pd = sum(P, p => p.paid);
            const late = P.filter(p => p.timing === 'متأخر');
            const top = [...P].sort((a, b) => (b.prog || 0) - (a.prog || 0))[0];
            const low = [...P].sort((a, b) => (a.prog || 0) - (b.prog || 0))[0];

            add('', 'حجم المحفظة', `يوجد ${P.length} مشروعاً: ${st('جاري')} جاري، ${st('متوقف')} متوقف، ${st('منتهي')} منتهي، ${st('قيد الإعداد')} قيد الإعداد.`);
            if (late.length) add('bad', 'مشاريع متأخرة', `${late.length} مشروع متأخر عن الموعد: ${late.slice(0, 4).map(p => p.name).join('، ')}${late.length > 4 ? ' وغيرها' : ''}.`);
            else add('ok', 'الموقف الزمني', 'لا توجد مشاريع متأخرة حالياً.');
            if (tm('تأخير بسيط')) add('warn', 'تأخير بسيط', `${tm('تأخير بسيط')} مشروع في نطاق التأخير البسيط (≤ ${LIM} يوم).`);

            add('ok', 'الموقف المالي', `إجمالي قيمة العقود الحالية ${N(tot)} ج.م — المبلغ المحصل ${N(pd)} ج.م، المتبقي ${N(tot - pd)} ج.م، نسبة السداد ${P1(tot ? pd / tot : 0)}.`);

            const unpaid = P.filter(p => p.cxSt && p.cxSt !== 'تم صرفه' && p.cxSt !== 'لا يوجد مستخلص');
            if (unpaid.length) add('warn', 'مستخلصات معلقة', `${unpaid.length} مشروعاً لديها مستخلص لم يُصرف بعد.`);
            if (top) add('ok', 'أعلى إنجاز', `${top.name} — ${P1(top.prog)}.`);
            if (low) add('warn', 'أقل إنجاز', `${low.name} — ${P1(low.prog)}.`);

            const over = (D.employees || []).filter(e => (e.load || 0) > 1);
            if (over.length) add('warn', 'تحميل الفريق', `${over.length} من فريق العمل لديهم نسبة تحميل تتجاوز 100%.`);
            const loc = {};
            P.forEach(p => { if (p.loc) loc[p.loc] = (loc[p.loc] || 0) + 1; });
            const locs = Object.entries(loc).sort((a, b) => b[1] - a[1]);
            if (locs.length) add('', 'توزيع المواقع', locs.map(([k, v]) => `${k}: ${v}`).join(' · '));
        }

        if (page === 'card' || page === 'analysis') {
            const p = currentProject();
            if (!p) return F;
            const e = getScheduleInfo(p);
            add(e.timing === 'متأخر' ? 'bad' : e.timing === 'تأخير بسيط' ? 'warn' : 'ok', 'الموقف الزمني',
                e.timing ? `${e.timing}${e.delayDays ? ' — تأخير متوقع ' + e.delayDays + ' يوم عن النهاية التعاقدية.' : '.'}` : 'لا توجد تواريخ كافية لحساب التأخير.');
            add(p.dev != null && p.dev >= 0 ? 'ok' : 'warn', 'التقدم الفعلي مقابل المخطط',
                `الفعلي ${P1(p.prog)} مقابل المخطط ${P1(p.plan)} — الانحراف ${p.dev == null ? MISSING : (p.dev * 100).toFixed(1) + ' نقطة'}.`);
            add('', 'الموقف المالي (ج.م)', `قيمة العقد الحالية ${p.hasVal ? N(p.cur) : MISSING} ج.م، المبلغ المحصل من قيمة العقد ${p.paidKnown ? N(p.paid) : MISSING} ج.م (${P1(p.pp)})، المتبقي ${N(p.rem)} ج.م.`);
            add(p.cxSt === 'تم صرفه' ? 'ok' : 'warn', 'المستخلص الحالي', `${p.cxSt || MISSING} — رقم ${p.cxNo || MISSING} بقيمة ${N(p.cxVal)} ج.م.`);
            add('', 'الفريق', `عدد أفراد الفريق على المشروع: ${p.n}.`);

            const recs = [];
            if (e.timing === 'متأخر') recs.push('مراجعة أسباب التأخر الزمني ووضع خطة تعويضية للانتهاء.');
            if (p.dev != null && p.dev < -0.05) recs.push('التقدم الفعلي أقل من المخطط بـ 5% أو أكثر — مراجعة جدول الأعمال.');
            if (p.cxSt && p.cxSt !== 'تم صرفه' && p.cxSt !== 'لا يوجد مستخلص') recs.push('متابعة صرف المستخلص الحالي.');
            if (!p.n) recs.push('مراجعة توزيع الفريق على المشروع.');
            add('', 'التوصيات', recs.length ? recs.join(' ') : 'لا توجد ملاحظات عاجلة.');
        }

        if (page === 'team') {
            const E = D.employees || [];
            const by = s => E.filter(e => e.status === s).length;
            add('', 'إجمالي فريق العمل', `${E.length} مهندساً وموظفاً: ${by('على رأس العمل')} على رأس العمل، ${by('إجازة')} في إجازة، ${by('منتهي خدمته')} منتهي الخدمة.`);
            const over = E.filter(e => (e.load || 0) > 1);
            add(over.length ? 'warn' : 'ok', 'نسب التحميل', over.length ? `${over.length} لديهم تحميل أكثر من 100%: ${over.slice(0, 4).map(e => e.name).join('، ')}${over.length > 4 ? ' وغيرهم' : ''}.` : 'لا يوجد تحميل يتجاوز 100%.');
            const low = E.filter(e => (e.load || 0) < 0.5 && (e.status || '') === 'على رأس العمل');
            if (low.length) add('', 'طاقة متاحة', `${low.length} موظفاً لديهم تحميل أقل من 50% (طاقة متاحة للتوزيع).`);
        }

        if (page === 'dist') {
            const X = D.dist || [];
            const E = D.employees || [];
            const projs = new Set(X.map(x => x.project));
            const counts = {};
            const loadByProj = {};
            X.forEach(x => { counts[x.project] = (counts[x.project] || 0) + 1; const v = Number(x.loadTotal); loadByProj[x.project] = (loadByProj[x.project] || 0) + (isFinite(v) ? v : 0); });
            const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
            add('', 'إجمالي فريق العمل', `${E.length} مهندساً وموظفاً مسجلاً في ملف Excel.`);
            add('', 'إجمالي التوزيعات', `${X.length} سطر توزيع على ${projs.size} مشروعاً.`);
            if (top) add('', 'أكبر فريق', `${top[0]} — ${top[1]} فرداً، إجمال تحميل ${(loadByProj[top[0]] * 100).toFixed(1)}%.`);
            // Load balance: projects under 50% (available capacity)
            const under = Object.entries(loadByProj).filter(([, v]) => v < 0.5).map(([pj, v]) => `${pj} (${(v * 100).toFixed(0)}%)`);
            if (under.length) add('', 'سعة متاحة', `مشاريع تحميلها أقل من 50% (يمكن إضافة موظفين): ${under.slice(0, 5).join(' ، ')}.`);
            // Overloaded employees (>100% total across projects)
            const byEmp = {};
            X.forEach(x => { const v = Number(x.loadTotal); byEmp[x.emp] = (byEmp[x.emp] || 0) + (isFinite(v) ? v : 0); });
            const overEmp = Object.entries(byEmp).filter(([, v]) => v > 1).sort((a, b) => b[1] - a[1]);
            if (overEmp.length) add('warn', 'موظفون محملون أكثر من 100%', `${overEmp.length} موظفاً مجموع تحميلهم يتجاوز 100%: ${overEmp.slice(0, 5).map(([k, v]) => `${k} (${(v * 100).toFixed(0)}%)`).join(' ، ')}.`);
            const multi = Object.entries(byEmp).filter(([, v]) => v > 0 && v <= 1).filter(([k]) => X.filter(x => x.emp === k).length > 1).length;
            if (multi) add('', 'موظفون على أكثر من مشروع', `${multi} موظفاً موزعون على عدة مشاريع.`);
            const overLoad = Object.entries(loadByProj).filter(([, v]) => v > 1).map(([pj, v]) => `${pj} (${(v * 100).toFixed(1)}%)`);
            if (overLoad.length) add('warn', 'مشاريع يتجاوز تحميلها 100%', `${overLoad.length} مشروعاً مجموع تحميلها يتجاوز 100%: ${overLoad.slice(0, 5).join(' ، ')}.`);
            // Zero load employees (on headcount but no distribution)
            const distEmps = new Set(X.map(x => x.emp));
            const noDist = E.filter(e => !distEmps.has(e.name));
            if (noDist.length) add('', 'موظفون بدون توزيع', `${noDist.length} موظفاً مسجلاً في فريق العمل بدون أي سطر توزيع (راجع الربط).`);
        }

        if (page === 'ext') {
            const X = D.extracts || [];
            const total = sum(X, x => x.val);
            const paid = X.filter(x => x.paid === 'نعم');
            const sub = X.filter(x => x.sub === 'نعم' && x.paid !== 'نعم');
            const prep = X.filter(x => x.prep === 'نعم' && x.sub !== 'نعم');
            const notPrep = X.filter(x => x.prep !== 'نعم');
            add('', 'إجمالي المستخلصات', `${X.length} مستخلصاً بقيمة ${N(total)} ج.م.`);
            add('ok', 'تم صرفه', `${paid.length} مستخلصاً بقيمة ${N(sum(paid, x => x.val))} ج.م.`);
            add(sub.length ? 'warn' : 'ok', 'بانتظار الصرف', `${sub.length} مستخلصاً تم تقديمه للمالك بقيمة ${N(sum(sub, x => x.val))} ج.م.`);
            add(prep.length ? 'warn' : 'ok', 'قيد الإعداد', `${prep.length} مستخلصاً تم إعداده ولم يُقدَّم بعد.`);
            if (notPrep.length) add('warn', 'لم يُعد بعد', `${notPrep.length} مستخلصاً لم يتم إعداده بعد.`);
        }

        if (page === 'mgmt') {
            const M = D.mgmt || [];
            add('', 'فريق الإدارة', `${M.length} مسؤولاً بالإدارة: ${M.map(x => x.name).join('، ')}.`);
            const counts = {};
            P.forEach(p => { if (p.mgr) counts[p.mgr] = (counts[p.mgr] || 0) + 1; });
            const noMgr = P.filter(p => !p.mgr).length;
            if (noMgr) add('warn', 'مشاريع بدون مسؤول', `${noMgr} مشروعاً بدون «المسؤول بالإدارة».`);
            if (Object.keys(counts).length) add('', 'توزيع المسؤوليات', Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${v}`).join(' · '));
        }

        if (page === 'housing') {
            const H = D.housing || {};
            const k = Object.fromEntries((H.kpis || []).map(x => [x.label, x.value]));
            const sites = H.sites || [];
            const leases = H.leases || [];
            add('', 'ملخص السكن', `${k['عدد الشقق'] ?? MISSING} شقة في ${k['عدد المواقع'] ?? MISSING} مواقع، بإجمالي إيجار سنوي ${N(k['إجمالي الإيجار السنوي (ج.م)'])} ج.م ونسبة إشغال ${k['نسبة الإشغال (%)'] ?? MISSING}%.`);
            const vacant = sites.filter(s => (s.vacant || 0) > 0);
            if (vacant.length) add('warn', 'غرف شاغرة', `${vacant.length} مواقع بها غرف شاغرة: ${vacant.map(s => s.site + ' (' + s.vacant + ')').join('، ')}.`);
            const due = leases.filter(l => /26-12-26|05-05-27|14-10-26|15-10-26|22-10-26|06-11-26|07-12-26|28-01-27|11-02-27/.test(String(l.due || '')));
            add('', 'عقود الإيجار', `${leases.length} عقداً مسجلاً${due.length ? '، منها عقود تستحق دفعة ثانية قريبة' : ''}.`);
            add('', 'الانتقالات', `الانتقالات الممولة من ECG: ${(H.ecgTransport || []).length} بنود بتكلفة ${N(sum(H.ecgTransport || [], x => x.cost))} ج.م — والانتقالات الممولة من المالكين: ${(H.ownerTransport || []).length} بنود.`);
        }

        if (page === 'cars') {
            const C = D.cars || [];
            const byFund = {}, byType = {};
            C.forEach(c => { byFund[c.fund || MISSING] = (byFund[c.fund || MISSING] || 0) + 1; byType[c.type || MISSING] = (byType[c.type || MISSING] || 0) + 1; });
            add('', 'أسطول المركبات', `${C.length} مركبة مسجلة موزعة على ${new Set(C.map(c => c.projectName)).size} مشروعاً/موقعاً.`);
            add('', 'التمويل', Object.entries(byFund).map(([k, v]) => `${k}: ${v}`).join(' · '));
            add('', 'الأنواع', Object.entries(byType).map(([k, v]) => `${k}: ${v}`).join(' · '));
            const noPlate = C.filter(c => !c.plate).length;
            if (noPlate) add('warn', 'بيانات ناقصة', `${noPlate} مركبة بدون رقم لوحة.`);
        }

        if (page === 'ai') {
            const ds = buildAiDataset();
            add('', 'نطاق معرفة المساعد', `المساعد يقرأ ${ds.counts.projects} مشروعاً، ${ds.counts.employees} من فريق العمل، ${ds.counts.dist} سطر توزيع، ${ds.counts.extracts} مستخلصاً، ${ds.counts.housingLeases} عقد إيجار، ${ds.counts.cars} مركبة، ${ds.counts.mgmt} من فريق الإدارة، بالإضافة إلى ${ds.counts.glossary} مصطلحاً من PMP و${ds.counts.materials} نية تدريبية.`);
            add('ok', 'جاهزية Dataset', `تم بناء مجموعة البيانات المحلية (${ds.version}) في ${new Date(ds.generatedAt).toLocaleString('en-GB')}، وتُحدَّث تلقائياً بعد كل استيراد معتمد.`);
            if (importLog) add('', 'آخر تحديث معتمد', `آخر استيراد معتمد بتاريخ ${new Date(importLog.date).toLocaleDateString('en-GB')} — ملف: ${importLog.file || MISSING}.`);
            add('', 'أمثلة أسئلة', 'لخص وضع المشاريع · كم عدد السيارات؟ · ملخص السكن · إيه اللي اتغير في آخر استيراد؟ · ما هو SPI؟');
        }

        if (page === 'guide') {
            add('', 'محتويات قاعدة البيانات', `${P.length} مشروعاً، ${(D.employees || []).length} من فريق العمل، ${(D.dist || []).length} سطر توزيع، ${(D.extracts || []).length} مستخلصاً، ${(D.mgmt || []).length} من فريق الإدارة.`);
            add('', 'طريقة التحديث', 'اضغط «تسجيل الدخول» أعلى الصفحة، ثم من مركز التحكم يمكنك استيراد ملف Excel أو تعديل البيانات مباشرة من «محرر البيانات المباشر». لا يُحفظ أي تغيير قبل الاعتماد أو الحفظ الصريح.');
            if (importLog) add('ok', 'آخر استيراد معتمد', `بتاريخ ${new Date(importLog.date).toLocaleDateString('en-GB')} — ملف: ${importLog.file || MISSING}.`);
            else add('', 'آخر استيراد', 'لم يتم استيراد ملف بعد؛ البيانات المعروضة هي البيانات الأصلية للوحة.');
            add('', 'ملاحظة', 'حد التأخير البسيط الحالي: ' + LIM + ' يوم. يمكن تغييره من ورقة «القوائم» في ملف Excel.');
        }

        return F;
    }

    function renderFindings(list) {
        if (!list.length) return '<div class="em">لا توجد ملاحظات</div>';
        return list.map(f => {
            const levelCls = f.level === 'bad' ? 'border-red' : (f.level === 'warn' ? 'border-amber' : (f.level === 'ok' ? 'border-green' : 'border-blue'));
            return `<div class="finding-card ${levelCls}">
                <div class="finding-head"><span class="finding-title">${esc(f.title)}</span><span class="finding-level ${f.level || 'info'}">${f.level ? (f.level === 'bad' ? '🔴 حرج' : f.level === 'warn' ? '🟡 مراقبة' : f.level === 'ok' ? '🟢 جيد' : 'ℹ️ معلومات') : ''}</span></div>
                <div class="finding-text">${esc(f.text)}</div>
            </div>`;
        }).join('');
    }

    function openAnalysis(page) {
        // Detect current page from hash if not specified
        if (!page) page = location.hash.slice(1) || 'dash';

        const f = analyze(page);
        const p = currentProject();

        // Generate analysis based on page type
        let analysisContent = '';

        switch (page) {
            case 'dash':
                // Analyze dashboard - show KPIs and status
                const dashStatuses = (D.projects || []).reduce((acc, pr) => {
                    acc[pr.timing || 'غير مصنف'] = (acc[pr.timing || 'غير مصنف'] || 0) + 1;
                    return acc;
                }, {});
                const dashTotal = D.projects ? D.projects.length : 0;
                const dashOngoing = D.projects ? D.projects.filter(p => p.status === 'جاري').length : 0;
                const dashLate = D.projects ? D.projects.filter(p => p.timing === 'متأخر').length : 0;

                analysisContent = `
                    <div class="analysis-page-card">
                        <h4>📊 تحليل لوحة التحكم</h4>
                        <div class="kp-row">
                            <div class="k-item">
                                <small>إجمالي المشاريع</small>
                                <b>${dashTotal}</b><span>مشروع</span>
                            </div>
                            <div class="k-item">
                                <small>جاري التنفيذ</small>
                                <b>${dashOngoing}</b><span>مشروع</span>
                            </div>
                            <div class="k-item">
                                <small>متأخر عن الموعد</small>
                                <b>${dashLate}</b><span>مشروع</span>
                            </div>
                        </div>
                        <div style="margin-top:12px">
                            <small>توزيع الموقف الزمني</small>
                            <div style="margin-top:8px">
                                ${Object.entries(dashStatuses).map(([timing, count]) => `<span style="display:block;margin-bottom:4px;color:var(--mu)">${timing}: ${count}</span>`).join('')}
                            </div>
                        </div>
                    </div>
                `;
                break;

            case 'projects':
                // Analyze projects page - show project list status (not all same as dashboard)
                const projTotal = D.projects ? D.projects.length : 0;
                const projOngoing = D.projects ? D.projects.filter(p => p.status === 'جاري').length : 0;
                analysisContent = `
                    <div class="analysis-page-card">
                        <h4>📊 تحليل صفحة المشاريع</h4>
                        <div class="kp-row">
                            <div class="k-item">
                                <small>إجمالي المشاريع</small>
                                <b>${projTotal}</b><span>مشروع</span>
                            </div>
                            <div class="k-item">
                                <small>جاري التنفيذ</small>
                                <b>${projOngoing}</b><span>مشروع</span>
                            </div>
                        </div>
                        <div style="margin-top:12px">
                            <small>ملاحظة: detailed analysis per project available via project cards</div>
                        </div>
                    </div>
                `;
                break;

            case 'card':
                // Analyze card/project details
                const currentProj = currentProject();
                if (currentProj) {
                    analysisContent = `
                        <div class="analysis-page-card">
                            <h4>📊 تحليل ${esc(currentProj.name)}</h4>
                            <div class="kp-row">
                                <div class="k-item">
                                    <small>قيمة العقد</small>
                                    <b>${currentProj.hasVal ? N(currentProj.cur) : MISSING}</b><span>ج.م</span>
                                </div>
                                <div class="k-item">
                                    <small>نسبة الإنجاز</small>
                                    <b>${P1(currentProj.prog)}</b><span>%</span>
                                </div>
                            </div>
                            <div style="margin-top:12px">
                                <small>الموقف الزمني</small>
                                <b>${currentProj.timing || MISSING}</b>
                            </div>
                        </div>
                    `;
                } else {
                    analysisContent = `<div class="em">لا توجد بيانات مشروع</div>`;
                }
                break;

            case 'analysis':
                // Analyze the analysis page itself
                analysisContent = `
                    <div class="analysis-page-card">
                        <h4>📊 تحليل صفحة التحليل</h4>
                        <div class="em">هذه صفحة التحليل تعرض نتائج تحليل المشاريع والبيانات</div>
                    </div>
                `;
                break;

            default:
                // Generic page analysis - show current page info
                analysisContent = `
                    <div class="analysis-page-card">
                        <h4>📊 تحليل الصفحة</h4>
                        <div class="em">جاري تحليل بيانات الصفحة الحالية...</div>
                    </div>
                `;
        }

        openModal(`
            <div class="analysis-modal">
                <div class="analysis-header">
                    <h3 style="margin:0">${analysisContent.includes('تحليل') || analysisContent.includes('تحليل المشروع') || analysisContent.includes('تحليل الصفحة') ? page : '📊 تحليل'} ${page !== 'dash' && page !== 'projects' && page !== 'card' && page !== 'analysis' ? '' : ''}</h3>
                </div>
                ${analysisContent}
                <div class="analysis-actions" style="margin-top:14px;display:flex;gap:8px;justify-content:flex-end">
                    <button class="btn ghost" data-close="1">إغلاق</button>
                </div>
            </div>
        `);
    }

    /* ================= Map, media & project cards ================= */
    function mediaOf(p) {
        return MEDIA[p && p.name] || { approx: true, latlng: null, photos: [], cover_photo: null, note: 'لا توجد إحداثيات مسجلة' };
    }

    function projectCardHTML(p, idx) {
        const m = mediaOf(p);
        const acc = CARD_ACCENTS[(idx || 0) % CARD_ACCENTS.length];
        return `<article class="project-card rich" data-name="${esc(p.name)}" data-code="${esc(p.code || '')}" data-open-modal="${esc(p.name)}" data-go="${esc(p.name)}" style="--acc:${acc};cursor:pointer">
            <div class="pc-media">
                ${m.cover_photo ? `<img loading="lazy" src="${esc(m.cover_photo)}" alt="${esc(p.name)}">` : `<div class="no-photo-placeholder"><span>📍</span><b>${esc(p.loc || 'الساحل الشمالي')}</b><small>في انتظار صور رسمية</small></div>`}
                <div class="pc-overlay"></div>
                <div class="pc-top">${chip(p.status)}${chip(p.timing)}${m.approx ? '' : '<span class="badge pc-verified">موقع مؤكد</span>'}</div>
                <div class="pc-loc">📍 ${esc(p.loc || MISSING)}</div>
            </div>
            <div class="body">
                <div class="eyebrow">${esc(p.code || MISSING)}</div>
                <h4>${esc(p.name)}</h4>
                <p class="pm-line">${esc(p.resident || MISSING)}</p>
                ${p.notes ? `<p class="desc">${esc(p.notes)}</p>` : ''}
                <div class="pc-progress">
                    <div class="pc-prog-head"><span>نسبة الإنجاز الفعلي</span><b>${P1(p.prog)}</b></div>
                    <div class="pc-bar"><i style="width:${Math.min(100, Math.max(0, (p.prog || 0) * 100))}%"></i></div>
                    ${p.plan != null ? `<small>المخطط ${P1(p.plan)} · الانحراف ${p.dev == null ? MISSING : (p.dev >= 0 ? '+' : '') + (p.dev * 100).toFixed(1) + ' نقطة'}</small>` : ''}
                </div>
                <div class="pc-stats">
                    <div><small>قيمة العقد (مليون)</small><b>${p.hasVal ? N(p.cur / 1e6, 1) : MISSING}</b></div>
                    <div><small>المنصرف (مليون)</small><b>${p.paidKnown ? N(p.paid / 1e6, 2) : MISSING}</b></div>
                    <div><small>عدد الفريق</small><b>${p.n || 0}</b></div>
                </div>
                <div class="card-foot"><span class="go-card" data-go="${esc(p.name)}">كارت المشروع</span><span class="go-analysis" data-analyze="analysis" data-proj="${esc(p.name)}">تحليل المشروع</span><span class="go-modal" data-open-modal="${esc(p.name)}">صور وتفاصيل</span></div>
            </div>
        </article>`;
    }

    function openProjectModal(name) {
        const p = D.projects.find(x => x.name === name);
        if (!p) return;
        const m = mediaOf(p);
        const photos = (m.photos || []).slice(0, 8);
        const html = `<button class="modal-x" data-close="1" aria-label="إغلاق">✕</button><div class="modal-grid">
            <div>
                ${m.cover_photo ? `<img class="detail-cover" src="${esc(m.cover_photo)}" alt="${esc(p.name)}">` : '<div class="detail-cover no-photo-placeholder">في انتظار صور رسمية</div>'}
                ${photos.length ? `<div class="detail-gallery">${photos.map(src => `<img loading="lazy" src="${esc(src)}" alt="${esc(p.name)}">`).join('')}</div>` : ''}
                ${m.approx && m.note ? `<p class="meta">${esc(m.note)}</p>` : ''}
            </div>
            <div>
                <div class="eyebrow">${esc(p.code || MISSING)} · ${esc(p.loc || MISSING)}</div>
                <h3 style="margin:4px 0 8px">${esc(p.name)}</h3>
                <p class="muted" style="margin:0">${esc(p.resident || MISSING)}</p>
                <div class="tag-row" style="margin-top:10px">${chip(p.status)}${chip(p.timing)}</div>
                ${p.notes ? `<div class="desc-box"><b>ملاحظات</b><p>${esc(p.notes)}</p></div>` : ''}
                <div class="kp compact">
                    <div class="k"><small>قيمة العقد الحالية</small><b>${p.hasVal ? N(p.cur) : MISSING}</b><span>ج.م</span></div>
                    <div class="k"><small>المنصرف</small><b>${p.paidKnown ? N(p.paid) : MISSING}</b><span>${P1(p.pp)}</span></div>
                    <div class="k"><small>الإنجاز الفعلي</small><b>${P1(p.prog)}</b><span>المخطط ${P1(p.plan)}</span></div>
                    <div class="k"><small>عدد الفريق</small><b>${p.n || 0}</b><span>موقف المستخلص: ${esc(p.cxSt)}</span></div>
                </div>
                <div class="kv" style="margin-top:12px">
                    <span>المالك / العميل</span><b>${esc(p.owner || MISSING)}</b>
                    <span>المهندس المقيم</span><b>${esc(p.resident || MISSING)}</b>
                    <span>المسؤول بالإدارة</span><b>${esc(p.mgr || MISSING)}</b>
                    <span>النهاية التعاقدية</span><b>${DT(p.end)}</b>
                    <span>التأخير المتوقع</span><b>${N(p.delay)} يوم</b>
                </div>
                <div class="modal-actions">
                    <button class="btn" data-go="${esc(p.name)}">فتح كارت المشروع</button>
                    <button class="btn ghost" data-analyze="analysis" data-proj="${esc(p.name)}">تحليل المشروع</button>
                    ${m.latlng ? `<a class="btn ghost" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${m.latlng[0]},${m.latlng[1]}">الموقع على خرائط Google</a>` : ''}
                </div>
            </div>
        </div>`;
        openModal(html);
    }

    function spotlightHTML(p) {
        const m = mediaOf(p);
        return `${m.cover_photo ? `<img loading="lazy" src="${esc(m.cover_photo)}" alt="${esc(p.name)}">` : '<div class="no-photo-placeholder">في انتظار صور رسمية</div>'}
            <div class="spotlight-body">
                <div>
                    <div class="eyebrow">${esc(p.code || MISSING)} · ${esc(p.loc || MISSING)}${m.approx ? ' · موقع تقريبي' : ''}</div>
                    <h3>${esc(p.name)}</h3>
                    <p class="muted">${esc(p.resident || MISSING)}</p>
                    ${p.notes ? `<p class="spot-desc">${esc(p.notes.slice(0, 260))}${p.notes.length > 260 ? '…' : ''}</p>` : ''}
                </div>
                <div class="spotlight-stats">
                    <div class="stat-chip"><div class="k">قيمة العقد</div><div class="v">${p.hasVal ? N(p.cur / 1e6, 1) + ' مليون' : MISSING}</div></div>
                    <div class="stat-chip"><div class="k">الإنجاز</div><div class="v">${P1(p.prog)}</div></div>
                    <div class="stat-chip"><div class="k">الفريق</div><div class="v">${p.n || 0}</div></div>
                    <div class="stat-chip"><div class="k">الحالة</div><div class="v">${esc(p.status || MISSING)}</div></div>
                </div>
                <div class="modal-actions">
                    <button class="btn small" data-open-modal="${esc(p.name)}">صور وتفاصيل</button>
                    <button class="btn ghost small" data-go="${esc(p.name)}">كارت المشروع</button>
                    ${m.latlng ? `<a class="btn ghost small" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${m.latlng[0]},${m.latlng[1]}">الموقع</a>` : ''}
                </div>
            </div>`;
    }

    function mapProjectLabel(name) {
        return String(name || '').replace(/^مشروع\s+/, '').replace(/\s+/g, ' ').trim();
    }

    function mapBlockHTML() {
        const withSpot = D.projects.filter(p => mediaOf(p).latlng);
        const withPhotos = D.projects.filter(p => {
            const m = mediaOf(p);
            return !!m.cover_photo || (m.photos || []).length > 0;
        }).length;
        const approxCount = withSpot.filter(p => mediaOf(p).approx).length;
        const verifiedCount = withSpot.length - approxCount;
        return `<h2 class="sec">خريطة المشاريع وصورها</h2>
        <div class="map-layout">
            <div class="p map-panel">
                <div class="map-controls">
                    <button class="pill-btn${mapMode === 'sat' ? ' active' : ''}" id="mapSat">🛰 صور قمر صناعي</button>
                    <button class="pill-btn${mapMode === 'street' ? ' active' : ''}" id="mapStreet">🗺 خريطة شوارع</button>
                    <select id="mapJump" class="map-jump" aria-label="اذهب إلى مشروع على الخريطة">
                        <option value="">اذهب إلى مشروع…</option>
                        ${withSpot.map(p => `<option value="${esc(p.name)}">${esc(mapProjectLabel(p.name))}${mediaOf(p).approx ? ' (موقع تقريبي)' : ''}</option>`).join('')}
                    </select>
                    <span class="meta">${withSpot.length} مشروعاً على الخريطة · ${withPhotos} بصور · ${verifiedCount} موقعاً مؤكداً · ${approxCount} مواقع تقريبية</span>
                </div>
                <div class="map-view"><div id="ncMap"></div></div>
                <div class="map-project-pills">${withSpot.map(p => {
                    const m = mediaOf(p);
                    const full = mapProjectLabel(p.name);
                    const short = full.length > 32 ? full.slice(0, 31) + '…' : full;
                    return `<button class="pill-btn" data-mapjump="${esc(p.name)}" title="${esc(full)}">${esc(short)}${m.approx ? ' *' : ''}</button>`;
                }).join('')}</div>
                <div class="meta map-hint">اضغط على أي مشروع في القائمة أو على العلامة على الخريطة للانتقال إليه وعرض صوره وتفاصيله، ثم «فتح كارت المشروع» للذهاب إلى كارت المشروع.</div>
            </div>
            <div class="spotlight" id="ncSpot"></div>
        </div>`;
    }

    function syncMapSelection(name) {
        const sel = $('#mapJump');
        if (sel && [...sel.options].some(o => o.value === name)) sel.value = name;
        document.querySelectorAll('[data-mapjump]').forEach(b => b.classList.toggle('active', b.dataset.mapjump === name));
        if (Array.isArray(mapMarkers)) {
            mapMarkers.forEach(mk => {
                if (!mk || !mk._ncName || !mk.setStyle) return;
                const on = mk._ncName === name;
                mk.setStyle({ radius: on ? 11 : 8, weight: on ? 3 : 1.5, color: on ? '#f5c451' : '#e8eefb' });
                if (on && mk.bringToFront) mk.bringToFront();
            });
        }
    }

    function setMapProject(name, fly) {
        const p = D.projects.find(x => x.name === name);
        const box = $('#ncSpot');
        if (!p || !box) return;
        mapSpot = p;
        box.innerHTML = spotlightHTML(p);
        syncMapSelection(p.name);
        const m = mediaOf(p);
        if (fly && mapObj && m.latlng) mapObj.setView(m.latlng, m.approx ? 10 : 11, { animate: false });
    }

    function initMap() {
        const elMap = $('#ncMap');
        if (!elMap) { mapObj = null; return; }
        if (!window.L) { elMap.innerHTML = '<div class="em">مكتبة الخريطة غير متاحة محلياً</div>'; return; }
        const pts = D.projects.map(p => ({ p, m: mediaOf(p) })).filter(x => x.m.latlng);
        if (!pts.length) return;
        if (mapObj && !document.body.contains(mapObj.getContainer())) { mapObj = null; mapMarkers = []; }
        if (!mapObj) {
            mapObj = L.map('ncMap', { scrollWheelZoom: false, zoomControl: true }).setView([30.95, 28.95], 7);
            mapLayers.street = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' });
            mapLayers.sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: 'Tiles © Esri' });
            mapLayers[mapMode].addTo(mapObj);
        }
        mapMarkers.forEach(mk => mapObj.removeLayer(mk));
        mapMarkers = [];
        pts.forEach((x, i) => {
            const col = x.m.approx ? '#f5c451' : '#4da3ff';
            const mk = L.circleMarker(x.m.latlng, {
                radius: 8, color: '#e8eefb', weight: 1.5, fillColor: col, fillOpacity: .9, dashArray: x.m.approx ? '3,2' : null
            }).addTo(mapObj);
            mk._ncName = x.p.name;
            mk.bindTooltip((x.p.name || '') + (x.m.approx ? ' (موقع تقريبي)' : ''), { direction: 'top' });
            mk.bindPopup(`<div style="font-family:Cairo,Tahoma,sans-serif;direction:rtl;text-align:right;min-width:180px"><b>${esc(x.p.name)}</b><br><span style="font-size:12px">${esc(x.p.loc || '')}${x.m.approx ? ' · موقع تقريبي' : ''}</span><br><button type="button" class="btn small" data-go="${esc(x.p.name)}" style="margin-top:6px">فتح كارت المشروع ←</button></div>`);
            mk.on('click', () => setMapProject(x.p.name, false));
            mapMarkers.push(mk);
        });
        const jumpSel = $('#mapJump');
        if (jumpSel) jumpSel.onchange = () => { if (jumpSel.value) setMapProject(jumpSel.value, true); };
        setMapProject((mapSpot && D.projects.some(p => p.name === mapSpot.name)) ? mapSpot.name : pts[0].p.name, false);
        const sw = $('#mapSat'), st = $('#mapStreet');
        const setMode = mode => {
            mapMode = mode;
            if (mapObj.hasLayer(mapLayers.street)) mapObj.removeLayer(mapLayers.street);
            if (mapObj.hasLayer(mapLayers.sat)) mapObj.removeLayer(mapLayers.sat);
            mapLayers[mode].addTo(mapObj);
            sw.classList.toggle('active', mode === 'sat');
            st.classList.toggle('active', mode === 'street');
        };
        sw.onclick = () => setMode('sat');
        st.onclick = () => setMode('street');
        setTimeout(() => { if (mapObj) mapObj.invalidateSize(); }, 80);
    }

    /* ================= Views ================= */
    const V = {};

    V.dash = function (m) {
        const R = D.projects.filter(p => (!DF.status || p.status === DF.status) && (!DF.timing || p.timing === DF.timing));
        const wavg = (f, a = R) => { const t = sum(a, x => x.cur); return t ? sum(a, x => (f(x) || 0) * x.cur) / t : 0; };
        const cnt = (a, f, v) => a.filter(x => f(x) === v).length;
        const st = s => cnt(R, p => p.status, s), tm = s => cnt(R, p => p.timing, s);
        // Dashboard KPI cards match the Excel dashboard view: exclude SouthMED from contract/paid/progress KPIs.
        const southmed = D.projects.find(p => p && p.name && String(p.name).includes('SouthMED'));
        const RFiltered = southmed ? R.filter(p => p !== southmed) : R;
        const tot = sum(RFiltered, p => p.cur), pd = sum(RFiltered, p => p.paid);
        const wp = wavg(p => p.prog, RFiltered), wl = wavg(p => p.plan, RFiltered);
        // The projects table below still shows all rows, so its footer reconciles against all filtered projects.
        const totAll = sum(R, p => p.cur), pdAll = sum(R, p => p.paid);
        const wpAll = wavg(p => p.prog), wlAll = wavg(p => p.plan);
        const mx = a => Math.max(1e-9, ...a);
        const nf = !DF.status && !DF.timing;
        const pendX = (D.extracts || []).filter(x => x.sub === 'نعم' && x.paid !== 'نعم' && R.some(p => p.name === x.project)).length;

        m.innerHTML = pageHead('لوحة متابعة مشاريع إدارة الساحل الشمالي', 'dash') +
            `<div class="tools">
                <select id="fstatus"><option value="">الحالة: الكل</option>${['جاري', 'متوقف', 'منتهي', 'قيد الإعداد'].map(v => `<option${DF.status === v ? ' selected' : ''}>${v}</option>`).join('')}</select>
                <select id="ftiming"><option value="">الموقف الزمني: الكل</option>${['في الموعد', 'تأخير بسيط', 'متأخر', 'متوقف'].map(v => `<option${DF.timing === v ? ' selected' : ''}>${v}</option>`).join('')}</select>
                <button class="btn ghost small" id="fclear">مسح الفلاتر</button>
                <span class="cnt">يعرض ${R.length} من ${D.projects.length} مشروع</span>
            </div>` +
            KP([
                ['عدد المشاريع', R.length, esc(`جاري: ${st('جاري')} | متوقف: ${st('متوقف')} | منتهي: ${st('منتهي')} | قيد الإعداد: ${st('قيد الإعداد')}`), ''],
                ['إجمالي الفريق (مهندسين وموظفين)', N((D.employees || []).length), esc('مسؤولو الإدارة: ' + (D.mgmt || []).length), 'b'],
                ['متوسط نسبة الإنجاز (مرجّح بالقيمة)', P1(wp), esc('المخطط: ' + P1(wl)), 'g'],
                ['قيمة العقود الحالية', N(tot), esc('الأصلية: ' + N(sum(RFiltered, p => p.val) / 1e6, 1) + ' مليون'), ''],
                ['إجمالي المنصرف', N(pd), esc('نسبة المنصرف: ' + P1(tot ? pd / tot : 0) + ' | نسبة المنصرف من العقود'), 'a'],
                ['إجمالي المتبقي', N(tot - pd), esc('مستخلصات مقدمة وبانتظار الصرف: ' + pendX), 'b'],
                ['مشاريع متأخرة', tm('متأخر'), esc('تأخير بسيط: ' + tm('تأخير بسيط') + ' | متوقف: ' + tm('متوقف')), 'r']
            ]) +
            `<p class="small-note kpi-src">المؤشرات محسوبة من جدول المشاريع في الإصدار النشط (${esc((D.meta && D.meta.version) || MISSING)} — تاريخ البيانات ${esc((D.meta && D.meta.updatedAt) || MISSING)}) بعد تطبيق القرارات المعتمدة${nf ? '' : ' — القيم الفرعية معاد حسابها حسب الفلتر الحالي'}. بطاقات KPI أعلاه تستثني SouthMED من إجماليات العقود والمنصرف ونسب الإنجاز (مطابقة لمؤشرات Excel)؛ إجمالي جدول المشاريع أدناه يشمل جميع المشاريع. فروق مؤشرات Excel الداخلية موثقة في تقرير صحة البيانات بلوحة التحكم.</p>` +
            `<h2 class="sec">التحليل والرسوم البيانية</h2>
            <div class="pn">
                ${PN('نسبة الإنجاز الفعلية مقابل المخططة لكل مشروع', hb(R.map(p => ({ l: p.name, go: p.name, v: [p.prog || 0, p.plan || 0] })), 1, P1, ['الفعلي', 'المخطط']))}
                ${PN('قيمة العقد الحالية مقابل المنصرف (مليون ج.م)', hb(R.map(p => ({ l: p.name, go: p.name, v: [p.cur / 1e6, p.paid / 1e6] })), mx(R.map(p => p.cur / 1e6)), v => N(v, 1), ['العقد الحالي', 'المنصرف']))}
                ${PN('الموقف الزمني للمشاريع', dn([{ l: 'في الموعد', v: tm('في الموعد'), c: '#34d399' }, { l: 'تأخير بسيط', v: tm('تأخير بسيط'), c: '#f5c451' }, { l: 'متأخر', v: tm('متأخر'), c: '#ff6b6b' }, { l: 'متوقف', v: tm('متوقف'), c: '#8aa4c8' }]))}
                ${PN('حالة المشاريع', dn(['جاري', 'متوقف', 'منتهي', 'قيد الإعداد'].map((l, i) => ({ l, v: st(l), c: ['#34d399', '#ff6b6b', '#8aa4c8', '#4da3ff'][i] }))))}
                ${PN('موقف المستخلص الحالي', dn([{ l: 'لم يُعد بعد', v: cnt(R, p => p.cxSt, 'لم يُعد بعد'), c: '#ff6b6b' }, { l: 'تم إعداده', v: cnt(R, p => p.cxSt, 'تم إعداده'), c: '#f5c451' }, { l: 'تم تقديمه للمالك', v: cnt(R, p => p.cxSt, 'تم تقديمه للمالك'), c: '#4da3ff' }, { l: 'تم صرفه', v: cnt(R, p => p.cxSt, 'تم صرفه'), c: '#34d399' }]))}
            </div>
            ${mapBlockHTML()}
            <h2 class="sec">بيان المشاريع</h2><div id="g"></div>`;

        $('#fstatus').onchange = e => { DF.status = e.target.value; V.dash(m); };
        $('#ftiming').onchange = e => { DF.timing = e.target.value; V.dash(m); };
        $('#fclear').onclick = () => { DF = { status: '', timing: '' }; V.dash(m); };
        initMap();

        grid($('#g'), [
            C('الكود', p => p.code),
            H('اسم المشروع', p => p.name, p => `<a href="#card" data-go="${esc(p.name)}" style="color:inherit">${esc(p.name)}</a>`, 'n'),
            C('المهندس المقيم', p => p.resident),
            C('المسؤول بالإدارة', p => p.mgr),
            H('الحالة', p => p.status, p => chip(p.status)),
            H('الإنجاز الفعلي', p => p.prog, p => bar(p.prog)),
            H('الإنجاز المخطط', p => p.plan, p => bar(p.plan)),
            C('النهاية التعاقدية', p => p.end, DT),
            C('النهاية المتوقعة', p => p.exp, DT),
            C('التأخير (يوم)', p => p.delay, N),
            C('قيمة العقد الحالية', p => p.hasVal ? p.cur : null, N),
            C('المنصرف', p => p.paid, N),
            C('المتبقي', p => p.rem, N),
            C('مستخلص حالي', p => p.cxNo),
            H('موقف المستخلص', p => p.cxSt, p => chip(p.cxSt)),
            C('قيمة المستخلص', p => p.cxVal, v => N(v || 0)),
            C('الفريق', p => p.n)
        ], R, {
            foot: `<tr><td></td><td class="n">الإجمالي</td><td></td><td></td><td></td><td class="num">${P1(wpAll)}</td><td class="num">${P1(wlAll)}</td><td></td><td></td><td></td><td class="num">${N(totAll)}</td><td class="num">${N(pdAll)}</td><td class="num">${N(totAll - pdAll)}</td><td></td><td></td><td class="num">${N(sum(R, p => p.cxVal))}</td><td class="num">${N(sum(R, p => p.n))}</td></tr>`
        });
    };

    V.projects = function (m) {
        let q = '', fs = '', fl = '';
        m.innerHTML = pageHead('سجل المشاريع والتفاصيل التعاقدية', 'projects') +
            `<div class="tools">
                <input id="pSearch" placeholder="ابحث باسم المشروع أو الكود أو الموقع..." style="flex:1;min-width:220px">
                <select id="pStatus"><option value="">الحالة: الكل</option>${['جاري', 'متوقف', 'منتهي', 'قيد الإعداد'].map(v => `<option>${v}</option>`).join('')}</select>
                <select id="pLoc"><option value="">الموقع: الكل</option>${[...new Set(D.projects.map(p => p.loc).filter(Boolean))].map(v => `<option>${esc(v)}</option>`).join('')}</select>
                <button class="btn ghost small" id="pToggle">${projectView === 'cards' ? 'عرض الجدول التفصيلي' : 'عرض كروت المشاريع'}</button>
                <span class="cnt" id="pCnt"></span>
            </div>
            <div id="pCards" class="project-grid${projectView === 'cards' ? '' : ' hide'}"></div>
            <div id="g" class="${projectView === 'cards' ? 'hide' : ''}"></div>`;

        const drawCards = () => {
            const R = D.projects.filter(p =>
                (!q || norm([p.name, p.code, p.loc, p.owner, p.resident].join(' ')).includes(norm(q))) &&
                (!fs || p.status === fs) && (!fl || p.loc === fl));
            $('#pCards').innerHTML = R.length ? R.map((p, i) => projectCardHTML(p, i)).join('') : '<div class="em">لا توجد مشاريع مطابقة</div>';
            $('#pCnt').textContent = `يعرض ${R.length} من ${D.projects.length} مشروع`;
        };
        $('#pSearch').oninput = e => { q = e.target.value; drawCards(); };
        // Reset q when search is cleared (empty input)
        $('#pSearch').onblur = e => { if (!e.target.value.trim()) { q = ''; drawCards(); } };
        $('#pStatus').onchange = e => { fs = e.target.value; drawCards(); };
        $('#pLoc').onchange = e => { fl = e.target.value; drawCards(); };
        // When project card is clicked, set q to the project name for filtering down
        $('.project-card').on('click', e => {
            const card = e.currentTarget;
            const name = card.dataset.name || '';
            const code = card.dataset.code || '';
            if (name) { q = name; drawCards(); }
        });
        $('#pToggle').onclick = () => { projectView = projectView === 'cards' ? 'table' : 'cards'; V.projects(m); };
        drawCards();
        grid($('#g'), [
            C('كود المشروع', p => p.code),
            H('اسم المشروع', p => p.name, p => esc(p.name), 'n'),
            C('المالك / العميل', p => p.owner),
            C('الموقع', p => p.loc),
            C('المهندس المقيم', p => p.resident),
            C('المسؤول بالإدارة', p => p.mgr),
            H('حالة المشروع', p => p.status, p => chip(p.status)),
            C('البداية التعاقدية', p => p.start, DT),
            C('النهاية التعاقدية', p => p.end, DT),
            C('النهاية المتوقعة', p => p.exp, DT),
            H('الإنجاز الفعلي', p => p.prog, p => bar(p.prog)),
            C('قيمة العقد التعاقدية', p => p.val, v => N(v, 2)),
            C('تعديلات العقد', p => p.adj, v => N(v || 0, 2)),
            C('قيمة العقد الحالية', p => p.cur, v => N(v, 2)),
            C('قيمة المنصرف', p => p.paid, v => N(v, 2)),
            C('قيمة المتبقي', p => p.rem, v => N(v, 2)),
            C('نسبة المنصرف', p => p.pp, P1),
            C('مدة العقد (يوم)', p => p.dur, N),
            C('التأخير المتوقع (يوم)', p => p.delay, N),
            H('موقف الجدول', p => p.timing, p => chip(p.timing)),
            H('الإنجاز المخطط', p => p.plan, p => bar(p.plan)),
            C('الانحراف', p => p.dev, P1),
            C('عدد الفريق', p => p.n),
            C('رقم المستخلص', p => p.cxNo),
            H('موقف المستخلص', p => p.cxSt, p => chip(p.cxSt)),
            C('قيمة المستخلص', p => p.cxVal, v => N(v, 2)),
            C('ملاحظات', p => p.notes)
        ], D.projects, {
            filters: [{ t: 'الحالة', g: p => p.status }, { t: 'الموقع', g: p => p.loc }, { t: 'الموقف الزمني', g: p => p.timing }]
        });
    };

    V.card = function (m) {
        const p = currentProject();
        if (!p) { m.innerHTML = pageHead('كارت المشروع', 'card') + '<div class="em">لا توجد مشاريع</div>'; return; }
        const xs = (DER.ext[p.name] || []).slice().sort((a, b) => a.no - b.no);
        const tm = DER.team[p.name] || [];

        const md = mediaOf(p);
        m.innerHTML = pageHead('كارت المشروع — كل تفاصيل المشروع في صفحة واحدة', 'card') +
            `<div class="tools"><b>اختر المشروع ▼</b><select id="ps" style="flex:1;min-width:220px">${D.projects.map(x => `<option${x.name === p.name ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
            <div class="card-hero">
                ${md.cover_photo ? `<img class="detail-cover" loading="lazy" src="${esc(md.cover_photo)}" alt="${esc(p.name)}">` : '<div class="detail-cover no-photo-placeholder">في انتظار صور رسمية</div>'}
                ${(md.photos || []).length ? `<div class="detail-gallery">${md.photos.slice(1, 5).map(src => `<img loading="lazy" src="${esc(src)}" alt="${esc(p.name)}">`).join('')}</div>` : ''}
                <div class="card-hero-meta">
                    <div class="eyebrow">${esc(p.code || MISSING)} · ${esc(p.loc || MISSING)}${md.approx ? ' · موقع تقريبي' : ''}</div>
                    <h3>${esc(p.name)}</h3>
                    <p class="muted">${esc(p.resident || MISSING)}</p>
                    ${md.latlng ? `<a class="btn ghost small" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${md.latlng[0]},${md.latlng[1]}">📍 الموقع على الخريطة</a>` : ''}
                </div>
            </div>
            <div class="pn">
                ${PN('بيانات المشروع', KV([['كود المشروع', esc(p.code)], ['المالك / العميل', esc(p.owner)], ['الموقع', esc(p.loc)], ['المهندس المقيم', esc(p.resident)], ['المسؤول بالإدارة', esc(p.mgr)], ['حالة المشروع', chip(p.status)], ['ملاحظات', esc(p.notes)]]))}
                ${PN('الموقف الزمني والإنجاز', KV([['البداية التعاقدية', DT(p.start)], ['النهاية التعاقدية', DT(p.end)], ['النهاية المتوقعة', DT(p.exp)], ['مدة العقد (يوم)', N(p.dur)], ['التأخير المتوقع (يوم)', N(p.delay)], ['موقف الجدول', chip(p.timing)], ['نسبة الإنجاز الفعلية', bar(p.prog)], ['نسبة الإنجاز المخططة', bar(p.plan)], ['الانحراف (فعلي − مخطط)', P1(p.dev)]]))}
                ${PN('الموقف المالي (ج.م)', KV([['قيمة العقد التعاقدية', N(p.val, 2)], ['تعديلات العقد', N(p.adj, 2)], ['قيمة العقد الحالية', p.hasVal ? N(p.cur, 2) : MISSING], ['قيمة المنصرف', p.paidKnown ? N(p.paid, 2) : MISSING], ['قيمة المتبقي', N(p.rem, 2)], ['نسبة المنصرف', P1(p.pp)]]))}
            </div>
            <h2 class="sec">موقف المستخلص الحالي (مستخلص الشهر)</h2>
            <div class="p">${KV([['رقم المستخلص', p.cxNo || MISSING], ['شهر المستخلص', esc(p.cx ? p.cx.month : '')], ['قيمة المستخلص (ج.م)', N(p.cxVal, 2)], ['تم إعداده', p.cx ? esc(p.cx.prep || MISSING) : MISSING], ['تم تقديمه للمالك', p.cx ? esc(p.cx.sub || MISSING) : MISSING], ['تم صرفه', p.cx ? esc(p.cx.paid || MISSING) : MISSING], ['الموقف', chip(p.cxSt)]])}</div>
            <h2 class="sec">الرسوم البيانية</h2>
            <div class="pn">
                ${PN('المنصرف مقابل المتبقي', dn([{ l: 'المنصرف', v: p.paid, c: '#2e9e5b' }, { l: 'المتبقي', v: p.rem, c: '#8aa4c8' }]))}
                ${PN('الإنجاز الفعلي مقابل المخطط', hb([{ l: 'الإنجاز', v: [p.prog || 0, p.plan || 0] }], 1, P1, ['الفعلي', 'المخطط']))}
                ${PN('قيم آخر 12 مستخلص', xs.length ? hb(xs.slice(-12).map(x => ({ l: 'مستخلص ' + x.no, v: [x.val || 0] })), Math.max(...xs.map(x => x.val || 0)), N, ['القيمة']) : '<div class="em">لا توجد مستخلصات</div>')}
            </div>
            <h2 class="sec">سجل آخر 12 مستخلص</h2><div id="gx"></div>
            <h2 class="sec">فريق العمل بالمشروع — عدد الفريق: ${tm.length}</h2><div id="gt"></div>`;

        $('#ps').onchange = e => { CUR = e.target.value; V.card(m); };

        grid($('#gx'), [
            C('رقم', x => x.no),
            C('الشهر', x => x.month, DT),
            C('القيمة (ج.م)', x => x.val, N),
            C('إعداد', x => x.prep),
            C('تقديم', x => x.sub),
            C('صرف', x => x.paid),
            H('الموقف', x => x.paid, x => chip(x.paid === 'نعم' ? 'تم صرفه' : x.sub === 'نعم' ? 'تم تقديمه للمالك' : x.prep === 'نعم' ? 'تم إعداده' : 'لم يُعد بعد'))
        ], xs.slice(-12), { empty: 'لا توجد مستخلصات مسجلة لهذا المشروع' });

        grid($('#gt'), [
            C('م', r => r.i),
            H('الاسم الكامل', r => r.emp, r => esc(r.emp), 'n'),
            C('رقم الشركة', r => DER.E[r.emp] ? DER.E[r.emp].co : null),
            C('سنة التخرج', r => DER.E[r.emp] ? DER.E[r.emp].grad : null),
            C('التخصص', r => DER.E[r.emp] ? DER.E[r.emp].spec : null),
            C('الوظيفة الحالية', r => DER.E[r.emp] ? DER.E[r.emp].job : null),
            C('نسبة التحميل', r => DER.E[r.emp] ? DER.E[r.emp].load : null, P1)
        ], tm.map((d, i) => ({ ...d, i: i + 1 })), { filters: [{ t: 'الوظيفة', g: r => (DER.E[r.emp] || {}).job }, { t: 'التخصص', g: r => (DER.E[r.emp] || {}).spec }] });
    };

    V.analysis = function (m) {
        const p = currentProject();
        if (!p) { m.innerHTML = pageHead('تحليل المشروع', 'analysis') + '<div class="em">لا توجد مشاريع</div>'; return; }
        const e = getScheduleInfo(p);
        const xs = (DER.ext[p.name] || []).slice().sort((a, b) => a.no - b.no);
        const tm = DER.team[p.name] || [];

        m.innerHTML = pageHead('تحليل المشروع — المؤشرات والتوصيات', 'analysis') +
            `<div class="tools"><b>اختر المشروع ▼</b><select id="ps" style="flex:1;min-width:220px">${D.projects.map(x => `<option${x.name === p.name ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>` +
            KP([
                ['الموقف الزمني', e.timing || MISSING, 'تصنيف الجدول من قاعدة البيانات', e.timing === 'متأخر' ? 'bad' : e.timing === 'تأخير بسيط' ? 'warn' : 'ok'],
                ['التقدم الفعلي', P1(p.prog), 'نسبة الإنجاز المسجلة', ''],
                ['التقدم المخطط', P1(p.plan), 'نسبة الإنجاز المخطط لها', ''],
                ['الانحراف (نقطة)', p.dev == null ? MISSING : (p.dev * 100).toFixed(1) + ' نقطة', 'الفعلي ناقص المخطط', p.dev != null && p.dev >= 0 ? 'g' : (p.dev != null ? 'r' : '')],
                ['تاريخ النهاية التعاقدية', DT(p.end), 'الموعد التعاقدي للانتهاء', ''],
                ['تاريخ النهاية المتوقعة', DT(p.exp), 'الموعد المتوقع فعلياً', ''],
                ['أيام التأخير', e.delayDays != null ? N(e.delayDays) + ' يوم' : MISSING, 'التأخير عن الموعد التعاقدي', ''],
                ['المستخلص الحالي', p.cxSt || MISSING, `رقم ${p.cxNo || MISSING} بقيمة ${N(p.cxVal)} ج.م`, p.cxSt === 'تم صرفه' ? 'ok' : 'warn']
            ]) +
            `<div class="tools" style="margin:8px 0"><button class="btn gold" id="advAnalysisBtn">🔍 تحليل متقدم (KPI + توصيات)</button></div>\n            <div id="advAnalysisOut"></div>\n            <p class="small-note">التحليل محسوب مباشرة من بيانات الإصدار النشط في قاعدة البيانات — مكتب استشاري للجهة المالكه، لا توجد حسابات تكلفة أو CPI.</p>
            <h2 class="sec">الموقف المالي — من منظور استشاري</h2>
            <div class="pn">
                ${PN('قيم العقد والسداد', KV([
                    ['قيمة العقد الحالية', p.hasVal ? N(p.cur, 2) : MISSING, 'ج.م'],
                    ['المبلغ المحصل من قيمة العقد', p.paidKnown ? N(p.paid, 2) : MISSING, 'ج.م'],
                    ['المتبقي من قيمة العقد', N(p.rem, 2), 'ج.م'],
                    ['نسبة السداد من العقد', P1(p.pp), ''],
                    ['موقف المستخلص', chip(p.cxSt), '']
                ]))}
            </div>
            <h2 class="sec">التحليل والتوصيات</h2><div id="an">${renderFindings(analyze('analysis'))}</div>
            <h2 class="sec">بيانات المشروع</h2>
            <div class="pn">
                ${PN('بيانات عامة', KV([['كود المشروع', esc(p.code)], ['المالك / العميل', esc(p.owner)], ['الموقع', esc(p.loc)], ['المهندس المقيم', esc(p.resident)], ['المسؤول بالإدارة', esc(p.mgr)], ['حالة المشروع', chip(p.status)]]))}
                ${PN('الموقف الزمني والإنجاز', KV([['البداية التعاقدية', DT(p.start)], ['النهاية التعاقدية', DT(p.end)], ['النهاية المتوقعة', DT(p.exp)], ['مدة العقد (يوم)', N(p.dur)], ['التأخير المتوقع (يوم)', N(p.delay)], ['موقف الجدول', chip(p.timing)], ['التقدم الفعلي', bar(p.prog)], ['التقدم المخطط', bar(p.plan)], ['الانحراف', P1(p.dev)]]))}
            </div>
            <h2 class="sec">موقف المستخلصات</h2>
            <div id="gx"></div>
            <h2 class="sec">فريق العمل بالمشروع — عدد الفريق: ${tm.length}</h2><div id="gt"></div>`;

        $('#ps').onchange = e => { CUR = e.target.value; V.analysis(m); };
        const advBtn = $('#advAnalysisBtn');
        if (advBtn) {
            advBtn.onclick = () => {
                const p = currentProject();
                if (!p) return;
                const e = getScheduleInfo(p);
                const recs = [];
                if (e.timing === 'متأخر') recs.push('مراجعة أسباب التأخر الزمني ووضع خطة تعويضية للانتهاء.');
                if (p.dev != null && p.dev < -0.05) recs.push('التقدم الفعلي أقل من المخطط بـ 5% أو أكثر — مراجعة جدول الأعمال.');
                if (p.cxSt && p.cxSt !== 'تم صرفه' && p.cxSt !== 'لا يوجد مستخلص') recs.push('متابعة صرف المستخلص الحالي.');
                if (!p.n) recs.push('مراجعة توزيع الفريق على المشروع.');
                if (p.pp != null && p.pp < 0.5) recs.push('نسبة السداد أقل من 50% — متابعة التحصيل (Consultant monitoring only).');
                const html = `
                    <div class=\"analysis-modal\">
                        <h3>🔍 تحليل متقدم — ${esc(p.name)}</h3>
                        <div class=\"kp-row\">
                            <div class=\"k-item\"><small>قيمة العقد</small><b>${p.hasVal ? N(p.cur) : MISSING}</b><span>ج.م</span></div>
                            <div class=\"k-item\"><small>المنصرف</small><b>${p.paidKnown ? N(p.paid) : MISSING}</b><span>${P1(p.pp)}</span></div>
                            <div class=\"k-item\"><small>الإنجاز الفعلي</small><b>${P1(p.prog)}</b><span>المخطط ${P1(p.plan)}</span></div>
                            <div class=\"k-item\"><small>أيام التأخير</small><b>${e.delayDays != null ? N(e.delayDays) : MISSING}</b><span>يوم</span></div>
                        </div>
                        <h4 style=\"margin-top:14px\">📌 توصيات</h4>
                        <div class=\"analysis-actions-list\"><ul>${recs.map(r => '<li>' + esc(r) + '</li>').join('')}</ul></div>
                        <div class=\"analysis-actions\" style=\"margin-top:14px;display:flex;gap:8px;justify-content:flex-end\">
                            <button class=\"btn ghost\" data-close=\"1\">إغلاق</button>
                        </div>
                    </div>`;
                openModal(html);
            };
        }

        grid($('#gx'), [
            C('رقم', x => x.no),
            C('الشهر', x => x.month, DT),
            C('القيمة (ج.م)', x => x.val, N),
            C('إعداد', x => x.prep),
            C('تقديم', x => x.sub),
            C('صرف', x => x.paid),
            H('الموقف', x => x.paid, x => chip(x.paid === 'نعم' ? 'تم صرفه' : x.sub === 'نعم' ? 'تم تقديمه للمالك' : x.prep === 'نعم' ? 'تم إعداده' : 'لم يُعد بعد'))
        ], xs.slice(-12), { empty: 'لا توجد مستخلصات مسجلة لهذا المشروع' });

        grid($('#gt'), [
            C('م', r => r.i),
            H('الاسم الكامل', r => r.emp, r => esc(r.emp), 'n'),
            C('رقم الشركة', r => DER.E[r.emp] ? DER.E[r.emp].co : null),
            C('سنة التخرج', r => DER.E[r.emp] ? DER.E[r.emp].grad : null),
            C('التخصص', r => DER.E[r.emp] ? DER.E[r.emp].spec : null),
            C('الوظيفة الحالية', r => DER.E[r.emp] ? DER.E[r.emp].job : null),
            C('نسبة التحميل', r => DER.E[r.emp] ? DER.E[r.emp].load : null, P1)
        ], tm.map((d, i) => ({ ...d, i: i + 1 })), { filters: [{ t: 'الوظيفة', g: r => (DER.E[r.emp] || {}).job }, { t: 'التخصص', g: r => (DER.E[r.emp] || {}).spec }] });
    };

    V.team = function (m) {
        m.innerHTML = pageHead(`سجل المهندسين والموظفين — ${(D.employees || []).length}`, 'team') + '<div id="g"></div>';
        grid($('#g'), [
            C('كود الموظف', e => e.id),
            H('الاسم الكامل', e => e.name, e => esc(e.name), 'n'),
            C('رقم الشركة', e => e.co),
            C('سنة التخرج', e => e.grad),
            C('التخصص', e => e.spec),
            C('الوظيفة الحالية', e => e.job),
            H('الحالة', e => e.status, e => chip(e.status)),
            C('إجمالي نسبة التحميل', e => e.load, P1),
            C('عدد المشاريع', e => e.cnt),
            H('موقف التحميل', e => e.lstat, e => chip(e.lstat)),
            C('ملاحظات', e => e.notes)
        ], D.employees || [], {
            filters: [{ t: 'الوظيفة', g: e => e.job }, { t: 'التخصص', g: e => e.spec }, { t: 'الحالة', g: e => e.status }, { t: 'موقف التحميل', g: e => e.lstat }]
        });
    };

    V.dist = function (m) {
        const Dist = D.dist || [];
        const E = D.employees || [];
        const totalEmp = E.length;
        const totalRows = Dist.length;
        // Deduplicate project names using norm() so Arabic spacing variants don't show as duplicates
        const seenProj = new Set();
        const projNames = [];
        Dist.forEach(d => { const n = norm(d.project || ''); if (n && !seenProj.has(n)) { seenProj.add(n); projNames.push(d.project); } });
        projNames.sort();

        /* ================= DATA CONTROLLER =================
           no field is displayed unless verified present.
           pct is NULL for all 303 distribution rows in the canonical dataset — never read it.
           loadTotal is the employee's TOTAL load across ALL projects (not per-project).
           If loadTotal is missing, we show "غير متوفر" instead of inventing 0. */
        const loadOf = d => { const v = Number(d.loadTotal); return isFinite(v) && v !== 0 ? v : null; };
        const loadFmt = v => v == null ? MISSING : P1(v);

        // Employee -> all distribution rows (for shared-project analysis)
        const empAll = {};
        Dist.forEach(d => { if (d.emp) (empAll[d.emp] = empAll[d.emp] || []).push(d); });
        const empTotalLoad = {};
        Object.entries(empAll).forEach(([emp, rows]) => {
            const sum = rows.reduce((a, d) => { const v = loadOf(d); return a + (v == null ? 0 : v); }, 0);
            empTotalLoad[emp] = sum > 0 ? sum : null;
        });
        const empProjectCount = {};
        Object.entries(empAll).forEach(([emp, rows]) => {
            const projects = new Set(rows.map(d => d.project).filter(Boolean));
            empProjectCount[emp] = projects.size;
        });

        // Project load map: rows per project, count of employees, average loadTotal (NOT a sum — loadTotal is per-employee total)
        const loadByProj = {};
        Dist.forEach(d => {
            if (!d.project) return;
            if (!loadByProj[d.project]) loadByProj[d.project] = { rows: [], empCount: 0, totalLoad: 0, verified: true };
            loadByProj[d.project].rows.push(d);
            loadByProj[d.project].empCount++;
            const v = loadOf(d);
            if (v == null) loadByProj[d.project].verified = false;
            loadByProj[d.project].totalLoad += (v == null ? 0 : v);
        });
        Object.values(loadByProj).forEach(l => { l.avgLoad = l.empCount ? l.totalLoad / l.empCount : 0; });

        // ============ SINGLE FILTER: project select dropdown ============
        const projSelect = `<select id="distProj" style="padding:7px 10px;border-radius:10px;border:1px solid var(--bd);background:#173f7d;color:var(--tx);font-family:Cairo,Tahoma,sans-serif;font-size:13px">
            <option value="">اختر مشروعاً لعرض لوحته التفصيلية…</option>
            ${projNames.map(pn => `<option>${esc(pn)}</option>`).join('')}
        </select>`;

        m.innerHTML = pageHead(`توزيع الفريق على المشاريع ونسب التحميل — ${totalRows} سطر`, 'dist') +
            `<div class="p dist-tools" style="margin:8px 0 14px;display:flex;flex-wrap:wrap;gap:10px;align-items:center">
                <label style="font-size:12px;color:var(--mu);margin:0">المشروع:</label>
                ${projSelect}
                <span class="cnt" style="font-size:12px;color:var(--mu)">${totalRows} سطر توزيع · ${projNames.size} مشروعاً · ${totalEmp} موظفاً</span>
            </div>
            <div id="distBoard"></div>
            <div id="g"></div>`;

        const board = $('#distBoard');
        const sel = $('#distProj');

        // Render project board: employees + their total load across ALL projects (reads loadTotal only)
        const renderBoard = (name) => {
            if (!name) {
                board.innerHTML = `<div class="callout info" style="text-align:right">
                    <b>اختر مشروعاً من القائمة أعلاه لعرض لوحته:</b> عدد الموظفين، متوسط تحميلهم التراكمي، والمشاريع الأخرى التي يعمل عليها كل موظف.
                </div>
                <h3 class="sec" style="margin-top:14px">نظرة سريعة على توزيع التحميل حسب المشروع</h3>
                <div style="display:flex;flex-wrap:wrap;gap:8px">${projNames.map(pn => {
                    const l = loadByProj[pn];
                    const cls = l.avgLoad >= 0.8 ? 'warn' : 'ok';
                    return `<div class="proj-chip ${cls}" style="cursor:default">
                        <div style="font-size:12px;color:var(--mu);margin-bottom:2px">${esc(pn)}</div>
                        <div style="display:flex;align-items:center;gap:6px"><b style="font-size:13px">${l.empCount} موظف</b><span style="font-size:12px;color:var(--mu)">| متوسط تحميل الموظف ${(l.avgLoad*100).toFixed(1)}%</span></div>
                        <div style="height:5px;background:#0d2650;border-radius:3px;margin-top:4px;overflow:hidden"><div style="height:100%;width:${Math.min(l.avgLoad*100,100)}%;background:${cls==='bad'?'#e85d5d':cls==='warn'?'#f5c451':'#4caf50'}"></div></div>
                    </div>`;
                }).join('')}</div>`;
                return;
            }
            const l = loadByProj[name];
            if (!l) { board.innerHTML = '<div class="em">لا توجد بيانات لهذا المشروع.</div>'; return; }

            const status = l.avgLoad >= 0.8 ? 'تحميل عالي' : (l.avgLoad >= 0.5 ? 'متوازن' : 'تحميل خفيف');
            const statusCls = l.avgLoad >= 0.8 ? 'warn' : 'ok';

            // For each employee in this project: show their total load across ALL projects + which other projects
            const empRows = l.rows.map(d => {
                const totalLoad = empTotalLoad[d.emp] || null;
                const projectCount = empProjectCount[d.emp] || 1;
                const otherRows = (empAll[d.emp] || []).filter(x => x.project !== name);
                const otherHtml = otherRows.length ? `<div style="font-size:11px;color:var(--mu);margin-top:2px">يعمل أيضاً على: ${otherRows.map(x => `${esc(x.project)} ${loadFmt(loadOf(x))}`).join(' ، ')}</div>` : '';
                const totalPc = totalLoad == null ? 'bad' : (totalLoad > 1 ? 'bad' : (totalLoad >= 0.8 ? 'warn' : 'ok'));
                return `<tr>
                    <td class="n">${esc(d.emp)}</td>
                    <td class="num">${esc(d.role || '—')}</td>
                    <td class="num">${projectCount} مشروع</td>
                    <td class="num ${totalPc}"><b>${totalLoad==null?'غير متوفر':P1(totalLoad)}</b> ${totalLoad==null?'<span style="color:#888">(بيانات ناقصة)</span>':totalHtmlNote(totalLoad)}</td>
                    <td class="num">${esc((DER.E[d.emp]||{}).job||'—')}</td>
                    ${otherHtml ? `<td style="font-size:11px;color:var(--mu);max-width:240px">${otherHtml}</td>` : '<td>—</td>'}
                </tr>`;
            }).join('');

            const sharedEmpCount = l.rows.filter(d => (empAll[d.emp] || []).length > 1).length;

            board.innerHTML = `
                <div class="p proj-board" style="border:1px solid var(--bd);border-radius:12px;background:#0d2650;margin-bottom:14px">
                    <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;margin-bottom:10px">
                        <div>
                            <h2 style="margin:0 0 4px;font-size:18px">${esc(name)}</h2>
                            <div style="font-size:12.5px;color:var(--mu)">لوحة توزيع الفريق — موظفو المشروع وتحملاتهم التراكمية</div>
                        </div>
                        <span class="chip ${statusCls}" style="padding:6px 10px;border-radius:999px;font-size:12px">${status}</span>
                    </div>
                    <div class="kp" style="gap:10px">
                        <div class="k ok"><small>عدد الموظفين على المشروع</small><b>${l.empCount}</b></div>
                        <div class="k ${statusCls}"><small>متوسط التحميل التراكمي لكل موظف</small><b>${(l.avgLoad*100).toFixed(1)}%</b></div>
                        <div class="k ${l.verified?'ok':'bad'}"><small>بيانات التحميل مكتملة</small><b>${l.verified ? 'نعم' : 'ناقصة'}</b></div>
                        <div class="k ${sharedEmpCount>0?'warn':'ok'}"><small>موظفون يعملون على أكثر من مشروع</small><b>${sharedEmpCount}</b></div>
                        <div class="k ${statusCls}"><small>حالة التحميل</small><b>${status}</b></div>
                    </div>
                    <h3 class="sec" style="margin:12px 0 6px">موظفو المشروع — تحميل كل موظف تراكمياً (جميع المشاريع)</h3>
                    <p class="small-note" style="margin:0 0 6px">المحفوظ في قاعدة البيانات هو "إجمالي تحميل الموظف عبر جميع المشاريع" (loadTotal)، وليس نسبة لكل مشروع على حدة. يظهر هنا مجموع تحميل كل موظف والمشاريع الأخرى التي يعمل عليها. لا تُعرض أي قيمة مبتكرة — البيانات من الحقل loadTotal الفعلي.</p>
                    <div class="tw" style="margin-top:6px"><table><thead><tr><th>اسم الموظف</th><th>الدور في المشروع</th><th>عدد المشاريع العاملة بها</th><th>المجموع التراكمي للتحميل</th><th>الوظيفة الحالية</th><th>المشاريع الأخرى والتحميل فيها</th></tr></thead><tbody>${empRows}</tbody></table></div>
                </div>`;
        };

        // Grid column definition (reused when project filter changes)
        const distCols = [
            H('المشروع', d => d.project, d => esc(d.project), 'n'),
            H('اسم الموظف / المهندس', d => d.emp, d => esc(d.emp), 'n'),
            C('الوظيفة الحالية', d => (DER.E[d.emp] || {}).job),
            C('الدور في المشروع', d => d.role),
            C('إجمالي تحميل الموظف (كل المشاريع)', d => empTotalLoad[d.emp], loadFmt),
            C('ملاحظات', d => d.notes)
        ];

        const distFilters = [{ t: 'الوظيفة', g: d => (DER.E[d.emp] || {}).job }];

        // Normalized project matching for Arabic names (handles spacing/encoding differences)
        const normProj = p => norm(p || '');
        const projNormMap = {};
        Dist.forEach(d => { if (d.project) projNormMap[normProj(d.project)] = d.project; });

        // Simple filter: when project changes, filter grid rows by selected project
        let distCurrentRows = Dist;
        const cntEl = document.querySelector('.cnt');
        const renderGrid = (rows) => {
            grid($('#g'), distCols, rows, { filters: distFilters });
            if (cntEl) cntEl.textContent = `${rows.length} سطر توزيع · ${projNames.size} مشروعاً · ${totalEmp} موظفاً`;
        };

        sel.onchange = () => {
            const name = sel.value;
            renderBoard(name);
            if (name) {
                const target = normProj(name);
                distCurrentRows = Dist.filter(d => d.project && normProj(d.project) === target);
            } else {
                distCurrentRows = Dist;
            }
            renderGrid(distCurrentRows);
        };

        renderGrid(Dist);
        renderBoard('');
    };
    function totalHtmlNote(v) {
        return v > 1 ? '<span style="color:#e85d5d">(تجاوز 100%)</span>' : (v >= 0.8 ? '<span style="color:#f5c451">(تحميل عالٍ)</span>' : '');
    }

    function totalHtmlNote(v) {
        return v > 1 ? '<span style="color:#e85d5d">(تجاوز 100%)</span>' : (v >= 0.8 ? '<span style="color:#f5c451">(تحميل عالٍ)</span>' : '');
    }

    V.ext = function (m) {
        const st = x => x.paid === 'نعم' ? 'تم صرفه' : x.sub === 'نعم' ? 'تم تقديمه للمالك' : x.prep === 'نعم' ? 'تم إعداده' : 'لم يُعد بعد';
        m.innerHTML = pageHead('سجل المستخلصات الشهرية', 'ext') + '<div id="g"></div>';
        grid($('#g'), [
            C('المشروع', x => x.project, null, 'n'),
            C('رقم المستخلص', x => x.no),
            C('شهر المستخلص', x => x.month, DT),
            C('قيمة المستخلص (ج.م)', x => x.val, N),
            C('تم إعداده؟', x => x.prep),
            C('تاريخ الإعداد', x => x.prepDate, DT),
            C('تم تقديمه للمالك؟', x => x.sub),
            C('تاريخ التقديم', x => x.subDate, DT),
            C('تم صرفه؟', x => x.paid),
            C('تاريخ الصرف', x => x.paidDate, DT),
            H('الموقف', x => st(x), x => chip(st(x))),
            C('ملاحظات', x => x.notes)
        ], D.extracts || [], { empty: 'لا توجد مستخلصات مسجلة حالياً في قاعدة البيانات', filters: [{ t: 'الموقف', g: x => st(x) }] });
    };

    V.mgmt = function (m) {
        const OFC = (D.officials && D.officials.length) ? D.officials : (D.projects || []).map(p => {
            const mg = (D.mgmt || []).find(x => x.name === p.mgr) || {};
            return { 'كود المشروع': p.code || '', 'اسم المشروع': p.name, 'الموقع': p.loc || '', 'حالة المشروع': p.status || '', 'المسؤول بالإدارة': p.mgr || '', 'وظيفته': mg.job || '', 'المهندس المقيم': p.resident || '', 'عدد الفريق': p.n };
        });
        m.innerHTML = pageHead('فريق إدارة الساحل الشمالي', 'mgmt') + '<div id="g"></div><h2 class="sec">المسؤولون عن إدارة المشاريع وبياناتهم</h2><p class="small-note kpi-src">مطابق لورقة «مسؤولو المشاريع» في ملف Excel — بيانات الاتصال الشخصية غير منشورة في اللوحة العامة.</p><div id="g2"></div>';
        grid($('#g'), [
            C('الكود', x => x.code),
            H('الاسم', x => x.name, x => esc(x.name), 'n'),
            C('الوظيفة', x => x.job),
            C('نطاق المسؤولية', x => x.scope),
            C('رقم الشركة', x => x.co),
            C('عدد المشاريع المسؤول عنها', x => x.cnt),
            C('ملاحظات', x => x.notes)
        ], D.mgmt || []);
        grid($('#g2'), [
            C('كود المشروع', p => p['كود المشروع']),
            H('اسم المشروع', p => p['اسم المشروع'], p => esc(p['اسم المشروع']), 'n'),
            C('الموقع', p => p['الموقع']),
            H('حالة المشروع', p => p['حالة المشروع'], p => chip(p['حالة المشروع'])),
            C('المسؤول بالإدارة', p => p['المسؤول بالإدارة']),
            C('وظيفته', p => p['وظيفته']),
            C('المهندس المقيم', p => p['المهندس المقيم']),
            C('عدد الفريق', p => p['عدد الفريق'])
        ], OFC, { filters: [{ t: 'الحالة', g: p => p['حالة المشروع'] }] });
    };

    V.housing = function (m) {
        const HS = D.housing || {};
        const kpis = (HS.kpis || []).map(k => [k.label, N(k.value), k.label.includes('الإيجار') ? 'ج.م سنوياً' : k.label.includes('نسبة') ? 'من إجمالي الغرف' : 'وحدة', k.label.includes('الإيجار') ? 'a' : '']);
        const rent = HS.rentByDept || [], sites = HS.sites || [], leases = HS.leases || [];
        m.innerHTML = pageHead('الإستراحات — السكن والمعلومات العقارية', 'housing') +
            KP(kpis) +
            `<h2 class="sec">الإيجار السنوي حسب القسم</h2>
            <div class="pn">
                ${PN('توزيع الإيجار (ج.م)', rent.length ? hb(rent.map(r => ({ l: r.dept, v: [r.rent || 0] })), Math.max(...rent.map(r => r.rent || 0), 1), N, ['الإيجار']) : '<div class="em">لا توجد بيانات</div>')}
            </div>
            <div id="gRent"></div>
            <h2 class="sec">إشغال المواقع والغرف</h2><div id="gSites"></div>
            <h2 class="sec">عقود الإيجار</h2><div id="gLeases"></div>
            <h2 class="sec">${esc(HS.ecgTitle || 'الانتقالات الممولة من ECG')}</h2><div id="gEcgT"></div>
            <h2 class="sec">${esc(HS.ownerTitle || 'الانتقالات الممولة من المالكين')}</h2><div id="gOwnT"></div>`;

        grid($('#gRent'), [
            C('القسم', r => r.dept, null, 'n'),
            C('الإيجار السنوي (ج.م)', r => r.rent, N),
            C('النسبة (%)', r => r.share, v => v == null ? MISSING : N(v, 1))
        ], rent, { foot: `<tr><td class="n">الإجمالي</td><td class="num">${N(sum(rent, r => r.rent))}</td><td class="num">${N(sum(rent, r => r.share), 1)}</td></tr>` });

        grid($('#gSites'), [
            C('الموقع', r => r.site, null, 'n'),
            C('إجمالي الغرف', r => r.total, N),
            C('غرف مشغولة', r => r.occupied, N),
            C('غرف شاغرة', r => r.vacant, N),
            H('نسبة الإشغال', r => r.occupancy, r => bar((r.occupancy || 0) / 100))
        ], sites, { foot: `<tr><td class="n">الإجمالي</td><td class="num">${N(sum(sites, r => r.total))}</td><td class="num">${N(sum(sites, r => r.occupied))}</td><td class="num">${N(sum(sites, r => r.vacant))}</td><td></td></tr>` });

        grid($('#gLeases'), [
            C('الموقع', r => r.site, null, 'n'),
            C('المالك', r => r.owner, null, 'n'),
            C('العقد (ج.م)', r => r.contract, N),
            C('من', r => r.from),
            C('إلى', r => r.to),
            C('الدفعة الثانية', r => r.secondPayment),
            C('تستحق', r => r.due)
        ], leases);

        grid($('#gEcgT'), [
            C('المشروع', r => r.project, null, 'n'),
            C('المركبات', r => r.vehicles, null, 'n'),
            C('الأيام', r => r.days),
            C('التكلفة (ج.م)', r => r.cost, N),
            C('الحصة (%)', r => r.share, v => v == null ? MISSING : N(v, 1))
        ], HS.ecgTransport || [], { foot: `<tr><td class="n">الإجمالي</td><td></td><td></td><td class="num">${N(sum(HS.ecgTransport || [], r => r.cost))}</td><td class="num">${N(sum(HS.ecgTransport || [], r => r.share), 1)}</td></tr>` });

        grid($('#gOwnT'), [
            C('المشروع', r => r.project, null, 'n'),
            C('المركبات', r => r.vehicles, null, 'n'),
            C('العدد', r => r.count, N)
        ], HS.ownerTransport || [], { foot: `<tr><td class="n">الإجمالي</td><td></td><td class="num">${N(sum(HS.ownerTransport || [], r => r.count))}</td></tr>` });
    };

    V.cars = function (m) {
        const CAR = D.cars || [];
        const cnt = f => CAR.filter(f).length;
        m.innerHTML = pageHead(`بيان تشغيل المركبات والسيارات — ${CAR.length} مركبة`, 'cars') +
            KP([
                ['إجمالي المركبات', CAR.length, `موزعة على ${new Set(CAR.map(c => c.projectName)).size} مشروعاً/موقعاً`, ''],
                ['على حساب ECG', cnt(c => norm(c.fund) === 'ecg'), 'من إجمالي الأسطول', 'b'],
                ['على حساب المالك', cnt(c => norm(c.fund) !== 'ecg' && norm(c.fund) !== ''), 'ممولة من المالكين', 'g'],
                ['ملاكي', cnt(c => norm(c.type).includes('ملاكي')), 'سيارات ملاكي', ''],
                ['ميكروباص', cnt(c => norm(c.type).includes('ميكروباص')), 'ميكروباصات', 'a']
            ]) + '<div id="g"></div>';
        grid($('#g'), [
            C('م. المشروع', c => c.seqProject),
            C('مسلسل', c => c.serial),
            C('رقم المشروع', c => c.projectCode),
            H('اسم المشروع', c => c.projectName, c => esc(c.projectName), 'n'),
            C('يحمل على', c => c.fund),
            H('اسم السائق', c => c.driver, c => esc(c.driver), 'n'),
            C('رقم السيارة', c => c.plate, null, 'n'),
            C('نوع السيارة', c => c.type),
            H('اسم المهندسين', c => c.engineers, c => esc(c.engineers), 'n'),
            C('ملاحظات', c => c.notes, c => esc(c.notes || ''), 'n')
        ], CAR, { filters: [{ t: 'يحمل على', g: c => c.fund }, { t: 'نوع السيارة', g: c => c.type }, { t: 'المشروع', g: c => c.projectName }] });
    };

    /* ================= Recipients (send-via) ================= */
    const REC_KEY = 'nc_recipients';
    function loadRecipients() {
        try { const a = JSON.parse(localStorage.getItem(REC_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
    }
    function saveRecipients(a) { try { localStorage.setItem(REC_KEY, JSON.stringify(a)); } catch (e) { /* ignore */ } }
    function renderRecipients(el, onChange) {
        const box = typeof el === 'string' ? $(el) : el;
        if (!box) return;
        if (onChange !== undefined) box._rcChange = onChange;
        const rec = loadRecipients();
        box.innerHTML = `<p class="small-note">أضف جهة الاستلام المعتمدة (اسم + واتساب و/أو بريد إلكتروني). تُحفظ محلياً في هذا المتصفح فقط ولا تُرسل لأي طرف.</p>
            ${rec.length ? `<ul class="rec-list">${rec.map((r, i) => `<li><b>${esc(r.name)}</b><span>${r.whatsapp ? 'واتساب: ' + esc(r.whatsapp) : ''}${r.whatsapp && r.email ? ' · ' : ''}${r.email ? 'بريد: ' + esc(r.email) : ''}</span><button class="btn small ghost" data-rc-del="${i}">حذف</button></li>`).join('')}</ul>` : '<div class="em">لا توجد جهات استلام معتمدة بعد.</div>'}
            <div class="tools rc-form"><input id="rcName" placeholder="اسم الجهة / المسؤول *"><input id="rcWa" placeholder="واتساب (مثال 010xxxxxxxx)" inputmode="tel"><input id="rcEmail" type="email" placeholder="البريد الإلكتروني"><button class="btn small" id="rcAdd" type="button">➕ إضافة جهة</button></div>`;
        const add = () => {
            const name = box.querySelector('#rcName').value.trim();
            const whatsapp = box.querySelector('#rcWa').value.trim();
            const email = box.querySelector('#rcEmail').value.trim();
            if (!name) { toast('اكتب اسم الجهة أولاً', 'err'); return; }
            if (!whatsapp && !email) { toast('أدخل رقم واتساب أو بريداً إلكترونياً على الأقل', 'err'); return; }
            if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('صيغة البريد الإلكتروني غير صحيحة', 'err'); return; }
            const arr = loadRecipients();
            arr.push({ name, whatsapp, email });
            saveRecipients(arr);
            toast('تمت إضافة الجهة إلى قائمة الاستلام المعتمدة', 'ok');
            renderRecipients(box);
        };
        box.querySelector('#rcAdd').onclick = add;
        box.querySelectorAll('[data-rc-del]').forEach(b => b.onclick = () => {
            const arr = loadRecipients(); arr.splice(+b.dataset.rcDel, 1); saveRecipients(arr);
            renderRecipients(box);
        });
    }

    /* ================= Guide ================= */
    const COVERAGE = [
        ['الداشبورد', 'الصفحة الرئيسية — المؤشرات والرسوم وبيان المشاريع', () => (D.dashboard || []).length + ' مؤشر'],
        ['كارت المشروع', 'صفحة «كارت المشروع» — بطاقة المشروع المختار (محسوبة)', () => (D.projects || []).length + ' مشروع'],
        ['المشاريع', 'صفحة «المشاريع» + الرئيسية + كارت المشروع', () => (D.projects || []).length + ' مشروع'],
        ['توزيع الفريق', 'صفحة «توزيع الفريق»', () => (D.dist || []).length + ' سطر'],
        ['فريق العمل', 'صفحة «فريق العمل»', () => (D.employees || []).length + ' موظف'],
        ['المستخلصات', 'صفحة «المستخلصات» + كارت المشروع', () => (D.extracts || []).length + ' سطر'],
        ['السيارات', 'صفحة «السيارات»', () => (D.cars || []).length + ' مركبة'],
        ['الإستراحات', 'صفحة «الإستراحات»', () => { const H = D.housing || {}; return ['kpis', 'rentByDept', 'sites', 'leases', 'ecgTransport', 'ownerTransport'].reduce((t, k) => t + ((H[k] || []).length), 0) + ' بند'; }],
        ['فريق الإدارة', 'صفحة «فريق الإدارة»', () => (D.mgmt || []).length + ' مسؤول'],
        ['مسؤولو المشاريع', 'صفحة «فريق الإدارة» — جدول المسؤولين عن إدارة المشاريع', () => (D.officials || []).length + ' صف'],
        ['القوائم', 'صفحة «دليل الاستخدام» — القوائم والإعدادات', () => (D.lists || []).filter(r => r && r.some(Boolean)).length + ' سطر'],
        ['حسابات', 'الصفحة الرئيسية — الرسوم الدائرية (محسوبة تلقائياً)', () => '3 رسوم'],
        ['دليل الاستخدام', 'صفحة «دليل الاستخدام»', () => (D.guide || []).length + ' سطر']
    ];

    V.guide = function (m) {
        const g = D.guide || [];
        const HD = ['هيكل الملف', 'طريقة الإدخال (ترتيب مقترح)', 'دلالة الألوان', 'إضافة مشروع جديد (أكثر من 20)', 'ملاحظات مهمة'];
        const html = g.slice(1).map(r => HD.includes(r[0]) ? `<h3>${esc(r[0])}</h3>` : `<p>${esc(r[0])}</p>`).join('');
        const Lall = D.lists || [];
        const lhi = Lall.findIndex(r => (r || []).some(c => norm(c) === norm('الوظائف')));
        const h = lhi >= 0 ? Lall[lhi] : (Lall[0] || []);
        const L = (lhi >= 0 ? Lall.slice(lhi + 1) : Lall.slice(1)).filter(r => r && r.some(Boolean) && !String(r[0] || '').includes('عدّل أو أضف'));
        const imp = importLog
            ? `<p class="small-note">آخر إصدار منشور: ${esc(importLog.version || MISSING)} — وقت النشر: ${importLog.date ? esc(new Date(importLog.date).toLocaleString('en-GB')) : MISSING} — الملف: ${esc(importLog.file || MISSING)}</p>`
            : '<p class="small-note">لم يُنشر أي إصدار بعد. البيانات المعروضة هي النسخة المضمنة في اللوحة.</p>';
        const meta = D.meta || {};
        m.innerHTML = pageHead(esc(g[0] ? g[0][0] : 'دليل الاستخدام'), 'guide') +
            `<div class="p gd">${html}</div>
            <h2 class="sec">القوائم والإعدادات</h2><div id="g"></div>
            <p class="cnt">حد التأخير البسيط: ${LIM} يوم — تأخير ≤ هذا الرقم = «تأخير بسيط»، وأكثر منه = «متأخر»</p>
            <h2 class="sec">مصدر البيانات الحالي</h2>
            <div class="p">${KV([
                ['الملف المرجعي', esc(meta.sourceFile || MISSING)],
                ['إصدار البيانات', esc(meta.version || MISSING)],
                ['تاريخ تحديث الملف', esc(meta.updatedAt || MISSING)],
                ['أوراق الملف', esc((meta.sheets || []).join('، ') || MISSING)],
                ['أجهزة الإدخال', 'مركز التحكم المركزي — Excel هو المصدر الوحيد'],
                ['الأقسام المضافة بتصريح المسؤول', esc((D.customSections || []).map(s => s.name).join('، ') || 'لا يوجد')]
            ])}</div>
            <h2 class="sec">تغطية أوراق ملف Excel — ${COVERAGE.length} ورقة</h2>
            <div class="tw"><table><thead><tr><th>ورقة Excel</th><th>مكان العرض في اللوحة</th><th>الحجم</th><th>الحالة</th></tr></thead><tbody>${(() => {
                const present = (meta.sheets || []).map(x => norm(x));
                return COVERAGE.map(c => {
                    const ok = present.includes(norm(c[0]));
                    return `<tr><td>${esc(c[0])}</td><td>${esc(c[1])}</td><td>${ok ? esc(String(c[2]())) : MISSING}</td><td>${ok ? '✅ معروضة' : 'غير متاحة'}</td></tr>`;
                }).join('');
            })()}</tbody></table></div>
            <h2 class="sec">جهات الاستلام المعتمدة لطلبات التحديث</h2>
            <div class="p" id="recBox"></div>
            <h2 class="sec">مصدر البيانات والتحديث</h2>
            <div class="p">${imp}<p class="small-note">تحديث البيانات يتم مركزياً: يرفع المسؤول ملف Excel في مركز التحكم، يراجع الفروقات، ثم يعتمد النشر فيُحدَّث كل المستخدمين والصفحات من نفس الإصدار.</p><div class="tools"><button class="btn ghost small" type="button" data-open-admin="1">فتح مركز التحكم في البيانات ↗</button></div></div>`;
        grid($('#g'), [0, 1, 2, 3, 4].map(i => C(h[i] || '', r => r[i])), L, { empty: MISSING });
        renderRecipients('#recBox');
    };

    /* ================= AI Assistant ================= */
    const PMP = [
        { keys: ['spi', 'معامل الاداء الزمني'], d: 'معامل الأداء الزمني (SPI = EV ÷ PV): SPI أكبر من 1 يعني تقدماً عن المخطط، وأقل من 1 يعني تأخراً. في اللوحة الاستشارية يُستخدم لمقارنة التقدم الفعلي بالمخطط لكل مشروع.' },
        { keys: ['sv', 'التباين الزمني'], d: 'التباين الزمني (SV = EV − PV): قيمة موجبة تعني تقدم المشروع عن المخطط، وسالبة تعني تأخره.' },
        { keys: ['raci', 'مصفوفة المسؤوليات'], d: 'مصفوفة RACI: أداة لتوزيع المسؤوليات — R مسؤول عن التنفيذ، A منوط به الاعتماد، C يُستشار، I يُبلَّغ.' },
        { keys: ['risk rating', 'تقييم المخاطر', 'المخاطر'], d: 'تقييم المخاطر = الاحتمالية × الأثر (Likelihood × Impact)، ويُصنَّف عادةً إلى منخفض / متوسط / مرتفع.' },
        { keys: ['progress', 'نسبة الإنجاز', 'التقدم'], d: 'نسبة الإنجاز هي نسبة العمل المنجز من إجمالي نطاق المشروع، تُحدَّد من البيانات المسجلة في قاعدة البيانات لكل مشروع.' },
        { keys: ['schedule', 'الجدول الزمني', 'الموقف الزمني'], d: 'الجدول الزمني يحدد مواعيد البدء والنهاية التعاقدية والمتوقعة لكل مشروع، ويُصنف المشروع إلى: في الموعد، تأخير بسيط، متأخر، أو متوقف.' },
        { keys: ['extract', 'المستخلص', 'المستخلصات'], d: 'المستخلص هو مستند يصف الأعمال المنفذة خلال فترة معينة وقيمتها، يتم إعداده وتقديمه للجهة المالكه ثم صرفه وفقاً للعقد.' }
    ];

    function projectSummary(p) {
        return [
            p.name,
            '• المالك: ' + (p.owner || MISSING),
            '• الموقع: ' + (p.loc || MISSING),
            '• المهندس المقيم: ' + (p.resident || MISSING),
            '• المسؤول بالإدارة: ' + (p.mgr || MISSING),
            '• الحالة: ' + (p.status || MISSING),
            '• نسبة الإنجاز: ' + P1(p.prog) + ' (المخطط: ' + P1(p.plan) + ')',
            '• قيمة العقد الحالية: ' + (p.hasVal ? N(p.cur) : MISSING) + ' ج.م',
            '• المبلغ المحصل من قيمة العقد: ' + (p.paidKnown ? N(p.paid) : MISSING) + ' ج.م (' + P1(p.pp) + ')',
            '• المتبقي من قيمة العقد: ' + N(p.rem) + ' ج.م',
            '• الموقف الزمني: ' + (p.timing || MISSING) + (p.delay ? ' (تأخير ' + p.delay + ' يوم)' : ''),
            '• المستخلص الحالي: ' + (p.cxSt || MISSING),
            p.notes ? '• ملاحظات: ' + p.notes : ''
        ].filter(Boolean).join('\n');
    }

    /* ---- Dataset-trained local AI ---- */
    const SYN = TRAIN.synonyms || {};
    const STOP = new Set((TRAIN.stopwords || []).map(norm));

    function aiTokens(s) {
        let n = ' ' + norm(s) + ' ';
        const keys = Object.keys(SYN).sort((a, b) => b.length - a.length);
        for (const k of keys) {
            const nk = norm(k);
            if (nk.length < 2) continue;
            const escK = nk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            n = n.replace(new RegExp('(^|\\s)' + escK + '(\\s|$)', 'g'), ' ' + SYN[k] + ' ');
        }
        for (const syn of (REMOTE_TRAIN.synonyms || [])) {
            if (!syn || !syn.title || !syn.content) continue;
            const ns = norm(syn.title), nc = norm(syn.content);
            if (ns.length < 2 || !nc) continue;
            const escS = ns.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            n = n.replace(new RegExp('(^|\\s)' + escS + '(\\s|$)', 'g'), ' ' + nc + ' ');
        }
        for (const rule of learnedRules()) {
            if (!rule || !rule.from || !rule.to) continue;
            const nf = norm(rule.from);
            if (nf.length < 2) continue;
            const escF = nf.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            n = n.replace(new RegExp('(^|\\s)' + escF + '(\\s|$)', 'g'), ' ' + rule.to + ' ');
        }
        return n.split(/\s+/).filter(w => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w));
    }

    function intentScore(intent, toks, n) {
        let best = 0;
        for (const ph of intent.phrases) {
            const ps = [...new Set(aiTokens(ph))];
            if (!ps.size) continue;
            const hits = ps.filter(t => toks.some(x => x === t || (t.length > 3 && x.startsWith(t))));
            if (hits.length < 2 && ps.length > 1 && toks.length > 1) continue;
            const sc = hits.length / Math.sqrt(ps.size * Math.max(1, toks.length));
            if (sc > best) best = sc;
            const np = norm(ph);
            if (np.length >= 5 && n.includes(np)) best = Math.max(best, 0.95);
        }
        return best;
    }

    function matchIntent(q) {
        const n = norm(q), toks = aiTokens(q);
        let bestId = null, bestSc = 0.24;
        for (const it of (TRAIN.intents || [])) {
            const sc = intentScore(it, toks, n);
            if (sc > bestSc) { bestSc = sc; bestId = it.id; }
        }
        // Keyword boosters so short/dialect questions hit the right intent (specific first)
        const boost = (id, cond) => { if (cond && (!bestId || bestSc < 0.62)) { bestId = id; bestSc = 0.62; } };
        const has = (...w) => w.some(x => n.includes(norm(x)));
        const word = w => new RegExp('(^|\\s)' + norm(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\s|$)').test(n);
        const carWords = has('سياره', 'سيارات', 'عربيه', 'عربيات', 'مركب', 'مركبات', 'اسطول', 'لوحه', 'سايق');

        // PMP / glossary-style questions
        boost('pmp_term', has('ما هو', 'ما معني', 'يعني ايه', 'إيه معني', 'اشرح لي', 'اشرحلي'));

        // Import (specific before general)
        boost('import_history', has('سجل الاستيراد', 'تاريخ الاستيراد', 'مرات الاستيراد', 'عمليات الاستيراد'));
        boost('import_last', has('اخر استيراد', 'اخر ملف', 'اتغير', 'اتعدل', 'التعديلات الاخيره', 'مراجعه الاستيراد', 'ملخص الاستيراد', 'اخر تحديث'));
        boost('import_how', has('ازاي استورد', 'طريقه الاستيراد', 'خطوات استيراد', 'كيف استورد', 'خطوات الاستيراد'));

        // Housing (specific before general)
        boost('housing_leases', has('عقد', 'عقود') && has('ايجار', 'سكن', 'مالك', 'موقع'));
        boost('housing_transport', has('انتقالات', 'مواصلات'));
        boost('housing_sites', has('اشغال', 'مواقع', 'موقع', 'غرف', 'شقه', 'شقق') && has('سكن', 'ايجار', 'اشغال', 'غرف', 'موقع', 'وادي يم', 'سيلفر'));
        boost('housing_rent_dept', has('قسم', 'اقسام') && has('ايجار', 'سكن'));
        boost('housing_summary', has('ايجار', 'شقق', 'غرف', 'سكن', 'اسكان', 'وحدات سكنيه'));

        // Cars (specific before general)
        boost('cars_by_fund', carWords && has('مالك', 'مالكين', 'ecg', 'الشركه', 'شركه', 'حساب'));
        boost('car_info', has('سايق', 'بيانات السياره', 'بيانات العربيه', 'لوحه', 'رقم السياره', 'رقم العربيه'));
        boost('cars_by_project', carWords && has('مشروع', 'موقع'));
        boost('cars_summary', carWords);

        // Extracts
        boost('extracts_pending', has('مستخلص') && (has('معلق', 'واقف', 'مستني', 'انتظار', 'تقديم', 'مقدم') || word('لم')));
        boost('extracts_by_status', has('مستخلص') && has('صرف', 'اعداد', 'جاهز', 'لم '));
        boost('extracts_summary', has('مستخلص'));

        // Team / management
        boost('team_overload', has('تحميل', 'مضغوط', 'زياده') && has('موظف', 'مهندس', 'فريق', 'مين'));
        boost('team_available', has('طاقه', 'فاضي', 'متاح', 'اقل من'));
        boost('team_missing_phone', has('تليفون', 'هاتف', 'رقم') && has('بدون', 'ناقص', 'مفقود', 'مش'));
        boost('employee_projects', has('موظف', 'مهندس') && has('مشاريع', 'مشروع', 'مسند', 'توزيع'));
        boost('employee_info', has('موظف', 'مهندس') && has('معلومات', 'بيانات', 'شغال', 'مين'));
        boost('team_by_job', has('مهندسين', 'معماريين', 'مدنيين', 'تخصص', 'وظيفه'));
        boost('dist_summary', has('توزيع') && has('فريق', 'موظف', 'مهندس'));
        boost('team_count', has('فريق', 'موظف', 'مهندس', 'موظفين', 'مهندسين'));
        boost('mgmt_list', has('الاداره', 'اداره', 'مسؤولو', 'مسئولو', 'مديرين'));

        // Admin / import control
        boost('admin_permission', has('Admin') || has('أنا Admin'));
        boost('data_request_how', has('ازاي', 'طريقة', 'كيف') && has('استورد', 'استيراد', 'بيانات'));

        // Projects (generic)
        boost('projects_late', has('متاخر', 'متاخره', 'متاخرين', 'متاخرات'));
        boost('projects_slight_delay', has('تاخير بسيط', 'تاخير'));
        boost('projects_on_time', has('في الموعد', 'الموعد'));
        boost('projects_by_status', has('متوقف', 'منتهي', 'قيد الاعداد', 'جاري') && has('مشروع'));
        boost('projects_count', has('عدد المشاريع', 'كام مشروع', 'عدد مشاريع'));
        boost('locations_summary', has('المواقع', 'مواقع', 'توزيع') && has('مشروع'));
        boost('total_paid', has('منصرف') && !has('مشروع'));
        boost('total_remaining', has('متبقي') && !has('مشروع'));
        boost('total_contracts', has('العقود', 'المحفظه', 'قيمه العقود') && !has('مشروع'));
        boost('timing_summary', has('الموقف الزمني', 'الجدول الزمني'));
        boost('data_quality', has('جوده البيانات', 'مشاكل البيانات', 'بيانات ناقصه'));
        boost('analysis', has('ملخص تنفيذي', 'الوضع العام', 'لخص وضع'));
        boost('greeting', has('السلام عليكم', 'مرحبا', 'اهلا', 'صباح الخير', 'مساء الخير'));
        boost('thanks', has('شكرا', 'تسلم', 'مشكور'));

        // Project-specific questions: if a project name/code is mentioned, answer about that project
        const proj = findProject(q);
        const two = findProjects(q);
        if (has('قارن', 'مقارنه', 'الفرق') && two.length >= 2) { bestId = 'compare_projects'; bestSc = 0.95; }
        else if (proj) {
            if (carWords) {
                if (bestId !== 'cars_by_fund' && bestId !== 'car_info') { bestId = 'cars_by_project'; bestSc = 0.9; }
            } else {
                let pid = 'project_info';
                if (has('مستخلص')) pid = 'project_extracts';
                else if (has('فريق', 'مهندسين', 'موظف', 'شغال')) pid = 'project_team';
                else if (has('قيمه', 'مالي', 'ماليه', 'منصرف', 'متبقي', 'عقد', 'تكلفه', 'فلوس', 'مصروف', 'تمويل')) pid = 'project_finance';
                else if (has('جدول', 'تاخير', 'متاخر', 'موعد', 'نهايه', 'بدايه', 'مده', 'زمني', 'تسليم')) pid = 'project_schedule';
                bestId = pid; bestSc = 0.9;
            }
        }
        return bestId;
    }

    function findProject(q) {
        const P = D.projects || [];
        const n = norm(q);
        const codes = String(q || '').match(/\b\d{4,10}\b/g) || [];
        let p = P.find(x => codes.some(c => String(x.code || '').includes(c)));
        if (p) return p;
        const toks = aiTokens(q);
        let best = null, bs = 0;
        for (const x of P) {
            const nt = aiTokens(norm(x.name).replace(/^مشروع /, ''));
            const hit = nt.filter(t => t.length > 2 && toks.some(z => z === t || (z.length > 3 && t.startsWith(z)))).length;
            const sc = hit / Math.sqrt(Math.max(1, nt.length));
            if (hit && sc > bs) { bs = sc; best = x; }
        }
        return bs >= 0.42 ? best : null;
    }

    function findProjects(q) {
        const P = D.projects || [];
        const toks = aiTokens(q);
        return P.filter(x => {
            const nt = aiTokens(norm(x.name).replace(/^مشروع /, ''));
            return nt.filter(t => t.length > 2 && toks.includes(t)).length >= 1;
        }).slice(0, 2);
    }

    function findEmployee(q) {
        const E = D.employees || [];
        const toks = aiTokens(q);
        let best = null, bs = 0;
        for (const e of E) {
            const nt = aiTokens(e.name || '');
            const hit = nt.filter(t => t.length > 2 && toks.includes(t)).length;
            const sc = hit / Math.sqrt(Math.max(1, nt.length));
            if (hit && sc > bs) { bs = sc; best = e; }
        }
        return bs >= 0.55 ? best : null;
    }

    function findCar(q) {
        const C = D.cars || [];
        const n = norm(q);
        const nums = (q.match(/\d{3,7}/g) || []);
        const byPlate = C.find(c => nums.some(v => norm(c.plate || '').includes(v)));
        if (byPlate) return byPlate;
        const p = findProject(q);
        if (p) {
            const match = C.find(c => norm([c.projectName, c.projectCode].join(' ')).includes(norm(p.name).slice(0, 14)));
            if (match) return match;
        }
        const toks = aiTokens(q);
        let best = null, bs = 0;
        for (const c of C) {
            const nt = aiTokens([c.driver, c.engineers, c.plate].join(' '));
            const hit = nt.filter(t => t.length > 2 && toks.includes(t)).length;
            const sc = hit / Math.sqrt(Math.max(1, nt.length));
            if (hit && sc > bs) { bs = sc; best = c; }
        }
        return bs >= 0.6 ? best : null;
    }

    function importSummaryText(log) {
        if (!log) return 'لم يُنشر أي إصدار بعد؛ البيانات المعروضة هي النسخة المضمنة في اللوحة.';
        const labels = { projects: 'المشاريع', employees: 'فريق العمل', dist: 'توزيع الفريق', extracts: 'المستخلصات', mgmt: 'فريق الإدارة', housing: 'السكن', cars: 'السيارات' };
        const parts = Object.entries(log.summary || {}).map(([k, v]) => {
            const d = [];
            if (v.added) d.push(+v.added + ' جديد');
            if (v.modified) d.push(+v.modified + ' معدّل');
            if (v.removed) d.push(+v.removed + ' محذوف');
            return (labels[k] || k) + ': ' + (d.length ? d.join('، ') : 'بدون تغيير');
        });
        const when = log.date ? new Date(log.date).toLocaleDateString('en-GB') : MISSING;
        let out = `آخر إصدار منشور: ${log.version || MISSING} — تاريخ النشر: ${when} — الملف: ${log.file || MISSING}.\n`;
        if (log.summaryText) out += log.summaryText;
        else out += (parts.length ? parts.join('\n') : 'لم تُسجَّل تغييرات تفصيلية لهذا الإصدار.');
        return out;
    }

    function housingSummaryText() {
        const H = D.housing || {};
        const k = Object.fromEntries((H.kpis || []).map(x => [x.label, x.value]));
        const sites = H.sites || [];
        return `ملخص السكن والمعلومات العقارية:\n• إجمالي الإيجار السنوي: ${N(k['إجمالي الإيجار السنوي (ج.م)'])} ج.م\n• عدد الشقق: ${N(k['عدد الشقق'])} في ${N(k['عدد المواقع'])} مواقع\n• إجمالي الغرف: ${N(k['إجمالي الغرف'])} (مشغولة ${N(k['غرف مشغولة'])} · شاغرة ${N(k['غرف شاغرة'])})\n• نسبة الإشغال: ${k['نسبة الإشغال (%)'] ?? MISSING}%\n• عقود الإيجار المسجلة: ${(H.leases || []).length}\n• تكلفة انتقالات ECG: ${N(sum(H.ecgTransport || [], x => x.cost))} ج.م\n• المواقع: ${sites.map(s => s.site + ' (' + (s.occupied || 0) + '/' + (s.total || 0) + ')').join('، ')}`;
    }

    function matchCarProject(q, p) {
        const C = D.cars || [];
        const names = [...new Set(C.filter(c => c.projectName).map(c => c.projectName))];
        const n = norm(q), toks = aiTokens(q);
        let best = null, bs = 0;
        for (const name of names) {
            if (n.includes(norm(name))) return name;
            const nt = aiTokens(name);
            const hit = nt.filter(t => t.length > 2 && toks.some(z => z === t || (z.length > 3 && (t.startsWith(z) || z.startsWith(t))))).length;
            const sc = hit / Math.sqrt(Math.max(1, nt.length));
            if (hit && sc > bs) { bs = sc; best = name; }
        }
        if (bs >= 0.6) return best;
        if (p) {
            const code = String(p.code || '').match(/\d+/);
            if (code) {
                const hit = C.find(c => String(c.projectCode || '').includes(code[0]));
                if (hit) return hit.projectName;
            }
            const pt = aiTokens(norm(p.name).replace(/^مشروع /, ''));
            let b2 = null, s2 = 0;
            for (const name of names) {
                const nt = aiTokens(name);
                const hit = nt.filter(t => t.length > 2 && pt.some(z => z === t || (z.length > 3 && (t.startsWith(z) || z.startsWith(t))))).length;
                const sc = hit / Math.sqrt(Math.max(1, nt.length));
                if (hit && sc > s2) { s2 = sc; b2 = name; }
            }
            if (s2 >= 0.6) return b2;
        }
        return null;
    }

    function carsSummaryText(filterFn, title) {
        let C = D.cars || [];
        if (filterFn) C = C.filter(filterFn);
        return `${title || 'أسطول المركبات'} (${C.length} مركبة):\n` +
            (C.length ? C.slice(0, 12).map(c => `• ${c.projectName || MISSING} [${c.fund || MISSING}] — ${c.plate || MISSING} (${c.type || MISSING}) · السائق: ${c.driver || MISSING}`).join('\n') + (C.length > 12 ? `\n… و${C.length - 12} مركبة أخرى` : '') : 'لا توجد مركبات مطابقة.');
    }

    function aiAnswerIntent(id, q) {
        const n = norm(q);
        const P = D.projects || [], X = D.extracts || [], E = D.employees || [], M = D.mgmt || [];
        const H = D.housing || {}, C = D.cars || [];
        const p = findProject(q);
        const emp = findEmployee(q);
        const car = findCar(q);
        const src = 'مجموعة بيانات اللوحة';
        const A = (text, source) => ({ text, source: source || src });

        switch (id) {
            case 'greeting': return A('مرحباً! أنا المساعد المحلي لقاعدة بيانات إدارة الساحل الشمالي.\nاسألني عن المشاريع، المستخلصات، فريق العمل، السكن، السيارات، أو آخر استيراد، أو مصطلحات PMP.');
            case 'thanks': return A('عفواً! أي استفسار آخر عن بيانات اللوحة؟');
            case 'help': return A('أستطيع الإجابة محلياً عن:\n• المشاريع: الأعداد، الحالات، التأخير، قيمة العقد، المبلغ المحصل، المتبقي، تفاصيل أي مشروع ومقارنته.\n• المستخلصات والفريق والتوزيع والإدارة.\n• السكن: الإيجارات، إشغال المواقع، العقود، الانتقالات.\n• السيارات: الأسطول، التمويل، سائق مركبة بعينها.\n• آخر استيراد والتغييرات المعتمدة.\n• مصطلحات إدارة المشاريع: SPI، SV، RACI، تقييم المخاطر، نسبة الإنجاز، الجدول الزمني، المستخلصات.\n\nأمثلة: ' + (TRAIN.suggestions || []).slice(0, 5).join(' · '));

            case 'projects_count': {
                const st = s => P.filter(x => x.status === s).length;
                return A(`عدد المشاريع المسجلة: ${P.length}.\n• جاري: ${st('جاري')}\n• متوقف: ${st('متوقف')}\n• منتهي: ${st('منتهي')}\n• قيد الإعداد: ${st('قيد الإعداد')}`, 'المشاريع');
            }
            case 'projects_by_status': {
                const s = (TRAIN.statuses || []).find(x => n.includes(norm(x))) || ['جاري', 'متوقف', 'منتهي', 'قيد الإعداد'].find(x => n.includes(norm(x)));
                const a = s ? P.filter(x => x.status === s) : P;
                return A(`${s ? 'المشاريع بحالة «' + s + '»' : 'حالة المشاريع'} (${a.length}):\n` + (a.length ? a.map(x => '• ' + x.name).join('\n') : 'لا يوجد'), 'المشاريع');
            }
            case 'projects_late': {
                const a = P.filter(x => x.timing === 'متأخر');
                return A(`المشاريع المتأخرة (${a.length} — حد التأخير ${LIM} يوم):\n` + (a.length ? a.map(x => '• ' + x.name + (x.delay ? ' — تأخير ' + x.delay + ' يوم' : '')).join('\n') : 'لا توجد مشاريع متأخرة حالياً.'), 'المشاريع — الموقف الزمني');
            }
            case 'projects_slight_delay': {
                const a = P.filter(x => x.timing === 'تأخير بسيط');
                return A(`المشاريع ذات التأخير البسيط (${a.length}):\n` + (a.length ? a.map(x => '• ' + x.name).join('\n') : 'لا يوجد'), 'المشاريع — الموقف الزمني');
            }
            case 'projects_on_time': {
                const a = P.filter(x => x.timing === 'في الموعد');
                return A(`المشاريع في الموعد (${a.length}):\n` + (a.length ? a.map(x => '• ' + x.name).join('\n') : 'لا يوجد'), 'المشاريع — الموقف الزمني');
            }
            case 'project_info': {
                if (!p) return A('اكتب اسم المشروع أو كوده لتظهر كل تفاصيله. مثال: «معلومات عن مشروع الأبراج الشاطئية» أو «بيانات مشروع 2501».');
                return A(projectSummary(p) + `\n• فريق المشروع: ${p.n || 0}`, 'كارت المشروع');
            }
            case 'project_finance':
                return p ? A(`${p.name}\n• قيمة العقد التعاقدية: ${N(p.val)} ج.م\n• تعديلات العقد: ${N(p.adj)} ج.م\n• قيمة العقد الحالية: ${p.hasVal ? N(p.cur) : MISSING} ج.م\n• المبلغ المحصل من قيمة العقد: ${p.paidKnown ? N(p.paid) : MISSING} ج.م (${P1(p.pp)})\n• المتبقي من قيمة العقد: ${N(p.rem)} ج.م`, 'المشاريع — البيانات المالية')
                    : A('حدّد المشروع أولاً، مثل: «المبلغ المحصل في مشروع الأبراج الشاطئية؟».');
            case 'project_schedule':
                return p ? A(`${p.name}\n• البداية: ${DT(p.start)} · النهاية التعاقدية: ${DT(p.end)} · النهاية المتوقعة: ${DT(p.exp)}\n• مدة العقد: ${N(p.dur)} يوم · التأخير: ${N(p.delay)} يوم\n• موقف الجدول: ${p.timing || MISSING}\n• الإنجاز الفعلي: ${P1(p.prog)} · المخطط: ${P1(p.plan)} · الانحراف: ${P1(p.dev)}`, 'المشاريع — الجدول الزمني')
                    : A('حدّد المشروع أولاً، مثل: «تأخير مشروع أليكس ويست؟».');
            case 'project_team':
                return p ? A(`فريق مشروع ${p.name}: ${p.n || 0} مسجلاً في توزيع الفريق.\n` + ((DER.team[p.name] || []).slice(0, 15).map(d => '• ' + d.emp).join('\n') || 'لا توجد أسماء مسجلة.'), 'توزيع الفريق')
                    : A('اكتب اسم المشروع لمعرفة فريقه، مثل: «مين الفريق في مشروع مراسي؟».');
            case 'project_extracts':
                return p ? A(`مستخلصات ${p.name}: ${(DER.ext[p.name] || []).length} مستخلصاً.\n• موقف آخر مستخلص: ${p.cxSt || MISSING} (رقم ${p.cxNo || MISSING}، ${p.cxVal ? 'قيمة ' + N(p.cxVal) + ' ج.م' : 'القيمة غير مسجلة'})\n` + ((DER.ext[p.name] || []).slice(-5).map(x => `• مستخلص ${x.no ?? 'بدون رقم'}: ${x.val != null ? N(x.val) + ' ج.م' : 'القيمة غير مسجلة'} — ${x.paid === 'نعم' ? 'تم صرفه' : x.sub === 'نعم' ? 'مقدم للمالك' : x.prep === 'نعم' ? 'مُعد' : 'لم يُعد'}`).join('\n')), 'المستخلصات')
                    : A('اكتب اسم المشروع لمعرفة موقف مستخلصاته.');
            case 'compare_projects': {
                const two = findProjects(q);
                if (two.length >= 2) {
                    const [a, b] = two;
                    return A(`مقارنة بين:\n• ${a.name}\n• ${b.name}\n\n| البيان | ${a.name.slice(0, 28)} | ${b.name.slice(0, 28)} |\n| الإنجاز | ${P1(a.prog)} | ${P1(b.prog)} |\n| قيمة العقد | ${N(a.cur)} | ${N(b.cur)} |\n| المنصرف | ${N(a.paid)} | ${N(b.paid)} |\n| المتبقي | ${N(a.rem)} | ${N(b.rem)} |\n| الموقف الزمني | ${a.timing || MISSING} | ${b.timing || MISSING} |`, 'المشاريع — مقارنة');
                }
                const top = [...P].sort((a, b) => (b.cur || 0) - (a.cur || 0))[0];
                return top ? A(`أكبر مشروع من حيث قيمة العقد الحالية: ${top.name} — ${N(top.cur)} ج.م (إنجاز ${P1(top.prog)}).`, 'المشاريع') : null;
            }
            case 'top_progress': {
                const t = [...P].sort((a, b) => (b.prog || 0) - (a.prog || 0)).slice(0, 3);
                return A('أعلى المشاريع إنجازاً:\n' + t.map((x, i) => `• ${i + 1}. ${x.name} — ${P1(x.prog)}`).join('\n'), 'المشاريع');
            }
            case 'low_progress': {
                const t = [...P].sort((a, b) => (a.prog || 0) - (b.prog || 0)).slice(0, 3);
                return A('أقل المشاريع إنجازاً:\n' + t.map((x, i) => `• ${i + 1}. ${x.name} — ${P1(x.prog)}`).join('\n'), 'المشاريع');
            }
            case 'avg_progress': {
                const tot = sum(P, x => x.cur), avg = tot ? sum(P, x => (x.prog || 0) * x.cur) / tot : 0, pl = tot ? sum(P, x => (x.plan || 0) * x.cur) / tot : 0;
                return A(`متوسط الإنجاز المرجّح بقيمة العقد: ${P1(avg)} (المخطط المرجّح: ${P1(pl)}).`, 'المشاريع');
            }
            case 'top_value': {
                const t = [...P].sort((a, b) => (b.cur || 0) - (a.cur || 0)).slice(0, 3);
                return A('أعلى المشاريع قيمة:\n' + t.map((x, i) => `• ${i + 1}. ${x.name} — ${N(x.cur)} ج.م`).join('\n'), 'المشاريع');
            }
            case 'total_contracts': return A(`إجمالي قيمة العقود الحالية: ${N(sum(P, x => x.cur))} ج.م (القيمة الأصلية: ${N(sum(P, x => x.val))} ج.م).`, 'المشاريع');
            case 'total_paid': {
                const tot = sum(P, x => x.cur), paid = sum(P, x => x.paid);
                return A(`إجمالي المنصرف على المشاريع: ${N(paid)} ج.م من أصل ${N(tot)} ج.م (${P1(tot ? paid / tot : 0)}).`, 'المشاريع');
            }
            case 'total_remaining': return A(`إجمالي المتبقي من العقود: ${N(sum(P, x => x.cur) - sum(P, x => x.paid))} ج.م.`, 'المشاريع');
            case 'locations_summary': {
                const loc = {};
                P.forEach(x => { if (x.loc) loc[x.loc] = (loc[x.loc] || 0) + 1; });
                return A('توزيع المشاريع على المواقع:\n' + Object.entries(loc).sort((a, b) => b[1] - a[1]).map(([k, v]) => `• ${k}: ${v}`).join('\n'), 'المشاريع');
            }
            case 'timing_summary': {
                const c = s => P.filter(x => x.timing === s).length;
                return A(`الموقف الزمني (حد التأخير البسيط ${LIM} يوم):\n• في الموعد: ${c('في الموعد')}\n• تأخير بسيط: ${c('تأخير بسيط')}\n• متأخر: ${c('متأخر')}`, 'المشاريع — الموقف الزمني');
            }

            case 'extracts_summary': return A(extractSummary(), 'المستخلصات');
            case 'extracts_pending':
            case 'extracts_by_status': {
                let a = X, label = 'كل المستخلصات';
                const notPrep = new RegExp('(^|\\s)لم(\\s|$)').test(n);
                if (n.includes('تقديم') || n.includes('انتظار') || n.includes('معلق') || n.includes('واقف') || n.includes('مستني') || n.includes('مقدم')) { a = X.filter(x => x.sub === 'نعم' && x.paid !== 'نعم'); label = 'مقدمة للمالك وبانتظار الصرف'; }
                else if (n.includes('صرف') || n.includes('مصروف')) { a = X.filter(x => x.paid === 'نعم'); label = 'تم صرفها'; }
                else if (n.includes('اعداد') || n.includes('إعداد') || n.includes('جاهز')) { a = X.filter(x => x.prep === 'نعم' && x.sub !== 'نعم'); label = 'مُعدة ولم تُقدَّم'; }
                else if (notPrep) { a = X.filter(x => x.prep !== 'نعم'); label = 'لم تُعد بعد'; }
                return A(`${label} (${a.length}) بقيمة ${N(sum(a, x => x.val))} ج.م:\n` + (a.slice(0, 10).map(x => `• مستخلص ${x.no ?? 'بدون رقم'} — ${x.project} (${x.val != null ? N(x.val) + ' ج.م' : 'القيمة غير مسجلة'})`).join('\n') || 'لا يوجد'), 'المستخلصات');
            }

            case 'team_count': {
                const by = {};
                E.forEach(x => by[x.status || MISSING] = (by[x.status || MISSING] || 0) + 1);
                return A(`عدد فريق العمل المسجل: ${E.length}.\n` + Object.entries(by).map(([k, v]) => `• ${k}: ${v}`).join('\n'), 'فريق العمل');
            }
            case 'team_by_status': {
                const s = n.includes('إجازة') ? 'في إجازة' : n.includes('منتهي') ? 'منتهي الخدمة' : 'على رأس العمل';
                const a = E.filter(x => norm(x.status || '').includes(norm(s)));
                return A(`الموظفون بحالة «${s}» (${a.length}):\n` + (a.slice(0, 15).map(x => '• ' + x.name).join('\n') || 'لا يوجد') + (a.length > 15 ? `\n… و${a.length - 15} آخرين` : ''), 'فريق العمل');
            }
            case 'team_overload': {
                const a = E.filter(x => (x.load || 0) > 1).sort((x, y) => y.load - x.load);
                return A(`موظفون بتحميل يتجاوز 100% (${a.length}):\n` + (a.slice(0, 12).map(x => `• ${x.name} — ${P1(x.load)}`).join('\n') || 'لا يوجد'), 'فريق العمل — التحميل');
            }
            case 'team_available': {
                const a = E.filter(x => (x.load || 0) < 0.5 && (x.status || '') === 'على رأس العمل').sort((x, y) => x.load - y.load);
                return A(`موظفون على رأس العمل بتحميل أقل من 50% (${a.length}):\n` + (a.slice(0, 12).map(x => `• ${x.name} — ${P1(x.load)}`).join('\n') || 'لا يوجد'), 'فريق العمل — التحميل');
            }
            case 'team_missing_phone': {
                return A('أرقام الهواتف والبريد الإلكتروني لموظفي فريق العمل غير منشورة في اللوحة العامة حفاظاً على الخصوصية، ولا تدخل في البيانات المركزية أو المساعد الذكي.\nالمتاح للاستعلام: الاسم، كود الشركة، سنة التخرج، التخصص، الوظيفة، الحالة، نسبة التحميل وعدد المشاريع.', 'فريق العمل — الخصوصية');
            }
            case 'employee_info':
                return emp ? A(`${emp.name}\n• كود الشركة: ${emp.co || MISSING}\n• سنة التخرج: ${emp.grad || MISSING}\n• التخصص: ${emp.spec || MISSING}\n• الوظيفة: ${emp.job || MISSING}\n• الحالة: ${emp.status || MISSING}\n• إجمالي التحميل: ${P1(emp.load)} على ${emp.cnt || 0} مشروع\n(بيانات الاتصال لا تُعرض)`, 'فريق العمل')
                    : A('اكتب اسم المهندس أو الموظف للبحث عنه.');
            case 'employee_projects':
                return emp ? A(`المشاريع المسندة إلى ${emp.name}:\n` + ((D.dist || []).filter(d => d.emp === emp.name).map(d => { const v = Number(d.loadTotal); return `• ${d.project} — ${isFinite(v) ? P1(v) : 'غير متوفر'}${d.role ? ' (' + d.role + ')' : ''}`; }).join('\n') || 'لا توجد مشاريع مسجلة.'), 'توزيع الفريق')
                    : A('اكتب اسم المهندس لمعرفة المشاريع المسندة إليه.');
            case 'dist_summary': {
                const X = D.dist || [], byEmp = {};
                X.forEach(d => byEmp[d.emp] = (byEmp[d.emp] || 0) + 1);
                const multi = Object.entries(byEmp).filter(([, v]) => v > 1).sort((a, b) => b[1] - a[1]);
                return A(`سطور توزيع الفريق: ${X.length} على ${new Set(X.map(d => d.project)).size} مشروعاً.\n• موظفون على أكثر من مشروع: ${multi.length}\n` + multi.slice(0, 8).map(([k, v]) => `• ${k}: ${v} مشاريع`).join('\n'), 'توزيع الفريق');
            }
            case 'team_by_job': {
                const by = {};
                E.forEach(x => { if (x.job) by[x.job] = (by[x.job] || 0) + 1; });
                return A('توزيع الوظائف:\n' + Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, v]) => `• ${k}: ${v}`).join('\n'), 'فريق العمل');
            }
            case 'mgmt_list':
                return A(`فريق إدارة الساحل الشمالي (${M.length}):\n` + M.map(x => '• ' + x.name + (x.job ? ' — ' + x.job : '') + (x.scope ? ' [' + x.scope + ']' : '')).join('\n'), 'فريق الإدارة');

            case 'housing_summary': return A(housingSummaryText(), 'ورقة السكن');
            case 'housing_sites': {
                const sites = H.sites || [];
                return A('إشغال المواقع والغرف:\n' + sites.map(s => `• ${s.site}: ${s.occupied ?? MISSING} مشغولة من ${s.total ?? MISSING} (شاغرة ${s.vacant ?? MISSING}، الإشغال ${s.occupancy ?? MISSING}%)`).join('\n'), 'ورقة السكن — إشغال المواقع');
            }
            case 'housing_rent_dept': {
                const r = H.rentByDept || [];
                return A('الإيجار السنوي حسب القسم:\n' + r.map(x => `• ${x.dept}: ${N(x.rent)} ج.م (${x.share ?? MISSING}%)`).join('\n'), 'ورقة السكن — الإيجار');
            }
            case 'housing_leases': {
                const ls = H.leases || [];
                const key = (TRAIN.funds || []).find(f => n.includes(norm(f)));
                const a = key ? ls.filter(l => norm([l.site, l.owner].join(' ')).includes(norm(key))) : ls;
                return A(`عقود الإيجار (${a.length}):\n` + a.slice(0, 14).map(l => `• ${l.site} — ${l.owner} · ${N(l.contract)} ج.م · من ${l.from || MISSING} إلى ${l.to || MISSING} · الدفعة الثانية: ${l.secondPayment || MISSING} تستحق ${l.due || MISSING}`).join('\n'), 'ورقة السكن — العقود');
            }
            case 'housing_transport': {
                const isOwner = n.includes('مالك');
                const rows = isOwner ? (H.ownerTransport || []) : (H.ecgTransport || []);
                const title = isOwner ? (H.ownerTitle || 'الانتقالات الممولة من المالكين') : (H.ecgTitle || 'الانتقالات الممولة من ECG');
                return A(`${title} (${rows.length} بنود):\n` + rows.map(r => `• ${r.project || MISSING}: ${r.vehicles ?? r.count ?? MISSING}${r.cost != null ? ' — ' + N(r.cost) + ' ج.م' : ''}${r.days != null ? ' · ' + r.days + ' يوم' : ''}`).join('\n') + (!isOwner ? `\nالإجمالي: ${N(sum(rows, r => r.cost))} ج.م` : ''), 'ورقة السكن — الانتقالات');
            }

            case 'cars_summary': return A(carsSummaryText(null, 'ملخص أسطول السيارات والمركبات'), 'ورقة السيارات');
            case 'cars_by_fund': {
                const f = n.includes('مالك') ? 'المالك' : 'ECG';
                return A(carsSummaryText(c => norm(c.fund || '').includes(norm(f)), `السيارات على حساب ${f}`), 'ورقة السيارات');
            }
            case 'cars_by_project': {
                const pjName = matchCarProject(q, p);
                if (pjName) return A(carsSummaryText(c => norm(c.projectName) === norm(pjName), `سيارات ${pjName}`), 'ورقة السيارات');
                if (p) return A(`لا توجد مركبات مسجلة في ورقة السيارات لمشروع ${String(p.name).replace(/^مشروع\s+/, '')}.`, 'ورقة السيارات');
                const by = {};
                C.forEach(c => by[c.projectName || MISSING] = (by[c.projectName || MISSING] || 0) + 1);
                return A('عدد السيارات حسب المشروع/الموقع:\n' + Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `• ${k}: ${v}`).join('\n'), 'ورقة السيارات');
            }
            case 'car_info':
                return car ? A(`بيانات المركبة:\n• المشروع: ${car.projectName || MISSING} (${car.projectCode || MISSING})\n• يحمل على: ${car.fund || MISSING}\n• رقم السيارة: ${car.plate || MISSING} · النوع: ${car.type || MISSING}\n• السائق: ${car.driver || MISSING}\n• المهندسون: ${car.engineers || MISSING}${car.notes ? '\n• ملاحظات: ' + car.notes : ''}`, 'ورقة السيارات')
                    : A('اكتب رقم اللوحة أو اسم السائق أو المشروع للبحث عن المركبة.');

            case 'import_last': return A(importSummaryText(importLog) + (lastImportPreview ? '\n\nملخص مراجعة آخر ملف:\n' + lastImportPreview : ''), 'سجل الاستيراد');
            case 'import_history': {
                const hist = loadImportHistory();
                if (!hist.length) return A(importSummaryText(importLog), 'سجل الاستيراد');
                return A(`سجل عمليات الاستيراد المعتمدة (${hist.length}):\n` + hist.slice(-8).reverse().map((h, i) => `• ${new Date(h.date).toLocaleDateString('en-GB')} — ${h.file || MISSING}${h.summaryText ? ' (' + h.summaryText + ')' : ''}`).join('\n'), 'سجل الاستيراد');
            }
            case 'import_how': return A('طريقة التحديث:\n1) اضغط «🔐 تسجيل الدخول» أعلى الصفحة لفتح مركز التحكم في البيانات في نفس الصفحة.\n2) سجّل الدخول بحسابك (مدير النظام أو مدير عام القطاع للاستيراد والتحرير).\n3) ارفع ملف Excel من «مركز الاستيراد»؛ يُقرأ الملف في متصفحك ثم يُراجع على الخادم وتظهر الفروقات سطراً بسطر مع تنبيهات جودة البيانات — أو عدّل البيانات مباشرة من «محرر البيانات المباشر».\n4) راجع الفروقات ثم اضغط «✅ اعتماد ونشر لكل الصفحات» أو «إلغاء المسودة» لعدم حفظ أي تغيير.\n5) بعد الاعتماد أو الحفظ يُنشأ إصدار جديد قابل للرجوع، وتُحدَّث كل الصفحات والأدوار والمساعد الذكي تلقائياً من نفس المصدر.');
            case 'admin_permission': return A('الاستيراد والتحرير يتمان من «مركز التحكم في البيانات»: اضغط زر «🔐 تسجيل الدخول» أعلى الصفحة ثم سجّل الدخول. مدير النظام ومدير عام القطاع يمكنهما الاستيراد وتحرير البيانات المباشر والاطلاع على التحليل و KPIs. الرجوع للإصدارات السابقة وتدريب الذكاء الاصطناعي وإدارة المستخدمين متاحة لمدير النظام فقط. الصلاحيات تُفحص على الخادم وليس داخل المتصفح.', 'التحكم بالاستيراد');
            case 'analysis': return A(analyze('dash').map(x => '• ' + x.title + ': ' + x.text).join('\n'), 'التحليل المحلي للوحة');
            case 'data_quality': return A(analyze('dash').filter(x => x.level === 'warn').map(x => '• ' + x.title + ': ' + x.text).join('\n') || 'لا توجد ملاحظات جودة بيانات حالياً.', 'تدقيق البيانات');
            case 'pmp_term': {
                const padded = ' ' + n.replace(/[^a-z0-9\u0621-\u064A]+/g, ' ') + ' ';
                const g = (TRAIN.glossary || []).find(t => t.keys.some(k => keyHit(n, padded, k)));
                return g ? A(g.definition + (g.formula ? '\nالمعادلة: ' + g.formula : '') + (g.example ? '\n' + g.example : ''), 'معجم PMP') : null;
            }
            default: return null;
        }
    }

    function keyHit(n, padded, k) {
        const nk = norm(k);
        if (!nk) return false;
        if (/^[a-z0-9]{1,5}$/.test(nk)) return padded.includes(' ' + nk + ' ');
        return n.includes(nk);
    }

    /* ---- Generic database QA: answers any data question, grounded in current data ---- */
    function genericDbAnswer(q) {
        const n = norm(q);
        const has = (...w) => w.some(x => n.includes(norm(x)));
        const P = D.projects || [];

        // Data gaps / conflicts
        if (has('فجوات', 'بيانات ناقصه', 'نقص البيانات', 'جوده البيانات', 'مشاكل البيانات', 'تعارض', 'أخطاء البيانات')) {
            const G = dataGaps();
            if (!G.length) return { text: 'لا توجد فجوات بيانات مكتشفة في البيانات الحالية.', source: 'تدقيق البيانات' };
            return { text: G.map(g => '• ' + g.title + ': ' + g.text).join('\n'), source: 'تدقيق البيانات (محسوب من البيانات الحالية)' };
        }
        // Page analysis
        if (has('تحليل الصفحه', 'حلّل الصفحه', 'تحليل الصفحه الحاليه')) {
            const pg = (currentPage && currentPage !== 'ai') ? currentPage : 'dash';
            const f = analyze(pg);
            return { text: f.map(x => '• ' + x.title + ': ' + x.text).join('\n'), source: 'تحليل الصفحة' };
        }
        // Car linking groups
        if (has('ربط', 'مرتبط', 'مجموعات السيارات') && has('سيار', 'عرب', 'مركب')) {
            const gs = carGroupAudit();
            return { text: 'مجموعات السيارات (' + gs.length + ') بالربط بكود المشروع:\n' + gs.map(g => '• كود ' + (g.code || MISSING) + ' «' + (g.name || MISSING) + '» (' + g.count + ') — ' + (g.linked ? 'مرتبط: ' + g.linked.name : g.ambiguous ? 'كود مشترك بين أكثر من مشروع' : 'غير مرتبط')).join('\n'), source: 'ورقة السيارات — الربط بالكود' };
        }
        // Housing payment dues (within 30 days or overdue)
        if (has('دفعات', 'تستحق', 'استحقاق') && has('ايجار', 'سكن')) {
            const leases = ((D.housing || {}).leases || []).map(l => { const d = parseDMY(l.due); return { ...l, diff: d ? daysFromToday(d) : null }; }).filter(x => x.diff != null).sort((a, b) => a.diff - b.diff);
            const soon = leases.filter(x => x.diff <= 30);
            return { text: soon.length ? ('عقود إيجار تستحق خلال 30 يوماً أو متأخرة (' + soon.length + '):\n' + soon.map(x => '• ' + x.site + ' — ' + x.due + ' (' + (x.secondPayment ?? MISSING) + (x.diff < 0 ? ' — متأخرة ' + (-x.diff) + ' يوم' : x.diff === 0 ? ' — اليوم' : ' — بعد ' + x.diff + ' يوم') + ')').join('\n')) : 'لا توجد دفعات إيجار تستحق خلال 30 يوماً.', source: 'ورقة السكن — العقود' };
        }
        // Top / bottom ranking by any metric
        const metric = has('انجاز') ? 'prog' : (has('قيمه العقد', 'قيمة العقد') ? 'cur' : (has('منصرف') ? 'paid' : (has('عدد الفريق', 'افراد الفريق') ? 'n' : (has('تاخير') ? 'delay' : null))));
        if (metric && has('اكبر', 'أكبر', 'اعلى', 'أعلى', 'اقل', 'أقل', 'اصغر', 'أصغر', 'الأول', 'الاول', 'الأخير', 'الاخير')) {
            const asc = has('اقل', 'أقل', 'اصغر', 'أصغر', 'الأخير', 'الاخير');
            const rows = P.filter(p => p[metric] != null).slice().sort((a, b) => asc ? (a[metric] - b[metric]) : (b[metric] - a[metric])).slice(0, 3);
            if (rows.length) {
                const label = { prog: 'نسبة الإنجاز', cur: 'قيمة العقد الحالية', paid: 'المنصرف', n: 'عدد الفريق', delay: 'أيام التأخير' }[metric];
                const fmt = v => metric === 'prog' ? P1(v) : (metric === 'cur' || metric === 'paid') ? N(v) + ' ج.م' : N(v);
                return { text: (asc ? 'الأقل' : 'الأعلى') + ' في ' + label + ':\n' + rows.map((p, i) => (i + 1) + '. ' + p.name + ' — ' + fmt(p[metric])).join('\n'), source: 'المشاريع' };
            }
        }
        // Project-specific fields
        const p = findProject(q);
        if (p) {
            const field = (label, val) => ({ text: p.name + '\n• ' + label + ': ' + (val == null || val === '' ? MISSING : val), source: 'كارت المشروع' });
            if (has('المهندس المقيم', 'المقيم')) return field('المهندس المقيم', p.resident);
            if (has('مسؤول الاداره', 'المسؤول بالإداره', 'المسؤول بالاداره')) return field('المسؤول بالإدارة', p.mgr);
            if (has('مالك', 'العميل')) return field('المالك / العميل', p.owner);
            if (has('كود المشروع', 'رقم المشروع')) return field('كود المشروع', p.code);
            if (has('ملاحظات', 'ملحوظه', 'ملاحظه')) return field('ملاحظات', p.notes);
            if (has('صور', 'صوره', 'صورته')) {
                const md = mediaOf(p);
                const ph = (md.photos || []).length;
                return { text: p.name + '\n• الصور المتاحة: ' + ph + (ph ? '' : ' — لا توجد صورة (بانتظار صور رسمية معتمدة)') + '\n• الموقع ' + (md.approx ? 'تقريبي' : 'مؤكد') + (md.note ? '\n• ' + md.note : ''), source: 'صور المشروع' };
            }
            if (has('سيار', 'عرب', 'مركب')) {
                const cars = carsForProject(p);
                return { text: cars.length ? ('سيارات ' + p.name + ' (' + cars.length + '، مرتبطة بالكود ' + shortCode(p.code) + '):\n' + cars.map(c => '• ' + (c.plate || MISSING) + ' — ' + (c.type || MISSING) + ' [' + (c.fund || MISSING) + '] السائق: ' + (c.driver || MISSING)).join('\n')) : ('لا توجد مركبات مسجلة بكود المشروع ' + (shortCode(p.code) || MISSING) + ' (المشروع ' + (p.code ? 'بلا كود مطابق في ورقة السيارات' : 'بلا كود أصلاً') + ').'), source: 'ورقة السيارات — الربط بالكود' };
            }
        }
        // Counts by location / owner
        if (has('عدد', 'كام', 'كم')) {
            const locs = [...new Set(P.map(x => x.loc).filter(Boolean))];
            const loc = locs.find(l => n.includes(norm(l)));
            if (loc) {
                const a = P.filter(x => x.loc === loc);
                return { text: 'مشاريع ' + loc + ' (' + a.length + '):\n' + a.map(x => '• ' + x.name).join('\n'), source: 'المشاريع' };
            }
            const owners = [...new Set(P.map(x => x.owner).filter(Boolean))];
            const ow = owners.find(o => n.includes(norm(o)));
            if (ow) {
                const a = P.filter(x => x.owner === ow);
                return { text: 'مشاريع المالك «' + ow + '» (' + a.length + '):\n' + a.map(x => '• ' + x.name).join('\n'), source: 'المشاريع' };
            }
        }
        return null;
    }

    function aiLocal(q) {
        const n = norm(q);
        const padded = ' ' + n.replace(/[^a-z0-9\u0621-\u064A]+/g, ' ') + ' ';
        // 0) Admin-trained answers and skills (highest priority)
        const trained = matchRemoteTraining(q);
        if (trained) return { text: trained.content, source: trained.type === 'skill' ? 'مهارة مضافة — ' + trained.title : 'تدريب المسؤول — ' + trained.title };
        // 1) High-precision PMP glossary (short Latin acronyms must match as whole words)
        for (const t of (TRAIN.glossary || [])) {
            if (t.keys.some(k => keyHit(n, padded, k))) return { text: t.definition + (t.formula ? '\nالمعادلة: ' + t.formula : '') + (t.example ? '\n' + t.example : ''), source: 'معجم PMP' };
        }
        for (const t of PMP) {
            if (t.keys.some(k => keyHit(n, padded, k))) return { text: t.d, source: 'قاعدة المعرفة PMP' };
        }
        // 2) Generic database QA (any data question: gaps, ranking, fields, counts, dues, linking)
        const gen = genericDbAnswer(q);
        if (gen) return gen;
        // 3) Enhanced: Project-specific questions (counts, progress, status)
        // Count engineers/projects
        if (padded.includes('عدد المهندسين') || padded.includes('عدد الموظفين') || padded.includes('فريق العمل') || padded.includes('عدد الفريق')) {
            const projectName = q.match(/[^\d](.+?)$/); // project name at end
            const proj = projectName ? projectName[1].trim() : null;
            const count = proj ? (D.projects.find(p => p.name === proj)?.employees?.length || 0) : (D.employees?.length || 0);
            return { text: `إجمالي الفريق: ${count} ${proj ? 'في مشروع «' + proj + '»' : ''}`, source: 'قاعدة بيانات المشروع' };
        }
        // Progress percentage
        if (padded.includes('التقدم') || padded.includes('النسبة') || padded.includes('الإنجاز') || padded.includes('النسبة المئوية')) {
            const projectName = q.match(/[^\d](.+?)$/);
            const proj = projectName ? projectName[1].trim() : null;
            const p = proj ? D.projects.find(p => p.name === proj) : currentProject();
            if (p) {
                const prog = p.prog ? Math.round(p.prog * 100) / 100 : 0;
                return { text: ` نسبة الإنجاز: ${prog}% ${proj ? 'في مشروع «' + proj + '»' : ''}`, source: 'بيانات المشروع' };
            }
        }
        // Status (timing)
        if (padded.includes('الموقف') || padded.includes('التأخير') || padded.includes('الجدول')) {
            const projectName = q.match(/[^\d](.+?)$/);
            const proj = projectName ? projectName[1].trim() : null;
            const p = proj ? D.projects.find(p => p.name === proj) : currentProject();
            if (p) {
                const timing = p.timing || 'غير مصنف';
                return { text: ` الموقف الزمني: ${timing} ${proj ? 'في مشروع «' + proj + '»' : ''}`, source: 'بيانات المشروع' };
            }
        }
        // Projects count
        if (padded.includes('عدد المشاريع') || padded.includes('عدد المشاريع')) {
            const count = D.projects ? D.projects.length : 0;
            return { text: ` إجمالي المشاريع: ${count}`, source: 'قاعدة بيانات المشروع' };
        }
        // 3) Dataset-trained intent
        const id = matchIntent(q);
        if (id) {
            const ans = aiAnswerIntent(id, q);
            if (ans) return ans;
        }
        // 3) Fallback keyword safety net
        if (n.includes('سكن') || n.includes('شقق') || n.includes('إيجار')) return { text: housingSummaryText(), source: 'ورقة السكن' };
        if (n.includes('سيار') || n.includes('مركب') || n.includes('عربي')) return { text: carsSummaryText(), source: 'ورقة السيارات' };
        if (n.includes('استيراد') || n.includes('تعديل')) return { text: importSummaryText(importLog), source: 'سجل الاستيراد' };
        if (n.includes('ملخص') || n.includes('تحليل') || n.includes('وضع')) return { text: analyze('dash').map(x => '• ' + x.title + ': ' + x.text).join('\n'), source: 'التحليل المحلي للوحة' };
        return null;
    }

    function extractSummary() {
        const X = D.extracts || [];
        const total = sum(X, x => x.val);
        const paid = X.filter(x => x.paid === 'نعم');
        const sub = X.filter(x => x.sub === 'نعم' && x.paid !== 'نعم');
        const prep = X.filter(x => x.prep === 'نعم' && x.sub !== 'نعم');
        const notPrep = X.filter(x => x.prep !== 'نعم');
        return `عدد المستخلصات: ${X.length} بقيمة إجمالية ${N(total)} ج.م.\n• تم صرفه: ${paid.length} (${N(sum(paid, x => x.val))} ج.م)\n• تم تقديمه للمالك وبانتظار الصرف: ${sub.length}\n• تم إعداده: ${prep.length}\n• لم يُعد بعد: ${notPrep.length}`;
    }

    /* Visual answers: derive professional charts from bullet lines that carry numbers */
    function buildVisual(text) {
        if (!text || typeof text !== 'string') return null;
        const labels = [], values = [], types = [];
        const lines = text.split('\n');
        for (const ln of lines) {
            // Match patterns like "• Label: 12345" or "• Label: 45.5%" or "• Label — 123"
            const m = ln.match(/^\s*•\s*(.+?)\s*[:：—]\s*(-?[\d,]+(?:\.\d+)?)\s*(%|ج\.م\.|ج\.م|يوم|نقطة)?\s*$/);
            if (m) {
                const label = m[1].trim().slice(0, 30);
                const val = parseFloat(String(m[2]).replace(/,/g, ''));
                const unit = m[3] || '';
                if (label && isFinite(val)) { labels.push(label); values.push(val); types.push(unit); }
            }
        }
        if (labels.length >= 2 && labels.length <= 15) {
            return { type: 'bar', labels, values, units: types };
        }
        return null;
    }

    function renderVisualHtml(v) {
        if (!v || !v.labels || !v.labels.length) return '';
        const max = Math.max.apply(null, v.values.map(x => Math.abs(x)).concat([1]));
        const colors = ['#f5c451', '#4da3ff', '#34d399', '#ff9f6b', '#a78bfa', '#5ad1e6', '#f472b6', '#facc15', '#fb7185', '#34d399'];
        const rows = v.labels.map((lb, i) => {
            const w = Math.max(2, Math.round(Math.abs(v.values[i]) / max * 100));
            const color = colors[i % colors.length];
            const unit = (v.units && v.units[i]) ? ' ' + v.units[i] : '';
            const valStr = String(v.values[i]).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
            return '<div class="vf-row" style="margin-bottom:10px">' +
                '<div style="display:flex;justify-content:space-between;margin-bottom:4px">' +
                '<span class="vf-lb" style="color:#cfe0ff;font-weight:600">' + esc(lb) + '</span>' +
                '<span class="vf-val" style="color:' + color + ';font-weight:800;direction:ltr">' + valStr + unit + '</span>' +
                '</div>' +
                '<div class="vf-bar-wrap"><div class="vf-bar" style="width:' + w + '%;background:linear-gradient(90deg,' + color + ',' + color + 'dd)"></div></div>' +
                '</div>';
        }).join('');
        return '<div class="ai-visual" dir="rtl" style="background:rgba(13,38,80,.4);border:1px solid #2b5096;border-radius:12px;padding:14px;margin-top:12px;box-shadow:0 4px 15px rgba(0,0,0,.3)">' +
            '<div style="font-size:13px;color:#f5c451;font-weight:800;margin-bottom:8px">📊 التقديم البصري للإجابة</div>' +
            rows +
            '</div>';
    }

    function renderChat() {
        const box = $('#chatBox');
        if (!box) return;
        box.innerHTML = chatLog.map((msg, i) => msg.role === 'me'
            ? `<div class="msg me">${esc(msg.text)}</div>`
            : `<div class="msg ai">${esc(msg.text)}${msg.visual ? renderVisualHtml(msg.visual) : ''}${msg.source ? `<span class="src">المصدر: ${esc(msg.source)}</span>` : ''} <button class="speak" data-i="${i}" title="قراءة بصوت عال">🔊</button></div>`
        ).join('');
        box.scrollTop = box.scrollHeight;
        // Auto-speak the latest AI response if enabled
        if (autoSpeak && chatLog.length) {
            const last = chatLog[chatLog.length - 1];
            if (last.role === 'ai' && !last._spoken) {
                last._spoken = true;
                setTimeout(() => speak(last.text), 500);
            }
        }
    }

    async function sendAi() {
        const input = $('#aiQ');
        if (!input) return;
        const q = input.value.trim();
        if (!q) return;
        input.value = '';
        chatLog.push({ role: 'me', text: q });
        renderChat();

        // Learning: "علّمني إن X يعني Y" — saved locally, applied to future questions
        const teach = q.match(/(?:علمني|علّمني|احفظ|اتعلم|خلي بالك)\s+أن\s+(.+?)\s+(?:يعني|معناه|=)\s+(.+)/)
            || q.match(/(.+?)\s+(?:يعني|معناه)\s+(.+)/);
        if (teach && /(علمني|علّمني|احفظ|اتعلم|خلي بالك)/.test(q)) {
            const from = teach[1].trim(), to = teach[2].trim();
            if (from && to && from.length <= 40 && to.length <= 60) {
                const rules = learnedRules().filter(r => norm(r.from) !== norm(from));
                rules.push({ from, to });
                try { localStorage.setItem('nc_ai_learned', JSON.stringify(rules.slice(-50))); } catch (e) { /* ignore */ }
                chatLog.push({ role: 'ai', text: 'تمام، حفظت: «' + from + '» يعني «' + to + '». هطبقه على أسئلتك القادمة.', source: 'التعلّم المحلي' });

                renderChat();
                return;
            }
        }

        // Conversation context: remember the last project for follow-ups ("فريقه؟"، "مستخلصاته؟")
        let effectiveQ = q;
        const fp = findProject(q);
        if (fp) aiCtx.project = fp.name;
        else if (aiCtx.project && /(فريق|مستخلص|قيم|منصرف|حال|تأخير|جدول|متبقي|عقد)/.test(norm(q))) {
            effectiveQ = q + ' ' + aiCtx.project;
        }

        const local = aiLocal(effectiveQ);
        if (local) { chatLog.push({ role: 'ai', text: local.text, source: local.source, visual: buildVisual(local.text) }); renderChat(); return; }

        // Fallback to Worker AI for live data questions
        const loadingMsg = 'جاري الإجابة من قاعدة البيانات الحية…';
        chatLog.push({ role: 'ai', text: loadingMsg, source: 'المساعد الذكي', _loading: true });
        renderChat();
        try {
            const cfg = window.NC_CONFIG || {};
            const base = String(cfg.apiBase || '').replace(/\/+$/, '');
            const res = await fetch(base + '/api/public/ai/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({
                    question: effectiveQ,
                    localAnswer: '',
                    history: chatLog.slice(-6).map(m => ({ role: m.role === 'me' ? 'user' : 'assistant', text: m.text }))
                })
            });
            const data = await res.json();
            chatLog.pop(); // remove loading message
            if (data.ok && data.answer) {
                chatLog.push({ role: 'ai', text: data.answer, source: data.source || 'المساعد الذكي (قاعدة بيانات حية)', visual: buildVisual(data.answer) });
            } else if (data.fallback) {
                chatLog.push({ role: 'ai', text: data.message || 'المساعد الذكي غير متاح حالياً. جرّب سؤالاً مثل: «كم عدد المشاريع؟» أو «ما هو SPI؟» أو «ما المشاريع المتأخرة؟»', source: 'المساعد المحلي' });
            } else {
                chatLog.push({ role: 'ai', text: 'لم أفهم السؤال. جرّب سؤالاً مثل: «كم عدد المشاريع؟» أو «ما هو SPI؟» أو «ما المشاريع المتأخرة؟» أو «إجمالي المنصرف؟». أو علّمني مصطلحاً: «علّمني أن X يعني Y».', source: 'المساعد المحلي' });
            }
        } catch (e) {
            chatLog.pop(); // remove loading message
            chatLog.push({ role: 'ai', text: 'تعذر الاتصال بالمساعد الذكي. جرّب لاحقًا أو اطرح سؤالاً بسيطاً مثل: «كم عدد المشاريع؟»', source: 'المساعد المحلي', error: true });
        }
        renderChat();
    }

    let ncAudio = null;
    function toggleSpeak() {
        autoSpeak = !autoSpeak;
        const btn = $('#speakBtn');
        const status = $('#speakStatus');
        if (btn) btn.textContent = autoSpeak ? '🔊' : '🔇';
        if (status) status.textContent = autoSpeak ? 'تحدث تلقائياً' : 'الصوت متوقف';
        if (!autoSpeak) { try { window.speechSynthesis.cancel(); if (ncAudio) { try { ncAudio.pause(); } catch (e) { } ncAudio = null; } } catch (e) { } }
        toast(autoSpeak ? 'تم تفعيل التشغيل التلقائي للصوت' : 'تم إيقاف الصوت', 'ok');
    }

    function speakLocal(text) {
        try {
            if (!('speechSynthesis' in window)) { toast('الصوت غير مدعوم في هذا المتصفح', 'err'); return; }
            window.speechSynthesis.cancel();
            const speakNow = () => {
                const u = new SpeechSynthesisUtterance(text);
                const voices = window.speechSynthesis.getVoices() || [];
                const arVoice = voices.find(v => /^ar[-_]/i.test(v.lang) && /eg/i.test(v.lang))
                    || voices.find(v => /^ar[-_]/i.test(v.lang));
                if (arVoice) { u.voice = arVoice; u.lang = arVoice.lang; }
                else u.lang = 'ar-EG';
                u.rate = 0.95;
                u.pitch = 1;
                window.speechSynthesis.speak(u);
            };
            if ((window.speechSynthesis.getVoices() || []).length) speakNow();
            else {
                let done = false;
                const once = () => { if (!done) { done = true; speakNow(); } };
                window.speechSynthesis.addEventListener('voiceschanged', once, { once: true });
                setTimeout(once, 600);
            }
        } catch (e) { toast('تعذر تشغيل الصوت', 'err'); }
    }

    /* Online Arabic TTS first (clearer voice, works because the site is hosted), device voice as fallback */
    function speak(text) {
        try {
            if (ncAudio) { try { ncAudio.pause(); } catch (e) { /* ignore */ } ncAudio = null; }
            if ('speechSynthesis' in window) window.speechSynthesis.cancel();
            const clean = String(text || '')
                .replace(/https?:\/\/\S+/g, '')
                .replace(/[•|*_#`>]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
            if (!clean) return;
            if (!navigator.onLine) { speakLocal(clean); return; }
            let chunks = clean.match(/[^.!؟?؛\n]+[.!؟?؛]?/g) || [clean];
            chunks = chunks.map(c => c.trim()).filter(Boolean);
            const short = [];
            chunks.forEach(c => {
                let rest = c;
                while (rest.length > 160) {
                    let cut = rest.lastIndexOf(' ', 160);
                    if (cut < 60) cut = 160;
                    short.push(rest.slice(0, cut).trim());
                    rest = rest.slice(cut).trim();
                }
                if (rest) short.push(rest);
            });
            if (!short.length) { speakLocal(clean); return; }
            let i = 0, failed = false;
            const next = () => {
                if (failed || i >= short.length) return;
                const a = new Audio('https://translate.google.com/translate_tts?ie=UTF-8&tl=ar&q=' + encodeURIComponent(short[i++]) + '&client=gtx');
                ncAudio = a;
                a.onended = next;
                a.onerror = () => { failed = true; speakLocal(clean); };
                const p = a.play();
                if (p && p.catch) p.catch(() => { failed = true; speakLocal(clean); });
            };
            next();
        } catch (e) { speakLocal(text); }
    }

    function startVoiceRecognition() {
        if (!('speechRecognition' in window) && !('webkitSpeechRecognition' in window)) {
            toast('الصوت غير مدعوم في هذا المتصفح', 'err');
            return;
        }
        const RecognitionClass = 'webkitSpeechRecognition' in window ? window.webkitSpeechRecognition : window.SpeechRecognition;
        const recognition = new RecognitionClass();
        recognition.lang = 'ar-EG';
        recognition.interimResults = false;
        recognition.continuous = false;

        recognition.onresult = (event) => {
            const transcript = event.results[0][0].transcript;
            $('#aiQ').value = transcript;
            sendAi();
        };

        recognition.onerror = (event) => {
            const err = (event && event.error) || '';
            if (err === 'not-allowed' || err === 'service-not-allowed') toast('الميكروفون غير مسموح — اسمح بالوصول للميكروفون ثم حاول', 'err');
            else if (err === 'no-speech') toast('لم أسمع شيئاً — قرّب الميكروفون وحاول مرة أخرى', 'err');
            else if (err === 'network') toast('التعرف الصوتي يحتاج إنترنت في هذا المتصفح', 'err');
            else toast('حدث خطأ في التعرف على الصوت', 'err');
        };

        recognition.onend = () => {
            listening = false;
            $('#voiceBtn').textContent = '🎤';
        };

        recognition.start();
        listening = true;
        $('#voiceBtn').textContent = 'استماع';
    }

    V.ai = function (m) {
        if (!chatLog.length) {
            chatLog.push({ role: 'ai', text: 'مرحباً! أنا مساعد لوحة متابعة المشاريع.\nاسألني عن أي بيانات في اللوحة: أعداد المشاريع، المتأخرات، القيم المالية، المستخلصات، فريق العمل...\nأو اسأل عن مصطلحات إدارة المشاريع: SPI، SV، RACI، تقييم المخاطر، نسبة الإنجاز، الجدول الزمني، المستخلصات.', source: 'المساعد المحلي' });
        }
        const ds = buildAiDataset();
        const remoteSkills = (REMOTE_TRAIN.skills || []).filter(x => x && x.title);
        const remoteQaCount = (REMOTE_TRAIN.qa || []).length;
        const remoteSynCount = (REMOTE_TRAIN.synonyms || []).length;
        const trainedLine = (remoteQaCount + remoteSkills.length + remoteSynCount)
            ? ` أضاف المسؤول ${remoteQaCount} سؤالاً وجواباً و${remoteSynCount} مرادفاً و${remoteSkills.length} مهارة.`
            : '';
        m.innerHTML = pageHead('المساعد الذكي', 'ai') +
            `<p class="muted">اسأل بالعربية الفصحى أو العامية عن أي بيانات في اللوحة أو عن مصطلحات إدارة المشاريع: SPI، SV، RACI، تقييم المخاطر، نسبة الإنجاز، الجدول الزمني، المستخلصات.</p>
            ${remoteSkills.length ? `<div class="chips" style="margin-bottom:10px">${remoteSkills.map(s => `<button class="chip-btn" data-q="${esc(s.title)}" title="${esc(String(s.content || '').slice(0, 180))}">🧠 ${esc(s.title)}</button>`).join('')}</div>` : ''}
            <div class="chat-wrap">
                <div class="chat" id="chatBox"></div>
                <div class="chat-input">
                <input id="aiQ" placeholder="اكتب سؤالك هنا..." autocomplete="off">
                <button class="btn" id="aiSend">إرسال</button>
                <button class="btn ghost small" id="voiceBtn" title="التعرف على الصوت">🎤</button>
                <button class="btn ghost small" id="speakBtn" title="تشغيل/إيقاف الصوت">🔊</button>
                <span id="speakStatus" style="font-size:11px;color:var(--mu);margin-left:6px">تحدث تلقائياً</span>
            </div>
                <div class="chips">
                    ${(TRAIN.suggestions || []).map(q => `<button class="chip-btn" data-q="${esc(q)}">${esc(q)}</button>`).join('')}
                </div>
            </div>`;
        renderChat();
        $('#aiSend').onclick = sendAi;
        $('#aiQ').onkeydown = e => { if (e.key === 'Enter') sendAi(); };
        m.querySelectorAll('.chip-btn').forEach(b => b.onclick = () => { $('#aiQ').value = b.dataset.q; sendAi(); });
        $('#voiceBtn').onclick = startVoiceRecognition;
        $('#speakBtn').onclick = toggleSpeak;
    };

    /* ================= Central Excel import ================= 
       Excel import, diff, approval and publishing run only in the central
       admin service (Worker + D1). This public page never parses workbooks,
       never checks an admin password and never stores local import state. */
    function openAdminCenter(route) {
        const cfg = window.NC_CONFIG || {};
        const base = String(cfg.apiBase || '').replace(/\/+$/, '');
        const adminPath = cfg.adminPath || '/admin/';
        // Always navigate in the same tab so login -> control page stays in one flow.
        location.href = base + adminPath + (route ? '#/' + route : '');
    }

    function updateUp() {
        const up = $('#up');
        if (!up) return;
        const meta = D.meta || {};
        const parts = [];
        if (meta.version) parts.push('الإصدار: ' + meta.version);
        if (meta.updatedAt) parts.push('تاريخ البيانات: ' + meta.updatedAt);
        parts.push(DATA_SOURCE.mode === 'remote'
            ? 'متصل بقاعدة البيانات المركزية'
            : (DATA_SOURCE.mode === 'cache' ? 'نسخة محفوظة للعمل بدون إنترنت' : 'نسخة محلية مضمّنة'));
        if (importLog && importLog.date) {
            const d = new Date(importLog.date);
            if (!isNaN(d)) parts.push('آخر نشر: ' + d.toLocaleDateString('en-GB'));
        }
        up.textContent = parts.join('  |  ');
    }

    /* ================= Remote dataset sync ================= */
    const LEGACY_LOCAL_KEYS = ['nc_data_v1', 'nc_data_v2', 'nc_data_v3', 'nc_import_log', 'nc_import_history', 'nc_admin_authenticated', 'nc_admin_auth_at'];
    function purgeLegacyLocalState() {
        try { LEGACY_LOCAL_KEYS.forEach(k => localStorage.removeItem(k)); } catch (e) { /* file:// or private mode */ }
    }
    function cacheDataset(d) {
        try { localStorage.setItem('nc_dataset_cache_v1', JSON.stringify(d)); } catch (e) { /* quota or private mode */ }
    }
    function applyDataset(d, mode) {
        D = normalizeDataset(d);
        DATA_SOURCE.mode = mode;
        importLog = importLogFromMeta(D.meta);
        derive();
        buildAiDataset();
        updateUp();
    }
    function apiBaseUrl() {
        const cfg = window.NC_CONFIG || {};
        return String(cfg.apiBase || '').replace(/\/+$/, '');
    }
    async function refreshFromServer(opts) {
        const base = apiBaseUrl();
        if (!base) return false;
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timeoutMs = (opts && opts.timeoutMs) || 6000;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
        try {
            const res = await fetch(base + '/api/public/dataset', { cache: 'no-store', headers: { Accept: 'application/json' }, signal: ctrl ? ctrl.signal : undefined });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const remote = await res.json();
            if (!remote || !Array.isArray(remote.projects) || !remote.meta) throw new Error('invalid dataset');
            const beforeV = (D.meta && D.meta.version) || '';
            const beforeAt = (D.meta && D.meta.importedAt) || '';
            const afterV = remote.meta.version || '';
            const afterAt = remote.meta.importedAt || '';
            const changed = beforeV !== afterV || beforeAt !== afterAt;
            if (!changed && DATA_SOURCE.mode === 'remote') return false;
            cacheDataset(remote);
            applyDataset(remote, 'remote');
            return { changed, hadBefore: !!beforeV || DATA_SOURCE.mode === 'cache', version: afterV };
        } catch (e) {
            return false;
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    /* ================= Navigation / Init ================= */
    const TABS = [
        ['dash', 'الرئيسية'],
        ['projects', 'المشاريع'],
        ['card', 'كارت المشروع'],
        ['analysis', 'تحليل المشروع'],
        ['team', 'فريق العمل'],
        ['dist', 'توزيع الفريق'],
        ['ext', 'المستخلصات'],
        ['housing', 'الإستراحات'],
        ['cars', 'السيارات'],
        ['mgmt', 'فريق الإدارة'],
        ['ai', 'المساعد الذكي'],
        ['guide', 'دليل الاستخدام']
    ];

    function go(t) {
        // Support hash with query params: #card?proj=ProjectName or #analysis?proj=ProjectName
        let projFromHash = null;
        if (t && t.includes('?')) {
            const parts = t.split('?', 2);
            t = parts[0];
            const params = new URLSearchParams(parts[1]);
            projFromHash = params.get('proj');
        }
        if (projFromHash) CUR = projFromHash;
        if (!V[t]) t = 'dash';
        currentPage = t;
        document.querySelectorAll('#nv button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
        V[t]($('#m'));
        window.scrollTo(0, 0);
    }

    function render() { go(currentPage); }

    async function init() {
        purgeLegacyLocalState();
        loadCachedTraining();
        const cached = loadCachedDataset();
        D = cached || normalizeDataset(clone(ORIGINAL));
        DATA_SOURCE.mode = cached ? 'cache' : 'local';
        importLog = importLogFromMeta(D.meta);
        derive();
        buildAiDataset();

        $('#nv').innerHTML = TABS.map(t => `<button data-t="${t[0]}">${t[1]}</button>`).join('');
        $('#nv').onclick = e => {
            const b = e.target.closest('button');
            if (b) location.hash = b.dataset.t;
        };
        addEventListener('hashchange', () => go(location.hash.slice(1)));

        // Header actions — Login goes to the control panel in the same tab.
        $('#btnImport').onclick = () => openAdminCenter();
        const homeBtn = $('#homeBtn');
        if (homeBtn) homeBtn.onclick = () => {
            if (location.hash === '#dash') go('dash'); else location.hash = 'dash';
            window.scrollTo(0, 0);
        };
        $('#btnPrint').onclick = () => window.print();
        $('#nv').onclick = e => {
            const b = e.target.closest('button');
            if (b) location.hash = b.dataset.t;
        };

        // Delegated clicks
        document.addEventListener('click', e => {
            const an = e.target.closest('[data-analyze]');
            if (an) {
                if (an.dataset.proj) CUR = an.dataset.proj;
                if (an.dataset.analyze === 'analysis') { closeModal(); if (location.hash === '#analysis') render(); else location.hash = 'analysis'; return; }
                openAnalysis(an.dataset.analyze); return;
            }

            const openM = e.target.closest('[data-open-modal]');
            if (openM) { openProjectModal(openM.dataset.openModal); return; }

            const mapJump = e.target.closest('[data-mapjump]');
            if (mapJump) { setMapProject(mapJump.dataset.mapjump, true); return; }

            const goBtn = e.target.closest('[data-go]');
            if (goBtn) {
                CUR = goBtn.dataset.go;
                closeModal();
                if (location.hash === '#card') render(); else location.hash = 'card';
                return;
            }

            const sp = e.target.closest('.speak');
            if (sp) {
                const i = +sp.dataset.i;
                if (chatLog[i]) speak(chatLog[i].text);
                return;
            }

            const adm = e.target.closest('[data-open-admin]');
            if (adm) { openAdminCenter(); return; }

            if (e.target.matches('[data-close]') || e.target.classList.contains('modal-back')) closeModal();
        });

        // Pull the canonical published dataset BEFORE first paint so the board never opens stale local/cached data;
        // fall back silently to the last cached copies when offline.
        const first = await refreshFromServer({ timeoutMs: 5000 });
        updateUp();
        go(location.hash.slice(1));
        if (first && first.changed) {
            try { toast('تم تحديث البيانات تلقائياً إلى الإصدار ' + (first.version || 'الجديد') + ' من قاعدة البيانات المركزية', 'ok'); } catch (e) { /* ignore */ }
        } else if (DATA_SOURCE.mode !== 'remote') {
            try { toast('تعذر الاتصال بقاعدة البيانات المركزية — يتم العرض من النسخة المحفوظة', 'err'); } catch (e) { /* ignore */ }
        }
        const trainChanged = await refreshTraining();
        if (trainChanged && currentPage === 'ai') render();

        // While the dashboard stays open, pick up newly published versions automatically.
        let lastCheck = Date.now();
        const checkForNewVersion = async () => {
            if (document.hidden || Date.now() - lastCheck < 45000) return;
            lastCheck = Date.now();
            const base = apiBaseUrl();
            if (!base) return;
            try {
                const r = await fetch(base + '/api/public/version', { cache: 'no-store', headers: { Accept: 'application/json' } });
                const j = r.ok ? await r.json() : null;
                const curV = (D.meta && D.meta.version) || '';
                if (j && j.meta && j.meta.version && j.meta.version !== curV) {
                    const res = await refreshFromServer();
                    if (res && res.changed) {
                        try { toast('تم تحديث البيانات تلقائياً إلى الإصدار ' + (res.version || 'الجديد'), 'ok'); } catch (e) { /* ignore */ }
                        render();
                    }
                }
                const tc = await refreshTraining();
                if (tc && currentPage === 'ai') render();
            } catch (e) { /* offline: keep showing current data */ }
        };
        window.addEventListener('focus', checkForNewVersion);
        window.addEventListener('online', checkForNewVersion);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForNewVersion(); });
        setInterval(checkForNewVersion, 60000);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { initDataFromAPI().then(init); });
    else { initDataFromAPI().then(init); }

})();
 
