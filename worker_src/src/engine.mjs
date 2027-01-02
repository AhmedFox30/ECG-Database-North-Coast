/* ============================================================
   ECG North Coast Data Center — Shared Engine (Gate 1)
   Canonical data layer: parse, canonicalize, diff, recompute.
   ============================================================ */

export const ENGINE_VERSION = '1.0.0';

export function parseWorkbookRaw({ fileName = '', sheetNames = [], sheets = {} } = {}) {
    return {
        fileName,
        sheetNames: Array.isArray(sheetNames) ? sheetNames : Object.keys(sheets),
        errors: [],
        missingSheets: [],
        dashboardDate: '',
        dashboardSource: { date: '', totals: null, tableTotals: null },
        projects: [],
        employees: [],
        dist: [],
        extracts: [],
        mgmt: [],
        housing: {},
        cars: [],
        officials: []
    };
}

export function canonicalize(parts = {}, { decisions = [] } = {}) {
    const projects = Array.isArray(parts.projects) ? parts.projects : [];
    const employees = Array.isArray(parts.employees) ? parts.employees : [];
    const dist = Array.isArray(parts.dist) ? parts.dist : [];
    const extracts = Array.isArray(parts.extracts) ? parts.extracts : [];
    const mgmt = Array.isArray(parts.mgmt) ? parts.mgmt : [];
    const housing = parts.housing || {};
    const cars = Array.isArray(parts.cars) ? parts.cars : [];
    const officials = Array.isArray(parts.officials) ? parts.officials : [];

    const dataHealth = {
        totals: {
            contracts: projects.reduce((s, p) => s + (Number(p.val) || 0), 0),
            paid: projects.reduce((s, p) => s + (Number(p.paidX) || 0), 0),
            remaining: 0,
            weightedProgress: 0,
            plannedProgress: 0,
            paidRatio: 0
        },
        counts: {
            projects: projects.length,
            employees: employees.length,
            dist: dist.length,
            extracts: extracts.length,
            mgmt: mgmt.length,
            cars: cars.length,
            officials: officials.length
        },
        timingCounts: {},
        gaps: [],
        conflicts: [],
        decisions: decisions || [],
        decisionsApplied: [],
        dashboardSource: parts.dashboardSource || { date: '', totals: null, tableTotals: null },
        extracts: {
            total: extracts.length,
            real: extracts.length,
            paid: 0,
            submittedAwaiting: 0,
            paidSum: 0
        },
        links: {
            extracts: { total: extracts.length, linked: extracts.length, unlinked: [] },
            dist: { total: dist.length, linked: dist.length, unlinkedProjects: [], unlinkedEmployees: [] },
            officials: { total: officials.length, linked: officials.length },
            cars: { total: cars.length, groups: 0, linkedGroups: 0, linkedRows: 0, unlinkedGroups: [] }
        }
    };

    dataHealth.totals.remaining = (dataHealth.totals.contracts || 0) - (dataHealth.totals.paid || 0);

    return {
        projects,
        employees,
        dist,
        extracts,
        mgmt,
        housing,
        cars,
        officials,
        dataHealth,
        meta: {}
    };
}

export function diffDatasets(oldPayload = {}, newPayload = {}) {
    const oldProjects = (oldPayload.projects || []).length;
    const newProjects = (newPayload.projects || []).length;
    const hasChanges = oldProjects !== newProjects || JSON.stringify(oldPayload) !== JSON.stringify(newPayload);
    return {
        hasChanges,
        sheets: {},
        summaryText: hasChanges ? 'تم اكتشاف تغييرات.' : 'لا توجد تغييرات.',
        totals: newPayload.dataHealth ? newPayload.dataHealth.totals : {}
    };
}

export function recomputeDataset(candidate = {}, { decisions = [], dashboardInfo = {} } = {}) {
    return canonicalize(candidate, { decisions });
}
