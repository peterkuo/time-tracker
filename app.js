'use strict';

const el = id => document.getElementById(id);

const SVG_PLAY = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4l15 8-15 8z"/></svg>';
const SVG_STOP = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>';
const SVG_RESUME = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5l13 7-13 7z"/></svg>';
const SVG_EDIT = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
const SVG_TRASH = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>';

const helpDialog = el('helpDialog');
const entryDialog = el('entryDialog');
const projectDialog = el('projectDialog');
const language = el('language');
const toast = el('toast');
const toastMsg = el('toastMsg');
const toastUndo = el('toastUndo');

let choice = matchLanguage(new URLSearchParams(location.search).get('lang'));
try { choice ||= matchLanguage(localStorage.getItem(TT_LANG_KEY)); } catch {}
const initialLang = choice || detectLanguage(navigator.languages, navigator.language);

const loadResult = ttLoadState(initialLang);
let state = loadResult.state;
let storageOk = loadResult.storageAvailable;
let activeTab = 'log';
let timerIntervalId = 0;
let toastTimer = 0;
let undoCallback = null;
let lastReportRows = [];

function currentLang() {
  return choice || detectLanguage(navigator.languages, navigator.language);
}

function tr(key) {
  const dict = messages[currentLang()] || messages.en;
  return dict[key] ?? messages.en[key] ?? key;
}

function isTimerRunning() {
  return Boolean(state.activeTimer && Number.isFinite(state.activeTimer.startMs));
}

function makeEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function renderRichText(node, text) {
  node.replaceChildren();
  const parts = String(text || '').split(/(\*\*[^*]+\*\*)/g);
  for (const part of parts) {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      node.append(makeEl('strong', '', part.slice(2, -2)));
    } else if (part) {
      node.append(document.createTextNode(part));
    }
  }
}

function showToast(message, options = {}) {
  if (!toast || !toastMsg) return;
  clearTimeout(toastTimer);
  undoCallback = typeof options.onUndo === 'function' ? options.onUndo : null;
  toastMsg.textContent = String(message ?? '');
  toastUndo.hidden = !undoCallback;
  toastUndo.textContent = tr('undo');
  if (typeof toast.showPopover === 'function') {
    try { if (toast.matches(':popover-open')) toast.hidePopover(); } catch {}
    try { toast.showPopover(); } catch {}
  }
  toast.classList.add('show');
  const duration = undoCallback ? 5000 : (options.durationMs || 2000);
  toastTimer = setTimeout(() => hideToast(), duration);
}

function hideToast() {
  clearTimeout(toastTimer);
  undoCallback = null;
  toast.classList.remove('show');
  if (typeof toast.hidePopover === 'function') {
    try { if (toast.matches(':popover-open')) toast.hidePopover(); } catch {}
  }
}

toastUndo.onclick = () => {
  const fn = undoCallback;
  hideToast();
  if (fn) fn();
};

let committed = ttCloneState(state);
let snapshot = null;
try { snapshot = localStorage.getItem(TT_STORAGE_KEY); } catch {}
let writing = 0;
let tail = Promise.resolve();

// Keep a short-lived revision marker while other tabs receive the storage
// event. An out-of-date tab must never overwrite a more recent revision.
function serialized(key, action) {
  if (!navigator.locks?.request) return Promise.resolve().then(action);
  const marker = key + ':saved:';
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  return navigator.locks.request(key, async () => {
    const { held } = await navigator.locks.query();
    const latest = Math.max(0, ...held.filter(l => l.name.startsWith(marker))
      .map(l => Number(l.name.slice(marker.length))));
    if (latest) {
      for (let i = 0; i < 10; i++) {
        let current;
        try { current = JSON.parse(localStorage.getItem(key)); }
        catch { return null; }
        if (current?.revision >= latest) break;
        if (i === 9) return null;
        await delay(10);
      }
    }
    const result = action();
    if (result) {
      await new Promise(resolve => {
        navigator.locks.request(marker + result.revision, {mode:'shared'}, () => {
          resolve();
          return delay(1000);
        }).catch(resolve);
      });
    }
    return result;
  });
}


// A timer owns only its active interval. An independent addition owns only
// its new ID. All other operations require the original storage snapshot.
function persist(mode = 'exact') {
  const draft = ttCloneState(state);
  const expected = snapshot;
  writing++;
  const task = async () => {
    try {
      if (!storageOk) throw Error('Storage unavailable');
      const saved = await serialized(TT_STORAGE_KEY, () => {
        const raw = localStorage.getItem(TT_STORAGE_KEY);
        let parsed;
        try { parsed = JSON.parse(raw); } catch { return null; }
        let next = draft;
        if (raw !== snapshot || raw !== expected) {
          if (!raw || mode === 'exact') return null;
          const latest = ttSanitizeState(parsed, currentLang());
          if (!latest || latest.entries.length !== parsed.entries.length ||
              latest.projects.length !== parsed.projects.length) return null;
          if (mode === 'timer' || mode === 'stop') {
            if (JSON.stringify(latest.activeTimer) !== JSON.stringify(committed.activeTimer)) return null;
            const projectId = draft.activeTimer?.projectId;
            if (projectId && !latest.projects.some(p => p.id === projectId)) return null;
            latest.activeTimer = draft.activeTimer;
          }
          if (mode === 'append' || mode === 'stop') {
            const added = draft.entries[0];
            if (!added || latest.entries.some(e => e.id === added.id) ||
                (added.projectId && !latest.projects.some(p => p.id === added.projectId))) return null;
            latest.entries.unshift(added);
          }
          next = latest;
        }
        const revision = (Number.isSafeInteger(parsed?.revision) ? parsed.revision : 0) + 1;
        const data = {...next, revision};
        if (!ttSaveState(data)) throw Error('Storage unavailable');
        return {revision, next, text:JSON.stringify(data)};
      });
      if (!saved) {
        showToast(tr('writeConflict'), {durationMs:6000});
        if (writing === 1) {
          state = ttCloneState(committed);
          renderAll();
        }
        return false;
      }
      snapshot = saved.text;
      committed = saved.next;
      if (writing === 1) {
        state = ttCloneState(committed);
        if (saved.next !== draft) renderAll();
      }
      return true;
    } catch {
      // No success acknowledgement. Keep one in-memory copy for backup.
      committed = draft;
      showToast(tr('toastStorageFallback'), {durationMs:5000});
      return false;
    } finally { writing--; }
  };
  tail = tail.then(task, task);
  return tail;
}

async function snapshotAndMutate(fn, message, undoLabel) {
  const prev = ttCloneState(state);
  fn();
  const ok = await persist();
  renderAll();
  if (!ok) return;
  const after = snapshot;
  showToast(message, undoLabel !== false ? {
    onUndo: async () => {
      if (snapshot !== after || writing) return showToast(tr('writeConflict'));
      state = prev;
      if (!await persist()) return;
      renderAll();
      showToast(tr('toastUndone'));
    }
  } : undefined);
}


function getProject(id) {
  return state.projects.find(p => p.id === id) || null;
}

function getEntryMetrics(entry) {
  const rawSec = Math.max(0, Math.round((entry.endMs - entry.startMs) / 1000));
  const roundedSec = entry.billable
    ? ttRoundSeconds(rawSec, state.settings.roundingSec)
    : rawSec;
  const project = getProject(entry.projectId);
  const rate = project ? Number(project.hourlyRate) || 0 : 0;
  const amount = entry.billable ? (roundedSec / 3600) * rate : 0;
  return { rawSec, roundedSec, project, rate, amount };
}

function updateDocumentTitle() {
  const base = tr('appName');
  if (isTimerRunning()) {
    const elapsedSec = Math.max(0, Math.floor((Date.now() - state.activeTimer.startMs) / 1000));
    document.title = ttFormatDuration(elapsedSec) + ' · ' + base;
  } else {
    document.title = base;
  }
}

function translate() {
  const code = currentLang();
  const t = messages[code] || messages.en;
  document.documentElement.lang = code;
  document.documentElement.dir = code === 'ar' ? 'rtl' : 'ltr';
  language.options[0].textContent = t.auto;
  language.value = choice || 'auto';

  el('version').textContent = RELEASE + ' · Beta';
  el('help').setAttribute('aria-label', t.help);
  el('close').setAttribute('aria-label', t.close);
  el('entryClose').setAttribute('aria-label', t.close);
  el('projectClose').setAttribute('aria-label', t.close);
  el('discardTimer').setAttribute('aria-label', t.discardTimer);
  el('taskInput').placeholder = t.taskPlaceholder;
  el('entryTask').placeholder = t.taskPlaceholder;
  el('searchInput').placeholder = t.searchPlaceholder;
  el('printTitle').textContent = t.timesheetTitle;

  for (const node of document.querySelectorAll('[data-text]')) {
    const key = node.dataset.text;
    if (key === 'tipTimer' || key === 'tipCsv') {
      renderRichText(node, t[key]);
    } else if (t[key] !== undefined) {
      node.textContent = t[key];
    }
  }

  const fb = el('feedback');
  if (fb) {
    const params = new URLSearchParams({ app: 'time-tracker', v: RELEASE, lang: code });
    fb.setAttribute('href', 'https://peterkuo.github.io/webApps/feedback/?' + params.toString());
  }

  el('currencySelect').value = state.settings.currency;
  el('roundingSelect').value = String(state.settings.roundingSec);
  updateDocumentTitle();
  renderAll();
}

function syncProjectSelects() {
  const activeProjects = state.projects.filter(p => !p.archived);
  const allProjects = state.projects;

  const populate = (selectEl, list, opts = {}) => {
    const prevVal = opts.value !== undefined
      ? opts.value
      : (selectEl.options.length ? selectEl.value : (opts.includeAll ? '__all__' : ''));
    selectEl.replaceChildren();
    if (opts.includeAll) selectEl.add(new Option(tr('allProjects'), '__all__'));
    if (opts.includeNone) selectEl.add(new Option(tr('noProject'), opts.noneValue ?? ''));
    for (const p of list) {
      const label = p.archived ? p.name + ' (' + tr('archivedBadge') + ')' : p.name;
      selectEl.add(new Option(label, p.id));
    }
    if ([...selectEl.options].some(o => o.value === prevVal)) {
      selectEl.value = prevVal;
    } else if (selectEl.options.length > 0) {
      selectEl.selectedIndex = 0;
    }
  };

  populate(el('projectSelect'), activeProjects, {
    includeNone: true,
    value: isTimerRunning() ? (state.activeTimer.projectId || '') : (el('projectSelect').options.length ? el('projectSelect').value : (activeProjects[0]?.id || ''))
  });
  populate(el('filterProject'), allProjects, { includeAll: true, includeNone: true, noneValue: '__none__' });
  populate(el('reportProject'), allProjects, { includeAll: true, includeNone: true, noneValue: '__none__' });
  populate(el('entryProject'), allProjects, { includeNone: true });
}

function renderTimerBar() {
  const running = isTimerRunning();
  el('runningDot').classList.toggle('active', running);
  el('discardTimer').hidden = !running;
  const toggleBtn = el('timerToggle');
  toggleBtn.classList.toggle('running', running);
  toggleBtn.querySelector('svg')?.remove();
  toggleBtn.insertAdjacentHTML('afterbegin', running ? SVG_STOP : SVG_PLAY);
  el('timerToggleLabel').textContent = running ? tr('stop') : tr('start');

  if (running) {
    if (document.activeElement !== el('taskInput')) {
      el('taskInput').value = state.activeTimer.task || '';
    }
    el('projectSelect').value = state.activeTimer.projectId || '';
    el('billableToggle').setAttribute('aria-pressed', String(Boolean(state.activeTimer.billable)));
  }
  updateElapsedDisplay();
}

function updateElapsedDisplay() {
  let elapsedSec = 0;
  if (isTimerRunning()) {
    elapsedSec = Math.max(0, Math.floor((Date.now() - state.activeTimer.startMs) / 1000));
  }
  el('timerDisplay').textContent = ttFormatDuration(elapsedSec);
  updateDocumentTitle();
}

function syncTimerLoop() {
  if (timerIntervalId) {
    clearInterval(timerIntervalId);
    timerIntervalId = 0;
  }
  if (isTimerRunning()) {
    timerIntervalId = setInterval(() => {
      updateElapsedDisplay();
      renderKpis();
    }, 1000);
  }
}

function renderKpis() {
  const now = Date.now();
  const todayStart = ttStartOfDay(now);
  const weekStart = ttStartOfWeek(now);
  let todaySec = 0;
  let weekSec = 0;
  let weekBillableAmt = 0;

  for (const e of state.entries) {
    const m = getEntryMetrics(e);
    if (e.startMs >= todayStart) todaySec += m.rawSec;
    if (e.startMs >= weekStart) {
      weekSec += m.rawSec;
      weekBillableAmt += m.amount;
    }
  }

  if (isTimerRunning()) {
    const liveSec = Math.max(0, Math.floor((now - state.activeTimer.startMs) / 1000));
    if (state.activeTimer.startMs >= todayStart) todaySec += liveSec;
    if (state.activeTimer.startMs >= weekStart) {
      weekSec += liveSec;
      if (state.activeTimer.billable) {
        const proj = getProject(state.activeTimer.projectId);
        const rate = proj ? Number(proj.hourlyRate) || 0 : 0;
        weekBillableAmt += (liveSec / 3600) * rate;
      }
    }
  }

  el('kpiToday').textContent = ttFormatDuration(todaySec);
  el('kpiWeek').textContent = ttFormatDuration(weekSec);
  el('kpiBillable').textContent = ttFormatMoney(weekBillableAmt, state.settings.currency);
}

function renderSampleBanner() {
  el('sampleBanner').hidden = !state.isSample;
}

function formatDayLabel(dateKey) {
  const today = ttDateKey(new Date());
  const yestDate = new Date();
  yestDate.setDate(yestDate.getDate() - 1);
  const yesterday = ttDateKey(yestDate);
  if (dateKey === today) return tr('todayLabel') + ' · ' + dateKey;
  if (dateKey === yesterday) return tr('yesterdayLabel') + ' · ' + dateKey;
  return dateKey;
}

function renderLog() {
  const list = el('logList');
  list.replaceChildren();
  const query = el('searchInput').value.trim().toLowerCase();
  const projFilter = el('filterProject').value;

  const filtered = state.entries
    .filter(e => {
      if (projFilter === '__none__' && e.projectId !== '') return false;
      if (projFilter && projFilter !== '__all__' && projFilter !== '__none__' && e.projectId !== projFilter) return false;
      if (query) {
        const proj = getProject(e.projectId);
        const hay = [e.task, e.notes, proj?.name, proj?.client].join(' ').toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    })
    .sort((a, b) => b.startMs - a.startMs);

  el('logEmpty').hidden = filtered.length > 0;
  if (!filtered.length) return;

  const groups = new Map();
  for (const e of filtered) {
    const dk = ttDateKey(new Date(e.startMs));
    if (!groups.has(dk)) groups.set(dk, []);
    groups.get(dk).push(e);
  }

  for (const [dateKey, items] of groups.entries()) {
    const groupEl = makeEl('div', 'day-group');
    let daySec = 0;
    let dayAmt = 0;
    for (const item of items) {
      const m = getEntryMetrics(item);
      daySec += m.rawSec;
      dayAmt += m.amount;
    }

    const head = makeEl('div', 'day-header');
    head.append(makeEl('span', '', formatDayLabel(dateKey)));
    const sub = makeEl('div', 'day-subtotal');
    sub.dir = 'ltr';
    if (dayAmt > 0) sub.append(makeEl('span', '', ttFormatMoney(dayAmt, state.settings.currency)));
    sub.append(makeEl('strong', '', ttFormatDuration(daySec)));
    head.append(sub);
    groupEl.append(head);

    for (const entry of items) {
      const { rawSec, project, amount } = getEntryMetrics(entry);
      const row = makeEl('div', 'entry-row');

      const main = makeEl('div', 'entry-main');
      const titleLine = makeEl('div', 'entry-title-line');
      titleLine.append(makeEl('span', 'entry-title', entry.task || tr('untitledTask')));
      if (entry.billable) {
        titleLine.append(makeEl('span', 'bill-pill', amount > 0 ? ttFormatMoney(amount, state.settings.currency) : tr('billable')));
      }
      main.append(titleLine);

      const meta = makeEl('div', 'entry-meta');
      const badge = makeEl('span', 'project-badge');
      const dot = makeEl('span', 'color-dot');
      dot.style.background = project ? project.color : '#8b8e88';
      badge.append(dot, document.createTextNode(project ? project.name : tr('noProject')));
      meta.append(badge);
      if (project?.client) meta.append(makeEl('span', '', project.client));
      if (entry.notes) meta.append(makeEl('span', '', entry.notes));
      main.append(meta);

      const timeCol = makeEl('div', 'entry-time-col');
      timeCol.dir = 'ltr';
      timeCol.append(
        makeEl('span', 'entry-dur', ttFormatDuration(rawSec)),
        makeEl('span', 'entry-range', ttTimeHM(new Date(entry.startMs)) + '–' + ttTimeHM(new Date(entry.endMs)))
      );

      const actions = makeEl('div', 'entry-actions');
      const resumeBtn = makeEl('button', 'icon-btn small subtle');
      resumeBtn.type = 'button';
      resumeBtn.setAttribute('aria-label', tr('resume'));
      resumeBtn.title = tr('resume');
      resumeBtn.innerHTML = SVG_RESUME;
      resumeBtn.onclick = () => resumeFromEntry(entry);

      const editBtn = makeEl('button', 'icon-btn small subtle');
      editBtn.type = 'button';
      editBtn.setAttribute('aria-label', tr('edit'));
      editBtn.title = tr('edit');
      editBtn.innerHTML = SVG_EDIT;
      editBtn.onclick = () => openEntryDialog(entry);

      const delBtn = makeEl('button', 'icon-btn small subtle danger');
      delBtn.type = 'button';
      delBtn.setAttribute('aria-label', tr('delete'));
      delBtn.title = tr('delete');
      delBtn.innerHTML = SVG_TRASH;
      delBtn.onclick = () => {
        snapshotAndMutate(() => {
          state.entries = state.entries.filter(x => x.id !== entry.id);
        }, tr('toastDeleted'));
      };

      actions.append(resumeBtn, editBtn, delBtn);
      row.append(main, timeCol, actions);
      groupEl.append(row);
    }
    list.append(groupEl);
  }
}

function renderProjects() {
  const grid = el('projectsList');
  grid.replaceChildren();
  const showArchived = el('showArchivedToggle').checked;
  const visible = state.projects.filter(p => showArchived || !p.archived);
  el('projectsEmpty').hidden = visible.length > 0;

  for (const p of visible) {
    const entries = state.entries.filter(e => e.projectId === p.id);
    let totalSec = 0;
    let totalAmt = 0;
    for (const e of entries) {
      const m = getEntryMetrics(e);
      totalSec += m.rawSec;
      totalAmt += m.amount;
    }

    const card = makeEl('div', p.archived ? 'project-card archived' : 'project-card');
    const head = makeEl('div', 'project-card-head');
    const nameWrap = makeEl('div', 'project-name-wrap');
    const dot = makeEl('span', 'color-dot');
    dot.style.background = p.color;
    nameWrap.append(dot, makeEl('strong', '', p.name));
    head.append(nameWrap);
    if (p.archived) head.append(makeEl('span', 'bill-pill', tr('archivedBadge')));
    card.append(head);

    const clientText = [
      p.client || tr('noProject'),
      p.hourlyRate > 0 ? ttFormatMoney(p.hourlyRate, state.settings.currency) + tr('perHour') : tr('nonBillable')
    ].join(' · ');
    card.append(makeEl('div', 'project-client', clientText));

    const stats = makeEl('div', 'project-stats');
    stats.append(
      makeEl('span', '', entries.length + ' ' + tr('entriesUnit') + ' · ' + ttFormatDuration(totalSec)),
      makeEl('strong', '', totalAmt > 0 ? ttFormatMoney(totalAmt, state.settings.currency) : '—')
    );
    card.append(stats);

    const actions = makeEl('div', 'project-card-actions');
    const editBtn = makeEl('button', 'secondary-btn', tr('edit'));
    editBtn.type = 'button';
    editBtn.onclick = () => openProjectDialog(p);

    const archBtn = makeEl('button', 'secondary-btn', p.archived ? tr('restore') : tr('archive'));
    archBtn.type = 'button';
    archBtn.onclick = () => {
      snapshotAndMutate(() => {
        p.archived = !p.archived;
      }, p.archived ? tr('toastProjectRestored') : tr('toastArchived'));
    };

    actions.append(editBtn, archBtn);
    card.append(actions);
    grid.append(card);
  }
}

function getReportDateBounds() {
  const range = el('reportRange').value;
  const now = Date.now();
  if (range === 'today') return { from: ttStartOfDay(now), to: Infinity, label: tr('rangeToday') };
  if (range === 'week') return { from: ttStartOfWeek(now), to: Infinity, label: tr('rangeWeek') };
  if (range === 'month') return { from: ttStartOfMonth(now), to: Infinity, label: tr('rangeMonth') };
  if (range === 'custom') {
    const f = el('reportFrom').value ? ttParseLocalDateTime(el('reportFrom').value, '00:00') : -Infinity;
    const t = el('reportTo').value ? ttParseLocalDateTime(el('reportTo').value, '23:59') + 59999 : Infinity;
    return {
      from: f ?? -Infinity,
      to: t ?? Infinity,
      label: (el('reportFrom').value || '…') + ' – ' + (el('reportTo').value || '…')
    };
  }
  return { from: -Infinity, to: Infinity, label: tr('rangeAll') };
}

function renderReport() {
  const range = el('reportRange').value;
  el('reportCustomDates').hidden = range !== 'custom';
  const bounds = getReportDateBounds();
  const projFilter = el('reportProject').value;
  const billableOnly = el('reportBillableOnly').checked;

  const matched = state.entries
    .filter(e => {
      if (e.startMs < bounds.from || e.startMs > bounds.to) return false;
      if (billableOnly && !e.billable) return false;
      if (projFilter === '__none__' && e.projectId !== '') return false;
      if (projFilter && projFilter !== '__all__' && projFilter !== '__none__' && e.projectId !== projFilter) return false;
      return true;
    })
    .sort((a, b) => a.startMs - b.startMs);

  let totalSec = 0;
  let billableSec = 0;
  let billableAmt = 0;
  const byProject = new Map();
  lastReportRows = [];

  for (const e of matched) {
    const m = getEntryMetrics(e);
    totalSec += m.rawSec;
    if (e.billable) {
      billableSec += m.roundedSec;
      billableAmt += m.amount;
    }
    const key = e.projectId || '__none__';
    if (!byProject.has(key)) {
      byProject.set(key, {
        name: m.project ? m.project.name : tr('noProject'),
        color: m.project ? m.project.color : '#8b8e88',
        sec: 0,
        amt: 0
      });
    }
    const agg = byProject.get(key);
    agg.sec += m.rawSec;
    agg.amt += m.amount;

    lastReportRows.push({
      date: ttDateKey(new Date(e.startMs)),
      start: ttTimeHM(new Date(e.startMs)),
      end: ttTimeHM(new Date(e.endMs)),
      roundedSec: m.roundedSec,
      hours: ttFormatHoursShort(m.roundedSec),
      projectName: m.project ? m.project.name : tr('noProject'),
      client: m.project?.client || '',
      task: e.task || tr('untitledTask'),
      billable: e.billable,
      rate: m.rate,
      amount: m.amount,
      currency: state.settings.currency,
      notes: e.notes || ''
    });
  }

  el('reportTotalTime').textContent = ttFormatDuration(totalSec);
  el('reportBillableTime').textContent = ttFormatDuration(billableSec);
  el('reportBillableAmt').textContent = ttFormatMoney(billableAmt, state.settings.currency);
  el('reportEntryCount').textContent = String(matched.length);
  el('printMeta').textContent = bounds.label + ' · ' + tr('totalTime') + ': ' + ttFormatDuration(totalSec) +
    ' · ' + tr('billableAmount') + ': ' + ttFormatMoney(billableAmt, state.settings.currency);

  const barsEl = el('reportBars');
  barsEl.replaceChildren();
  const sortedGroups = [...byProject.values()].sort((a, b) => b.sec - a.sec);
  if (!sortedGroups.length) {
    barsEl.append(makeEl('p', 'muted-note', tr('emptyLog')));
  } else {
    for (const g of sortedGroups) {
      const pct = totalSec > 0 ? Math.round((g.sec / totalSec) * 100) : 0;
      const row = makeEl('div', 'bar-row');
      const meta = makeEl('div', 'bar-meta');
      const left = makeEl('span', 'project-badge');
      const dot = makeEl('span', 'color-dot');
      dot.style.background = g.color;
      left.append(dot, document.createTextNode(g.name));
      const right = makeEl('span', '', ttFormatDuration(g.sec) + ' (' + pct + '%)' +
        (g.amt > 0 ? ' · ' + ttFormatMoney(g.amt, state.settings.currency) : ''));
      right.dir = 'ltr';
      meta.append(left, right);
      const track = makeEl('div', 'bar-track');
      const fill = makeEl('div', 'bar-fill');
      fill.style.width = Math.max(pct, 1) + '%';
      fill.style.background = g.color;
      track.append(fill);
      row.append(meta, track);
      barsEl.append(row);
    }
  }

  const tbody = el('reportTableBody');
  tbody.replaceChildren();
  for (const r of lastReportRows) {
    const trEl = document.createElement('tr');
    trEl.append(
      makeEl('td', '', r.date + ' ' + r.start + '–' + r.end),
      makeEl('td', '', r.projectName),
      makeEl('td', '', r.task),
      makeEl('td', 'num', r.hours),
      makeEl('td', 'num', r.billable ? ttFormatMoney(r.amount, r.currency) : '—')
    );
    tbody.append(trEl);
  }
}

function renderAll() {
  syncProjectSelects();
  renderSampleBanner();
  renderTimerBar();
  syncTimerLoop();
  renderKpis();
  renderLog();
  renderProjects();
  renderReport();
}

function setTab(tabName) {
  activeTab = tabName;
  const mapping = [
    ['log', 'tabLog', 'panelLog'],
    ['projects', 'tabProjects', 'panelProjects'],
    ['report', 'tabReport', 'panelReport']
  ];
  for (const [name, tabId, panelId] of mapping) {
    const active = name === tabName;
    el(tabId).classList.toggle('active', active);
    el(tabId).setAttribute('aria-selected', String(active));
    el(panelId).hidden = !active;
  }
  if (tabName === 'report') renderReport();
}

function startTimer(seed = {}) {
  const projectId = seed.projectId !== undefined ? seed.projectId : el('projectSelect').value;
  const project = getProject(projectId);
  const billable = seed.billable !== undefined
    ? Boolean(seed.billable)
    : (el('billableToggle').getAttribute('aria-pressed') === 'true' || Boolean(project?.billableDefault));
  state.activeTimer = {
    startMs: Date.now(),
    projectId: project ? project.id : '',
    task: seed.task !== undefined ? String(seed.task).trim() : el('taskInput').value.trim(),
    billable
  };
  el('taskInput').value = state.activeTimer.task;
  persist('timer');
  renderAll();
}

async function stopTimer() {
  if (!isTimerRunning()) return;
  const t = state.activeTimer;
  const endMs = Math.max(t.startMs + 1000, Date.now());
  const newEntry = {
    id: ttUid('ent'),
    projectId: t.projectId || '',
    task: (el('taskInput').value.trim() || t.task || ''),
    startMs: t.startMs,
    endMs,
    billable: Boolean(t.billable),
    notes: ''
  };
  state.activeTimer = null;
  state.entries.unshift(newEntry);
  el('taskInput').value = '';
  const ok = await persist('stop');
  renderAll();
  if (!ok) return false;
  showToast(tr('toastSaved'), {
    onUndo: async () => {
      state.entries = state.entries.filter(x => x.id !== newEntry.id);
      if (!await persist()) return;
      renderAll();
      showToast(tr('toastUndone'));
    }
  });
  return true;
}

async function resumeFromEntry(entry) {
  if (isTimerRunning() && !await stopTimer()) return;
  startTimer({
    task: entry.task,
    projectId: entry.projectId,
    billable: entry.billable
  });
}

// Entry editor modal
function updateEntryDurationPreview() {
  const s = ttParseLocalDateTime(el('entryDate').value, el('entryStart').value);
  const e = ttParseLocalDateTime(el('entryDate').value, el('entryEnd').value);
  if (s === null || e === null || e <= s) {
    el('entryDurationPreview').textContent = '—';
    return;
  }
  el('entryDurationPreview').textContent = ttFormatDuration((e - s) / 1000);
}

function openEntryDialog(entry = null) {
  syncProjectSelects();
  const isEdit = Boolean(entry);
  el('entryDialogTitle').textContent = isEdit ? tr('editEntry') : tr('manualEntry');
  el('entryId').value = isEdit ? entry.id : '';
  el('entryDeleteBtn').hidden = !isEdit;

  if (isEdit) {
    const startDate = new Date(entry.startMs);
    const endDate = new Date(entry.endMs);
    el('entryTask').value = entry.task || '';
    el('entryProject').value = entry.projectId || '';
    el('entryDate').value = ttDateKey(startDate);
    el('entryStart').value = ttTimeHM(startDate);
    el('entryEnd').value = ttTimeHM(endDate);
    el('entryBillable').checked = Boolean(entry.billable);
    el('entryNotes').value = entry.notes || '';
  } else {
    const now = new Date();
    const start = new Date(now.getTime() - 60 * 60 * 1000);
    const selPid = el('projectSelect').value;
    const proj = getProject(selPid);
    el('entryTask').value = el('taskInput').value.trim();
    el('entryProject').value = selPid || '';
    el('entryDate').value = ttDateKey(now);
    el('entryStart').value = ttTimeHM(start);
    el('entryEnd').value = ttTimeHM(now);
    el('entryBillable').checked = proj ? proj.billableDefault : true;
    el('entryNotes').value = '';
  }
  updateEntryDurationPreview();
  entryDialog.showModal();
}

// Project editor modal
function renderColorSwatches(selectedColor) {
  const wrap = el('projectColorSwatches');
  wrap.replaceChildren();
  for (const hex of TT_COLORS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch';
    btn.style.background = hex;
    btn.setAttribute('aria-label', hex);
    btn.setAttribute('aria-pressed', String(hex.toLowerCase() === selectedColor.toLowerCase()));
    btn.onclick = () => {
      el('projectColor').value = hex;
      for (const s of wrap.querySelectorAll('.swatch')) {
        s.setAttribute('aria-pressed', String(s === btn));
      }
    };
    wrap.append(btn);
  }
}

function openProjectDialog(project = null) {
  const isEdit = Boolean(project);
  el('projectDialogTitle').textContent = isEdit ? tr('editProject') : tr('newProject');
  el('projectId').value = isEdit ? project.id : '';
  el('projectName').value = isEdit ? project.name : '';
  el('projectClient').value = isEdit ? (project.client || '') : '';
  el('projectRate').value = isEdit ? String(project.hourlyRate || 0) : '0';
  el('projectBillable').checked = isEdit ? Boolean(project.billableDefault) : true;
  const color = isEdit ? project.color : TT_COLORS[state.projects.length % TT_COLORS.length];
  el('projectColor').value = color;
  renderColorSwatches(color);
  el('projectDeleteBtn').hidden = !isEdit;
  projectDialog.showModal();
}

function triggerDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.setAttribute('href', url);
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyTextSafe(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      showToast(tr('toastCopied'));
      return;
    }
  } catch {}
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    showToast(ok ? tr('toastCopied') : tr('toastCopyFailed'));
  } catch {
    showToast(tr('toastCopyFailed'));
  }
}

// Event wiring
el('help').onclick = () => helpDialog.showModal();
el('dismissSample').onclick = () => {
  state.isSample = false;
  persist();
  renderSampleBanner();
};
el('clearSample').onclick = () => {
  snapshotAndMutate(() => {
    state = ttEmptyState(currentLang());
  }, tr('toastSampleCleared'));
};

el('timerToggle').onclick = () => {
  if (isTimerRunning()) stopTimer();
  else startTimer({ billable: el('billableToggle').getAttribute('aria-pressed') === 'true' });
};

el('discardTimer').onclick = () => {
  if (!isTimerRunning()) return;
  snapshotAndMutate(() => {
    state.activeTimer = null;
    el('taskInput').value = '';
  }, tr('toastDiscarded'));
};

el('taskInput').oninput = () => {
  if (isTimerRunning()) {
    state.activeTimer.task = el('taskInput').value;
    persist('timer');
  }
};
el('taskInput').onkeydown = event => {
  if (event.key === 'Enter' && !isTimerRunning()) {
    event.preventDefault();
    startTimer({ billable: el('billableToggle').getAttribute('aria-pressed') === 'true' });
  }
};

el('projectSelect').onchange = () => {
  const proj = getProject(el('projectSelect').value);
  if (isTimerRunning()) {
    state.activeTimer.projectId = el('projectSelect').value;
    if (proj) {
      state.activeTimer.billable = proj.billableDefault;
      el('billableToggle').setAttribute('aria-pressed', String(proj.billableDefault));
    }
    persist('timer');
    renderKpis();
  } else if (proj) {
    el('billableToggle').setAttribute('aria-pressed', String(proj.billableDefault));
  }
};

el('billableToggle').onclick = () => {
  const next = el('billableToggle').getAttribute('aria-pressed') !== 'true';
  el('billableToggle').setAttribute('aria-pressed', String(next));
  if (isTimerRunning()) {
    state.activeTimer.billable = next;
    persist('timer');
    renderKpis();
  }
};

el('tabLog').onclick = () => setTab('log');
el('tabProjects').onclick = () => setTab('projects');
el('tabReport').onclick = () => setTab('report');

el('searchInput').oninput = () => renderLog();
el('filterProject').onchange = () => renderLog();
el('addEntryBtn').onclick = () => openEntryDialog(null);

el('showArchivedToggle').onchange = () => renderProjects();
el('addProjectBtn').onclick = () => openProjectDialog(null);

el('reportRange').onchange = () => renderReport();
el('reportProject').onchange = () => renderReport();
el('reportBillableOnly').onchange = () => renderReport();
el('reportFrom').onchange = () => renderReport();
el('reportTo').onchange = () => renderReport();

el('exportCsvBtn').onclick = () => {
  renderReport();
  const csv = ttBuildCsv(lastReportRows);
  triggerDownload('time-tracker-' + ttDateKey(new Date()) + '.csv', csv, 'text/csv;charset=utf-8');
  showToast(tr('toastCsvExported'));
};

el('printReportBtn').onclick = () => {
  renderReport();
  window.print();
};

el('copySummaryBtn').onclick = () => {
  renderReport();
  const total = el('reportTotalTime').textContent;
  const bill = el('reportBillableAmt').textContent;
  const lines = [
    tr('appName') + ' · ' + el('printMeta').textContent,
    '---',
    ...lastReportRows.map(r => `${r.date} ${r.start}-${r.end} | ${r.projectName} | ${r.task} (${r.hours}h)`)
  ];
  if (!lastReportRows.length) lines.push(total + ' / ' + bill);
  copyTextSafe(lines.join('\n'));
};

// Entry dialog events
el('entryClose').onclick = () => entryDialog.close();
el('entryCancelBtn').onclick = () => entryDialog.close();
el('entryDate').onchange = updateEntryDurationPreview;
el('entryStart').onchange = updateEntryDurationPreview;
el('entryEnd').onchange = updateEntryDurationPreview;
el('entryProject').onchange = () => {
  if (!el('entryId').value) {
    const p = getProject(el('entryProject').value);
    if (p) el('entryBillable').checked = p.billableDefault;
  }
};
el('entryForm').onsubmit = async event => {
  event.preventDefault();
  if (writing) return showToast(tr('writeConflict'));
  const startMs = ttParseLocalDateTime(el('entryDate').value, el('entryStart').value);
  const endMs = ttParseLocalDateTime(el('entryDate').value, el('entryEnd').value);
  if (startMs === null || endMs === null || endMs <= startMs) {
    showToast(tr('toastInvalidRange'));
    return;
  }
  const id = el('entryId').value;
  const newId = id || ttUid('ent');
  const payload = {
    projectId: el('entryProject').value || '',
    task: el('entryTask').value.trim().slice(0, 160),
    startMs,
    endMs,
    billable: el('entryBillable').checked,
    notes: el('entryNotes').value.trim().slice(0, 500)
  };
  if (id) {
    const target = state.entries.find(e => e.id === id);
    if (target) Object.assign(target, payload);
  } else {
    state.entries.unshift({ id: newId, ...payload });
  }
  if (!await persist(id ? 'exact' : 'append')) {
    if (!id && state.entries[0]?.id === newId) el('entryId').value = newId;
    return;
  }
  entryDialog.close();
  renderAll();
  showToast(tr('toastSaved'));
};
el('entryDeleteBtn').onclick = () => {
  const id = el('entryId').value;
  if (!id) return;
  entryDialog.close();
  snapshotAndMutate(() => {
    state.entries = state.entries.filter(x => x.id !== id);
  }, tr('toastDeleted'));
};

// Project dialog events
el('projectClose').onclick = () => projectDialog.close();
el('projectCancelBtn').onclick = () => projectDialog.close();
el('projectForm').onsubmit = async event => {
  event.preventDefault();
  if (writing) return showToast(tr('writeConflict'));
  const name = el('projectName').value.trim().slice(0, 60);
  if (!name) {
    showToast(tr('toastNeedProjectName'));
    return;
  }
  const rateNum = Number(el('projectRate').value);
  const hourlyRate = Number.isFinite(rateNum) && rateNum >= 0 ? Math.min(rateNum, 1000000) : 0;
  const id = el('projectId').value;
  const payload = {
    name,
    client: el('projectClient').value.trim().slice(0, 60),
    hourlyRate,
    color: ttSanitizeColor(el('projectColor').value),
    billableDefault: el('projectBillable').checked
  };
  if (id) {
    const target = getProject(id);
    if (target) Object.assign(target, payload);
  } else {
    state.projects.push({ id: ttUid('prj'), archived: false, ...payload });
  }
  if (!await persist()) return;
  projectDialog.close();
  renderAll();
  showToast(tr('toastSaved'));
};
el('projectDeleteBtn').onclick = () => {
  const id = el('projectId').value;
  if (!id) return;
  projectDialog.close();
  snapshotAndMutate(() => {
    state.projects = state.projects.filter(p => p.id !== id);
    for (const e of state.entries) {
      if (e.projectId === id) e.projectId = '';
    }
    if (state.activeTimer?.projectId === id) state.activeTimer.projectId = '';
  }, tr('toastDeleted'));
};

// Help & Settings events
language.add(new Option('', 'auto'));
for (const [code, text] of Object.entries(messages)) language.add(new Option(text.name, code));
language.onchange = () => {
  choice = matchLanguage(language.value);
  try {
    if (choice) localStorage.setItem(TT_LANG_KEY, choice);
    else localStorage.removeItem(TT_LANG_KEY);
  } catch {}
  if (location.protocol !== 'file:') {
    const url = new URL(location.href);
    url.searchParams.delete('lang');
    history.replaceState(null, '', url);
  }
  translate();
};

el('currencySelect').onchange = () => {
  const val = el('currencySelect').value;
  if (Object.hasOwn(TT_CURRENCIES, val)) {
    state.settings.currency = val;
    persist();
    renderAll();
  }
};

el('roundingSelect').onchange = () => {
  const val = Number(el('roundingSelect').value);
  if ([1, 300, 900].includes(val)) {
    state.settings.roundingSec = val;
    persist();
    renderAll();
  }
};

el('shareAppBtn').onclick = async () => {
  const shareUrl = location.protocol === 'file:' ? 'https://peterkuo.github.io/time-tracker/' : location.origin + location.pathname;
  const text = tr('shareText');
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: tr('appName'), text, url: shareUrl });
      showToast(tr('toastShared'));
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }
  await copyTextSafe(text + '\n' + shareUrl);
};

el('exportJsonBtn').onclick = () => {
  triggerDownload('time-tracker-backup-' + ttDateKey(new Date()) + '.json', ttBuildBackupJson(state), 'application/json');
  showToast(tr('toastJsonExported'));
};

el('importJsonBtn').onclick = () => {
  el('importJsonInput').value = '';
  el('importJsonInput').click();
};

el('importJsonInput').onchange = async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const clean = ttSanitizeState(parsed, currentLang());
    if (!clean) throw Error('Invalid schema');
    snapshotAndMutate(() => {
      state = clean;
      state.isSample = false;
    }, tr('toastJsonImported'));
  } catch {
    showToast(tr('toastImportError'));
  }
};

el('loadSampleBtn').onclick = () => {
  snapshotAndMutate(() => {
    state = ttCreateSampleState(currentLang());
  }, tr('toastSampleLoaded'));
};

el('clearAllBtn').onclick = () => {
  snapshotAndMutate(() => {
    state = ttEmptyState(currentLang());
  }, tr('toastCleared'));
};

// Keyboard shortcut '?' opens help when not typing in a field
document.addEventListener('keydown', event => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (event.key === '?' && !helpDialog.open && !entryDialog.open && !projectDialog.open) {
    event.preventDefault();
    helpDialog.showModal();
  }
});

// Clean up live interval on unload
window.addEventListener('pagehide', () => {
  if (timerIntervalId) {
    clearInterval(timerIntervalId);
    timerIntervalId = 0;
  }
});

window.addEventListener('languagechange', () => {
  if (!choice) translate();
});

// Global error escape hatch
window.addEventListener('error', () => {
  showToast(tr('toastErrorRecovery'), { durationMs: 4000 });
});
window.addEventListener('unhandledrejection', () => {
  showToast(tr('toastErrorRecovery'), { durationMs: 4000 });
});

// Default custom report dates to current month
const todayDt = new Date();
el('reportFrom').value = ttDateKey(new Date(todayDt.getFullYear(), todayDt.getMonth(), 1));
el('reportTo').value = ttDateKey(todayDt);

translate();
if (loadResult.recovered) {
  showToast(tr('toastErrorRecovery'), { durationMs: 4000 });
} else if (!storageOk) {
  showToast(tr('toastStorageFallback'), { durationMs: 3200 });
}
