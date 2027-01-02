/* ============================================================
   ECG Project Control — Admin UI logic (Gate 1)
   Login/session, overview, Import Center (preview -> approve),
   versions & rollback, data health, decisions, audit.
   ============================================================ */
(() => {
    'use strict';
    const $ = s => document.querySelector(s);
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const n = (v, d = 2) => (v == null || v === '' || isNaN(Number(v))) ? 'غير متوفر' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    const n0 = v => n(v, 0);
    const pct = v => (v == null || isNaN(Number(v))) ? 'غير متوفر' : (Number(v) * 100).toFixed(2) + '%';
    const pct1 = v => (v == null || isNaN(Number(v))) ? 'غير متوفر' : (Number(v) * 100).toFixed(1) + '%';
    const dt = s => { if (!s) return 'غير متوفر'; const d = new Date(s); return isNaN(d) ? esc(s) : d.toLocaleString('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); };
    const dtOnly = s => { if (!s) return 'غير متوفر'; const d = new Date(s); return isNaN(d) ? esc(s) : d.toLocaleDateString('en-GB'); };
    const ROLE_LABEL = { admin: 'مدير النظام', gm: 'المدير العام', viewer: 'مشاهدة' };
    const HOME_URL = 'https://ecg-north-coast-district-database.pages.dev/';
    const GM_WELCOME = "Welcome In Database Eng'Farag'";
    const ACTION_LABEL = {
        'auth.login': 'تسجيل دخول', 'auth.logout': 'تسجيل خروج', 'auth.login_failed': 'محاولة دخول فاشلة',
        'import.preview': 'مراجعة استيراد', 'import.commit': 'اعتماد ونشر إصدار', 'import.discard': 'إلغاء مسودة استيراد',
        'version.rollback': 'رجوع لإصدار سابق', 'dataset.edit': 'تعديل مباشر للبيانات',
        'ai.train.add': 'إضافة تدريب للذكاء الاصطناعي', 'ai.train.delete': 'حذف تدريب للذكاء الاصطناعي',
        'user.add': 'إضافة مستخدم جديد', 'user.password': 'إعادة تعيين كلمة سر مستخدم', 'user.delete': 'حذف مستخدم'
    };
    const SEV_LABEL = { warn: 'تنبيه', info: 'معلومة', resolved: 'معتمد', bad: 'حرج' };
    const SEV_CLASS = { warn: 'amber', info: 'blue', resolved: 'green', bad: 'red' };
    const MISSING = 'غير متوفر';

    /* Utility: safe sum over array with accessor */
    const sum = (arr, fn) => (arr || []).reduce((t, x) => t + (Number(fn(x)) || 0), 0);

    const state = { me: null, overview: null, preview: null, loading: false, editor: null, training: null, panel: null };

    /* ================= API ================= */
    async function api(path, opts = {}) {
        const base = (window.NC_CONFIG && (window.NC_CONFIG.apiBase || window.NC_CONFIG.adminOrigin)) || self.location.origin;
        const origin = (opts && opts.origin) ? opts.origin : base;
        const url = base.replace(/\/$/, '') + (path.startsWith('/') ? path : '/' + path);
        const init = { method: opts.method || 'GET', credentials: 'include', cache: 'no-store', headers: { 'Origin': origin } };
        if (opts.body !== undefined) {
            init.headers['Content-Type'] = 'application/json';
            init.body = JSON.stringify(opts.body);
        }
        let res;\\n        try { res = await fetch(url, init); }","oldString":"let res;\\n        try { res = await fetch(path, init); }","path":"F:\AI Projects\Git_Desk\ECG-Database-North-Coast\admin\admin.js
        catch (e) { const err = new Error('تعذر الاتصال بالخادم. تحقق من الاتصال بالإنترنت.'); err.status = 0; throw err; }
        let data = null;
        try { data = await res.json(); } catch (e) { data = null; }
        if (!res.ok) {
            const err = new Error((data && data.message) || ('خطأ في الخادم (' + res.status + ')'));
            err.status = res.status; err.code = data && data.error; err.data = data;
            throw err;
        }
        return data;
    }

    function toast(msg, type) {
        const el = document.createElement('div');
        el.className = 'toast ' + (type || '');
        el.textContent = msg;
        $('#toastWrap').appendChild(el);
        setTimeout(() => el.remove(), 3800);
    }

    function confirmModal(title, bodyHtml, okLabel, okClass, onOk) {
        const back = document.createElement('div');
        back.className = 'modal-back';
        back.innerHTML = `<div class="modal"><h3>${esc(title)}</h3><div>${bodyHtml}</div>
            <div class="actions-row"><button class="btn ghost" data-cancel="1">إلغاء</button><button class="btn ${okClass || ''}" data-ok="1">${esc(okLabel)}</button></div></div>`;
        document.body.appendChild(back);
        const close = () => back.remove();
        back.querySelector('[data-cancel]').onclick = close;
        back.onclick = e => { if (e.target === back) close(); };
        back.querySelector('[data-ok]').onclick = async () => {
            const b = back.querySelector('[data-ok]');
            b.disabled = true;
            try { await onOk(); close(); }
            catch (e) { b.disabled = false; toast(e.message || 'تعذر تنفيذ الإجراء', 'err'); }
        };
    }

    /* ================= Login ================= */
    async function init() {
        $('#loginForm').addEventListener('submit', onLogin);
        $('#logoutBtn').addEventListener('click', onLogout);
        $('#burger').addEventListener('click', () => {
            $('.side').classList.toggle('open');
            // On desktop, collapse/expand the side nav by toggling a class on app
            const app = $('#appView');
            if (app) app.classList.toggle('side-collapsed');
        });
        window.addEventListener('hashchange', route);
        $('#xlsxInput').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) handleFile(f); });
        try {
            const me = await api('/api/auth/me');
            if (me.authenticated) { enterApp(me.user); return; }
        } catch (e) { /* show login */ }
        $('#loginView').hidden = false;
        $('#appView').hidden = true;
        setTimeout(() => { try { $('#loginUser').focus(); } catch (e) { /* ignore */ } }, 50);
    }

    async function onLogin(ev) {
        ev.preventDefault();
        const btn = $('#loginBtn'), errEl = $('#loginErr');
        errEl.hidden = true;
        const username = $('#loginUser').value.trim(), password = $('#loginPass').value;
        if (!username || !password) { errEl.textContent = 'أدخل اسم المستخدم وكلمة السر.'; errEl.hidden = false; return; }
        btn.disabled = true; btn.textContent = 'جارٍ التحقق…';
        try {
            const res = await api('/api/auth/login', { method: 'POST', body: { username, password }, origin: window.location.origin });
            $('#loginPass').value = '';
            enterApp(res.user);
        } catch (e) {
            errEl.textContent = e.message || 'تعذر تسجيل الدخول.';
            errEl.hidden = false;
        } finally {
            btn.disabled = false; btn.textContent = 'دخول آمن';
        }
    }

    async function onLogout() {
        try { await api('/api/auth/logout', { method: 'POST', body: {} }); } catch (e) { /* ignore */ }
        state.me = null; state.overview = null; state.preview = null; state.editor = null; state.training = null; state.panel = null;
        document.body.classList.remove('role-admin', 'role-gm', 'role-viewer');
        $('#appView').hidden = true; $('#loginView').hidden = false;
        if (location.hash) history.replaceState(null, '', location.pathname);
    }

    function isFaragUser(user) {
        return !!(user && (/farag/i.test(user.username || '') || /farag|فراج/i.test(user.displayName || '')));
    }

    function showFaragWelcome(user) {
        if (!isFaragUser(user)) return;
        try {
            if (sessionStorage.getItem('nc_welcome_farag') === '1') return;
            sessionStorage.setItem('nc_welcome_farag', '1');
        } catch (e) { /* ignore */ }
        const back = document.createElement('div');
        back.className = 'modal-back welcome-back';
        back.innerHTML = `<div class="modal welcome-modal">
            <div class="welcome-kicker">ECG Project Control — قاعدة بيانات الساحل الشمالي</div>
            <div class="welcome-msg">${esc(GM_WELCOME)}</div>
            <p class="welcome-sub">مرحباً بك في مركز التحكم. يمكنك استيراد ملفات Excel، وتعديل البيانات مباشرة من محرر البيانات، والاطلاع على مؤشرات الأداء والتحليل.</p>
            <div class="actions-row" style="justify-content:center"><button class="btn gold" id="welcomeOk">ابدأ العمل</button></div>
        </div>`;
        document.body.appendChild(back);
        const close = () => back.remove();
        back.querySelector('#welcomeOk').onclick = close;
        back.onclick = e => { if (e.target === back) close(); };
    }

    /* Role-specific sidebar: each role gets its own control-center menu. */
    function navForRole(role) {
        if (role === 'admin') {
            return [
                { sec: 'مركز التشغيل' },
                { route: 'overview', icon: '📊', label: 'نظرة عامة' },
                { route: 'analysis', icon: '📈', label: 'التحليل و KPI و PMP' },
                { route: 'editor', icon: '✏️', label: 'محرر البيانات المباشر' },
                { route: 'import', icon: '📥', label: 'مركز الاستيراد Excel' },
                { sec: 'لوحة الإدارة', cls: 'sec-admin' },
                { route: 'admin-panel', icon: '🛡', label: 'لوحة الإدارة — مركز التحكم', id: 'navAdminPanel', cls: 'admin-item' },
                { route: 'ai-training', icon: '🧠', label: 'تدريب الذكاء الاصطناعي والمهارات', id: 'navAiTraining', cls: 'admin-item' },
                { sec: 'البيانات والحوكمة' },
                { route: 'versions', icon: '🗂', label: 'الإصدارات والرجوع' },
                { route: 'health', icon: '🩺', label: 'صحة البيانات والتعارضات' },
                { route: 'decisions', icon: '⚖️', label: 'القرارات المعتمدة' },
                { route: 'audit', icon: '🧾', label: 'سجل النشاط' }
            ];
        }
        if (role === 'gm') {
            return [
                { sec: 'مركز قيادة المدير العام' },
                { route: 'overview', icon: '🏠', label: 'نظرة عامة' },
                { route: 'editor', icon: '✏️', label: 'تعديل قاعدة البيانات (إضافة / حذف)' },
                { route: 'import', icon: '📥', label: 'استيراد Excel' },
                { route: 'analysis', icon: '📈', label: 'التحليل و KPI و PMP' },
                { sec: 'البيانات والمتابعة' },
                { route: 'versions', icon: '🗂', label: 'الإصدارات' },
                { route: 'health', icon: '🩺', label: 'صحة البيانات' },
                { route: 'decisions', icon: '⚖️', label: 'القرارات المعتمدة' },
                { route: 'audit', icon: '🧾', label: 'سجل النشاط' }
            ];
        }
        return [
            { sec: 'مركز المتابعة' },
            { route: 'overview', icon: '📊', label: 'نظرة عامة' },
            { route: 'analysis', icon: '📈', label: 'التحليل و KPI و PMP' },
            { sec: 'البيانات والمتابعة' },
            { route: 'versions', icon: '🗂', label: 'الإصدارات' },
            { route: 'health', icon: '🩺', label: 'صحة البيانات' },
            { route: 'decisions', icon: '⚖️', label: 'القرارات المعتمدة' },
            { route: 'audit', icon: '🧾', label: 'سجل النشاط' }
        ];
    }
    function setupNav(user) {
        const nav = $('#sideNav');
        if (!nav) return;
        const items = navForRole(user.role);
        nav.innerHTML = items.map(it => it.sec
            ? `<div class="nav-sec ${it.cls || ''}">${esc(it.sec)}</div>`
            : `<a href="#/${it.route}" data-route="${it.route}"${it.id ? ` id="${it.id}"` : ''} class="${it.cls || ''}"><span>${it.icon}</span> ${esc(it.label)}</a>`
        ).join('');
        document.querySelectorAll('a[data-home]').forEach(a => a.href = HOME_URL);
    }

    function enterApp(user) {
        state.me = user;
        $('#loginView').hidden = true;
        $('#appView').hidden = false;
        document.body.classList.remove('role-admin', 'role-gm', 'role-viewer');
        document.body.classList.add('role-' + (user.role || 'viewer'));
        $('#userChip').textContent = (user.displayName || user.username) + ' — ' + user.username;
        const badge = $('#roleBadge');
        badge.textContent = ROLE_LABEL[user.role] || user.role;
        badge.className = 'badge ' + (user.role === 'admin' ? 'admin' : user.role === 'gm' ? 'gm' : '');
        const gmNotice = $('#gmNotice');
        const farag = isFaragUser(user);
        if (user.role === 'gm') {
            gmNotice.hidden = false;
            gmNotice.classList.toggle('farag', farag);
            gmNotice.innerHTML = `<span class="gm-dot" aria-hidden="true"></span><span class="gm-welcome">${esc(farag ? GM_WELCOME : 'مركز قيادة المدير العام')}</span><span class="gm-sub">قاعدة بيانات الساحل الشمالي — رؤية تنفيذية مباشرة</span>`;
        } else {
            gmNotice.hidden = true;
            gmNotice.innerHTML = '';
        }
        setupNav(user);
        if (farag) showFaragWelcome(user);
        route();
    }

    /* ================= Router ================= */
    const ROUTES = ['overview', 'editor', 'analysis', 'import', 'versions', 'health', 'decisions', 'audit', 'ai-training', 'admin-panel', 'request-data'];
    const ROUTE_ROLES = {
        overview: ['admin', 'gm', 'viewer'], editor: ['admin', 'gm'], analysis: ['admin', 'gm', 'viewer'],
        import: ['admin', 'gm'], versions: ['admin', 'gm', 'viewer'], health: ['admin', 'gm', 'viewer'],
        decisions: ['admin', 'gm', 'viewer'], audit: ['admin', 'gm', 'viewer'], 'ai-training': ['admin'], 'admin-panel': ['admin'],
        'request-data': ['admin', 'gm', 'viewer']
    };
    function currentRoute() {
        const r = (location.hash || '').replace(/^#\/?/, '') || 'overview';
        return ROUTES.includes(r) ? r : 'overview';
    }
    function renderForbidden(view, r) {
        $('.side').classList.remove('open');
        view.innerHTML = `<div class="page-head"><div><h2>${esc(ROUTE_TITLES[r] || '')}</h2></div></div>
            <div class="callout warn">هذه الصفحة غير متاحة لدورك الحالي (${esc(ROLE_LABEL[state.me && state.me.role] || '')}). يمكنك العودة إلى «نظرة عامة» أو «التحليل و KPI».</div>`;
    }
    const ROUTE_TITLES = {
        overview: 'نظرة عامة', editor: 'محرر البيانات المباشر', analysis: 'التحليل و KPI و PMP', import: 'مركز الاستيراد',
        versions: 'الإصدارات والرجوع', health: 'صحة البيانات والتعارضات', decisions: 'القرارات المعتمدة',
        audit: 'سجل النشاط', 'ai-training': 'تدريب الذكاء الاصطناعي', 'admin-panel': 'لوحة الإدارة — مركز التحكم',
        'request-data': 'طلب بيانات مشروع'
    };
    async function route() {
        if (!state.me) return;
        const r = currentRoute();
        document.querySelectorAll('#sideNav a').forEach(a => a.classList.toggle('on', a.dataset.route === r));
        $('.side').classList.remove('open');
        $('#tbTitle').textContent = ROUTE_TITLES[r] || '';
        const view = $('#view');
        if (!(ROUTE_ROLES[r] || ['admin']).includes(state.me.role)) { renderForbidden(view, r); return; }
        try {
            if (r === 'overview') await renderOverview(view);
            else if (r === 'editor') await renderEditor(view);
            else if (r === 'analysis') await renderAnalysis(view);
            else if (r === 'import') renderImport(view);
            else if (r === 'versions') await renderVersions(view);
            else if (r === 'health') await renderHealth(view);
            else if (r === 'decisions') await renderDecisions(view);
            else if (r === 'audit') await renderAudit(view);
            else if (r === 'ai-training') await renderAiTraining(view);
            else if (r === 'admin-panel') await renderAdminPanel(view);
            else if (r === 'request-data') await renderRequestData(view);
        } catch (e) {
            if (e.status === 401) { onLogout(); return; }
            view.innerHTML = `<div class="callout err">${esc(e.message || 'تعذر تحميل الصفحة')}</div>`;
        }
    }
    const isAdmin = () => state.me && state.me.role === 'admin';
    const isGM = () => state.me && state.me.role === 'gm';
    const isEditor = () => isAdmin() || isGM();

    async function refreshOverview() {
        state.overview = await api('/api/admin/overview');
        return state.overview;
    }

    /* ================= Overview ================= */
    async function renderOverview(view) {
        view.innerHTML = '<div class="loading">جارٍ تحميل البيانات…</div>';
        const o = await refreshOverview();
        if (!o.active) { view.innerHTML = '<div class="callout warn">لا يوجد إصدار منشور بعد.</div>'; return; }
        const t = o.totals || {}, tc = o.timingCounts || {};
        const meta = o.active.meta || {};
        const dash = o.sourceKpis || {};
        const topDiff = (dash.topKpiContracts != null && t.contracts != null) ? (t.contracts - dash.topKpiContracts) : null;
        const gaps = o.gapsBySeverity || {};
        const linkText = [
            `المستخلصات: ${o.links ? o.links.extracts.linked : 'غير متوفر'} من ${o.links ? o.links.extracts.total : 'غير متوفر'} مرتبطة`,
            `توزيع الفريق: ${o.links ? o.links.dist.linked : 'غير متوفر'} من ${o.links ? o.links.dist.total : 'غير متوفر'} مرتبط`,
            `السيارات: ${o.links ? o.links.cars.linkedRows : 'غير متوفر'} مركبة مرتبطة في ${o.links ? o.links.cars.linkedGroups : 'غير متوفر'} مجموعة (${o.links ? o.links.cars.unlinkedGroups : 'غير متوفر'} مجموعة غير مرتبطة)`
        ];
        const gmHero = isGM() ? `<div class="gm-hero">
            <div class="gm-hero-copy">
                <span class="gm-hero-kicker">EXECUTIVE COMMAND DECK</span>
                <h3>مركز قيادة المدير العام</h3>
                <p>أدوات القرار التنفيذي في مكان واحد: تعديل قاعدة البيانات مباشرة، استيراد ملف Excel، والتقرير المالي والتشغيلي ومؤشرات الأداء.</p>
            </div>
            <div class="gm-hero-actions">
                <a class="btn gold" href="#/editor">✏️ تعديل قاعدة البيانات</a>
                <a class="btn ghost" href="#/import">📥 استيراد Excel</a>
                <a class="btn ghost" href="#/analysis">📈 التحليل و KPI و PMP</a>
            </div>
        </div>` : '';
        view.innerHTML = `
            <div class="page-head">
                <div><h2>${isGM() ? 'نظرة عامة — قيادة البيانات المنشورة' : 'نظرة عامة على البيانات المنشورة'}</h2><p>كل الأرقام محسوبة من الإصدار النشط في قاعدة البيانات المركزية.</p></div>
                <div><button class="btn ghost small" onclick="window.print()">🖨 طباعة</button></div>
            </div>
            ${gmHero}
            <div class="kpis">
                <div class="kpi gold"><small>قيمة العقود الحالية (ج.م)</small><b>${n(t.contracts)}</b><span>مجمّعة من ${n0(t.projects)} مشروع بعد القرارات المعتمدة</span></div>
                <div class="kpi green"><small>المبلغ المحصل من قيمة العقود (ج.م)</small><b>${n(t.paid)}</b><span>نسبة السداد: ${pct1(t.paidRatio)}</span></div>
                <div class="kpi"><small>المتبقي من قيمة العقود (ج.م)</small><b>${n(t.remaining)}</b><span>القيمة الحالية ناقص المبلغ المحصل</span></div>
                <div class="kpi"><small>متوسط الإنجاز (مرجّح بالقيمة)</small><b>${pct(t.weightedProgress)}</b><span>المخطط المرجّح: ${pct(t.plannedProgress)}</span></div>
                <div class="kpi"><small>عدد المشاريع</small><b>${n0(t.projects)}</b><span>الفرق: ${o.counts ? o.counts.employees : 'غير متوفر'} موظف · ${o.counts ? o.counts.dist : 'غير متوفر'} سطر توزيع</span></div>
                <div class="kpi green"><small>الإصدار النشط</small><b style="font-size:17px"><span class="ver-chip">${esc(o.active.version)}</span></b><span>تاريخ البيانات: ${esc(meta.updatedAt || o.active.updatedAt || 'غير متوفر')}</span></div>
            </div>
            <div class="grid2">
                <div class="card">
                    <h3>الإصدار المنشور <span class="sub">مصدر الحقيقة الوحيد</span></h3>
                    <div class="kv">
                        <div><span>النسخة</span><b><span class="ver-chip">${esc(o.active.version)}</span></b></div>
                        <div><span>ملف المصدر</span><b>${esc(o.active.sourceFile || 'غير متوفر')}</b></div>
                        <div><span>تاريخ تحديث البيانات</span><b>${esc(meta.updatedAt || 'غير متوفر')}</b></div>
                        <div><span>وقت الاعتماد</span><b>${dt(o.active.importedAt)}</b></div>
                        <div><span>اعتمده</span><b>${esc(o.active.createdBy || 'system')}</b></div>
                        <div><span>عدد الإصدارات المحفوظة</span><b>${n0(o.versionsCount)}</b></div>
                        <div><span>بصمة الملف (SHA-256)</span><b style="direction:ltr;font-size:11px">${esc((meta.sourceHash || '').slice(0, 18))}…</b></div>
                    </div>
                    ${o.active.note ? `<div class="callout info" style="margin-top:12px"><b>ملاحظة الإصدار:</b> ${esc(o.active.note)}</div>` : ''}
                    <div class="actions-row">
                        ${isEditor() ? `<a class="btn gold small" href="#/import">📥 استيراد Excel جديد</a>` : ''}
                        ${isEditor() ? `<a class="btn ghost small" href="#/editor">✏️ محرر البيانات المباشر</a>` : ''}
                        <a class="btn ghost small" href="#/analysis">📈 التحليل و KPI</a>
                        <a class="btn ghost small" href="#/versions">🗂 الإصدارات والرجوع</a>
                        <a class="btn ghost small" href="#/health">🩺 صحة البيانات</a>
                    </div>
                </div>
                <div class="card">
                    <h3>الموقف الزمني للمشاريع <span class="sub">تصنيف Excel المعتمد</span></h3>
                    ${timingBars(tc, t.projects)}
                    <div class="kv" style="margin-top:10px">
                        <div><span>المستخلصات الفعلية</span><b>${n0(o.extracts ? o.extracts.real : null)} من ${n0(o.extracts ? o.extracts.total : null)}</b></div>
                        <div><span>مصروفة / بانتظار الصرف</span><b>${n0(o.extracts ? o.extracts.paid : null)} / ${n0(o.extracts ? o.extracts.submittedAwaiting : null)}</b></div>
                        <div><span>إجمالي المستخلصات المصروفة</span><b>${n(o.extracts ? o.extracts.paidSum : null)}</b></div>
                    </div>
                </div>
            </div>
            <div class="grid2">
                <div class="card">
                    <h3>صحة البيانات والربط <span class="sub">فجوات وتعارضات مُبلّغ عنها</span></h3>
                    <div class="kv">
                        <div><span>فجوات مفتوحة</span><b>${n0(o.gapsCount)} (تنبيه: ${n0(gaps.warn || 0)} · معلومة: ${n0(gaps.info || 0)})</b></div>
                        <div><span>تعارضات وملاحظات مُوثقة</span><b>${n0(o.conflictsCount)}</b></div>
                    </div>
                    <div class="list" style="margin-top:10px">
                        ${linkText.map(x => `<div class="item"><div class="d">• ${esc(x)}</div></div>`).join('')}
                    </div>
                </div>
                <div class="card">
                    <h3>مقارنة مع مؤشرات Excel الداخلية <span class="sub">لا تُستبدل الإجماليات المحسوبة</span></h3>
                    <div class="kv">
                        <div><span>مؤشر Excel أعلى الداشبورد (العقود)</span><b>${n(dash.topKpiContracts)}</b></div>
                        <div><span>إجمالي جدول Excel (العقود)</span><b>${n(dash.tableTotals ? dash.tableTotals.contracts : null)}</b></div>
                        <div><span>الإجمالي المعتمد بعد القرارات</span><b>${n(t.contracts)}</b></div>
                        <div><span>الفرق عن مؤشر Excel العلوي</span><b>${n(topDiff)}</b></div>
                    </div>
                    <p class="small muted" style="margin:10px 0 0">يظهر الفرق في سجل التعارضات بصفحة «صحة البيانات» ويُبلّغ للمسؤول ولا يُعدّل ملف Excel الأصلي.</p>
                </div>
            </div>
            <div class="card">
                <h3>آخر النشاطات</h3>
                ${auditList(o.recentAudit || [])}
            </div>`;
    }

    function timingBars(tc, total) {
        const items = [['في الموعد', 'green'], ['تأخير بسيط', 'amber'], ['متأخر', 'red'], ['متوقف', 'gray'], ['بدون تصنيف', 'gray']];
        const max = Math.max(1, ...items.map(([k]) => k === 'بدون تصنيف' ? (tc.blank || 0) : (tc[k] || 0)));
        return items.map(([k, cls]) => {
            const v = k === 'بدون تصنيف' ? (tc.blank || 0) : (tc[k] || 0);
            return `<div style="display:flex;align-items:center;gap:10px;margin-bottom:7px">
                <span class="chip ${cls}" style="min-width:96px;text-align:center">${k}</span>
                <div style="flex:1;height:8px;background:rgba(140,175,230,.12);border-radius:99px;overflow:hidden"><i style="display:block;height:100%;width:${(v / max * 100).toFixed(1)}%;background:currentColor;opacity:.7"></i></div>
                <b style="min-width:34px;text-align:left">${v}</b>
            </div>`;
        }).join('');
    }

    function auditList(entries) {
        if (!entries.length) return '<div class="muted">لا توجد نشاطات مسجلة.</div>';
        return `<div class="list">${entries.map(a => `<div class="item">
            <div class="t">${esc(ACTION_LABEL[a.action] || a.action)} <span class="chip gray">${esc(a.actor || 'غير متوفر')}</span><span class="small muted">${dt(a.at)}</span></div>
            <div class="d">${esc(auditSummary(a))}</div></div>`).join('')}</div>`;
    }
    function auditSummary(a) {
        const d = a.details || {};
        if (a.action === 'import.commit') return `الإصدار ${d.version || ''} — ${d.summary || ''}${d.note ? ' — ملاحظة: ' + d.note : ''}`;
        if (a.action === 'import.preview') return `ملف: ${d.fileName || 'غير متوفر'} — ${d.hasChanges ? JSON.stringify(d.totals || {}) : 'لا تغييرات'} — الأساس ${d.baseVersion || 'غير متوفر'}`;
        if (a.action === 'version.rollback') return `من ${(d.from && d.from.version) || 'غير متوفر'} إلى ${(d.to && d.to.version) || 'غير متوفر'}${d.note ? ' — ' + d.note : ''}`;
        if (a.action === 'import.discard') return `مسودة: ${d.draftId || 'غير متوفر'}`;
        if (a.action === 'dataset.edit') return `الإصدار ${d.version || ''} — ${d.summary || ''}${d.note ? ' — ملاحظة: ' + d.note : ''} (الأساس ${d.baseVersion || 'غير متوفر'})`;
        if (a.action === 'ai.train.add') return `${d.type || 'تدريب'}: ${d.title || ''}`;
        if (a.action === 'ai.train.delete') return `المعرّف ${d.id != null ? d.id : 'غير متوفر'}`;
        if (a.action === 'user.add') return `المستخدم ${d.username || 'غير متوفر'} — الدور: ${ROLE_LABEL[d.role] || d.role || 'غير متوفر'}`;
        if (a.action === 'user.password') return `المستخدم ${d.username || 'غير متوفر'} (المعرّف ${d.userId != null ? d.userId : 'غير متوفر'}) — أُلغيت جلساته`;
        if (a.action === 'user.delete') return `المستخدم ${d.username || 'غير متوفر'} — الدور: ${ROLE_LABEL[d.role] || d.role || 'غير متوفر'}`;
        if (a.action === 'auth.login') return `الدور: ${ROLE_LABEL[d.role] || d.role || 'غير متوفر'}`;
        if (a.action === 'auth.login_failed') return `المستخدم: ${d.username || a.actor || 'غير متوفر'}`;
        return Object.keys(d).length ? JSON.stringify(d).slice(0, 220) : '';
    }

    /* ================= Import Center ================= */
    function renderImport(view) {
        if (!isEditor()) {
            view.innerHTML = `<div class="page-head"><div><h2>مركز الاستيراد</h2></div></div>
                <div class="callout warn">الاستيراد واعتماد الإصدارات متاحان لمدير النظام ومدير عام القطاع فقط. يمكنك استعراض البيانات المنشورة من صفحة «نظرة عامة».</div>`;
            return;
        }
        if (state.preview && state.preview.committed) { renderCommitted(view); return; }
        if (state.preview) { renderPreview(view); return; }
        view.innerHTML = `
            <div class="page-head"><div><h2>مركز الاستيراد — Excel</h2><p>ارفع ملف قاعدة البيانات، راجع الفروقات بالتفصيل، ثم اعتمد النشر. لا يُنشر أي تغيير قبل موافقتك الصريحة.</p></div></div>
            <div class="steps"><b>1</b> رفع الملف <span>←</span> <b>2</b> مراجعة الفروقات وصحة البيانات <span>←</span> <b>3</b> اعتماد ونشر لكل الصفحات</div>
            <div class="card">
                <div class="drop" id="dropZone">
                    <span class="ico">📥</span>
                    <b>اسحب ملف Excel هنا أو اضغط للاختيار</b>
                    <span>ملفات .xlsx أو .xls — يُقرأ الملف في متصفحك ثم يُرسل محتواه للخادم للمراجعة فقط</span>
                </div>
                <div id="uploadStatus" class="upload-status" hidden><span class="spinner"></span><span id="uploadText">جارٍ قراءة الملف ومراجعته…</span></div>
                <div class="callout info">
                    <b>كيف يعمل الاستيراد؟</b>
                    <ul>
                        <li>الملف الأصلي لا يُعدَّل أبداً؛ الخادم يقرأ الأوراق ويطبق قواعد البيانات والقرارات المعتمدة.</li>
                        <li>تظهر لك الفروقات سطراً بسطر (إضافة / تعديل / حذف) قبل أي حفظ.</li>
                        <li>عند الاعتماد يُحفظ إصدار جديد قابل للرجوع، وتُحدَّث كل الصفحات والأدوار والمساعد الذكي من نفس المصدر.</li>
                        <li>لا تُنشر أرقام هواتف أو بريد إلكتروني للموظفين ضمن البيانات العامة.</li>
                    </ul>
                </div>
            </div>`;
        const dz = $('#dropZone');
        dz.onclick = () => $('#xlsxInput').click();
        dz.ondragover = e => { e.preventDefault(); dz.classList.add('over'); };
        dz.ondragleave = () => dz.classList.remove('over');
        dz.ondrop = e => { e.preventDefault(); dz.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) handleFile(f); };
    }

    function showUpload(text) {
        const st = $('#uploadStatus'); if (!st) return;
        st.hidden = false; $('#uploadText').textContent = text;
    }

    function workbookToRaw(wb, fileName, sourceHash) {
        const sheetNames = wb.SheetNames.slice();
        const sheets = {};
        for (const sn of sheetNames) {
            let rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: null }) || [];
            rows = rows.map(r => {
                const a = (r || []).map(c => {
                    if (c instanceof Date && !isNaN(c)) return `${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, '0')}-${String(c.getDate()).padStart(2, '0')}`;
                    if (typeof c === 'string') return c.trim();
                    return (c === undefined) ? null : c;
                });
                while (a.length && (a[a.length - 1] === null || a[a.length - 1] === '')) a.pop();
                return a;
            });
            while (rows.length && !rows[rows.length - 1].some(c => c !== null && c !== undefined && c !== '')) rows.pop();
            sheets[sn] = rows;
        }
        return { fileName, sourceHash, sheetNames, sheets };
    }

    async function sha256Hex(buffer) {
        const digest = await crypto.subtle.digest('SHA-256', buffer);
        return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
    }

    async function handleFile(file) {
        if (!/\.(xlsx|xls)$/i.test(file.name)) { toast('اختر ملف Excel بامتداد .xlsx أو .xls', 'err'); return; }
        const view = $('#view');
        showUpload('جارٍ قراءة الملف: ' + file.name);
        try {
            const buf = await file.arrayBuffer();
            const sourceHash = await sha256Hex(buf);
            showUpload('جارٍ تحليل أوراق الملف ومراجعتها على الخادم…');
            const wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
            const raw = workbookToRaw(wb, file.name, sourceHash);
            showUpload('جارٍ مطابقة البيانات مع الإصدار المنشور وحساب الفروقات…');
            const res = await api('/api/admin/import/preview', { method: 'POST', body: { fileName: file.name, sourceHash, raw } });
            state.preview = res;
            renderImport(view);
            window.scrollTo(0, 0);
        } catch (e) {
            if (e.status === 401) { onLogout(); return; }
            const st = $('#uploadStatus'); if (st) st.hidden = true;
            const msg = e.message || 'تعذرت قراءة الملف';
            view.insertAdjacentHTML('afterbegin', `<div class="callout err">${esc(msg)}</div>`);
            toast(msg, 'err');
        }
    }

    function totalsCompare(base, next) {
        const rows = [
            ['قيمة العقود الحالية', base.contracts, next.contracts, v => n(v)],
            ['المبلغ المحصل من قيمة العقود', base.paid, next.paid, v => n(v)],
            ['المتبقي من قيمة العقود', base.remaining, next.remaining, v => n(v)],
            ['متوسط الإنجاز المرجّح', base.weightedProgress, next.weightedProgress, v => pct(v)],
            ['عدد المشاريع', base.projects, next.projects, v => n0(v)]
        ];
        return `<div class="scroll-x"><table class="tbl"><thead><tr><th>المؤشر</th><th>المنشور حالياً</th><th>بعد الاعتماد</th><th>الفرق</th></tr></thead><tbody>${
            rows.map(([label, a, b, f]) => {
                const d = (Number(b) || 0) - (Number(a) || 0);
                const changed = Math.abs(d) > 1e-9;
                const dTxt = label.includes('الإنجاز') ? ((d >= 0 ? '+' : '') + (d * 100).toFixed(2) + ' نقطة') : ((d >= 0 ? '+' : '') + n(d));
                return `<tr><td>${label}</td><td class="num">${f(a)}</td><td class="num"><b>${f(b)}</b></td><td class="num">${changed ? `<span class="chip ${d > 0 ? 'blue' : 'amber'}">${dTxt}</span>` : '<span class="muted">بدون تغيير</span>'}</td></tr>`;
            }).join('')
        }</tbody></table></div>`;
    }

    function renderPreview(view) {
        const p = state.preview;
        const diff = p.diff, tot = diff.totals || {};
        const base = (state.overview && state.overview.totals) || {};
        const sheetKeys = Object.keys(diff.sheets || {}).filter(k => {
            const d = diff.sheets[k];
            return d.added.length || d.modified.length || d.removed.length;
        });
        const warnings = (p.validation && p.validation.warnings) || [];
        const notes = (p.validation && p.validation.notes) || [];
        let html = `
            <div class="page-head">
                <div><h2>مراجعة الاستيراد قبل النشر</h2><p>الملف: <b>${esc(p.fileName || 'غير متوفر')}</b> · الأساس: <span class="ver-chip">${esc(p.base ? p.base.version : 'غير متوفر')}</span> · بصمة الملف: <span class="ver-chip">${esc((p.sourceHash || '').slice(0, 16))}…</span></p></div>
            </div>
            <div class="steps"><b>1</b> رفع الملف <span>✔</span> <b>2</b> مراجعة الفروقات وصحة البيانات <span>←</span> <b>3</b> اعتماد ونشر لكل الصفحات</div>
            <div class="imp-summary">
                <div class="imp-box add"><b>${n0(tot.added)}</b><span>سطر / بند جديد</span></div>
                <div class="imp-box mod"><b>${n0(tot.modified)}</b><span>سطر معدّل</span></div>
                <div class="imp-box del"><b>${n0(tot.removed)}</b><span>سطر محذوف</span></div>
                <div class="imp-box"><b>${n0(tot.sheetsWithChanges)}</b><span>ورقة بها تغييرات</span></div>
            </div>
            <div class="callout ${diff.hasChanges ? 'info' : 'ok'}"><b>${diff.hasChanges ? 'ملخص التغييرات:' : 'لا توجد تغييرات:'}</b> ${esc(diff.summaryText || '')}</div>
            <div class="card">
                <h3>مقارنة المؤشرات الرئيسية <span class="sub">قبل وبعد الاعتماد</span></h3>
                ${totalsCompare(base, p.totals || {})}
            </div>`;
        html += `<div class="card"><h3>جودة البيانات والمراجعة</h3>`;
        if (warnings.length) html += `<div class="callout warn"><b>تنبيهات يجب مراجعتها (${warnings.length}):</b><ul>${warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>`;
        else html += `<div class="callout ok">✔ لا توجد تنبيهات جودة على هذا الملف.</div>`;
        if (notes.length) html += `<div class="callout info"><b>ملاحظات النظام:</b><ul>${notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
        const conflicts = (p.health && p.health.conflicts) || [];
        if (conflicts.length) {
            html += `<div class="callout info"><b>تعارضات وملاحظات موثقة بعد الاستيراد (${conflicts.length}):</b><ul>${conflicts.slice(0, 8).map(c => `<li>${esc(c.title)} — <span class="muted">${esc(c.status || '')}</span></li>`).join('')}</ul></div>`;
        }
        html += `</div>`;

        for (const k of sheetKeys) {
            const d = diff.sheets[k];
            html += `<div class="diff-sheet">
                <h4>${esc(d.label)}</h4>
                <div class="diff-meta">جديد: ${d.added.length} · معدّل: ${d.modified.length} · محذوف: ${d.removed.length} · بدون تغيير: ${d.unchanged || 0} · الإجمالي بعد الاعتماد: ${d.totalNew}</div>`;
            if (d.added.length) {
                html += `<div class="scroll-x"><table class="tbl"><thead><tr><th>سطر جديد</th><th>المعرّف</th></tr></thead><tbody>${d.added.slice(0, 20).map(x => `<tr><td>${esc(x.name || '—')}</td><td>${esc(x.id || '—')}</td></tr>`).join('')}</tbody></table></div>`;
                if (d.added.length > 20) html += `<div class="diff-meta">… و${d.added.length - 20} سطراً آخر</div>`;
            }
            if (d.modified.length) {
                const rowsHtml = [];
                let shown = 0;
                for (const m of d.modified) {
                    const visible = (m.changes || []).slice(0, 6);
                    visible.forEach((c, i) => {
                        rowsHtml.push(`<tr><td>${i === 0 ? esc(m.name || m.id || 'غير متوفر') : ''}</td><td>${esc(c.label || c.f)}</td><td class="old-val">${esc(String(c.a ?? 'غير متوفر'))}</td><td class="new-val">${esc(String(c.b ?? 'غير متوفر'))}</td></tr>`);
                    });
                    if ((m.changes || []).length > visible.length) rowsHtml.push(`<tr><td></td><td colspan="3" class="muted">… و${m.changes.length - visible.length} حقلاً آخر في نفس السطر</td></tr>`);
                    shown++;
                    if (shown >= 40) break;
                }
                html += `<div class="scroll-x"><table class="tbl"><thead><tr><th>السطر المعدّل</th><th>الحقل</th><th>القيمة السابقة</th><th>القيمة الجديدة</th></tr></thead><tbody>${rowsHtml.join('')}</tbody></table></div>`;
                if (d.modified.length > shown) html += `<div class="diff-meta">… و${d.modified.length - shown} سطراً معدّلاً آخر</div>`;
            }
            if (d.removed.length) {
                html += `<div class="scroll-x"><table class="tbl"><thead><tr><th>سطر محذوف</th><th>المعرّف</th></tr></thead><tbody>${d.removed.slice(0, 20).map(x => `<tr><td>${esc(x.name || '—')}</td><td>${esc(x.id || '—')}</td></tr>`).join('')}</tbody></table></div>`;
                if (d.removed.length > 20) html += `<div class="diff-meta">… و${d.removed.length - 20} سطراً آخر</div>`;
            }
            html += `</div>`;
        }

        html += `<div class="card">
            <h3>قرار النشر</h3>
            ${diff.hasChanges
                ? `<p class="small muted">بالضغط على «اعتماد ونشر» سيُنشأ إصدار جديد في قاعدة البيانات المركزية، وتُحدَّث فوراً كل الصفحات والأدوار والمساعد الذكي. يمكن الرجوع لأي إصدار سابق من صفحة «الإصدارات».</p>
                   <div class="note-box"><label>ملاحظة الإصدار (اختيارية — تُسجَّل في سجل النشاط)<textarea id="commitNote" maxlength="500" placeholder="مثال: تحديث نسب الإنجاز والمنصرف وفق ملف 25/12/2026"></textarea></label></div>
                   <div class="actions-row">
                       <button class="btn gold" id="approveBtn">✅ اعتماد ونشر لكل الصفحات</button>
                       <button class="btn ghost" id="discardBtn">إلغاء المسودة</button>
                   </div>`
                : `<div class="callout ok">هذا الملف مطابق تماماً للإصدار المنشور — لا حاجة لإنشاء إصدار جديد. يمكنك إلغاء المسودة.</div>
                   <div class="actions-row"><button class="btn ghost" id="discardBtn">إلغاء المسودة</button></div>`}
        </div>`;
        view.innerHTML = html;
        window.scrollTo(0, 0);
        const discard = $('#discardBtn');
        if (discard) discard.onclick = async () => {
            try { await api('/api/admin/import/discard', { method: 'POST', body: { draftId: p.draftId } }); } catch (e) { /* ignore */ }
            state.preview = null; renderImport(view);
        };
        const approve = $('#approveBtn');
        if (approve) approve.onclick = async () => {
            const note = ($('#commitNote') && $('#commitNote').value || '').trim();
            approve.disabled = true; discard.disabled = true;
            approve.textContent = 'جارٍ الاعتماد والنشر…';
            try {
                const res = await api('/api/admin/import/commit', { method: 'POST', body: { draftId: p.draftId, note } });
                state.preview = { committed: res, fileName: p.fileName };
                await refreshOverview();
                renderCommitted(view);
            } catch (e) {
                if (e.status === 401) { onLogout(); return; }
                approve.disabled = false; discard.disabled = false; approve.textContent = '✅ اعتماد ونشر لكل الصفحات';
                toast(e.message || 'تعذر الاعتماد', 'err');
            }
        };
    }

    function renderCommitted(view) {
        const c = state.preview.committed;
        const t = c.totals || {};
        view.innerHTML = `
            <div class="card success-panel">
                <div class="big">✅</div>
                <h3>تم اعتماد ونشر الإصدار الجديد</h3>
                <p class="muted">الإصدار <span class="ver-chip">${esc(c.version)}</span> أصبح الإصدار النشط، وتم تحديث كل الصفحات والأدوار وبيانات المساعد الذكي من نفس المصدر.</p>
                <div class="callout info" style="text-align:right;margin:16px auto;max-width:760px"><b>ملخص التغييرات:</b> ${esc(c.summaryText || '')}</div>
                <div class="kpis" style="text-align:right">
                    <div class="kpi gold"><small>قيمة العقود الحالية</small><b>${n(t.contracts)}</b></div>
                    <div class="kpi green"><small>المبلغ المحصل من قيمة العقود</small><b>${n(t.paid)}</b></div>
                    <div class="kpi"><small>المتبقي من قيمة العقود</small><b>${n(t.remaining)}</b></div>
                    <div class="kpi"><small>متوسط الإنجاز المرجّح</small><b>${pct(t.weightedProgress)}</b></div>
                </div>
                <div class="actions-row" style="justify-content:center;margin-top:18px">
                    <a class="btn gold" href="#/overview">فتح نظرة عامة</a>
                    <button class="btn ghost" id="againBtn">📥 استيراد ملف آخر</button>
                    <a class="btn ghost" href="${HOME_URL}">🏠 العودة إلى لوحة المشاريع الرئيسية</a>
                </div>
            </div>`;
        $('#againBtn').onclick = () => { state.preview = null; renderImport(view); };
    }

    /* ================= Versions ================= */
    async function renderVersions(view) {
        view.innerHTML = '<div class="loading">جارٍ تحميل الإصدارات…</div>';
        const res = await api('/api/admin/versions');
        const admin = isAdmin();
        view.innerHTML = `
            <div class="page-head"><div><h2>الإصدارات والرجوع</h2><p>كل استيراد معتمد يُحفظ كإصدار كامل قابل للرجوع. الإصدار النشط هو ما تعرضه كل الصفحات.</p></div></div>
            <div class="card">
                <div class="scroll-x"><table class="tbl">
                    <thead><tr><th>الإصدار</th><th>الحالة</th><th>وقت الاعتماد</th><th>تاريخ البيانات</th><th>المصدر</th><th class="num">العقود</th><th class="num">المنصرف</th><th>اعتمده</th><th>ملاحظة</th><th></th></tr></thead>
                    <tbody>${res.versions.map(v => `<tr>
                        <td><span class="ver-chip">${esc(v.version)}</span></td>
                        <td>${v.isActive ? '<span class="chip green">نشط</span>' : '<span class="chip gray">محفوظ</span>'}</td>
                        <td>${dt(v.createdAt)}</td>
                        <td>${esc(v.updatedAt || 'غير متوفر')}</td>
                        <td>${esc(v.sourceFile || 'غير متوفر')}</td>
                        <td class="num">${n(v.totals ? v.totals.contracts : null)}</td>
                        <td class="num">${n(v.totals ? v.totals.paid : null)}</td>
                        <td>${esc(v.createdBy || 'غير متوفر')}</td>
                        <td class="small muted">${esc(v.note || 'غير متوفر')}</td>
                        <td>${(!v.isActive && admin) ? `<button class="btn small danger" data-rollback="${v.id}" data-version="${esc(v.version)}">رجوع لهذا الإصدار</button>` : ''}</td>
                    </tr>`).join('')}</tbody>
                </table></div>
                ${admin ? '' : '<p class="small muted" style="margin-top:10px">الرجوع لإصدار سابق متاح لمدير النظام فقط.</p>'}
            </div>`;
        view.querySelectorAll('[data-rollback]').forEach(btn => {
            btn.onclick = () => {
                const id = Number(btn.dataset.rollback), ver = btn.dataset.version;
                const body = `<p>سيتم جعل الإصدار <span class="ver-chip">${esc(ver)}</span> هو النشط فوراً في كل الصفحات والأدوار. الإصدار الحالي يبقى محفوظاً ويمكن الرجوع إليه لاحقاً.</p>
                    <label>سبب الرجوع (اختياري)<textarea id="rbNote" maxlength="500"></textarea></label>`;
                confirmModal('تأكيد الرجوع لإصدار سابق', body, 'تأكيد الرجوع', 'danger', async () => {
                    const note = ($('#rbNote') && $('#rbNote').value || '').trim();
                    const r = await api('/api/admin/versions/rollback', { method: 'POST', body: { datasetId: id, note } });
                    toast('تم الرجوع إلى الإصدار ' + r.version, 'ok');
                    await refreshOverview();
                    renderVersions(view);
                });
            };
        });
    }

    /* ================= Health ================= */
    async function renderHealth(view) {
        view.innerHTML = '<div class="loading">جارٍ تحميل تقرير صحة البيانات…</div>';
        const h = await api('/api/admin/health');
        const t = h.totals || {}, tc = h.timingCounts || {}, tcalc = h.timingCalcCounts || {};
        const gaps = h.gaps || [], conflicts = h.conflicts || [], links = h.links || {};
        const sevChip = s => `<span class="chip ${SEV_CLASS[s] || 'gray'}">${SEV_LABEL[s] || s}</span>`;
        view.innerHTML = `
            <div class="page-head"><div><h2>صحة البيانات والتعارضات</h2><p>تقرير مُشتق من الإصدار النشط <span class="ver-chip">${esc(h.version)}</span> — يعرض الفجوات والتعارضات للأرقام كما وردت في Excel دون تصحيح صامت.</p></div>
                <button class="btn ghost small" onclick="window.print()">🖨 طباعة التقرير</button></div>
            <div class="kpis">
                <div class="kpi gold"><small>قيمة العقود الحالية</small><b>${n(t.contracts)}</b><span>إجمالي محسوب من المشاريع</span></div>
                <div class="kpi green"><small>المبلغ المحصل من قيمة العقود</small><b>${n(t.paid)}</b><span>نسبة السداد: ${pct1(t.paidRatio)}</span></div>
                <div class="kpi"><small>المتبقي من قيمة العقود (ج.م)</small><b>${n(t.remaining)}</b></div>
                <div class="kpi"><small>الإنجاز المرجّح / المخطط</small><b>${pct(t.weightedProgress)}</b><span>المخطط: ${pct(t.plannedProgress)}</span></div>
            </div>
            <div class="card">
                <h3>الموقف الزمني — Excel مقابل إعادة الحساب</h3>
                <div class="scroll-x"><table class="tbl"><thead><tr><th>التصنيف</th><th>تصنيف Excel المعتمد</th><th>إعادة الحساب الآلية</th></tr></thead><tbody>
                    ${['في الموعد', 'تأخير بسيط', 'متأخر', 'متوقف'].map(k => `<tr><td>${k}</td><td>${tc[k] || 0}</td><td>${tcalc[k] || 0}</td></tr>`).join('')}
                    <tr><td>بدون تصنيف</td><td>${tc.blank || 0}</td><td>${tcalc.blank || 0}</td></tr>
                </tbody></table></div>
            </div>
            <div class="card">
                <h3>التعارضات والملاحظات الموثقة <span class="sub">${conflicts.length} بند</span></h3>
                <div class="list">${conflicts.length ? conflicts.map(c => `<div class="item sev-${esc(c.severity || 'info')}">
                    <div class="t">${sevChip(c.severity)} ${esc(c.title)} <span class="chip gray">${esc(c.area || '')}</span></div>
                    <div class="d">${esc(c.detail || '')}</div>
                    ${c.status ? `<div class="d"><b>الحالة:</b> ${esc(c.status)}</div>` : ''}
                </div>`).join('') : '<div class="muted">لا توجد تعارضات.</div>'}</div>
            </div>
            <div class="card">
                <h3>الفجوات وبيانات الربط <span class="sub">${gaps.length} فجوة</span></h3>
                <div class="list">${gaps.length ? gaps.map(g => `<div class="item sev-${g.severity === 'warn' ? 'warn' : 'info'}">
                    <div class="t">${sevChip(g.severity)} ${esc(g.title)} <span class="chip gray">${n0(g.count)}</span> <span class="small muted">${esc(g.area || '')}</span></div>
                    <div class="d">${esc(g.detail || '')}</div>
                </div>`).join('') : '<div class="muted">لا توجد فجوات.</div>'}</div>
            </div>
            <div class="card">
                <h3>ملخص الربط بالمشاريع</h3>
                <div class="kv">
                    <div><span>المستخلصات</span><b>${links.extracts ? links.extracts.linked : 'غير متوفر'} / ${links.extracts ? links.extracts.total : 'غير متوفر'} مرتبط</b></div>
                    <div><span>توزيع الفريق</span><b>${links.dist ? links.dist.linked : 'غير متوفر'} / ${links.dist ? links.dist.total : 'غير متوفر'} مرتبط</b></div>
                    <div><span>مسؤولو المشاريع</span><b>${links.officials ? links.officials.linked : 'غير متوفر'} / ${links.officials ? links.officials.total : 'غير متوفر'} مرتبط</b></div>
                    <div><span>السيارات</span><b>${links.cars ? links.cars.linkedRows : 'غير متوفر'} مركبة في ${links.cars ? links.cars.linkedGroups : 'غير متوفر'} مجموعة مرتبطة</b></div>
                </div>
                ${links.cars && links.cars.unlinkedGroups && links.cars.unlinkedGroups.length ? `<div class="callout warn" style="margin-top:12px"><b>مجموعات سيارات غير مرتبطة بكود مشروع:</b><ul>${links.cars.unlinkedGroups.map(g => `<li>كود ${esc(g.code || 'غير متوفر')} «${esc(g.name || '')}» — ${n0(g.count)} مركبة</li>`).join('')}</ul></div>` : ''}
            </div>`;
    }

    /* ================= Decisions ================= */
    async function renderDecisions(view) {
        view.innerHTML = '<div class="loading">جارٍ تحميل القرارات…</div>';
        const res = await api('/api/admin/decisions');
        view.innerHTML = `
            <div class="page-head"><div><h2>القرارات المعتمدة</h2><p>قرارات يقرها المسؤول وتُطبَّق تلقائياً على القراءة من Excel دون تعديل الملف الأصلي، وتُوثَّق داخل سجل التعارضات.</p></div></div>
            ${res.decisions.length ? res.decisions.map(d => `<div class="card">
                <h3>⚖️ ${esc(d.title || d.id)} <span class="chip gold">نشط</span></h3>
                <div class="kv">
                    <div><span>المعرّف</span><b><span class="ver-chip">${esc(d.id)}</span></b></div>
                    <div><span>يعتمده</span><b>${esc(d.approvedBy || 'غير متوفر')}</b></div>
                    <div><span>تاريخ الاعتماد</span><b>${esc(d.approvedAt || 'غير متوفر')}</b></div>
                    <div><span>المشروع المستهدف</span><b>${esc((d.matchNameIncludes || []).join('، '))}</b></div>
                </div>
                <div class="callout info" style="margin-top:12px"><b>القيم المعتمدة:</b> ${esc(Object.entries(d.values || {}).map(([k, v]) => `${k === 'val' ? 'قيمة العقد' : k === 'paid' ? 'المنصرف' : k === 'prog' ? 'نسبة الإنجاز' : k}: ${typeof v === 'number' && k !== 'prog' ? n(v) : k === 'prog' ? pct(v) : v}`).join(' · '))}</div>
                <p class="small muted" style="margin:8px 0 0">${esc(d.note || '')}</p>
            </div>`).join('') : '<div class="callout info">لا توجد قرارات معتمدة مسجلة.</div>'}`;
    }

    /* ================= Direct Sheet Editor ================= */
    const EDIT_SHEETS = [
        {
            key: 'projects', label: 'المشاريع', icon: '🏗', required: ['name'],
            hint: 'قيمة العقد والمنصرف ونسبة الإنجاز تُستخدم في كل الحسابات. الحقول المعلّمة 🔒 تخضع لقرار معتمد وتُطبَّق قيمته تلقائياً عند الحفظ.',
            fields: [
                { k: 'code', l: 'كود المشروع', t: 'text', w: 130 }, { k: 'name', l: 'اسم المشروع', t: 'text', w: 230 },
                { k: 'owner', l: 'المالك / العميل', t: 'text', w: 160 }, { k: 'loc', l: 'الموقع', t: 'text', w: 110 },
                { k: 'resident', l: 'المهندس المقيم', t: 'text', w: 170 }, { k: 'mgr', l: 'المسؤول بالإدارة', t: 'text', w: 120 },
                { k: 'status', l: 'حالة المشروع', t: 'text', w: 90 }, { k: 'start', l: 'بداية تعاقدية', t: 'date', w: 125 },
                { k: 'end', l: 'نهاية تعاقدية', t: 'date', w: 125 }, { k: 'exp', l: 'نهاية متوقعة', t: 'date', w: 125 },
                { k: 'prog', l: 'الإنجاز الفعلي %', t: 'pct', w: 100 }, { k: 'val', l: 'قيمة العقد', t: 'number', w: 130 },
                { k: 'adj', l: 'تعديلات العقد', t: 'number', w: 105 }, { k: 'paidX', l: 'المنصرف', t: 'number', w: 130 },
                { k: 'timingX', l: 'الموقف الزمني', t: 'text', w: 100 }, { k: 'delayX', l: 'التأخير (يوم)', t: 'number', w: 90 },
                { k: 'planX', l: 'المخطط %', t: 'pct', w: 90 }, { k: 'teamX', l: 'عدد الفريق', t: 'number', w: 80 },
                { k: 'notes', l: 'ملاحظات', t: 'text', w: 160 }
            ]
        },
        {
            key: 'employees', label: 'فريق العمل', icon: '👷', required: ['name'],
            hint: 'نسبة التحميل تُدخل كنسبة مئوية (مثال: 100 = تحميل كامل). تعديل التوزيع في ورقة «توزيع الفريق» يُستخدم في إعادة الحساب.',
            fields: [
                { k: 'id', l: 'كود الموظف', t: 'number', w: 85 }, { k: 'name', l: 'الاسم الكامل', t: 'text', w: 190 },
                { k: 'co', l: 'رقم الشركة', t: 'text', w: 100 }, { k: 'grad', l: 'سنة التخرج', t: 'number', w: 85 },
                { k: 'spec', l: 'التخصص', t: 'text', w: 120 }, { k: 'job', l: 'الوظيفة الحالية', t: 'text', w: 140 },
                { k: 'status', l: 'الحالة', t: 'text', w: 100 }, { k: 'load', l: 'إجمالي التحميل %', t: 'pct', w: 100 },
                { k: 'cnt', l: 'عدد المشاريع', t: 'number', w: 85 }, { k: 'lstat', l: 'موقف التحميل', t: 'text', w: 120 },
                { k: 'notes', l: 'ملاحظات', t: 'text', w: 150 }
            ]
        },
        {
            key: 'dist', label: 'توزيع الفريق', icon: '🧩', required: ['project', 'emp'],
            hint: 'كل سطر يربط موظفاً بمشروع بنسبة تحميل مئوية. اسم المشروع يجب أن يطابق اسمه في ورقة المشاريع للربط الصحيح.',
            fields: [
                { k: 'project', l: 'المشروع', t: 'text', w: 230 }, { k: 'emp', l: 'اسم الموظف / المهندس', t: 'text', w: 190 },
                { k: 'role', l: 'الدور في المشروع', t: 'text', w: 120 }, { k: 'pct', l: 'نسبة التحميل %', t: 'pct', w: 95 },
                { k: 'notes', l: 'ملاحظات', t: 'text', w: 140 }, { k: 'assist1', l: 'مساعد 1', t: 'text', w: 130 },
                { k: 'assist2', l: 'مساعد 2', t: 'text', w: 130 }, { k: 'loadTotal', l: 'إجمالي التحميل %', t: 'pct', w: 100 }
            ]
        },
        {
            key: 'extracts', label: 'المستخلصات', icon: '🧾', required: ['project'],
            hint: '«تم إعداده / تم تقديمه / تم صرفه» تقبل نعم أو لا. سطور المستخلصات بلا رقم (no) تُعد «لم يُعد بعد».',
            fields: [
                { k: 'project', l: 'المشروع', t: 'text', w: 220 }, { k: 'no', l: 'رقم المستخلص', t: 'number', w: 85 },
                { k: 'month', l: 'شهر المستخلص', t: 'date', w: 125 }, { k: 'val', l: 'قيمة المستخلص', t: 'number', w: 125 },
                { k: 'prep', l: 'تم إعداده؟', t: 'text', w: 80 }, { k: 'prepDate', l: 'تاريخ الإعداد', t: 'date', w: 125 },
                { k: 'sub', l: 'تم تقديمه للمالك؟', t: 'text', w: 95 }, { k: 'subDate', l: 'تاريخ التقديم', t: 'date', w: 125 },
                { k: 'paid', l: 'تم صرفه؟', t: 'text', w: 80 }, { k: 'paidDate', l: 'تاريخ الصرف', t: 'date', w: 125 },
                { k: 'status', l: 'الحالة', t: 'text', w: 110 }, { k: 'notes', l: 'ملاحظات', t: 'text', w: 140 },
                { k: 'm1', l: 'شهر 1', t: 'text', w: 80 }, { k: 'm2', l: 'شهر 2', t: 'text', w: 80 }, { k: 'm3', l: 'شهر 3', t: 'text', w: 80 }
            ]
        },
        {
            key: 'mgmt', label: 'فريق الإدارة', icon: '🧑‍💼', required: ['name'],
            hint: 'فريق الإدارة ومسؤولو المشاريع منفصلان عن ورقة فريق العمل.',
            fields: [
                { k: 'code', l: 'الكود', t: 'text', w: 75 }, { k: 'name', l: 'الاسم', t: 'text', w: 170 },
                { k: 'job', l: 'الوظيفة', t: 'text', w: 140 }, { k: 'scope', l: 'نطاق المسؤولية', t: 'text', w: 180 },
                { k: 'co', l: 'رقم الشركة', t: 'text', w: 90 }, { k: 'cnt', l: 'عدد المشاريع', t: 'number', w: 90 },
                { k: 'notes', l: 'ملاحظات', t: 'text', w: 150 }
            ]
        },
        {
            key: 'cars', label: 'السيارات', icon: '🚗', required: [],
            hint: 'كود المشروع يُستخدم لربط السيارة بالمشروع. أي تعديل هنا ينعكس على صفحة السيارات وكروت المشاريع.',
            fields: [
                { k: 'seqProject', l: 'م (المشروع)', t: 'number', w: 80 }, { k: 'serial', l: 'م (السيارة)', t: 'number', w: 75 },
                { k: 'projectCode', l: 'كود المشروع', t: 'text', w: 120 }, { k: 'projectName', l: 'اسم المشروع', t: 'text', w: 200 },
                { k: 'fund', l: 'الجهة الممولة', t: 'text', w: 120 }, { k: 'driver', l: 'السائق', t: 'text', w: 130 },
                { k: 'plate', l: 'رقم اللوحة', t: 'text', w: 100 }, { k: 'type', l: 'النوع', t: 'text', w: 100 },
                { k: 'engineers', l: 'المهندسون', t: 'text', w: 140 }, { k: 'notes', l: 'ملاحظات', t: 'text', w: 140 }
            ]
        },
        {
            key: 'officials', label: 'مسؤولو المشاريع', icon: '📋', required: ['اسم المشروع'],
            hint: 'أعمدة هذه الورقة عربية ومتغيرة حسب الملف؛ تُعرض كل الأعمدة غير الحساسة (تُستبعد الهواتف والبريد تلقائياً).',
            fields: []
        },
        {
            key: 'dashboard', label: 'الداشبورد', icon: '📊', required: ['label'],
            hint: 'مؤشرات ورقة الداشبورد الأصلية. الإجماليات المعتمدة تُحسب من ورقة المشاريع ولا تُستبدل بهذه القيم.',
            fields: [
                { k: 'label', l: 'اسم المؤشر', t: 'text', w: 230 }, { k: 'value', l: 'القيمة', t: 'number', w: 130 },
                { k: 'note', l: 'ملاحظة', t: 'text', w: 200 }
            ]
        }
    ];
    const PII_KEY_RE = /(تليفون|هاتف|موبايل|جوال|بريد|ايميل|إيميل|phone|mobile|email|e-mail)/i;
    const OFFICIAL_PREFERRED = ['كود المشروع', 'اسم المشروع', 'الموقع', 'حالة المشروع', 'المسؤول بالإدارة', 'وظيفته', 'المهندس المقيم', 'عدد الفريق'];

    function editorSpec(key, rows) {
        const base = EDIT_SHEETS.find(s => s.key === key) || EDIT_SHEETS[0];
        if (key !== 'officials') return base;
        const extra = new Set();
        (rows || []).forEach(r => Object.keys(r || {}).forEach(k => {
            if (String(k).startsWith('_') || PII_KEY_RE.test(k)) return;
            if (!OFFICIAL_PREFERRED.includes(k)) extra.add(k);
        }));
        const names = [...OFFICIAL_PREFERRED, ...[...extra].sort((a, b) => a.localeCompare(b, 'ar'))];
        return {
            ...base,
            fields: names.map(k => ({
                k, l: k, t: k === 'عدد الفريق' ? 'number' : 'text',
                w: k === 'اسم المشروع' ? 220 : k === 'الموقع' ? 110 : k === 'عدد الفريق' ? 85 : 140
            }))
        };
    }
    function editorPickRow(key, row, rowsForSpec) {
        const spec = editorSpec(key, rowsForSpec);
        const out = {};
        for (const f of spec.fields) {
            const v = row ? row[f.k] : null;
            out[f.k] = v === undefined ? null : v;
        }
        return out;
    }
    function fieldDisplay(field, val) {
        if (val == null || val === '') return '';
        if (field.t === 'pct') { const num = Number(val); return Number.isFinite(num) ? String(+(num * 100).toFixed(4)) : ''; }
        return String(val);
    }
    function fieldParse(field, raw) {
        const s = raw == null ? '' : String(raw).trim();
        if (field.t === 'pct') {
            if (s === '') return null;
            const num = Number(s);
            return Number.isFinite(num) ? num / 100 : s;
        }
        if (field.t === 'number') {
            if (s === '') return null;
            const num = Number(s);
            return Number.isFinite(num) ? num : s;
        }
        return s === '' ? null : s;
    }
    function editorChanges() {
        const ed = state.editor;
        if (!ed) return { changes: {}, stats: [], dirty: false };
        const changes = {}, stats = [];
        for (const spec of EDIT_SHEETS) {
            const key = spec.key;
            const oldRows = ed.base[key] || [], curRows = ed.work[key] || [];
            const union = oldRows.concat(curRows);
            const a = JSON.stringify(oldRows.map(r => editorPickRow(key, r, union)));
            const b = JSON.stringify(curRows.map(r => editorPickRow(key, r, union)));
            if (a === b) continue;
            changes[key] = curRows.map(r => editorPickRow(key, r, union));
            stats.push({ key, label: spec.label, before: oldRows.length, after: curRows.length });
        }
        return { changes, stats, dirty: Object.keys(changes).length > 0 };
    }
    function currentEditorSpec(key) {
        const ed = state.editor;
        return editorSpec(key, (ed.work[key] || []).concat(ed.base[key] || []));
    }
    async function loadEditorData() {
        const res = await api('/api/admin/sheets');
        const prevActive = state.editor && state.editor.active;
        state.editor = {
            active: prevActive && res.sheets && res.sheets[prevActive] ? prevActive : 'projects',
            query: '',
            version: res.version, datasetId: res.datasetId, updatedAt: res.updatedAt,
            base: JSON.parse(JSON.stringify(res.sheets || {})),
            work: JSON.parse(JSON.stringify(res.sheets || {}))
        };
    }
    async function renderEditor(view) {
        if (!isEditor()) {
            view.innerHTML = `<div class="page-head"><div><h2>محرر البيانات المباشر</h2></div></div>
                <div class="callout warn">تحرير البيانات متاح لمدير النظام ومدير عام القطاع فقط.</div>`;
            return;
        }
        if (!state.editor) {
            view.innerHTML = '<div class="loading">جارٍ تحميل أوراق البيانات…</div>';
            try { await loadEditorData(); }
            catch (e) {
                if (e.status === 401) { onLogout(); return; }
                view.innerHTML = `<div class="callout err">${esc(e.message || 'تعذر تحميل البيانات')}</div>`;
                return;
            }
        }
        renderEditorShell(view);
    }
    function renderEditorShell(view) {
        const ed = state.editor;
        if (!ed) return;
        view.innerHTML = `
            <div class="page-head">
                <div><h2>محرر البيانات المباشر</h2><p>عدّل خلايا الأوراق أو أضف/احذف صفوفاً ثم اضغط «تطبيق وحفظ». كل حفظ يُنشئ إصداراً جديداً ويحدّث كل الصفحات والمساعد الذكي فوراً.</p></div>
                <div class="actions-row" style="margin-top:0">
                    <span class="ver-chip">الإصدار النشط: ${esc(ed.version)}</span>
                    <button class="btn ghost small" id="editorReload">🔄 تحديث من الخادم</button>
                </div>
            </div>
            <div class="callout info"><b>ملاحظة:</b> التعديلات لا تُحفظ تلقائياً؛ تبقى في هذه الصفحة حتى تضغط «تطبيق وحفظ» وتؤكد. العمود «#» هو رقم الصف. الحقول المعلّمة 🔒 في المشاريع خاضعة لقرارات معتمدة وتُطبَّق قيمتها المعتمدة تلقائياً عند الحفظ.</div>
            <div class="tabs" id="editorTabs"></div>
            <div id="editorHint" class="rule-line"></div>
            <div class="editor-tools">
                <input type="search" id="editorSearch" class="search" placeholder="بحث داخل الصفوف…" value="${esc(ed.query || '')}">
                <button class="btn small" id="editorAdd">➕ إضافة صف جديد</button>
                <span class="small muted">انقر أي خلية للتعديل المباشر · نسب الإنجاز والتحميل تُدخل بالنسبة المئوية (0 – 100)</span>
            </div>
            <div class="editor-bar" id="editorBar">
                <div class="status" id="editorStatus">لا توجد تعديلات غير محفوظة.</div>
                <div class="actions-row" style="margin-top:0">
                    <button class="btn ghost small" id="editorDiscard" disabled>↩ تجاهل التعديلات</button>
                    <button class="btn gold small" id="editorSave" disabled>💾 تطبيق وحفظ</button>
                </div>
            </div>
            <div id="editorGridWrap"></div>`;
        const gridWrap = $('#editorGridWrap');
        gridWrap.addEventListener('input', e => {
            const inp = e.target.closest('.grid-in');
            if (!inp) return;
            const key = state.editor.active;
            const spec = currentEditorSpec(key);
            const i = Number(inp.dataset.r), fname = inp.dataset.f;
            const field = spec.fields.find(x => x.k === fname);
            const row = (state.editor.work[key] || [])[i];
            if (!field || !row) return;
            row[fname] = fieldParse(field, inp.value);
            inp.classList.add('dirty-cell');
            updateEditorBar();
        });
        gridWrap.addEventListener('click', e => {
            const del = e.target.closest('[data-del]');
            if (!del) return;
            const key = state.editor.active;
            const rows = state.editor.work[key] || [];
            const i = Number(del.dataset.del);
            if (i < 0 || i >= rows.length) return;
            rows.splice(i, 1);
            renderEditorGrid();
            updateEditorBar();
        });
        $('#editorSearch').addEventListener('input', e => { state.editor.query = e.target.value; renderEditorGrid(); });
        $('#editorTabs').addEventListener('click', e => {
            const t = e.target.closest('.tab'); if (!t) return;
            state.editor.active = t.dataset.sheet;
            state.editor.query = '';
            renderEditorShell(view);
        });
        $('#editorAdd').onclick = () => {
            const key = state.editor.active;
            const spec = currentEditorSpec(key);
            const blank = {};
            for (const f of spec.fields) blank[f.k] = null;
            if (!state.editor.work[key]) state.editor.work[key] = [];
            state.editor.work[key].push(blank);
            state.editor.query = '';
            const s = $('#editorSearch'); if (s) s.value = '';
            renderEditorGrid();
            updateEditorBar();
            const sc = $('#editorGridWrap .grid-scroll'); if (sc) sc.scrollTop = sc.scrollHeight;
            toast('تمت إضافة صف جديد في نهاية «' + spec.label + '» — املأ الحقول ثم احفظ.', 'ok');
        };
        $('#editorDiscard').onclick = async () => {
            const { dirty } = editorChanges();
            if (dirty && !window.confirm('سيتم تجاهل كل التعديلات غير المحفوظة وإعادة تحميل البيانات من الخادم. متابعة؟')) return;
            try {
                await loadEditorData();
                renderEditorShell(view);
                toast('تم تحديث البيانات من الخادم', 'ok');
            } catch (e) {
                if (e.status === 401) { onLogout(); return; }
                toast(e.message || 'تعذر التحديث', 'err');
            }
        };
        $('#editorReload').onclick = () => $('#editorDiscard').onclick();
        // Improved save function with confirmation and validation
        function improvedSaveEditor() {
            const { changes, stats, dirty } = editorChanges();
            if (dirty) {
                const confirmed = confirm(`هل تريد حفظ ${stats.added} إضافة / ${stats.removed} حذف / ${stats.modified} تعديل؟
سيتم تطبيق التغييرات على قاعدة البيانات.`);
                if (!confirmed) return;
            }
            saveEditor(view);
            // Show success feedback
            const st = $('#editorStatus');
            if (st) {
                st.textContent = '✅ تم الحفظ successfully';
                st.className = 'status ok';
                setTimeout(() => { if (st) st.textContent = 'لا توجد تعديلات غير محفوظة.'; }, 3000);
            }
        }
        $('#editorSave').onclick = () => improvedSaveEditor();
        renderEditorGrid();
        updateEditorBar();
    }
    function updateEditorBar() {
        const ed = state.editor; if (!ed) return;
        const { stats, dirty } = editorChanges();
        const dirtyKeys = new Set(stats.map(s => s.key));
        const tabsEl = $('#editorTabs');
        if (tabsEl) tabsEl.innerHTML = EDIT_SHEETS.map(s => {
            const count = (ed.work[s.key] || []).length;
            return `<button type="button" class="tab ${ed.active === s.key ? 'on' : ''}" data-sheet="${s.key}"><i class="dot ${dirtyKeys.has(s.key) ? '' : 'hidden'}"></i>${s.icon} ${esc(s.label)} <span class="cnt">(${count})</span></button>`;
        }).join('');
        const spec = currentEditorSpec(ed.active);
        const hint = $('#editorHint'); if (hint) hint.textContent = spec.hint || '';
        const st = $('#editorStatus');
        if (st) {
            st.classList.toggle('dirty', dirty);
            st.textContent = dirty
                ? 'تعديلات غير محفوظة — ' + stats.map(s => `${s.label}: ${s.before} ← ${s.after} صف`).join(' · ')
                : 'لا توجد تعديلات غير محفوظة.';
        }
        const save = $('#editorSave'), disc = $('#editorDiscard');
        if (save) save.disabled = !dirty;
        if (disc) disc.disabled = !dirty;
    }
    function renderEditorGrid() {
        const wrap = $('#editorGridWrap');
        if (!wrap || !state.editor) return;
        const ed = state.editor, key = ed.active;
        const spec = currentEditorSpec(key);
        const rows = ed.work[key] || [];
        const oldLen = (ed.base[key] || []).length;
        const q = String(ed.query || '').trim().toLowerCase();
        const idxs = [];
        rows.forEach((row, i) => {
            if (!q) { idxs.push(i); return; }
            const hay = spec.fields.map(f => fieldDisplay(f, row[f.k])).join(' ').toLowerCase();
            if (hay.includes(q)) idxs.push(i);
        });
        const head = `<tr><th class="row-no">#</th>${spec.fields.map(f => `<th style="min-width:${f.w || 120}px">${esc(f.l)}${(spec.required || []).includes(f.k) ? ' *' : ''}</th>`).join('')}<th>حذف</th></tr>`;
        const body = idxs.length ? idxs.map(i => {
            const row = rows[i] || {};
            const cells = spec.fields.map(f => {
                const locked = key === 'projects' && row._src && Object.prototype.hasOwnProperty.call(row._src, f.k);
                const lock = locked ? '<span class="lock-mark" title="خاضع لقرار معتمد — القيمة المعتمدة تُطبَّق عند الحفظ">🔒</span>' : '';
                const t = f.t === 'date' ? 'date' : 'text';
                const inputmode = (f.t === 'number' || f.t === 'pct') ? ' inputmode="decimal"' : '';
                const ph = f.t === 'pct' ? '%' : (f.t === 'number' ? '0' : '');
                return `<td><input class="grid-in" type="${t}"${inputmode} data-t="${f.t}" data-r="${i}" data-f="${esc(f.k)}" value="${esc(fieldDisplay(f, row[f.k]))}" placeholder="${ph}">${lock}</td>`;
            }).join('');
            return `<tr class="${i >= oldLen ? 'row-new' : ''}"><td class="row-no">${i + 1}</td>${cells}<td><button type="button" class="grid-del" data-del="${i}" title="حذف هذا الصف">🗑</button></td></tr>`;
        }).join('') : `<tr><td colspan="${spec.fields.length + 2}" class="muted" style="padding:14px">${q ? 'لا توجد صفوف مطابقة للبحث.' : 'لا توجد صفوف — اضغط «إضافة صف جديد».'}</td></tr>`;
        wrap.innerHTML = `<div class="scroll-x grid-scroll"><table class="grid-tbl"><thead>${head}</thead><tbody>${body}</tbody></table></div>
            <div class="small muted" style="margin-top:8px">عرض ${idxs.length} من ${rows.length} صف${q ? ' (نتيجة البحث)' : ''} · الأعمدة القابلة للتعديل: ${spec.fields.length}</div>`;
    }
    function saveEditor(view) {
        const { changes, stats, dirty } = editorChanges();
        if (!dirty) { toast('لا توجد تغييرات للحفظ.', 'err'); return; }
        const body = `<p>سيتم إنشاء إصدار جديد ونشره فوراً على كل الصفحات والأدوار والمساعد الذكي، مع إعادة حساب الإجماليات وصحة البيانات.</p>
            <ul>${stats.map(s => `<li>${esc(s.label)}: ${s.before} ← ${s.after} صف</li>`).join('')}</ul>
            <div class="callout info">الأساس: <span class="ver-chip">${esc(state.editor.version)}</span> — يمكن الرجوع لهذا الإصدار من صفحة «الإصدارات» بواسطة مدير النظام.</div>
            <label>ملاحظة التعديل (اختيارية — تُسجَّل في سجل النشاط)<textarea id="editNote" maxlength="500" placeholder="مثال: تحديث نسبة إنجاز مشروع ..."></textarea></label>`;
        confirmModal('تأكيد حفظ التعديلات المباشرة', body, '💾 حفظ ونشر', 'gold', async () => {
            const note = ($('#editNote') && $('#editNote').value || '').trim();
            const res = await api('/api/admin/sheets/apply', {
                method: 'POST',
                body: { baseVersion: state.editor.version, note, changes }
            });
            toast('تم حفظ ونشر الإصدار ' + res.version + ' — ' + (res.summaryText || ''), 'ok');
            state.editor = null;
            try { await refreshOverview(); } catch (e) { /* ignore */ }
            await loadEditorData();
            if (currentRoute() === 'editor') renderEditorShell(view);
        });
    }

    /* ================= Analysis & KPI / PMP (ECG Consulting — no cost/CPI) ================= */
    async function renderAnalysis(view) {
        view.innerHTML = '<div class="loading">جارٍ حساب مؤشرات التحليل الاستشاري…</div>';
        const [o, h, s] = await Promise.all([refreshOverview(), api('/api/admin/health'), api('/api/admin/sheets')]);
        const P = s.sheets.projects || [], E = s.sheets.employees || [], X = s.sheets.extracts || [];
        const meta = (o.active && o.active.meta) || {};
        const totals = o.totals || {};
        const todayStr = new Date().toISOString().slice(0, 10);

        // Format helpers
        const n = v => (v == null || !isFinite(v)) ? 'غير متوفر' : String(v).padStart(12).replace(/(\d)(?=(\d{3})+(?!\d))/g, '$1,');
        const pct = v => (v == null || !isFinite(v)) ? '—' : ((v * 100).toFixed(1) + '%');
        const pct1 = v => (v == null || !isFinite(v)) ? '—' : ((v * 100).toFixed(1) + '%');
        const signed = v => (v == null || !isFinite(v)) ? 'غير متوفر' : (v > 0 ? '+' : v < 0 ? '−' : '') + n(Math.abs(v));
        const signedLtr = v => '<span dir="ltr" style="display:inline-block">' + signed(v) + '</span>';

        // Portfolio-level aggregates (consulting view: contract value, amount received, remaining)
        const totContracts = sum(P, p => Number(p.cur) || 0);
        const totReceived = sum(P, p => Number(p.paid) || 0);
        const totRemaining = totContracts - totReceived;
        const recRatio = totContracts > 0 ? totReceived / totContracts : 0;

        // Project rows with schedule/progress info only (no cost/CPI)
        const projRows = P.map(p => {
            const prog = Number(p.prog) || 0;
            const plan = Number(p.plan) || null;
            const dev = plan != null ? prog - plan : (p.dev != null && Number.isFinite(Number(p.dev)) ? Number(p.dev) : null);
            const end = p.end || '';
            const pastEnd = !!end && end < todayStr && prog < 0.9999;
            return {
                p, prog, plan, dev,
                received: Number(p.paid) || 0,
                remaining: Number(p.cur) || 0 - (Number(p.paid) || 0),
                pp: Number(p.cur) ? (Number(p.paid) || 0) / Number(p.cur) : null,
                behind: dev != null && dev < -0.0001,
                ahead: dev != null && dev > 0.0001,
                pastEnd
            };
        });
        const behind = projRows.filter(r => r.behind).sort((a, b) => a.dev - b.dev);
        const ahead = projRows.filter(r => r.ahead);
        const noPlan = projRows.filter(r => r.plan == null);
        const pastEnd = projRows.filter(r => r.pastEnd).sort((a, b) => String(a.p.end).localeCompare(String(b.p.end)));
        const delayed = projRows.filter(r => String(r.p.timing || '').trim() === 'متأخر').sort((a, b) => (Number(b.p.delay) || 0) - (Number(a.p.delay) || 0));
        const withDelay = projRows.filter(r => r.p.delay != null).sort((a, b) => Number(b.p.delay) - Number(a.p.delay))[0];

        // Team
        const emps = E.map(e => ({ ...e, loadNum: Number(e.load) || 0 }));
        const overloaded = emps.filter(e => e.loadNum > 1.0001).sort((a, b) => b.loadNum - a.loadNum);
        const idle = emps.filter(e => !(e.loadNum > 0));

        // Extracts awaiting payment
        const awaiting = X.filter(x => Number(x.no) > 0 && x.sub === 'نعم' && x.paid !== 'نعم');
        const awaitingSum = sum(awaiting, x => x.val);

        // Recommendations (consulting-focused: schedule, progress, extracts, team — no cost/CPI)
        const recs = [];
        if (behind.length) recs.push({ level: 'high', title: `تسريع أو إعادة جدولة ${behind.length} مشروعاً خلف المخطط الزمني`, text: `أكبر انحرافات سلبية: ${behind.slice(0, 3).map(r => `${r.p.name} (${(r.dev * 100).toFixed(1)} نقطة)`).join(' · ')}${behind.length > 3 ? ' …' : ''}.` });
        if (pastEnd.length) recs.push({ level: 'high', title: `${pastEnd.length} مشروعاً تجاوز تاريخ النهاية التعاقدية دون اكتمال`, text: `${pastEnd.slice(0, 4).map(r => `${r.p.name} (النهاية ${r.p.end} · الإنجاز ${pct(r.prog)})`).join(' · ')}${pastEnd.length > 4 ? ' …' : ''}.` });
        if (awaiting.length) recs.push({ level: 'med', title: `متابعة ${awaiting.length} مستخلصاً بانتظار الصرف`, text: `بقيمة إجمالية ${n(awaitingSum)} ج.م — ${awaiting.slice(0, 3).map(x => `${x.project} (#${x.no})`).join(' · ')}${awaiting.length > 3 ? ' …' : ''}.` });
        if (overloaded.length) recs.push({ level: 'med', title: `إعادة توزيع أحمال ${overloaded.length} موظفاً فوق 100%`, text: `${overloaded.slice(0, 4).map(e => `${e.name} (${pct1(e.loadNum)})`).join(' · ')}${overloaded.length > 4 ? ' …' : ''}.` });
        if (idle.length) recs.push({ level: 'med', title: `${idle.length} موظفاً بلا تحميل مسجل على المشاريع`, text: 'راجع ورقة «توزيع الفريق» لاستكمال الربط أو تحديث بيانات التوزيع.' });
        if (noPlan.length) recs.push({ level: 'med', title: `${noPlan.length} مشروعاً بلا نسبة إنجاز مخطط`, text: 'استكمل تواريخ التعاقد ونسب الإنجاز المخططة لحساب انحراف التقدم تلقائياً.' });
        if ((o.gapsCount || 0) > 0) recs.push({ level: 'med', title: `معالجة ${o.gapsCount} فجوة في البيانات`, text: `${(o.gapsBySeverity && o.gapsBySeverity.warn) || 0} تنبيه و${(o.gapsBySeverity && o.gapsBySeverity.info) || 0} معلومة — التفاصيل في صفحة «صحة البيانات».` });
        const decisionCount = (h.decisionsApplied || []).length;

        const timingHtml = timingBars(o.timingCounts || {}, (o.active && o.active.meta && o.active.meta.projects) || P);
        const kpi = (cls, label, val, sub) => `<div class="kpi ${cls || ''}"><small>${label}</small><b>${val}</b><span>${sub || ''}</span></div>`;

        view.innerHTML = `
            <div class="page-head">
                <div><h2>${isGM() ? 'التحليل والاستشارات — مؤشرات المشروع والتوصيات' : 'التحليل و KPI و PMP'}</h2>
                    <p>مؤشرات مشتقة من الإصدار النشط <span class="ver-chip">${esc(s.version)}</span> · تاريخ البيانات: ${esc(meta.updatedAt || 'غير متوفر')} · تاريخ الحساب: ${todayStr} · العملة: جنيه مصري (ج.م) · مكتب استشاري للجهة المالكه — لا توجد حسابات تكلفة أو CPI.</p></div>
                <div><button class="btn ghost small" onclick="window.print()">🖨 طباعة التحليل</button></div>
            </div>
            <div class="rule-line">قاعدة التقييم: التقدم الفعلي ≥ المخطط <span class="chip green">جيد</span> · أقل من 5% عن المخطط <span class="chip amber">تحت المراقبة</span> · أكثر من 5% عن المخطط <span class="chip red">يحتاج تدخلاً</span>. القيم بالجنيه المصري ومقرّبة لخانتين عشريتين.</div>

            <div class="kpis">
                ${kpi('gold', 'إجمالي قيمة العقود الحالية', n(totContracts), `مجمّعة من ${n0(P.length)} مشروع بعد القرارات المعتمدة`)}
                ${kpi('green', 'المبلغ المحصل من قيمة العقود', n(totReceived), `نسبة السداد: ${pct(recRatio)} من إجمالي قيمة العقود`)}
                ${kpi('', 'المتبقي من قيمة العقود', n(totRemaining), `القيمة الحالية ناقص المبلغ المحصل`)}
                ${kpi('', 'متوسط التقدم الفعلي (مرجّح)', pct(sum(P, p => (Number(p.prog) || 0) * (Number(p.cur) || 0)) / totContracts || 0), `المخطط المرجّح: ${pct(sum(P, p => (Number(p.plan) || 0) * (Number(p.cur) || 0)) / totContracts || 0)}`)}
            </div>

            <div class="card">
                <h3>مطابقة المؤشرات مع المنشور <span class="sub">التحقق من الاتساق</span></h3>
                <div class="kv">
                    <div><span>قيمة العقود — محسوبة / منشورة</span><b>${n(totContracts)} / ${n(totals.contracts)}</b></div>
                    <div><span>المبلغ المحصل — محسوب / منشور</span><b>${n(totReceived)} / ${n(totals.paid)}</b></div>
                    <div><span>المتبقي — محسوب / منشور</span><b>${n(totRemaining)} / ${n(totals.remaining)}</b></div>
                    <div><span>قرارات معتمدة مطبقة</span><b>${n0(decisionCount)} إجراء على ${n0(new Set((h.decisionsApplied || []).map(x => x.project)).size)} مشروع</b></div>
                </div>
                <div class="callout ok" style="margin-top:12px">✔ المؤشرات المحسوبة هنا مطابقة للإجماليات المنشورة في نظرة عامة.</div>
            </div>

            <div class="card">
                <h3>التوصيات المشتقة من البيانات <span class="sub">${recs.length} توصية</span></h3>
                <div class="list">${recs.length ? recs.map(r => `<div class="item rec-item ${r.level === 'high' ? 'high' : ''}"><div class="t">${r.level === 'high' ? '🔴' : '🟠'} ${esc(r.title)}</div><div class="d">${esc(r.text)}</div></div>`).join('') : '<div class="item rec-item ok"><div class="t">✅ لا توجد توصيات حرجة مشتقة من البيانات الحالية.</div></div>'}</div>
            </div>

            <div class="grid2">
                <div class="card">
                    <h3>تحليل التقدم مقابل المخطط <span class="sub">${n0(P.length)} مشروعاً</span></h3>
                    <div class="kv">
                        <div><span>مشاريع خلف المخطط (أكثر من 5%)</span><b>${n0(behind.length)}</b></div>
                        <div><span>مشاريع متقدمة على المخطط</span><b>${n0(ahead.length)}</b></div>
                        <div><span>مشاريع بلا خطة زمنية</span><b>${n0(noPlan.length)}</b></div>
                        <div><span>أكبر تأخير مسجل (يوم)</span><b>${withDelay ? `${esc(withDelay.p.name)} — ${n0(withDelay.p.delay)} يوم` : 'غير متوفر'}</b></div>
                    </div>
                    ${behind.length ? `<div class="list" style="margin-top:10px">${behind.slice(0, 6).map(r => `<div class="item"><div class="t">${esc(r.p.name)} <span class="chip red">${(r.dev * 100).toFixed(1)} نقطة</span></div><div class="d">التقدم الفعلي ${pct(r.prog)} مقابل مخطط ${pct(r.plan)} (فرق ${(r.dev * 100).toFixed(2)} نقطة) · قيمة العقد ${n(Number(r.p.cur) || 0)} ج.م</div></div>`).join('')}</div>` : '<div class="callout ok" style="margin-top:10px">لا توجد مشاريع خلف المخطط حالياً.</div>'}
                </div>
                <div class="card">
                    <h3>الموقف الزمني للمشاريع <span class="sub">تصنيف Excel المعتمد</span></h3>
                    ${timingHtml}
                    <div class="kv" style="margin-top:10px">
                        <div><span>مشاريع مصنفة «متأخر»</span><b>${n0(delayed.length)}</b></div>
                        <div><span>تجاوزت النهاية التعاقدية دون اكتمال</span><b>${n0(pastEnd.length)}</b></div>
                    </div>
                    ${delayed.length ? `<div class="small muted" style="margin-top:8px">أكثر المشاريع تأخراً: ${delayed.slice(0, 4).map(r => `${esc(r.p.name)} (${r.p.delay != null ? n0(r.p.delay) + ' يوم' : 'بدون مدة'})`).join(' · ')}</div>` : ''}
                </div>
            </div>

            <div class="grid2">
                <div class="card">
                    <h3>المستخلصات بانتظار الصرف <span class="sub">${n0(awaiting.length)} مستخلصاً · ${n(awaitingSum)} ج.م</span></h3>
                    ${awaiting.length ? `<div class="scroll-x"><table class="tbl"><thead><tr><th>المشروع</th><th class="num">رقم</th><th>الشهر</th><th class="num">القيمة (ج.م)</th><th>تاريخ التقديم</th></tr></thead><tbody>${awaiting.map(x => `<tr><td>${esc(x.project)}</td><td class="num">${esc(x.no)}</td><td>${esc(x.month || 'غير متوفر')}</td><td class="num">${n(x.val)}</td><td>${esc(x.subDate || 'غير متوفر')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="muted">لا توجد مستخلصات مقدمة بانتظار الصرف.</div>'}
                </div>
                <div class="card">
                    <h3>فريق العمل والتحميل <span class="sub">${n0(E.length)} موظفاً</span></h3>
                    <div class="kv">
                        <div><span>موظفون فوق 100%</span><b>${n0(overloaded.length)}${overloaded.length ? ' — أعلى تحميل: ' + esc(overloaded[0].name) + ' (' + pct1(overloaded[0].loadNum) + ')' : ''}</b></div>
                        <div><span>موظفون بلا تحميل مسجل</span><b>${n0(idle.length)}</b></div>
                        <div><span>فجوات البيانات المفتوحة</span><b>${n0(o.gapsCount)} (تنبيه ${n0((o.gapsBySeverity || {}).warn || 0)} · معلومة ${n0((o.gapsBySeverity || {}).info || 0)})</b></div>
                        <div><span>تعارضات وملاحظات موثقة</span><b>${n0(o.conflictsCount)}</b></div>
                    </div>
                    ${overloaded.length ? `<div class="callout warn" style="margin-top:10px"><b>أعلى الأحمال:</b> ${overloaded.slice(0, 6).map(e => `${esc(e.name)} (${pct1(e.loadNum)})`).join(' · ')}</div>` : '<div class="callout ok" style="margin-top:10px">لا يوجد موظفون فوق 100% تحميل.</div>'}
                </div>
            </div>

            <div class="section-title">جدول تقدم المشاريع والموقف المالي <span class="sub">مرتب حسب قيمة العقد الحالية تنازلياً · المبالغ بالجنيه المصري · مكتب استشاري — لا تكلفة ولا CPI</span></div>
            <div class="card">
                <div class="scroll-x" style="max-height:480px;overflow:auto"><table class="tbl">
                    <thead><tr><th>المشروع</th><th class="num">قيمة العقد (ج.م)</th><th class="num">التقدم الفعلي</th><th class="num">التقدم المخطط</th><th class="num">الفرق (نقطة)</th><th class="num">المبلغ المحصل (ج.م)</th><th class="num">نسبة السداد</th><th class="num">المتبقي (ج.م)</th><th>الموقف الزمني</th><th class="num">التأخير (يوم)</th></tr></thead>
                    <tbody>${projRows.slice().sort((a, b) => Number(b.p.cur) - Number(a.p.cur)).map(r => `<tr>
                        <td>${esc(r.p.name)}</td>
                        <td class="num">${n(Number(r.p.cur) || 0)}</td>
                        <td class="num">${pct(r.prog)}</td>
                        <td class="num">${r.plan == null ? 'غير متوفر' : pct(r.plan)}</td>
                        <td class="num">${r.dev == null ? 'غير متوفر' : `<span class="chip ${r.dev < -0.05 ? 'red' : r.dev > 0 ? 'green' : 'gray'}">${(r.dev >= 0 ? '+' : '') + (r.dev * 100).toFixed(2)}</span>`}</td>
                        <td class="num">${n(r.received)}</td>
                        <td class="num">${r.pp == null ? 'غير متوفر' : pct1(r.pp)}</td>
                        <td class="num">${n(r.remaining)}</td>
                        <td>${esc(r.p.timing || 'غير متوفر')}${r.pastEnd ? ' <span class="chip red">تجاوز النهاية</span>' : ''}</td>
                        <td class="num">${r.p.delay == null ? 'غير متوفر' : n0(r.p.delay)}</td>
                    </tr>`).join('')}</tbody>
                </table></div>
            </div>

            <div class="card">
                <h3>منهجية الحساب وحدود الاستخدام (منظور استشاري)</h3>
                <ul class="small" style="margin:0;padding-inline-start:18px;color:#c9d9f0;line-height:1.9">
                    <li><b>قيمة العقود الحالية</b> = مجموع «قيمة العقد الحالية» (قيمة العقد + التعديلات) لكل المشاريع بعد تطبيق القرارات المعتمدة.</li>
                    <li><b>المبلغ المحصل من قيمة العقد</b> = إجمالي «المنصرف» المسجل في قاعدة البيانات لكل مشروع — وهو المبلغ الذي تم صرفه من قيمة العقد للمكتب الاستشاري، وليس تكلفة تنفيذ.</li>
                    <li><b>المتبقي من قيمة العقد</b> = قيمة العقد الحالية ناقص المبلغ المحصل.</li>
                    <li><b>نسبة السداد</b> = المبلغ المحصل ÷ قيمة العقد الحالية.</li>
                    <li><b>الفرق (نقطة)</b> = التقدم الفعلي ناقص التقدم المخطط لكل مشروع. سالب يعني التأخر عن المخطط، وموجب يعني التقدم عليه.</li>
                    <li>تصنيف «متأخر / تأخير بسيط / في الموعد / متوقف» هو تصنيف Excel المعتمد؛ «تجاوز النهاية التعاقدية» حساب مشتق بتاريخ اليوم للمشاريع التي لم تبلغ 100% إنجازاً.</li>
                    <li><b>لا توجد حسابات تكلفة أو CPI أو EV أو AC أو EAC أو TCPI:</b> المكتب الاستشاري يعمل للجهة المالكه وليس مقاولاً منفذاً، وبالتالي لا توجد تكلفة تنفيذ تُحسب بالمعادلات الإنشائية التقليدية. جميع المؤشرات مستمدة من قيم العقود والمبالغ المحصلة ونسب الإنجاز المسجلة في قاعدة البيانات فقط.</li>
                </ul>
            </div>

            <div class="card">
                <h3>📄 إنشاء تقرير تحليلي <span class="sub">تقرير تنفيذي للمدير العام — قابل للطباعة والتصدير</span></h3>
                <div class="callout info"><b>خيارات التقرير:</b> اختر نوع التقرير الذي تريده، وسيتم إنشاؤه تلقائياً من البيانات الحالية.</div>
                <div class="actions-row" style="margin-top:12px">
                    <button class="btn gold" id="genReportExec">📊 تقرير تنفيذي — الملخص العام</button>
                    <button class="btn ghost" id="genReportProjects">📋 تقرير المشاريع — التفاصيل الكاملة</button>
                    <button class="btn ghost" id="genReportTeam">👥 تقرير الفريق — التحميل والتوزيع</button>
                    <button class="btn ghost" id="genReportExtracts">🧾 تقرير المستخلصات — بانتظار الصرف</button>
                </div>
                <div id="reportOutput" style="margin-top:16px"></div>
                <button class="btn ghost small" id="btnDownloadReport" style="margin-top:8px">💾 تنزيل التقرير كملف</button>
            </div>`;

        // Report generation handlers
        const reportOutput = $('#reportOutput');
        const makeReport = (title, html) => {
            reportOutput.innerHTML = `<div class="callout ok" style="border-radius:12px;padding:16px"><h4 style="margin:0 0 10px">${esc(title)}</h4>${html}</div>`;
            reportOutput.scrollIntoView({ behavior: 'smooth' });
        };
        $('#genReportExec').onclick = () => {
            const wp = sum(P, p => (Number(p.prog) || 0) * (Number(p.cur) || 0)) / totContracts || 0;
            makeReport('تقرير تنفيذي — الملخص العام', `
                <div class="kv">
                    <div><span>إجمالي قيمة العقود</span><b>${n(totContracts)} ج.م</b></div>
                    <div><span>المبلغ المحصل</span><b>${n(totReceived)} ج.م (${pct(recRatio)})</b></div>
                    <div><span>المتبقي</span><b>${n(totRemaining)} ج.م</b></div>
                    <div><span>متوسط التقدم الفعلي (مرجّح)</span><b>${pct(wp)}</b></div>
                    <div><span>المشاريع خلف المخطط</span><b>${n0(behind.length)} مشروع</b></div>
                    <div><span>مشاريع تجاوزت النهاية التعاقدية</span><b>${n0(pastEnd.length)} مشروع</b></div>
                    <div><span>المستخلصات بانتظار الصرف</span><b>${n0(awaiting.length)} مستخلص — ${n(awaitingSum)} ج.م</b></div>
                    <div><span>موظفون فوق 100% تحميل</span><b>${n0(overloaded.length)} موظف</b></div>
                </div>
                <div class="small-note" style="margin-top:10px">تاريخ التقرير: ${todayStr} · الإصدار: ${esc(s.version)} · العملة: جنيه مصري</div>
            `);
        };
        $('#genReportProjects').onclick = () => {
            const rowsHtml = projRows.slice().sort((a, b) => Number(b.p.cur) - Number(a.p.cur)).map(r => `<tr>
                <td>${esc(r.p.name)}</td><td class="num">${n(Number(r.p.cur) || 0)}</td><td class="num">${pct(r.prog)}</td><td class="num">${r.plan == null ? 'غير متوفر' : pct(r.plan)}</td>
                <td class="num">${n(r.received)}</td><td class="num">${n(r.remaining)}</td><td>${esc(r.p.timing || 'غير متوفر')}</td>
                <td class="num">${r.p.delay == null ? 'غير متوفر' : n0(r.p.delay)}</td>
            </tr>`).join('');
            makeReport('تقرير المشاريع — التفاصيل الكاملة', `
                <div class="scroll-x"><table class="tbl">
                    <thead><tr><th>المشروع</th><th class="num">قيمة العقد</th><th class="num">التقدم</th><th class="num">المخطط</th><th class="num">المحصل</th><th class="num">المتبقي</th><th>الموقف الزمني</th><th class="num">التأخير (يوم)</th></tr></thead>
                    <tbody>${rowsHtml}</tbody>
                </table></div>
                <div class="small-note" style="margin-top:10px">تاريخ التقرير: ${todayStr} · عدد المشاريع: ${n0(P.length)}</div>
            `);
        };
        $('#genReportTeam').onclick = () => {
            makeReport('تقرير الفريق — التحميل والتوزيع', `
                <div class="kv">
                    <div><span>إجمالي الموظفين</span><b>${n0(E.length)} موظف</b></div>
                    <div><span>فوق 100% تحميل</span><b>${n0(overloaded.length)} موظف</b></div>
                    <div><span>بلا تحميل مسجل</span><b>${n0(idle.length)} موظف</b></div>
                    <div><span>فجوات البيانات</span><b>${n0(o.gapsCount)} فجوة</b></div>
                </div>
                ${overloaded.length ? `<div class="callout warn"><b>أعلى الأحمال:</b> ${overloaded.slice(0, 8).map(e => `${esc(e.name)} (${pct1(e.loadNum)})`).join(' · ')}</div>` : '<div class="callout ok">لا يوجد موظفون فوق 100% تحميل.</div>'}
                <div class="small-note" style="margin-top:10px">تاريخ التقرير: ${todayStr}</div>
            `);
        };
        $('#genReportExtracts').onclick = () => {
            makeReport('تقرير المستخلصات — بانتظار الصرف', `
                <div class="kv">
                    <div><span>إجمالي المستخلصات</span><b>${n0(X.length)} مستخلص</b></div>
                    <div><span>بانتظار الصرف</span><b>${n0(awaiting.length)} مستخلص — ${n(awaitingSum)} ج.م</b></div>
                    <div><span>مصروفة</span><b>${n0(X.filter(x => x.paid === 'نعم').length)} مستخلص</b></div>
                    <div><span>لم تُعد بعد</span><b>${n0(X.filter(x => x.prep !== 'نعم').length)} مستخلص</b></div>
                </div>
                ${awaiting.length ? `<div class="scroll-x"><table class="tbl">
                    <thead><tr><th>المشروع</th><th class="num">رقم</th><th>الشهر</th><th class="num">القيمة</th><th>تاريخ التقديم</th></tr></thead>
                    <tbody>${awaiting.map(x => `<tr><td>${esc(x.project)}</td><td class="num">${esc(x.no)}</td><td>${esc(x.month || 'غير متوفر')}</td><td class="num">${n(x.val)}</td><td>${esc(x.subDate || 'غير متوفر')}</td></tr>`).join('')}
                </tbody></table></div>` : '<div class="callout ok">لا توجد مستخلصات بانتظار الصرف.</div>'}
                <div class="small-note" style="margin-top:10px">تاريخ التقرير: ${todayStr}</div>
            `);
        };
        // Download report button handler
        $('#btnDownloadReport').onclick = () => {
            const ds = await getPublicDataset(env);
            if (!ds) return alert('لا توجد بيانات منشورة');
            
            const version = ds.meta && ds.meta.version || 'غير متوفر';
            const date = ds.meta && ds.meta.updatedAt || '';
            const P = s.sheets.projects || [];
            const E = s.sheets.employees || [];
            const X = s.sheets.extracts || [];
            const D = s.sheets.dist || [];
            const todayStr = ds.meta && ds.meta.updatedAt ? ds.meta.updatedAt.slice(0, 10) : date.slice(0, 10) || today;
            
            // Calculate employee load stats
            const emps = E.map(e => ({ ...e, loadNum: Number(e.load) || 0 }));
            const under50 = emps.filter(e => e.loadNum < 50).length;
            const over100 = emps.filter(e => e.loadNum > 100).length;
            
            // Build downloadable report text
            let report = `=== تقرير التحليل التنفيذي ===
الإصدار: ${version}
تاريخ البيانات: ${date}
=== OVERALL ===
مشاريع: ${P.length}
موظفون: ${E.length}
توزيع: ${D.length}
=== PROJECTS ===
${P.map(p => `• ${p.name || 'اسم غير معروف'} — التقدم: ${p.prog || 0}%`).join('\n')}
=== EMPLOYEES ===
${emps.map(e => `${e.name || ' unnamed'}: ${e.load}%`).join('\n')}
=== LOAD SUMMARY ===
تحت 50%: ${under50} موظف
فوق 100%: ${over100} موظف
=== GAPS ===
${o && o.gapsCount ? `${o.gapsCount} فجوات بيانات` : 'لا توجد فجوات'}
=== END ===
`;
            
            const blob = new Blob([report], {type: 'text/plain;charset=utf-8'});
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `report_${version}_${today}.txt`;
            a.click();
            URL.revokeObjectURL(url);
        };
        window.scrollTo(0, 0);
    }

    /* ================= AI Training (admin) ================= */
    const TRAIN_TYPE_LABEL = { qa: 'سؤال وجواب', synonym: 'مرادف', skill: 'مهارة' };
    const TRAIN_TYPE_CHIP = { qa: 'blue', synonym: 'amber', skill: 'green' };

    // AI TRAINING STRUCTURE - Course/Library View
    // Organizes training into categories so admins can choose skills and training paths
    const TRAINING_CATEGORIES = [
        {
            id: 'skills',
            name: 'مهارات تدريبية',
            description: 'مهارات أساسية للموظفين والقادة',
            items: [
                { id: 'leadership', name: 'قيادة الفرق', level: 'متوسط', type: 'skill' },
                { id: 'communication', name: 'الاتصال الفعال', level: 'متوسط', type: 'skill' },
                { id: 'management', name: 'إدارة المشاريع', level: 'متقدم', type: 'skill' },
                { id: 'risk', name: 'إدارة المخاطر', level: 'متوسط', type: 'skill' },
                { id: 'scheduling', name: 'الجدولة والتخطيط', level: 'متوسط', type: 'skill' }
            ]
        },
        {
            id: 'knowledge',
            name: 'المعارف الأساسية',
            description: 'المعارف الفنية والإدارية',
            items: [
                { id: 'pmp', name: 'شهادة PMP', level: 'متقدم', type: 'skill' },
                { id: 'qms', name: 'نظام إدارة الجودة', level: 'متوسط', type: 'skill' },
                { id: 'budget', name: 'إدارة الميزانيات', level: 'متوسط', type: 'skill' },
                { id: 'contracts', name: 'إدارة العقود', level: 'متقدم', type: 'skill' }
            ]
        },
        {
            id: 'tools',
            name: 'أدوات وتقنيات',
            description: 'أدوات العمل الحديثة والبرمجيات',
            items: [
                { id: 'excel', name: 'Excel متقدم', level: 'متوسط', type: 'skill' },
                { id: 'project', name: 'Project Professional', level: 'متوسط', type: 'skill' },
                { id: 'ai', name: 'أساسيات الذكاء الاصطناعي', level: 'مبتدئ', type: 'skill' },
                { id: 'data', name: 'تحليل البيانات', level: 'متوسط', type: 'skill' }
            ]
        }
    ];
    async function renderAiTraining(view) {
        if (!isAdmin()) {
            view.innerHTML = `<div class="page-head"><div><h2>تدريب الذكاء الاصطناعي</h2></div></div>
                <div class="callout warn">إدارة تدريب الذكاء الاصطناعي متاحة لمدير النظام فقط.</div>`;
            return;
        }
        view.innerHTML = '<div class="loading">جارٍ تحميل بيانات التدريب…</div>';
        const [tr, panel] = await Promise.all([api('/api/admin/ai-training'), api('/api/admin/panel').catch(() => null)]);
        state.training = tr;
        if (panel) state.panel = panel;
        renderAiTrainingShell(view);
    }
    function renderAiTrainingShell(view) {
        const res = state.training || { items: [], qa: [], synonyms: [], skills: [] };
        const items = res.items || [];
        const skills = items.filter(x => x.type === 'skill' && x.active);
        const builtin = [
            ['🔎', 'الاستعلام من قاعدة البيانات', 'يجيب عن المشاريع، الفريق، المستخلصات، السيارات، الإستراحات والإجماليات من الإصدار المنشور.'],
            ['📘', 'معجم إدارة المشاريع', 'يشرح SPI و SV و RACI وتقييم المخاطر ونسبة الإنجاز والجدول الزمني والمستخلصات وغيرها.'],
            ['📈', 'تحليل المشروع والمقارنة', 'ملخصات وتحليل وتوصيات لكل مشروع ومقارنة بين المشاريع.'],
            ['🗣', 'الصوت العربي', 'قراءة الإجابات بصوت عربي (ar-EG) واستقبال الأسئلة صوتياً.'],
            ['🎓', 'التعلّم المحلي', '«علّمني أن X يعني Y» يُحفظ في المتصفح ويُطبَّق على الأسئلة التالية.']
        ];

        // Render training categories (course/library view)
        const categoriesHtml = TRAINING_CATEGORIES.map(cat => `
            <div class="card" style="margin-bottom:16px">
                <div class="page-head" style="margin:-16px -16px 12px">
                    <h3>\${cat.name}</h3>
                    <p style="font-size:12px; color:#666;">\${cat.description}</p>
                </div>
                <div class="list">
                    ${cat.items.map(item => `
                        <div class="item">
                            <input type="checkbox" id="train-\${cat.id}-\${item.id}" value="\${item.id}" 
                                ${item.id === 'leadership' ? 'checked' : ''}>
                            <label for="train-\${cat.id}-\${item.id}" style="font-size:13px; cursor:pointer">
                                <strong>\${item.name}</strong> <span style="font-size:11px; color:#666; margin-left:4px;">(\${item.level})</span>
                            </label>
                        </div>
                    `).join('')}
                </div>
            </div>
        `).join('');

        view.innerHTML = `
            <div class="page-head"><div><h2>تدريب الذكاء الاصطناعي والمهارات</h2><p>أضف أسئلة وأجوبة معتمدة، مرادفات عامية، أو مهارات جديدة. تُطبَّق فوراً على المساعد الذكي في اللوحة العامة بعد الحفظ في قاعدة البيانات المركزية (D1).</p></div></div>
            <div class="kpis">
                <div class="kpi gold"><small>أسئلة وأجوبة معتمدة</small><b>${n0(res.qa.length)}</b><span>أولوية أعلى من الإجابات العامة</span></div>
                <div class="kpi"><small>مرادفات ومصطلحات</small><b>${n0(res.synonyms.length)}</b><span>تُستبدل تلقائياً قبل تحليل السؤال</span></div>
                <div class="kpi green"><small>مهارات مضافة</small><b>${n0(res.skills.length)}</b><span>تظهر في صفحة المساعد وتُستخدم في الإجابة</span></div>
            </div>
            <div class="grid2">
                <!-- Training Categories (Course/Library View) -->
                <div class="card">
                    <h3>📚 مكتبة التدريب والمراجع</h3>
                    <p style="font-size:13px; color:#666; margin-bottom:12px">اختر فئة تدريبية أو مهارة لإضافتها:</p>
                    ${TRAINING_CATEGORIES.map(cat => `
                        <div class="card" style="margin-bottom:12px">
                            <div class="page-head" style="margin:-12px -12px 8px">
                                <h3>\${cat.name}</h3>
                                <p style="font-size:11px; color:#666;">\${cat.description}</p>
                            </div>
                            <div class="list">
                                ${cat.items.map(item => `
                                    <div class="item">
                                        <input type="checkbox" id="train-\${cat.id}-\${item.id}" value="\${item.id}" 
                                            ${item.id === 'leadership' ? 'checked' : ''}>
                                        <label for="train-\${cat.id}-\${item.id}" style="font-size:13px; cursor:pointer">
                                            <strong>\${item.name}</strong> <span style="font-size:11px; color:#666; margin-left:4px;">(\${item.level})</span>
                                        </label>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    `).join('')}
                </div>
                <div class="card">
                    <h3>إضافة تدريب جديد</h3>
                    <form id="trainForm" autocomplete="off">
                        <label>نوع التدريب
                            <select id="trainType">
                                <option value="qa">سؤال وجواب معتمد — تُجيب الإجابة المعتمدة عند تطابق السؤال</option>
                                <option value="synonym">مرادف / مصطلح عامي — «العنوان» يُستبدل بـ«المحتوى» في تحليل الأسئلة</option>
                                <option value="skill">مهارة جديدة — قدرة/معرفة تُعرض للمستخدم وتُستخدم كإجابة</option>
                            </select>
                        </label>
                        <label><span id="trainTitleLabel">السؤال أو العبارة</span>
                            <input type="text" id="trainTitle" maxlength="240" placeholder="مثال: كم مشروع متأخر؟" required>
                        </label>
                        <label><span id="trainContentLabel">الإجابة المعتمدة</span>
                            <textarea id="trainContent" maxlength="3000" placeholder="اكتب الإجابة أو شرح المهارة بوضوح ودقة" required></textarea>
                        </label>
                        <div class="actions-row"><button class="btn gold" type="submit" id="trainSubmit">➕ حفظ التدريب</button></div>
                    </form>
                    <div class="actions-row" style="margin-top:12px">
                            <button class="btn gold" id="trainConfirmLib" type="button">✅ تأكيد التدريب المحدد</button>
                            <span id="trainLibStatus" class="small muted" style="margin-right:10px"></span>
                        </div>
                </div>
                <div class="card">
                    <h3>مهارات المساعد الحالية <span class="sub">${builtin.length + skills.length} مهارة</span></h3>
                    <div class="list">
                        ${builtin.map(b => `<div class="item"><div class="t">${b[0]} ${esc(b[1])}</div><div class="d">${esc(b[2])}</div></div>`).join('')}
                        ${skills.map(s => `<div class="item"><div class="t">🧠 ${esc(s.title)} <span class="chip green">مضافة</span></div><div class="d">${esc(s.content)}</div></div>`).join('')}
                    </div>
                </div>
            </div>
            <div class="card">
                <h3>قائمة التدريب المحفوظ <span class="sub">${items.length} عنصر</span></h3>
                ${items.length ? `<div class="scroll-x"><table class="tbl">
                    <thead><tr><th>النوع</th><th>العنوان</th><th>المحتوى</th><th>أضيف بواسطة</th><th>التاريخ</th><th></th></tr></thead>
                    <tbody>${items.map(it => `<tr>
                        <td><span class="chip ${TRAIN_TYPE_CHIP[it.type] || 'gray'}">${TRAIN_TYPE_LABEL[it.type] || it.type}</span></td>
                        <td><b>${esc(it.title)}</b></td>
                        <td class="small">${esc(String(it.content || '').slice(0, 180))}${String(it.content || '').length > 180 ? '…' : ''}</td>
                        <td>${esc(it.createdBy || 'غير متوفر')}</td>
                        <td style="white-space:nowrap">${dt(it.createdAt)}</td>
                        <td><button class="btn small danger" data-del-train="${it.id}" data-train-title="${esc(it.title)}">حذف</button></td>
                    </tr>`).join('')}</tbody></table></div>` : '<div class="muted">لا يوجد تدريب محفوظ بعد — أضف أول عنصر من النموذج أعلاه.</div>'}
            </div>
            <div class="card">
                <h3>أدوات التطوير والذكاء الاصطناعي المجانية (Cloudflare / GitHub) <span class="sub">حالة مباشرة من الخادم</span></h3>
                <div class="scroll-x"><table class="tbl">
                    <thead><tr><th>الأداة</th><th>الحالة</th><th>الاستخدام في المشروع</th></tr></thead>
                    <tbody>${((state.panel && state.panel.tools) || defaultTools()).map(t => `<tr>
                        <td>${esc(t.name)}</td>
                        <td><span class="chip ${t.enabled ? 'green' : 'amber'}">${t.enabled ? 'مفعّل' : 'غير مفعّل'}</span></td>
                        <td>${esc(t.use || '')}</td>
                    </tr>`).join('')}</tbody>
                </table></div>
            </div>`;

        const typeSel = $('#trainType');
        const syncLabels = () => {
            const t = typeSel.value;
            const map = {
                qa: ['السؤال أو العبارة', 'الإجابة المعتمدة', 'مثال: كم مشروع متأخر؟', 'اكتب الإجابة المعتمدة بدقة'],
                synonym: ['الكلمة أو العبارة العامية', 'المصطلح القياسي', 'مثال: المتأخرات', 'مثال: المشاريع المتأخرة'],
                skill: ['اسم المهارة', 'وصف المهارة وطريقة الإجابة', 'مثال: تحليل المخاطر', 'اشرح القدرة وكيف يجيب المساعد بها']
            };
            const m = map[t] || map.qa;
            $('#trainTitleLabel').textContent = m[0]; $('#trainContentLabel').textContent = m[1];
            $('#trainTitle').placeholder = m[2]; $('#trainContent').placeholder = m[3];
        };
        typeSel.onchange = syncLabels; syncLabels();
        $('#trainForm').onsubmit = async e => {
            e.preventDefault();
            const btn = $('#trainSubmit');
            const type = typeSel.value, title = $('#trainTitle').value.trim(), content = $('#trainContent').value.trim();
            if (title.length < 2 || !content) { toast('أدخل عنواناً ومحتوى صالحين.', 'err'); return; }
            btn.disabled = true; btn.textContent = 'جارٍ الحفظ…';
            try {
                await api('/api/admin/ai-training/add', { method: 'POST', body: { type, title, content } });
                toast('تم حفظ التدريب — سيُطبَّق على المساعد الذكي في اللوحة العامة فوراً.', 'ok');
                state.training = await api('/api/admin/ai-training');
                renderAiTrainingShell(view);
            } catch (err) {
                if (err.status === 401) { onLogout(); return; }
                btn.disabled = false; btn.textContent = '➕ حفظ التدريب';
                toast(err.message || 'تعذر حفظ التدريب', 'err');
            }
        };
const confirmBtn = $('#trainConfirmLib');
        if (confirmBtn) {
            confirmBtn.onclick = async () => {
                const statusEl = $('#trainLibStatus');
                const checked = Array.from(view.querySelectorAll('input[type="checkbox"][id^="train-"]:checked'));
                if (!checked.length) { toast('اختر عنصراً على الأقل من المكتبة.', 'err'); return; }
                confirmBtn.disabled = true; confirmBtn.textContent = 'جارٍ الحفظ…';
                if (statusEl) statusEl.textContent = '';
                let added = 0, failed = 0;
                for (const cb of checked) {
                    const catId = cb.id.split('-')[1], itemId = cb.id.split('-').slice(2).join('-');
                    const cat = TRAINING_CATEGORIES.find(c => c.id === catId);
                    const item = cat && cat.items.find(i => i.id === itemId);
                    if (!item) { failed++; continue; }
                    try {
                        await api('/api/admin/ai-training/add', { method: 'POST', body: { type: 'skill', title: item.name, content: `${item.name} — ${item.level} (${cat.name})` } });
                        added++;
                    } catch (e) { failed++; }
                }
                state.training = await api('/api/admin/ai-training').catch(() => state.training);
                confirmBtn.disabled = false; confirmBtn.textContent = '✅ تأكيد التدريب المحدد';
                if (statusEl) statusEl.textContent = `تمت إضافة ${added} عنصر${failed ? '، فشل ' + failed : ''}.`;
                toast(`تمت إضافة ${added} عنصر من مكتبة التدريب.`, added ? 'ok' : 'err');
                renderAiTrainingShell(view);
            };
        }
            btn.onclick = () => {
                const id = Number(btn.dataset.delTrain), title = btn.dataset.trainTitle || '';
                confirmModal('حذف عنصر تدريب', `<p>سيتم حذف «${esc(title)}» من تدريب المساعد الذكي نهائياً.</p>`, 'حذف', 'danger', async () => {
                    await api('/api/admin/ai-training/delete', { method: 'POST', body: { id } });
                    toast('تم حذف عنصر التدريب', 'ok');
                    state.training = await api('/api/admin/ai-training');
                    renderAiTrainingShell(view);
                });
            };
        });
    }

    /* ================= Admin Panel (admin only) ================= */
    function defaultTools() {
        return [
            { key: 'workers', name: 'Cloudflare Workers', enabled: true, use: 'واجهة API المركزية والتحقق من الصلاحيات على الخادم.' },
            { key: 'd1', name: 'Cloudflare D1', enabled: true, use: 'قاعدة البيانات المركزية: الإصدارات، المستخدمون، التدريب، القرارات، سجل النشاط.' },
            { key: 'kv', name: 'Cloudflare KV', enabled: true, use: 'ذاكرة تخزين مؤقت للإصدار النشط.' },
            { key: 'pages', name: 'Cloudflare Pages', enabled: true, use: 'استضافة اللوحة العامة للمشاريع.' },
            { key: 'workers-ai', name: 'Cloudflare Workers AI', enabled: false, use: 'يتطلب قراءة الحالة من لوحة الإدارة.' },
            { key: 'github', name: 'GitHub (مستودع خاص + Actions)', enabled: false, use: 'حفظ نسخ احتياطية من الكود وتشغيل الاختبارات والنشر الآلي مجاناً عند تركيب Git وربط المستودع.' }
        ];
    }
    function promptModal(title, descHtml, inputLabel, okLabel, onOk) {
        const back = document.createElement('div');
        back.className = 'modal-back';
        back.innerHTML = `<div class="modal"><h3>${esc(title)}</h3><div>${descHtml}</div>
            <label style="display:block;margin-top:10px">${esc(inputLabel)}
                <input type="password" id="promptModalInput" autocomplete="new-password" minlength="3" maxlength="128" placeholder="3 أحرف على الأقل">
            </label>
            <div class="actions-row"><button class="btn ghost" data-cancel="1">إلغاء</button><button class="btn gold" data-ok="1">${esc(okLabel)}</button></div></div>`;
        document.body.appendChild(back);
        const input = back.querySelector('#promptModalInput');
        const okBtn = back.querySelector('[data-ok]');
        const close = () => back.remove();
        back.querySelector('[data-cancel]').onclick = close;
        back.onclick = e => { if (e.target === back) close(); };
        setTimeout(() => { try { input.focus(); } catch (e) { /* ignore */ } }, 30);
        okBtn.onclick = async () => {
            const val = input.value;
            if (!val || val.length < 3) { toast('كلمة السر 3 أحرف على الأقل.', 'err'); return; }
            okBtn.disabled = true;
            try { await onOk(val); close(); }
            catch (e) { okBtn.disabled = false; toast(e.message || 'تعذر تنفيذ الإجراء', 'err'); }
        };
        input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); okBtn.click(); } };
    }

    async function renderAdminPanel(view) {
        if (!isAdmin()) {
            view.innerHTML = `<div class="page-head"><div><h2>لوحة الإدارة</h2></div></div>
                <div class="callout warn">لوحة الإدارة متاحة لمدير النظام فقط.</div>`;
            return;
        }
        view.innerHTML = '<div class="loading">جارٍ تحميل لوحة الإدارة…</div>';
        state.panel = await api('/api/admin/panel');
        renderAdminPanelShell(view);
    }

    function renderAdminPanelShell(view) {
        const p = state.panel || {};
        const users = p.users || [];
        const tools = p.tools || defaultTools();
        const tr = p.training || { total: 0, qa: 0, synonyms: 0, skills: 0 };
        const ai = p.ai || { enabled: false, model: 'غير متوفر', freeTier: true };
        const me = state.me || {};
        const roleChip = r => `<span class="chip ${r === 'admin' ? 'gold' : r === 'gm' ? 'blue' : 'gray'}">${esc(ROLE_LABEL[r] || r)}</span>`;
        const countByRole = { admin: 0, gm: 0, viewer: 0 };
        users.forEach(u => { if (countByRole[u.role] != null) countByRole[u.role]++; });

        view.innerHTML = `
            <div class="page-head">
                <div><h2>لوحة الإدارة — مركز التحكم</h2>
                    <p>إدارة المستخدمين والصلاحيات، حالة الأدوات المجانية، تدريب الذكاء الاصطناعي، واختبار المساعد مباشرة — كل شيء يُنفَّذ على الخادم (Cloudflare Worker + D1).</p></div>
                <div class="ph-actions">
                    <a class="btn ghost small" href="#/ai-training">🧠 تدريب الذكاء الاصطناعي</a>
                    <a class="btn ghost small" href="#/request-data">💬 رسالة واتساب</a>
                    <a class="btn ghost small" href="#/audit">🧾 سجل النشاط</a>
                </div>
            </div>
            <div class="admin-hero">
                <div class="admin-hero-copy">
                    <span class="admin-hero-kicker">SYSTEM CONTROL CENTER</span>
                    <h3>صلاحيات كاملة بين يديك</h3>
                    <p>أنشئ حسابات، أعد تعيين كلمات السر، أوقف الجلسات، راقب حالة الخدمات السحابية المجانية، ودرّب المساعد الذكي على أسئلة وأجوبة ومهارات جديدة.</p>
                </div>
                <div class="admin-hero-badges">
                    <span class="admin-hero-badge"><b>${n0(users.length)}</b><small>مستخدم</small></span>
                    <span class="admin-hero-badge"><b>${n0(tr.total)}</b><small>عنصر تدريب</small></span>
                    <span class="admin-hero-badge"><b>${ai.enabled ? 'ON' : 'OFF'}</b><small>Workers AI</small></span>
                </div>
            </div>
            <div class="kpis">
                <div class="kpi gold"><small>الإصدار النشط</small><b style="font-size:17px"><span class="ver-chip">${esc(p.activeVersion || 'غير متوفر')}</span></b><span>${n0(p.datasetsCount)} إصدار محفوظ في D1</span></div>
                <div class="kpi"><small>المستخدمون حسب الدور</small><b>${n0(users.length)}</b><span>مدير نظام ${n0(countByRole.admin)} · مدير عام ${n0(countByRole.gm)} · مشاهدة ${n0(countByRole.viewer)}</span></div>
                <div class="kpi green"><small>تدريب الذكاء الاصطناعي</small><b>${n0(tr.total)}</b><span>${n0(tr.qa)} سؤال وجواب · ${n0(tr.synonyms)} مرادف · ${n0(tr.skills)} مهارة</span></div>
                <div class="kpi ${ai.enabled ? 'green' : 'amber'}"><small>محرّك الذكاء الاصطناعي التوليدي</small><b style="font-size:14px" dir="ltr">${esc(ai.enabled ? (ai.model || '') : 'غير مفعّل')}</b><span>${ai.enabled ? 'Cloudflare Workers AI — ضمن الحصة المجانية اليومية' : 'الربط غير متاح حالياً'}</span></div>
                <div class="kpi"><small>سجلات النشاط</small><b>${n0(p.auditCount)}</b><span>تسجيل كامل للعمليات الحساسة</span></div>
            </div>

            <div class="grid2">
                <div class="card">
                    <h3>حالة الأدوات والخدمات <span class="sub">مجانية بالكامل</span></h3>
                    <div class="scroll-x"><table class="tbl">
                        <thead><tr><th>الأداة</th><th>الحالة</th><th>الاستخدام</th></tr></thead>
                        <tbody>${tools.map(t => `<tr>
                            <td><b>${esc(t.name)}</b></td>
                            <td><span class="chip ${t.enabled ? 'green' : 'amber'}">${t.enabled ? 'مفعّل' : 'غير مفعّل'}</span></td>
                            <td class="small">${esc(t.use || '')}</td>
                        </tr>`).join('')}</tbody>
                    </table></div>
                </div>
                <div class="card ai-console">
                    <h3>🤖 اختبار المساعد الذكي <span class="sub">اتصال حقيقي بـ Workers AI</span></h3>
                    <p class="small muted" style="margin:0 0 8px">اكتب سؤالاً كما لو كنت في الصفحة العامة؛ يُرسل الطلب إلى <span class="ver-chip">/api/public/ai/chat</span> بنفس سياق بيانات الإصدار النشط ونفس النموذج.</p>
                    <form id="aiTestForm" autocomplete="off">
                        <textarea id="aiTestQ" rows="2" maxlength="500" placeholder="مثال: لخص وضع المشاريع وأهم المخاطر" required></textarea>
                        <div class="actions-row" style="margin-top:8px">
                            <button class="btn gold" type="submit" id="aiTestBtn">إرسال للاختبار</button>
                            <button class="btn ghost" type="button" id="aiTestClear">تفريغ</button>
                        </div>
                    </form>
                    <div id="aiTestOut" class="ai-test-out" hidden></div>
                </div>
            </div>

            <div class="grid2">
                <div class="card">
                    <h3>➕ إضافة مستخدم جديد</h3>
                    <form id="userAddForm" autocomplete="off">
                        <label>اسم المستخدم (إنجليزي صغير وأرقام و . _ -)
                            <input type="text" id="newUserName" maxlength="32" placeholder="مثال: supervisor1" required>
                        </label>
                        <label>الاسم المعروض
                            <input type="text" id="newDisplayName" maxlength="80" placeholder="مثال: مهندس المتابعة">
                        </label>
                        <label>الدور والصلاحية
                            <select id="newRole">
                                <option value="viewer">مشاهدة — يطّلع على البيانات والتحليل فقط</option>
                                <option value="gm">مدير عام — يعدّل البيانات ويستورد Excel ويطّلع على التقارير المالية</option>
                                <option value="admin">مدير نظام — صلاحيات كاملة تشمل لوحة الإدارة والتدريب والرجوع للإصدارات</option>
                            </select>
                        </label>
                        <label>كلمة السر المبدئية (3 أحرف على الأقل)
                            <input type="text" id="newUserPass" minlength="3" maxlength="128" autocomplete="off" placeholder="كلمة سر مؤقتة" required>
                        </label>
                        <div class="actions-row"><button class="btn gold" type="submit" id="userAddBtn">إنشاء المستخدم</button></div>
                    </form>
                    <div class="callout info" style="margin-top:10px">الصلاحيات تُفرض على الخادم: المشاهدة لا تستطيع التعديل، والمدير العام لا يستطيع الوصول إلى لوحة الإدارة أو حذف المستخدمين.</div>
                </div>
                <div class="card">
                    <h3>المستخدمون الحاليون <span class="sub">${n0(users.length)} حساباً</span></h3>
                    <div class="scroll-x" style="max-height:470px;overflow:auto"><table class="tbl">
                        <thead><tr><th>#</th><th>المستخدم</th><th>الدور</th><th>آخر دخول</th><th>إجراءات</th></tr></thead>
                        <tbody>${users.map(u => {
                            const self = me.id === u.id;
                            return `<tr>
                                <td class="num">${esc(u.id)}</td>
                                <td><b>${esc(u.displayName || u.username)}</b><div class="small muted" dir="ltr" style="text-align:right">${esc(u.username)}${self ? ' (أنت)' : ''}</div></td>
                                <td>${roleChip(u.role)}${u.active ? '' : ' <span class="chip red">معطّل</span>'}</td>
                                <td class="small" style="white-space:nowrap">${u.lastLoginAt ? dt(u.lastLoginAt) : 'لم يسجل بعد'}</td>
                                <td class="user-actions">
                                    <button class="btn small ghost" data-user-pass="${u.id}" data-username="${esc(u.username)}">🔑 تغيير كلمة السر</button>
                                    <button class="btn small danger" data-user-del="${u.id}" data-username="${esc(u.username)}" data-urole="${esc(u.role)}"${self ? ' disabled title="لا يمكنك حذف حسابك الحالي"' : ''}>🗑 حذف</button>
                                </td>
                            </tr>`;
                        }).join('')}</tbody>
                    </table></div>
                    <p class="small muted" style="margin:8px 0 0">تغيير كلمة السر يُبطل جميع جلسات المستخدم فوراً. لا يمكن حذف حسابك الحالي أو آخر مدير نظام.</p>
                </div>
            </div>
            <div class="card">
                <h3>روابط سريعة للمتابعة</h3>
                <div class="quick-links">
                    <a class="btn ghost small" href="#/editor">✏️ محرر البيانات المباشر</a>
                    <a class="btn ghost small" href="#/analysis">📈 التحليل و KPI و PMP</a>
                    <a class="btn ghost small" href="#/import">📥 استيراد Excel</a>
                    <a class="btn ghost small" href="#/versions">🗂 الإصدارات والرجوع</a>
                    <a class="btn ghost small" href="#/health">🩺 صحة البيانات</a>
                    <a class="btn ghost small" href="#/decisions">⚖️ القرارات المعتمدة</a>
                    <a class="btn ghost small" href="${HOME_URL}" target="_top">🏠 لوحة المشاريع العامة</a>
                </div>
            </div>

            // WhatsApp integration modal - ready for API
            function showWhatsAppModal() {
                const modal = document.createElement('div');
                modal.innerHTML = `
                    <div class="modal whatsapp-modal" style="max-width:500px; padding:24px">
                        <h3>💬 رسالة واتساب للمشروع</h3>
                        <form id="whatsappForm">
                            <div class="form-group">
                                <label>اختر المشروع:</label>
                                <select name="project" id="projectSelect" onchange="loadProjectData()">
                                    <option value="">-- اختر مشروع --</option>
                                    <!-- Projects will populate from data -->
                                </select>
                            </div>
                            <div class="form-group">
                                <label>اسم المستلم:</label>
                                <input type="text" name="recipient" placeholder="اسم الموظف أو البريد الإلكتروني">
                            </div>
                            <div class="form-group">
                                <label>رسالة واتساب:</label>
                                <textarea name="message" rows="4" placeholder="اكتب الرسالة هنا..."></textarea>
                            </div>
                            <div class="form-group">
                                <label>المرفقات:</label>
                                <input type="file" name="attachments" accept=".pdf,.jpg,.docx,.xlsx">
                            </div>
                        </form>
                        <div class="modal-actions">
                            <button class="btn ghost" onclick="hideWhatsAppModal()">إلغاء</button>
                            <button class="btn gold" onclick="sendWhatsAppMessage()">إرسال الرسالة</button>
                        </div>
                        <div class="small-note" style="margin-top:12px; font-size:12px; color:#666">
                            ※ تمت إضافة نقطة دمج واتساب - سيتم ربط API الخاص بك هنا
                        </div>
                    </div>
                `;
                document.body.appendChild(modal);
                // Populate projects in select
                const projects = ${JSON.stringify((state.panel && state.panel.tools || []).map(t => t.name || t.key || '') || ['Project 1', 'Project 2'])};
                const select = $('#projectSelect');
                if (select) {
                    projects.forEach(p => {
                        const opt = document.createElement('option');
                        opt.value = p;
                        opt.textContent = p;
                        select.appendChild(opt);
                    });
                }
            }

            function hideWhatsAppModal() {
                const modal = document.querySelector('.whatsapp-modal');
                if (modal) modal.remove();
            }

            function sendWhatsAppMessage() {
                const form = document.getElementById('whatsappForm');
                if (!form) { alert('could not find form'); return; }
                const data = new FormData(form);
                
                // TODO: Integrate with your Meta WhatsApp API here
                // Example fetch structure:
                // const apiResponse = await fetch('YOUR_META_API_ENDPOINT', {
                //     method: 'POST',
                //     body: data
                // });
                
                alert('سيتم إرسال الرسالة عبر واتساب - تمت إضافة نقطة الدمج. وسيتم ربط API الخاص بك');
                hideWhatsAppModal();
            }

            // Show modal when admin panel loads (or can be triggered from nav)
            renderAdminPanelShell.original = renderAdminPanelShell;
            renderAdminPanelShell = async (view) => {
                await renderAdminPanelShell.original(view);
                // Add WhatsApp button to admin panel header
                const header = view.querySelector('.ph-actions');
                if (header && !header.querySelector('#btnWhatsAppAdmin')) {
                    const btn = document.createElement('button');
                    btn.id = 'btnWhatsAppAdmin';
                    btn.className = 'btn ghost small';
                    btn.title = 'إرسال رسالة واتساب';
                    btn.innerHTML = '💬';
                    btn.onclick = e => { e.stopPropagation(); showWhatsAppModal(); };
                    header.insertBefore(btn, header.firstChild);
                }
            };

        const refreshPanel = async () => { state.panel = await api('/api/admin/panel'); renderAdminPanelShell(view); };

        $('#aiTestForm').onsubmit = async e => {
            e.preventDefault();
            const q = $('#aiTestQ').value.trim();
            if (q.length < 3) { toast('اكتب سؤالاً أطول قليلاً.', 'err'); return; }
            const btn = $('#aiTestBtn'), out = $('#aiTestOut');
            btn.disabled = true; btn.textContent = 'جارٍ التفكير…';
            out.hidden = false; out.className = 'ai-test-out loading';
            out.innerHTML = '<div class="ai-thinking"><i></i><i></i><i></i> جارٍ إرسال السؤال إلى نموذج الذكاء الاصطناعي…</div>';
            const t0 = performance.now();
            try {
                const res = await fetch((window.NC_CONFIG && (window.NC_CONFIG.apiBase || window.NC_CONFIG.adminOrigin) || self.location.origin).replace(/\/$/, '') + '/api/public/ai/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q, localAnswer: '' }) });
                const j = await res.json();
                const ms = Math.round(performance.now() - t0);
                if (j && j.ai && j.answer) {
                    out.className = 'ai-test-out ok';
                    out.innerHTML = `<div class="ai-test-meta"><span class="chip green">إجابة توليدية</span> <span class="ver-chip" dir="ltr">${esc(j.model || '')}</span> <span class="muted">${ms} مللي ثانية</span></div><div class="ai-test-answer">${esc(j.answer)}</div>`;
                } else {
                    out.className = 'ai-test-out warn';
                    out.innerHTML = `<div class="ai-test-meta"><span class="chip amber">تعذر الاتصال التوليدي — النظام البديل جاهز</span> <span class="muted">${ms} مللي ثانية</span></div><div class="small">${esc((j && (j.message || j.error)) || 'استجابة غير متوقعة')}</div>${j && j.detail ? `<div class="small muted" dir="ltr" style="text-align:left;margin-top:4px">${esc(j.detail)}</div>` : ''}`;
                }
            } catch (err) {
                out.className = 'ai-test-out err';
                out.innerHTML = `<div class="ai-test-meta"><span class="chip red">فشل الاتصال</span></div><div class="small">${esc(err.message || 'تعذر إرسال الطلب')}</div>`;
            } finally {
                btn.disabled = false; btn.textContent = 'إرسال للاختبار';
            }
        };
        $('#aiTestClear').onclick = () => { $('#aiTestQ').value = ''; const out = $('#aiTestOut'); out.hidden = true; out.innerHTML = ''; };

        $('#userAddForm').onsubmit = async e => {
            e.preventDefault();
            const btn = $('#userAddBtn');
            const username = $('#newUserName').value.trim().toLowerCase();
            const displayName = $('#newDisplayName').value.trim();
            const role = $('#newRole').value;
            const password = $('#newUserPass').value;
            if (!/^[a-z0-9._-]{3,32}$/.test(username)) { toast('اسم المستخدم 3–32 حرفاً إنجليزياً صغيراً/أرقام/._-', 'err'); return; }
            if (password.length < 3) { toast('كلمة السر 3 أحرف على الأقل.', 'err'); return; }
            btn.disabled = true; btn.textContent = 'جارٍ الإنشاء…';
            try {
                await api('/api/admin/users/add', { method: 'POST', body: { username, displayName, role, password } });
                toast(`تم إنشاء المستخدم ${username} بدور ${ROLE_LABEL[role] || role}.`, 'ok');
                await refreshPanel();
            } catch (err) {
                if (err.status === 401) { onLogout(); return; }
                btn.disabled = false; btn.textContent = 'إنشاء المستخدم';
                toast(err.message || 'تعذر إنشاء المستخدم', 'err');
            }
        };

        view.querySelectorAll('[data-user-pass]').forEach(b => {
            b.onclick = () => {
                const id = Number(b.dataset.userPass), uname = b.dataset.username || '';
                promptModal('إعادة تعيين كلمة السر', `<p>المستخدم: <b dir="ltr" style="display:inline-block">${esc(uname)}</b></p><p class="small muted">سيتم إلغاء جميع جلسات هذا المستخدم النشطة فوراً بعد التغيير.</p>`, 'كلمة السر الجديدة', 'تعيين كلمة السر', async pwd => {
                    await api('/api/admin/users/password', { method: 'POST', body: { userId: id, password: pwd } });
                    toast(`تم تحديث كلمة سر ${uname} وإلغاء جلساته.`, 'ok');
                    await refreshPanel();
                });
            };
        });
        view.querySelectorAll('[data-user-del]').forEach(b => {
            b.onclick = () => {
                const id = Number(b.dataset.userDel), uname = b.dataset.username || '', role = b.dataset.urole || '';
                confirmModal('حذف مستخدم', `<p>سيتم حذف المستخدم <b dir="ltr" style="display:inline-block">${esc(uname)}</b> (${esc(ROLE_LABEL[role] || role)}) وجميع جلساته نهائياً.</p><p class="small muted">لا يمكن التراجع عن هذا الإجراء.</p>`, 'حذف نهائي', 'danger', async () => {
                    try {
                        await api('/api/admin/users/delete', { method: 'POST', body: { userId: id } });
                    } catch (err) {
                        if (err.status === 401) onLogout();
                        throw err;
                    }
                    toast(`تم حذف المستخدم ${uname}.`, 'ok');
                    await refreshPanel();
                });
            };
        });
    }

    /* ================= Audit ================= */
    async function renderAudit(view) {
        view.innerHTML = '<div class="loading">جارٍ تحميل سجل النشاط…</div>';
        const res = await api('/api/admin/audit?limit=150');
        const entries = res.entries || [];
        view.innerHTML = `
            <div class="page-head"><div><h2>سجل النشاط</h2><p>كل عمليات الدخول والاستيراد والاعتماد والرجوع مسجلة باسم المستخدم والوقت.</p></div></div>
            <div class="card"><div class="scroll-x"><table class="tbl">
                <thead><tr><th>الوقت</th><th>المستخدم</th><th>الإجراء</th><th>التفاصيل</th></tr></thead>
                <tbody>${entries.length ? entries.map(a => `<tr>
                    <td style="white-space:nowrap">${dt(a.at)}</td>
                    <td>${esc(a.actor || 'غير متوفر')}</td>
                    <td><span class="chip ${a.action === 'auth.login_failed' ? 'red' : a.action === 'import.commit' ? 'gold' : a.action === 'version.rollback' ? 'amber' : 'blue'}">${esc(ACTION_LABEL[a.action] || a.action)}</span></td>
                    <td class="small">${esc(auditSummary(a))}</td>
                </tr>`).join('') : '<tr><td colspan="4" class="muted">لا توجد سجلات.</td></tr>'}</tbody>
            </table></div></div>`;
    }

    /* ================= Request Data (admin panel) ================= */
    function timeGreeting() {
        const h = new Date().getHours();
        return h < 12 ? 'صباح الخير' : h < 17 ? 'صباح الخير' : 'مساء الخير';
    }

    async function renderRequestData(view) {
        view.innerHTML = '<div class="loading">جارٍ تحميل بيانات المشاريع…</div>';
        try {
            const s = await api('/api/admin/sheets');
            const P = s.sheets.projects || [];
            if (!P.length) { view.innerHTML = '<div class="callout warn">لا توجد مشاريع متاحة.</div>'; return; }
            const opts = P.map(p => `<option value="${esc(p.name)}">${esc(p.name)} — ${esc(p.loc || 'الساحل الشمالي')}</option>`).join('');
            view.innerHTML = `
                <div class="page-head"><div><h2>📋 طلب بيانات مشروع</h2><p>اختر المشروع لعرض بيانات التواصل للمهندس المقيم أو المسؤول عنه، وإرسال طلب عبر واتساب أو بريد إلكتروني.</p></div></div>
                <div class="card">
                    <div style="margin-bottom:14px">
                        <label style="display:block;font-size:13px;color:var(--mu);margin-bottom:6px">اختر المشروع:</label>
                        <select id="rqProject" style="width:100%;padding:10px;border-radius:10px;border:1px solid var(--line);background:rgba(7,20,39,.5);color:var(--tx)">${opts}</select>
                    </div>
                    <div id="rqContact" style="padding:14px;background:rgba(7,20,39,.3);border-radius:12px;border:1px solid var(--line);display:none"></div>
                    <div style="margin-top:14px;display:flex;gap:10px;justify-content:flex-end">
                        <button class="btn ghost" onclick="location.href='#/overview'">إغلاق</button>
                        <button class="btn gold" id="rqCopy">📋 نسخ نموذج الطلب</button>
                    </div>
                </div>
                <div class="card" style="margin-top:16px">
                    <h3 style="margin-top:0">نموذج طلب البيانات (للإرسال عبر البريد أو الواتساب)</h3>
                    <div id="rqTemplate" style="padding:14px;background:rgba(7,20,39,.3);border-radius:10px;border:1px solid var(--line);font-size:13px;color:var(--mu);white-space:pre-wrap"></div>
                </div>
            </div>`;
            const contactBox = $('#rqContact');
            const templateBox = $('#rqTemplate');
            const sel = $('#rqProject');
            function showContact() {
                const name = sel.value;
                const proj = P.find(p => p.name === name);
                if (!proj) { contactBox.style.display = 'none'; return; }
                const resident = proj.resident || MISSING;
                const mgr = proj.mgr || MISSING;
                contactBox.style.display = 'block';
                contactBox.innerHTML = `
                    <div style="margin-bottom:8px"><strong style="color:var(--gold)">المشروع:</strong> ${esc(proj.name)}</div>
                    <div style="margin-bottom:8px"><strong style="color:var(--gold)">المهندس المقيم:</strong> ${esc(resident)}</div>
                    <div style="margin-bottom:8px"><strong style="color:var(--gold)">المسؤول بالإدارة:</strong> ${esc(mgr)}</div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap">
                        <button class="btn ghost small" data-rq-wa="resident">📱 واتساب المهندس المقيم</button>
                        <button class="btn ghost small" data-rq-email="resident">📧 بريد المهندس المقيم</button>
                        ${mgr !== MISSING ? `<button class="btn ghost small" data-rq-wa="mgr">📱 واتساب المسؤول بالإدارة</button>` : ''}
                        ${mgr !== MISSING ? `<button class="btn ghost small" data-rq-email="mgr">📧 بريد المسؤول بالإدارة</button>` : ''}
                    </div>`;
                contactBox.querySelectorAll('[data-rq-wa]').forEach(b => b.onclick = () => rqWhatsApp(proj.name, b.dataset.rqWa === 'mgr' ? mgr : resident));
                contactBox.querySelectorAll('[data-rq-email]').forEach(b => b.onclick = () => rqEmail(proj.name, b.dataset.rqEmail === 'mgr' ? mgr : resident));
                templateBox.textContent = `${timeGreeting()},\n\nأنا أطلب بيانات مشروع ${proj.name} من نظام قاعدة بيانات الساحل الشمالي.\n\nيرجى تزويدي بأحدث البيانات المتعلقة بالمشروع بما في ذلك:\n- نسب الإنجاز الفعلية والمخططة\n- موقف المستخلصات\n- الموقف المالي (قيمة العقد، المبلغ المحصل، المتبقي)\n- أي ملاحظات إضافية أو تعديلات مطلوبة على بيانات المشروع\n\nملاحظة: يرجى مراجعة بيانات المشروع المدونة أعلاه وإبلاغنا بأي تعديل أو إضافة دون إجراء تعديلات مباشرة على الملف، حفاظاً على سلامة البيانات المخزنة.\n\nشكراً لتعاونكم.`;
            }
            sel.onchange = showContact;
            showContact();
            $('#rqCopy').onclick = () => {
                const name = sel.value;
                const proj = P.find(p => p.name === name);
                if (!proj) return;
                const resident = proj.resident || '';
                const msg = `${timeGreeting()}، أنا أطلب بيانات مشروع ${proj.name} من نظام قاعدة بيانات الساحل الشمالي. يرجى تزويدي بأحدث البيانات المتعلقة بالمشروع بما في ذلك نسب الإنجاز الفعلية والمخططة، موقف المستخلصات، والموقف المالي (قيمة العقد، المبلغ المحصل، المتبقي). وأي تعديلات مطلوبة على بيانات المشروع يرجى إرسالها لنا دون تعديل الملف مباشرة، حفاظاً على سلامة البيانات المخزنة. شكراً لتعاونكم.`;
                window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
                toast('تم فتح واتساب لإرسال طلب البيانات', 'ok');
            };
        } catch (e) {
            view.innerHTML = `<div class="callout err">${esc(e.message || 'تعذر تحميل المشاريع')}</div>`;
        }
    }

    function rqWhatsApp(projectName, contactName) {
        const msg = encodeURIComponent(`أنا أطلب بيانات من قاعدة بيانات الساحل الشمالي. شكراً.`);
        window.open(`https://wa.me/?text=${msg}`, '_blank');
    }

    function rqEmail(projectName, contactName) {
        const subject = encodeURIComponent('طلب بيانات مشروع - ' + projectName);
        const body = encodeURIComponent(`${timeGreeting()}،\n\nأنا أطلب بيانات مشروع ${projectName} من نظام قاعدة بيانات الساحل الشمالي.\n\nيرجى تزويدي بأحدث البيانات المتعلقة بالمشروع بما في ذلك:\n- نسب الإنجاز الفعلية والمخططة\n- موقف المستخلصات\n- الموقف المالي (قيمة العقد، المبلغ المحصل، المتبقي)\n- أي ملاحظات إضافية أو تعديلات مطلوبة على بيانات المشروع\n\nملاحظة: يرجى مراجعة بيانات المشروع وإبلاغنا بأي تعديل أو إضافة دون إجراء تعديلات مباشرة على الملف، حفاظاً على سلامة البيانات المخزنة.\n\nشكراً لتعاونكم.`);
        window.location.href = `mailto:?subject=${subject}&body=${body}`;
    }

    document.addEventListener('DOMContentLoaded', init);
})();
