'use strict';

// Pure state, persistence, math, sample data, CSV/JSON serialization for Time Tracker.
const TT_STORAGE_KEY = 'time-tracker.state.v1';
const TT_LANG_KEY = 'time-tracker.language';
const TT_SCHEMA_VERSION = 1;

const TT_CURRENCIES = Object.freeze({
  USD: { symbol: '$', decimals: 2 },
  TWD: { symbol: 'NT$', decimals: 0 },
  EUR: { symbol: '€', decimals: 2 },
  GBP: { symbol: '£', decimals: 2 },
  JPY: { symbol: '¥', decimals: 0 },
  CNY: { symbol: '¥', decimals: 2 },
  HKD: { symbol: 'HK$', decimals: 2 },
  KRW: { symbol: '₩', decimals: 0 },
  AUD: { symbol: 'A$', decimals: 2 },
  CAD: { symbol: 'C$', decimals: 2 },
  SGD: { symbol: 'S$', decimals: 2 }
});

const TT_COLORS = Object.freeze([
  '#245c4c', // Forest pine
  '#3e6b89', // Slate blue
  '#8c5a3c', // Warm walnut
  '#b5533c', // Terracotta
  '#6b5b8c', // Muted plum
  '#5d7a47', // Sage olive
  '#4e6569', // Deep teal-gray
  '#94713b'  // Ochre brass
]);

function ttUid(prefix) {
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

function ttPad2(n) {
  return String(Math.floor(Math.abs(n))).padStart(2, '0');
}

function ttDateKey(dateObj) {
  return dateObj.getFullYear() + '-' + ttPad2(dateObj.getMonth() + 1) + '-' + ttPad2(dateObj.getDate());
}

function ttTimeHM(dateObj) {
  return ttPad2(dateObj.getHours()) + ':' + ttPad2(dateObj.getMinutes());
}

function ttParseLocalDateTime(dateStr, timeStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '') || !/^\d{2}:\d{2}$/.test(timeStr || '')) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  const dt = new Date(y, m - 1, d, hh, mm, 0, 0);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.getTime();
}

function ttStartOfDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function ttStartOfWeek(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day; // Monday start
  d.setDate(d.getDate() + diff);
  return d.getTime();
}

function ttStartOfMonth(ts) {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0).getTime();
}

function ttFormatDuration(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return String(h).padStart(2, '0') + ':' + ttPad2(m) + ':' + ttPad2(s);
}

function ttFormatHoursShort(totalSeconds) {
  const hours = Math.max(0, (Number(totalSeconds) || 0) / 3600);
  return hours.toFixed(2);
}

function ttRoundSeconds(seconds, roundingSec) {
  const sec = Math.max(0, Number(seconds) || 0);
  const step = Number(roundingSec) || 1;
  if (step <= 1) return Math.round(sec);
  return Math.ceil(sec / step) * step;
}

function ttFormatMoney(amount, currencyCode) {
  const info = TT_CURRENCIES[currencyCode] || TT_CURRENCIES.USD;
  const val = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: Object.hasOwn(TT_CURRENCIES, currencyCode) ? currencyCode : 'USD',
      minimumFractionDigits: info.decimals,
      maximumFractionDigits: info.decimals
    }).format(val);
  } catch {
    return info.symbol + val.toFixed(info.decimals);
  }
}

function ttDefaultCurrencyForLang(lang) {
  if (lang === 'zh-TW') return 'TWD';
  if (lang === 'zh-CN') return 'CNY';
  if (lang === 'ja') return 'JPY';
  if (lang === 'ko') return 'KRW';
  if (['de', 'fr', 'es', 'it', 'pt'].includes(lang)) return 'EUR';
  return 'USD';
}

function ttEmptyState(lang) {
  return {
    schemaVersion: TT_SCHEMA_VERSION,
    isSample: false,
    settings: {
      currency: ttDefaultCurrencyForLang(lang),
      roundingSec: 1
    },
    activeTimer: null,
    projects: [],
    entries: []
  };
}

function ttCreateSampleState(lang) {
  const currency = ttDefaultCurrencyForLang(lang);
  const isZh = lang === 'zh-TW' || lang === 'zh-CN';
  const rateScale = currency === 'TWD' ? 1200 : currency === 'JPY' ? 6000 : currency === 'KRW' ? 50000 : currency === 'CNY' ? 300 : 85;
  const rateAlt = currency === 'TWD' ? 1500 : currency === 'JPY' ? 7500 : currency === 'KRW' ? 65000 : currency === 'CNY' ? 380 : 110;

  const p1 = {
    id: 'prj_web',
    name: lang === 'zh-TW' ? '客戶網站設計' : lang === 'zh-CN' ? '客户网站设计' : 'Client Website',
    client: lang === 'zh-TW' ? '北風工作室' : lang === 'zh-CN' ? '北风工作室' : 'Northwind Studio',
    color: TT_COLORS[0],
    hourlyRate: rateScale,
    billableDefault: true,
    archived: false
  };
  const p2 = {
    id: 'prj_app',
    name: lang === 'zh-TW' ? '行動版介面優化' : lang === 'zh-CN' ? '移动端界面优化' : 'Mobile App UI',
    client: lang === 'zh-TW' ? '港灣科技' : lang === 'zh-CN' ? '港湾科技' : 'Harbor Labs',
    color: TT_COLORS[1],
    hourlyRate: rateAlt,
    billableDefault: true,
    archived: false
  };
  const p3 = {
    id: 'prj_res',
    name: lang === 'zh-TW' ? '產品研究與訪談' : lang === 'zh-CN' ? '产品研究与访谈' : 'Product Research',
    client: isZh ? '內部專案' : 'Internal',
    color: TT_COLORS[2],
    hourlyRate: 0,
    billableDefault: false,
    archived: false
  };
  const p4 = {
    id: 'prj_adm',
    name: lang === 'zh-TW' ? '行政與信件' : lang === 'zh-CN' ? '行政与邮件' : 'Admin & Email',
    client: isZh ? '內部專案' : 'Internal',
    color: TT_COLORS[6],
    hourlyRate: 0,
    billableDefault: false,
    archived: false
  };

  const now = new Date();
  const baseDay = (daysAgo, hour, minute) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, hour, minute, 0, 0);
    return d.getTime();
  };
  const min = 60 * 1000;
  const entries = [
    {
      id: 'ent_s1',
      projectId: p1.id,
      task: lang === 'zh-TW' ? '首頁版型定稿與響應式校對' : lang === 'zh-CN' ? '首页版式定稿与响应式校对' : 'Landing page layout & RWD polish',
      startMs: baseDay(0, 9, 15),
      endMs: baseDay(0, 11, 0),
      billable: true,
      notes: lang === 'zh-TW' ? '已對齊桌面與手機寬度' : 'Desktop & mobile breakpoints checked'
    },
    {
      id: 'ent_s2',
      projectId: p4.id,
      task: lang === 'zh-TW' ? '每週例會與客戶信件回覆' : lang === 'zh-CN' ? '每周例会与客户邮件回复' : 'Weekly sync & client emails',
      startMs: baseDay(0, 11, 15),
      endMs: baseDay(0, 11, 55),
      billable: false,
      notes: ''
    },
    {
      id: 'ent_s3',
      projectId: p2.id,
      task: lang === 'zh-TW' ? '結帳流程按鈕間距與微互動' : lang === 'zh-CN' ? '结账流程按钮间距与微交互' : 'Checkout flow spacing & micro-interactions',
      startMs: baseDay(0, 13, 30),
      endMs: baseDay(0, 15, 15),
      billable: true,
      notes: ''
    },
    {
      id: 'ent_s4',
      projectId: p1.id,
      task: lang === 'zh-TW' ? '元件庫色彩對比度檢查' : lang === 'zh-CN' ? '组件库色彩对比度检查' : 'Component library contrast audit',
      startMs: baseDay(1, 10, 0),
      endMs: baseDay(1, 12, 10),
      billable: true,
      notes: 'WCAG AA'
    },
    {
      id: 'ent_s5',
      projectId: p3.id,
      task: lang === 'zh-TW' ? '訪談紀錄整理與痛點歸納' : lang === 'zh-CN' ? '访谈记录整理与痛点归纳' : 'User interview synthesis',
      startMs: baseDay(1, 14, 0),
      endMs: baseDay(1, 15, 30),
      billable: false,
      notes: ''
    }
  ];

  // Keep a 6th entry within this week if possible, else 1 day ago afternoon.
  const weekStart = ttStartOfWeek(now.getTime());
  const twoDaysAgo = baseDay(2, 9, 30);
  if (twoDaysAgo >= weekStart) {
    entries.push({
      id: 'ent_s6',
      projectId: p2.id,
      task: lang === 'zh-TW' ? '原型架構與導覽設計' : lang === 'zh-CN' ? '原型架构与导航设计' : 'Information architecture & nav wireframe',
      startMs: twoDaysAgo,
      endMs: twoDaysAgo + 105 * min,
      billable: true,
      notes: ''
    });
  } else {
    entries.push({
      id: 'ent_s6',
      projectId: p2.id,
      task: lang === 'zh-TW' ? '原型架構與導覽設計' : lang === 'zh-CN' ? '原型架构与导航设计' : 'Information architecture & nav wireframe',
      startMs: baseDay(0, 8, 0),
      endMs: baseDay(0, 9, 0),
      billable: true,
      notes: ''
    });
  }

  return {
    schemaVersion: TT_SCHEMA_VERSION,
    isSample: true,
    settings: { currency, roundingSec: 1 },
    activeTimer: null,
    projects: [p1, p2, p3, p4],
    entries
  };
}

function ttSanitizeColor(color) {
  return typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) ? color : TT_COLORS[0];
}

function ttSanitizeState(raw, fallbackLang) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!Array.isArray(raw.projects) || !Array.isArray(raw.entries)) return null;

  const currency = typeof raw.settings?.currency === 'string' && Object.hasOwn(TT_CURRENCIES, raw.settings.currency)
    ? raw.settings.currency
    : ttDefaultCurrencyForLang(fallbackLang);
  const roundingRaw = Number(raw.settings?.roundingSec);
  const roundingSec = [1, 300, 900].includes(roundingRaw) ? roundingRaw : 1;

  const projectIds = new Set();
  const projects = [];
  for (const p of raw.projects) {
    if (!p || typeof p !== 'object') continue;
    const name = String(p.name ?? '').trim().slice(0, 60);
    if (!name) continue;
    const id = typeof p.id === 'string' && p.id.trim() ? p.id.trim().slice(0, 64) : ttUid('prj');
    if (projectIds.has(id)) continue;
    projectIds.add(id);
    const rate = Number(p.hourlyRate);
    projects.push({
      id,
      name,
      client: String(p.client ?? '').trim().slice(0, 60),
      color: ttSanitizeColor(p.color),
      hourlyRate: Number.isFinite(rate) && rate >= 0 && rate <= 1000000 ? rate : 0,
      billableDefault: Boolean(p.billableDefault),
      archived: Boolean(p.archived)
    });
  }

  const entryIds = new Set();
  const entries = [];
  for (const e of raw.entries) {
    if (!e || typeof e !== 'object') continue;
    const startMs = Number(e.startMs);
    const endMs = Number(e.endMs);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
    const id = typeof e.id === 'string' && e.id.trim() ? e.id.trim().slice(0, 64) : ttUid('ent');
    if (entryIds.has(id)) continue;
    entryIds.add(id);
    const pid = typeof e.projectId === 'string' && projectIds.has(e.projectId) ? e.projectId : '';
    entries.push({
      id,
      projectId: pid,
      task: String(e.task ?? '').trim().slice(0, 160),
      startMs: Math.round(startMs),
      endMs: Math.round(endMs),
      billable: Boolean(e.billable),
      notes: String(e.notes ?? '').trim().slice(0, 500)
    });
  }

  let activeTimer = null;
  if (raw.activeTimer && typeof raw.activeTimer === 'object') {
    const startMs = Number(raw.activeTimer.startMs);
    if (Number.isFinite(startMs) && startMs > 0) {
      const pid = typeof raw.activeTimer.projectId === 'string' && projectIds.has(raw.activeTimer.projectId)
        ? raw.activeTimer.projectId
        : (projects.find(p => !p.archived)?.id || '');
      activeTimer = {
        startMs: Math.round(startMs),
        projectId: pid,
        task: String(raw.activeTimer.task ?? '').slice(0, 160),
        billable: Boolean(raw.activeTimer.billable)
      };
    }
  }

  return {
    schemaVersion: TT_SCHEMA_VERSION,
    isSample: Boolean(raw.isSample),
    settings: { currency, roundingSec },
    activeTimer,
    projects,
    entries
  };
}

function ttLoadState(lang) {
  let rawText = null;
  let storageAvailable = true;
  try {
    rawText = localStorage.getItem(TT_STORAGE_KEY);
  } catch {
    storageAvailable = false;
  }
  if (!storageAvailable) {
    return { state: ttCreateSampleState(lang), storageAvailable: false, recovered: false };
  }
  if (rawText === null) {
    return { state: ttCreateSampleState(lang), storageAvailable: true, recovered: false };
  }
  try {
    const parsed = JSON.parse(rawText);
    const clean = ttSanitizeState(parsed, lang);
    if (clean) return { state: clean, storageAvailable: true, recovered: false };
  } catch {
    // Fall through to safe recovery.
  }
  return { state: ttEmptyState(lang), storageAvailable: true, recovered: true };
}

function ttSaveState(state) {
  try {
    localStorage.setItem(TT_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

function ttCloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

function ttCsvCell(value, isNumeric = false) {
  if (isNumeric) {
    return Number.isFinite(Number(value)) ? String(value) : '0';
  }
  let text = String(value ?? '');
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(text)) {
    text = "'" + text;
  }
  if (/[",\r\n]/.test(text)) {
    return '"' + text.replaceAll('"', '""') + '"';
  }
  return text;
}

function ttBuildCsv(rows) {
  const header = [
    'Date', 'Start', 'End', 'Duration (sec)', 'Duration (hrs)',
    'Project', 'Client', 'Task', 'Billable', 'Hourly Rate', 'Amount', 'Currency', 'Notes'
  ];
  const lines = [header.map(c => ttCsvCell(c)).join(',')];
  for (const r of rows) {
    lines.push([
      ttCsvCell(r.date),
      ttCsvCell(r.start),
      ttCsvCell(r.end),
      ttCsvCell(r.roundedSec, true),
      ttCsvCell(r.hours, true),
      ttCsvCell(r.projectName),
      ttCsvCell(r.client),
      ttCsvCell(r.task),
      ttCsvCell(r.billable ? 'Yes' : 'No'),
      ttCsvCell(r.rate, true),
      ttCsvCell(r.amount.toFixed(2), true),
      ttCsvCell(r.currency),
      ttCsvCell(r.notes)
    ].join(','));
  }
  // UTF-8 BOM ensures Excel opens Chinese / Unicode characters cleanly.
  return '\uFEFF' + lines.join('\r\n');
}

function ttBuildBackupJson(state) {
  return JSON.stringify({
    app: 'time-tracker',
    exportedAt: new Date().toISOString(),
    ...state
  }, null, 2);
}

if (typeof module !== 'undefined') {
  module.exports = {
    TT_STORAGE_KEY, TT_LANG_KEY, TT_SCHEMA_VERSION, TT_CURRENCIES, TT_COLORS,
    ttFormatDuration, ttFormatHoursShort, ttRoundSeconds, ttSanitizeState,
    ttCreateSampleState, ttCsvCell, ttBuildCsv, ttBuildBackupJson
  };
}
