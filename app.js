(() => {
  'use strict';

  const STORAGE_KEY = 'classSwapDataV1';
  const DATA_SCHEMA = 2;
  const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'];
  const DEFAULT_REASON = '臨時工作安排';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

  const elements = {
    teacherSelect: $('#teacherSelect'), dateSelect: $('#dateSelect'), lessonChoices: $('#lessonChoices'),
    requestKicker: $('#requestKicker'), requestTitle: $('#request-title'), resultKicker: $('#resultKicker'), resultsTitle: $('#results-title'),
    swapForm: $('#swapForm'), meetingForm: $('#meetingForm'), meetingTeacherSearch: $('#meetingTeacherSearch'),
    meetingTeacherList: $('#meetingTeacherList'), meetingSelectedChips: $('#meetingSelectedChips'), meetingSelectedCount: $('#meetingSelectedCount'),
    clearMeetingTeachers: $('#clearMeetingTeachers'), meetingTopicInput: $('#meetingTopicInput'), meetingHorizonSelect: $('#meetingHorizonSelect'),
    meetingDeadlineSelect: $('#meetingDeadlineSelect'), meetingSearchButton: $('#meetingSearchButton'),
    reasonInput: $('#reasonInput'), deadlineSelect: $('#deadlineSelect'), searchButton: $('#searchButton'),
    resultsContent: $('#resultsContent'), resultCount: $('#resultCount'), freshnessBadge: $('#freshnessBadge'),
    helpButton: $('#helpButton'), helpDialog: $('#helpDialog'), updateButton: $('#updateButton'), updateDialog: $('#updateDialog'),
    xlsxInput: $('#xlsxInput'), pdfInput: $('#pdfInput'), updateStatus: $('#updateStatus'),
    applyUpdateButton: $('#applyUpdateButton'), resetDataButton: $('#resetDataButton'), folderUpdateButton: $('#folderUpdateButton'), downloadDataButton: $('#downloadDataButton'),
    messageDialog: $('#messageDialog'), messageSummary: $('#messageSummary'), messageText: $('#messageText'),
    copyMessageButton: $('#copyMessageButton'), toast: $('#toast'),
  };

  const state = {
    data: null, index: null, teacher: '', date: '', lessonId: '', options: [], filtered: [],
    filter: 'all', showCount: 18, selectedOption: null, sourceLabel: '內置資料', updateData: null,
    mode: 'swap', meetingTeachers: [], meetingOptions: [],
  };

  function localISODate(d = new Date()) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  function parseISO(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); }
  function isoFromUTC(d) { return d.toISOString().slice(0, 10); }
  function addDays(d, n) { const copy = new Date(d.getTime()); copy.setUTCDate(copy.getUTCDate() + n); return copy; }
  function formatDate(iso) { const d = parseISO(iso); return `${d.getUTCDate()}/${d.getUTCMonth() + 1}（${WEEKDAY[d.getUTCDay()]}）`; }
  function periodLabel(period) { return ['', '第一節', '第二節', '第三節', '第四節', '第五節', '第六節', '第七節', '第八節', '第九節'][Number(period)] || `第${period}節`; }
  function makeKey(teacher, day, period) { return `${teacher}|${day}|${period}`; }
  function clean(v) { return v == null ? '' : String(v).trim(); }

  function loadSavedData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.meta && parsed.meta.schemaVersion !== DATA_SCHEMA) {
        localStorage.removeItem(STORAGE_KEY);
        return null;
      }
      return parsed && Array.isArray(parsed.assignments) && Array.isArray(parsed.calendar) ? parsed : null;
    } catch { return null; }
  }

  function buildIndex(data) {
    const byKey = new Map(), byClass = new Map(), byTeacherDay = new Map(), baseLoads = new Map();
    for (const assignment of data.assignments) {
      byKey.set(assignment.id, assignment);
      const teacherDayKey = `${assignment.teacher}|${assignment.day}`;
      if (!byTeacherDay.has(teacherDayKey)) byTeacherDay.set(teacherDayKey, []);
      byTeacherDay.get(teacherDayKey).push(assignment);
      if (assignment.swappable && assignment.classCode) {
        if (!byClass.has(assignment.classCode)) byClass.set(assignment.classCode, []);
        byClass.get(assignment.classCode).push(assignment);
      }
      if (assignment.loadable && !assignment.red) baseLoads.set(teacherDayKey, (baseLoads.get(teacherDayKey) || 0) + 1);
    }
    for (const list of byTeacherDay.values()) list.sort((a, b) => a.period - b.period);
    for (const list of byClass.values()) list.sort((a, b) => a.teacher.localeCompare(b.teacher) || a.day.localeCompare(b.day) || a.period - b.period);
    const calendar = [...data.calendar].sort((a, b) => a.date.localeCompare(b.date));
    return { byKey, byClass, byTeacherDay, baseLoads, calendar, calendarByDate: new Map(calendar.map((e) => [e.date, e])) };
  }

  function getAssignment(teacher, day, period) { return state.index.byKey.get(makeKey(teacher, day, period)) || null; }
  function baseLoad(teacher, day) { return state.index.baseLoads.get(`${teacher}|${day}`) || 0; }
  function availabilityKind(teacher, day, period) {
    const assignment = getAssignment(teacher, day, period);
    if (!assignment || assignment.kind === 'redBackup') return 'strict';
    return assignment.fallback ? 'fallback' : 'blocked';
  }

  function setData(data, sourceLabel = '內置資料') {
    state.data = data;
    state.index = buildIndex(data);
    state.sourceLabel = sourceLabel;
    state.teacher = ''; state.date = ''; state.lessonId = ''; state.options = []; state.filtered = [];
    state.filter = 'all'; state.showCount = 18; state.meetingTeachers = []; state.meetingOptions = [];
    populateTeachers(); populateDates(); renderFreshness(); renderLessonChoices(); renderMeetingTeacherList(); updateMeetingSelectionUI(); renderInitialResults(); updateSearchButton(); updateMeetingSearchButton();
  }

  function populateTeachers() {
    elements.teacherSelect.innerHTML = '<option value="">請選擇教師</option>';
    for (const teacher of state.data.teachers || []) {
      const option = document.createElement('option'); option.value = teacher; option.textContent = teacher; elements.teacherSelect.appendChild(option);
    }
  }

  function populateDates() {
    elements.dateSelect.innerHTML = '<option value="">請選擇日期</option>';
    const today = localISODate();
    let dates = state.index.calendar.filter((entry) => entry.date >= today);
    if (!dates.length) dates = state.index.calendar;
    for (const entry of dates) {
      const option = document.createElement('option');
      option.value = entry.date;
      option.textContent = `${formatDate(entry.date)} · ${entry.cycleDay}${entry.special ? ' · 特別循環日' : ''}`;
      elements.dateSelect.appendChild(option);
    }
    if (dates.length) { state.date = dates[0].date; elements.dateSelect.value = state.date; }
  }

  function renderFreshness() {
    const dateText = state.data.meta?.generatedAt ? state.data.meta.generatedAt.replaceAll('-', '/') : '未標示';
    elements.freshnessBadge.textContent = `${state.sourceLabel} · ${state.data.calendar.length} 上課日 · ${dateText}`;
  }

  function resetPicker() { state.lessonId = ''; renderLessonChoices(); updateSearchButton(); }
  function onTeacherChange() { state.teacher = elements.teacherSelect.value; resetPicker(); }
  function onDateChange() { state.date = elements.dateSelect.value; resetPicker(); }
  function currentCycleEntry() { return state.index.calendarByDate.get(state.date) || null; }

  function renderLessonChoices() {
    const box = elements.lessonChoices;
    box.innerHTML = '';
    if (!state.teacher || !state.date) { box.innerHTML = '<div class="inline-empty">請先選擇教師及日期。</div>'; return; }
    const calendar = currentCycleEntry();
    if (!calendar) { box.innerHTML = '<div class="inline-empty">這個日期沒有可用的循環日資料。</div>'; return; }
    const list = (state.index.byTeacherDay.get(`${state.teacher}|${calendar.cycleDay}`) || [])
      .filter((assignment) => assignment.loadable && !assignment.red).sort((a, b) => a.period - b.period);
    if (!list.length) { box.innerHTML = '<div class="inline-empty">這天沒有可調動的班別課堂。</div>'; return; }
    for (const assignment of list) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'lesson-option'; button.dataset.id = assignment.id;
      if (!assignment.swappable) { button.disabled = true; button.title = '合班及體育課不支援調動'; }
      if (state.lessonId === assignment.id) button.classList.add('selected');
      const label = assignment.swappable ? assignment.classCode : '不支援';
      button.innerHTML = `<span><span class="period">${periodLabel(assignment.period)}</span><span class="class-code">${esc(label)}</span></span><span class="check" aria-hidden="true">${assignment.swappable ? '✓' : '–'}</span>`;
      if (assignment.swappable) button.addEventListener('click', () => {
        state.lessonId = assignment.id;
        $$('.lesson-option', box).forEach((el) => el.classList.toggle('selected', el.dataset.id === state.lessonId));
        updateSearchButton();
      });
      box.appendChild(button);
    }
  }

  function updateSearchButton() { elements.searchButton.disabled = !(state.teacher && state.date && state.lessonId); }

  function renderInitialResults() {
    elements.resultCount.hidden = true;
    if (state.mode === 'meeting') {
      elements.resultsContent.innerHTML = `<div class="empty-state" id="initialState"><div class="empty-illustration" aria-hidden="true"><svg viewBox="0 0 160 120"><rect x="20" y="24" width="120" height="76" rx="16" fill="#e1f3ed"/><circle cx="58" cy="55" r="15" fill="#0e6b68" opacity=".85"/><circle cx="102" cy="55" r="15" fill="#f4b54b"/><path d="M42 88c3-11 11-17 23-17s20 6 23 17M83 88c3-10 10-16 20-16 11 0 18 6 21 16" fill="none" stroke="#163b42" stroke-width="5" stroke-linecap="round"/></svg></div><h3>找出大家的共同空堂</h3><p>選擇至少兩位教師，系統會搜尋未來多個上課日的共同空堂時段。</p></div>`;
      return;
    }
    elements.resultsContent.innerHTML = `<div class="empty-state" id="initialState"><div class="empty-illustration" aria-hidden="true"><svg viewBox="0 0 160 120"><rect x="24" y="20" width="112" height="80" rx="14" fill="#e1f3ed"/><path d="M46 46h68M46 62h48M46 78h58" stroke="#0e6b68" stroke-width="5" stroke-linecap="round" opacity=".5"/><circle cx="116" cy="76" r="19" fill="#f4b54b"/><path d="m109 76 5 5 10-12" fill="none" stroke="#153a42" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg></div><h3>準備好幫你找方案</h3><p>先選擇教師、日期及需要調走的一節課，然後按「尋找調堂方案」。</p></div>`;
  }

  function setMode(mode) {
    state.mode = mode === 'meeting' ? 'meeting' : 'swap';
    $$('.mode-button').forEach((button) => {
      const active = button.dataset.mode === state.mode;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    elements.swapForm.hidden = state.mode !== 'swap';
    elements.meetingForm.hidden = state.mode !== 'meeting';
    elements.requestKicker.textContent = state.mode === 'meeting' ? '安排會議' : '建立調堂';
    elements.requestTitle.textContent = state.mode === 'meeting' ? '想約哪些教師開會？' : '你需要調走哪一節？';
    elements.resultKicker.textContent = state.mode === 'meeting' ? '共同空堂' : '調堂建議';
    elements.resultsTitle.textContent = state.mode === 'meeting' ? '可開會時間' : '搜尋結果';
    elements.resultCount.hidden = true;
    renderInitialResults();
  }

  function renderMeetingTeacherList() {
    const search = (elements.meetingTeacherSearch.value || '').trim().toUpperCase();
    elements.meetingTeacherList.innerHTML = '';
    for (const teacher of state.data.teachers || []) {
      const label = document.createElement('label');
      label.className = 'teacher-check';
      label.dataset.teacher = teacher;
      if (state.meetingTeachers.includes(teacher)) label.classList.add('selected');
      if (search && !teacher.toUpperCase().includes(search)) label.classList.add('hidden');
      label.innerHTML = `<input type="checkbox" value="${esc(teacher)}" ${state.meetingTeachers.includes(teacher) ? 'checked' : ''}><span>${esc(teacher)}</span>`;
      elements.meetingTeacherList.appendChild(label);
    }
  }

  function updateMeetingSelectionUI() {
    elements.meetingSelectedCount.textContent = `已選 ${state.meetingTeachers.length} 位`;
    elements.meetingSelectedChips.innerHTML = state.meetingTeachers.map((teacher) => `<span class="selected-chip">${esc(teacher)}<button type="button" data-remove-meeting-teacher="${esc(teacher)}" aria-label="移除 ${esc(teacher)}">×</button></span>`).join('');
    updateMeetingSearchButton();
  }

  function toggleMeetingTeacher(teacher, checked) {
    if (checked && !state.meetingTeachers.includes(teacher)) state.meetingTeachers.push(teacher);
    if (!checked) state.meetingTeachers = state.meetingTeachers.filter((item) => item !== teacher);
    state.meetingTeachers.sort((a, b) => a.localeCompare(b));
    renderMeetingTeacherList();
    updateMeetingSelectionUI();
  }

  function updateMeetingSearchButton() {
    elements.meetingSearchButton.disabled = state.meetingTeachers.length < 2;
  }

  function formatPeriodRange(periods) {
    if (!periods.length) return '';
    if (periods.length === 1) return periodLabel(periods[0]);
    const contiguous = periods.every((period, index) => index === 0 || period === periods[index - 1] + 1);
    if (contiguous) return `${periodLabel(periods[0])}至${periodLabel(periods[periods.length - 1])}`;
    return periods.map(periodLabel).join('、');
  }

  function isStrictFree(teacher, day, period) {
    return availabilityKind(teacher, day, period) === 'strict';
  }

  function runMeetingSearch() {
    if (state.meetingTeachers.length < 2) return;
    const limit = Number(elements.meetingHorizonSelect.value || 10);
    const today = localISODate();
    const dates = state.index.calendar.filter((entry) => entry.date >= today).slice(0, limit);
    const windows = [];
    const blocks = [[1, 2], [3, 4], [5, 6], [7, 8, 9]];
    elements.resultCount.hidden = true;
    elements.resultsContent.innerHTML = '<div class="searching"><div class="searching-orb"></div><h3>正在尋找共同空堂</h3><p class="inline-empty" style="border:0;background:none">比對所選教師的空堂時段…</p></div>';
    window.setTimeout(() => {
      for (const entry of dates) {
        for (const block of blocks) {
          let run = [];
          const flush = () => {
            if (run.length) {
              windows.push({
                id: `${entry.date}|${run.join('-')}`,
                date: entry.date,
                day: entry.cycleDay,
                periods: [...run],
                teachers: [...state.meetingTeachers],
              });
              run = [];
            }
          };
          for (const period of block) {
            const everyoneFree = state.meetingTeachers.every((teacher) => isStrictFree(teacher, entry.cycleDay, period));
            if (everyoneFree) run.push(period);
            else flush();
          }
          flush();
        }
      }
      windows.sort((a, b) => a.date.localeCompare(b.date) || a.periods[0] - b.periods[0] || b.periods.length - a.periods.length);
      state.meetingOptions = windows;
      renderMeetingResults(dates);
    }, 30);
  }

  function renderMeetingResults(dates) {
    const windows = state.meetingOptions;
    elements.resultCount.hidden = false;
    elements.resultCount.textContent = `${windows.length} 個時段`;
    elements.resultsContent.innerHTML = '';
    if (!windows.length) {
      elements.resultsContent.innerHTML = `<div class="empty-state"><div class="empty-illustration" aria-hidden="true"><svg viewBox="0 0 160 120"><rect x="24" y="24" width="112" height="76" rx="16" fill="#fff1cf"/><circle cx="58" cy="55" r="14" fill="#b77b1f"/><circle cx="102" cy="55" r="14" fill="#dc7052"/><path d="M47 82h66" stroke="#79521b" stroke-width="5" stroke-linecap="round" opacity=".55"/></svg></div><h3>找不到共同空堂</h3><p>所選教師在指定範圍內沒有共同空堂。可嘗試增加搜尋日數或改選其他教師。</p></div>`;
      return;
    }
    const rangeText = dates.length ? `${formatDate(dates[0].date)} 至 ${formatDate(dates[dates.length - 1].date)}` : '';
    let html = `<div class="meeting-summary-bar"><span>${esc(state.meetingTeachers.join('、'))}</span><span>${esc(rangeText)}</span></div>`;
    let currentDate = '';
    for (const window of windows) {
      if (window.date !== currentDate) {
        if (currentDate) html += '</div>';
        currentDate = window.date;
        html += `<div class="meeting-date-group"><h3 class="meeting-date-title">${formatDate(window.date)} <span>${esc(window.day)}</span></h3>`;
      }
      const periodText = formatPeriodRange(window.periods);
      html += `<article class="meeting-window-card"><div class="window-time"><div class="window-periods ${window.periods.length >= 2 ? 'long' : ''}">${window.periods.length === 1 ? window.periods[0] : `${window.periods[0]}–${window.periods[window.periods.length - 1]}`} 節</div><div class="window-copy"><b>${esc(periodText)}</b><span>${state.meetingTeachers.length} 位教師均為空堂</span></div></div><div class="meeting-actions"><span class="meeting-length-note">${window.periods.length} 節</span><button class="show-message-button" type="button" data-meeting-id="${esc(window.id)}">查看訊息</button></div></article>`;
    }
    html += '</div>';
    elements.resultsContent.innerHTML = html;
    $$('.show-message-button', elements.resultsContent).forEach((button) => button.addEventListener('click', () => openMeetingMessage(button.dataset.meetingId)));
  }

  function meetingMessageForWindow(window) {
    const topic = (elements.meetingTopicInput.value || '').trim();
    const deadline = elements.meetingDeadlineSelect.value || '2';
    const topicLine = topic ? `會議主題：${topic}\n` : '';
    return `各位老師：\n想約大家在以下共同空堂時間開會：\n${formatDate(window.date)} ${window.day} ${formatPeriodRange(window.periods)}\n${topicLine}請看看是否可行，並於這${deadline}天內回覆。謝謝！`;
  }

  function openMeetingMessage(id) {
    const window = state.meetingOptions.find((item) => item.id === id);
    if (!window) return;
    elements.messageSummary.innerHTML = `<b>共同空堂 · ${esc(formatDate(window.date))}</b><br>${esc(window.day)} ${esc(formatPeriodRange(window.periods))}<br>${esc(state.meetingTeachers.join('、'))}`;
    elements.messageText.textContent = meetingMessageForWindow(window);
    showDialog(elements.messageDialog);
  }

  function getHorizon(selectedDate) {
    const entries = state.index.calendar;
    const startIndex = entries.findIndex((entry) => entry.date >= selectedDate);
    if (startIndex < 0) return [];
    const targetCycle = entries[startIndex].cycleDay;
    const horizon = [];
    for (let i = startIndex; i < entries.length && horizon.length < 28; i += 1) {
      horizon.push(entries[i]);
      if (i > startIndex && entries[i].cycleDay === targetCycle) break;
    }
    return horizon;
  }

  function nodeKey(node) { return `${node.id}@${node.actualDate}`; }

  function buildCandidateNodes(requester, target, horizon) {
    const candidates = state.index.byClass.get(target.classCode) || [];
    const nodes = [], seen = new Set();
    for (let i = 0; i < horizon.length; i += 1) {
      const entry = horizon[i];
      for (const assignment of candidates) {
        if (assignment.day !== entry.cycleDay) continue;
        if (assignment.teacher === requester && assignment.period === target.period && entry.date === state.date) continue;
        const node = { ...assignment, actualDate: entry.date, calendarIndex: i };
        const key = nodeKey(node);
        if (!seen.has(key)) { seen.add(key); nodes.push(node); }
      }
    }
    return nodes;
  }

  function classRuns(teacher, day, simulation) {
    const values = [];
    const baseAssignments = state.index.byTeacherDay.get(`${teacher}|${day}`) || [];
    for (let period = 1; period <= 9; period += 1) {
      const assignment = baseAssignments.find((item) => item.period === period);
      values[period] = assignment && assignment.loadable && !assignment.red ? assignment.value : null;
    }
    if (simulation) {
      const { path, requester } = simulation;
      for (let i = 0; i < path.length; i += 1) {
        const node = path[i], to = path[i + 1] ? path[i + 1].teacher : requester;
        if (node.teacher === teacher && node.day === day) values[node.period] = null;
        if (to === teacher && node.day === day) values[node.period] = node.classCode;
      }
    }
    const blocks = [[1, 2], [3, 4], [5, 6], [7, 8, 9]];
    const warnings = [];
    for (const block of blocks) {
      let start = 0;
      while (start < block.length) {
        const value = values[block[start]];
        if (!value) { start += 1; continue; }
        let end = start;
        while (end + 1 < block.length && values[block[end + 1]] === value) end += 1;
        if (end - start + 1 >= 3) warnings.push({
          key: `${teacher}|${day}|${value}|${block[start]}-${block[end]}`,
          text: `${teacher} ${day} ${periodLabel(block[start])}至${periodLabel(block[end])}連續 ${value}`,
        });
        start = end + 1;
      }
    }
    return warnings;
  }

  function simulateOption(path, requester) {
    const deltas = new Map();
    const addDelta = (teacher, day, delta) => { const key = `${teacher}|${day}`; deltas.set(key, (deltas.get(key) || 0) + delta); };
    for (let i = 0; i < path.length; i += 1) {
      const node = path[i], to = path[i + 1] ? path[i + 1].teacher : requester;
      addDelta(node.teacher, node.day, -1); addDelta(to, node.day, 1);
    }
    const loads = [];
    for (const [key, delta] of deltas) {
      const [teacher, day] = key.split('|');
      const before = baseLoad(teacher, day), after = before + delta;
      if (after > 6) return null;
      loads.push({ teacher, day, before, after });
    }
    const affected = new Set(loads.map((item) => `${item.teacher}|${item.day}`));
    const warnings = [];
    for (const key of affected) {
      const [teacher, day] = key.split('|');
      const beforeKeys = new Set(classRuns(teacher, day, null).map((w) => w.key));
      for (const warning of classRuns(teacher, day, { path, requester })) if (!beforeKeys.has(warning.key)) warnings.push(warning);
    }
    const uniqueWarnings = [...new Map(warnings.map((w) => [w.key, w])).values()];
    const dates = [...new Set(path.map((node) => node.actualDate))].sort();
    const span = dates.length ? Math.round((parseISO(dates[dates.length - 1]) - parseISO(dates[0])) / 86400000) : 0;
    return { loads, warnings: uniqueWarnings, maxAfter: Math.max(0, ...loads.map((item) => item.after)), span };
  }

  function findOptions(requester, target, horizon) {
    const startNode = { ...target, actualDate: state.date, calendarIndex: 0 };
    const candidateNodes = buildCandidateNodes(requester, target, horizon);
    const nextCache = new Map(), seenOptions = new Set();
    const normalResults = [], fallbackResults = [];

    function getNext(node, allowFallback) {
      const cacheKey = `${nodeKey(node)}|${allowFallback ? 1 : 0}`;
      if (nextCache.has(cacheKey)) return nextCache.get(cacheKey);
      const found = [];
      for (const candidate of candidateNodes) {
        if (candidate.teacher === requester || candidate.teacher === node.teacher) continue;
        const kind = availabilityKind(candidate.teacher, node.day, node.period);
        if (kind === 'strict' || (allowFallback && kind === 'fallback')) found.push({ node: candidate, kind });
      }
      nextCache.set(cacheKey, found);
      return found;
    }

    function searchMode(allowFallback, requireFallback, bucket, sizeCaps) {
      const sizeCounts = { 2: 0, 3: 0, 4: 0 };
      let visited = 0;
      const totalLimit = Object.values(sizeCaps).reduce((sum, value) => sum + value, 0);

      function walk(path, edgeKinds) {
        visited += 1;
        if (visited > 240000 || bucket.length >= totalLimit) return;
        if (path.length >= 2) {
          const last = path[path.length - 1];
          const closeKind = availabilityKind(requester, last.day, last.period);
          if (closeKind === 'strict' || (allowFallback && closeKind === 'fallback')) {
            const allKinds = [...edgeKinds, closeKind];
            const fallbackCount = allKinds.filter((kind) => kind === 'fallback').length;
            if ((!requireFallback || fallbackCount > 0) && sizeCounts[path.length] < sizeCaps[path.length]) {
              const id = path.map(nodeKey).join('>');
              const unique = `${requireFallback ? 'f' : 'n'}|${id}`;
              if (!seenOptions.has(unique)) {
                seenOptions.add(unique);
                const sim = simulateOption(path, requester);
                if (sim) {
                  const legs = path.map((node, index) => ({
                    from: node.teacher, to: path[index + 1] ? path[index + 1].teacher : requester,
                    day: node.day, period: node.period, date: node.actualDate,
                    classCode: node.classCode, availability: allKinds[index],
                  }));
                  bucket.push({
                    id, requester, classCode: target.classCode, targetCycle: target.day, size: path.length,
                    fallbackCount, category: fallbackCount ? 'fallback' : 'normal', legs,
                    loads: sim.loads, warnings: sim.warnings, maxAfter: sim.maxAfter, span: sim.span,
                    score: [fallbackCount ? 1 : 0, path.length, sim.warnings.length, sim.maxAfter, sim.span, fallbackCount],
                  });
                  sizeCounts[path.length] += 1;
                }
              }
            }
          }
        }
        if (path.length >= 4) return;
        const last = path[path.length - 1];
        for (const edge of getNext(last, allowFallback)) {
          if (path.some((node) => node.teacher === edge.node.teacher || nodeKey(node) === nodeKey(edge.node))) continue;
          walk([...path, edge.node], [...edgeKinds, edge.kind]);
          if (visited > 240000 || bucket.length >= totalLimit) return;
        }
      }

      walk([startNode], []);
    }

    searchMode(false, false, normalResults, { 2: 24, 3: 44, 4: 56 });
    searchMode(true, true, fallbackResults, { 2: 18, 3: 24, 4: 24 });
    return [...normalResults, ...fallbackResults].sort(compareOptions);
  }

  function compareOptions(a, b) {
    for (let i = 0; i < Math.max(a.score.length, b.score.length); i += 1) {
      const diff = (a.score[i] || 0) - (b.score[i] || 0);
      if (diff) return diff;
    }
    return a.id.localeCompare(b.id);
  }

  function runSearch() {
    if (!state.teacher || !state.date || !state.lessonId) return;
    const target = state.index.byKey.get(state.lessonId);
    if (!target || !target.swappable) return;
    elements.resultCount.hidden = true;
    elements.resultsContent.innerHTML = '<div class="searching"><div class="searching-orb"></div><h3>正在整理調堂方案</h3><p class="inline-empty" style="border:0;background:none">比對同班課堂、空堂及連鎖安排…</p></div>';
    window.setTimeout(() => {
      const horizon = getHorizon(state.date);
      state.options = findOptions(state.teacher, target, horizon);
      state.filtered = state.options; state.filter = 'all'; state.showCount = 18;
      renderResults();
    }, 30);
  }

  function filteredOptions() {
    let list = state.options;
    if (['2', '3', '4'].includes(state.filter)) list = list.filter((option) => option.size === Number(state.filter));
    if (state.filter === 'fallback') list = list.filter((option) => option.category === 'fallback');
    return list;
  }

  function optionGroupLabel(option) {
    return option.category === 'fallback' ? `${option.size}人後備安排（B1／B2／M）` : `${option.size}人正常同班調動`;
  }

  function loadSummary(option) {
    return option.loads.filter((item) => item.before !== item.after)
      .map((item) => `${item.teacher} ${item.day} ${item.before}→${item.after}`).join(' · ');
  }

  function badgeHTML(option) {
    const badges = [];
    if (option.category === 'normal' && !option.warnings.length) badges.push('<span class="mini-badge">建議</span>');
    if (option.warnings.length) badges.push(`<span class="mini-badge warn">${option.warnings.length} 個提示</span>`);
    if (option.fallbackCount) badges.push('<span class="mini-badge special">涉及後備安排</span>');
    return badges.join('');
  }

  function renderResults() {
    const options = filteredOptions();
    state.filtered = options;
    elements.resultCount.hidden = false;
    elements.resultCount.textContent = `${state.options.length} 個方案`;
    if (!options.length && !state.options.length) {
      elements.resultsContent.innerHTML = `<div class="empty-state"><div class="empty-illustration" aria-hidden="true"><svg viewBox="0 0 160 120"><rect x="26" y="22" width="108" height="76" rx="14" fill="#fff1cf"/><path d="M48 48h64M48 64h42" stroke="#b77b1f" stroke-width="5" stroke-linecap="round" opacity=".55"/><circle cx="111" cy="79" r="17" fill="#dc7052"/><path d="m104 79 5 5 9-11" fill="none" stroke="white" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg></div><h3>找不到同班調動方案</h3><p>已搜尋本循環及下一個循環。可能是沒有相同班別的空堂，或調動後會超過每日 6 節。</p></div>`;
      return;
    }
    if (!options.length) { elements.resultsContent.innerHTML = '<div class="inline-empty">這個分類沒有方案，請選擇其他篩選。</div>'; return; }
    const counts = { all: state.options.length, 2: 0, 3: 0, 4: 0, fallback: 0 };
    for (const option of state.options) { counts[option.size] = (counts[option.size] || 0) + 1; if (option.category === 'fallback') counts.fallback += 1; }
    let html = '<div class="results-toolbar">';
    for (const [key, label] of [['all', '全部'], ['2', '二人'], ['3', '三人'], ['4', '四人'], ['fallback', '後備安排']]) {
      html += `<button class="filter-chip ${state.filter === key ? 'active' : ''}" data-filter="${key}">${label}<span class="count">${counts[key] || 0}</span></button>`;
    }
    html += '</div>';
    let lastGroup = '';
    options.slice(0, state.showCount).forEach((option, localIndex) => {
      const group = optionGroupLabel(option);
      if (group !== lastGroup) { html += `<div class="result-group"><h3 class="group-heading">${esc(group)}</h3>`; lastGroup = group; }
      const route = option.legs.map((leg) => `<div class="route-leg"><div class="route-when"><b>${formatDate(leg.date)}</b>${esc(leg.day)} · ${periodLabel(leg.period)}</div><div class="route-swap"><span class="teacher-pill">${esc(leg.from)}</span><span class="arrow-line" aria-hidden="true"></span><span class="teacher-pill to">${esc(leg.to)}</span><span class="class-tag">${esc(leg.classCode)}</span></div><span class="mini-badge ${leg.availability === 'fallback' ? 'special' : ''}">${leg.availability === 'fallback' ? '後備接替' : '正常接替'}</span></div>`).join('');
      const warnings = option.warnings.length ? `<div class="warning-list">${option.warnings.map((w) => `<span class="warning-item">${esc(w.text)}</span>`).join('')}</div>` : '';
      html += `<article class="option-card ${option.category === 'fallback' ? 'fallback' : ''}"><div class="option-top"><div class="option-rank"><span class="rank-number">${state.options.indexOf(option) + 1}</span><div><h4 class="option-title">${option.size}人${option.category === 'fallback' ? '後備連鎖' : '同班調動'}</h4><p class="option-subtitle">${esc(option.classCode)} · 由 ${esc(option.requester)} 發起</p></div></div><div class="badge-row">${badgeHTML(option)}</div></div><div class="route">${route}</div><div class="option-footer"><div><div class="load-summary">${esc(loadSummary(option) || '受影響教師節數不變')}</div>${warnings}</div><div class="option-actions"><button class="show-message-button" type="button" data-option-id="${esc(option.id)}">查看訊息</button></div></div></article>`;
      const next = options[localIndex + 1];
      if (!next || optionGroupLabel(next) !== group) html += '</div>';
    });
    if (options.length > state.showCount) html += `<button class="more-button" id="moreResultsButton" type="button">顯示更多（尚有 ${options.length - state.showCount} 個）</button>`;
    elements.resultsContent.innerHTML = html;
    $$('.filter-chip', elements.resultsContent).forEach((button) => button.addEventListener('click', () => { state.filter = button.dataset.filter; state.showCount = 18; renderResults(); }));
    const more = $('#moreResultsButton', elements.resultsContent);
    if (more) more.addEventListener('click', () => { state.showCount += 18; renderResults(); });
    $$('.show-message-button', elements.resultsContent).forEach((button) => button.addEventListener('click', () => openMessage(button.dataset.optionId)));
  }

  function messageForOption(option) {
    const reason = (elements.reasonInput.value || '').trim() || DEFAULT_REASON;
    const deadline = elements.deadlineSelect.value || '2';
    const intro = option.size === 2 ? `因為${reason}，希望與你調堂，詳情如下：` : `因為${reason}，希望安排以下同班連鎖調堂，詳情如下：`;
    const lines = option.legs.map((leg) => `${formatDate(leg.date)}${leg.day} ${periodLabel(leg.period)} ${leg.classCode} ${leg.from} > ${leg.to}；`);
    return `${intro}\n${lines.join('\n')}\n以便安排後續工作，看能否於這${deadline}天回覆。謝謝！`;
  }

  function openMessage(optionId) {
    const option = state.options.find((item) => item.id === optionId);
    if (!option) return;
    state.selectedOption = option;
    elements.messageSummary.innerHTML = `<b>${option.size}人同班調動 · ${esc(option.classCode)}</b><br>${option.legs.map((leg) => `${formatDate(leg.date)} ${leg.day} ${periodLabel(leg.period)}：${esc(leg.from)} → ${esc(leg.to)}`).join('<br>')}`;
    elements.messageText.textContent = messageForOption(option);
    showDialog(elements.messageDialog);
  }

  function showDialog(dialog) { if (!dialog) return; if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', ''); }
  function closeDialog(dialog) { if (!dialog) return; if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open'); }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const area = document.createElement('textarea'); area.value = text; area.style.position = 'fixed'; area.style.opacity = '0';
      document.body.appendChild(area); area.select(); document.execCommand('copy'); area.remove();
    }
  }

  let toastTimer = 0;
  function showToast(text) {
    elements.toast.textContent = text; elements.toast.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => elements.toast.classList.remove('show'), 2200);
  }

  function classifyAssignment(raw, red, period) {
    const text = clean(raw);
    if (!text) return { value: '', kind: 'empty', loadable: false, swappable: false, fallback: false, backupClass: null, red };
    const upper = text.toUpperCase().replace(/\s+/g, '');
    if (red && text.includes('/')) {
      const match = text.match(/([1-6][A-D])\s*\/\s*(B[12])/i);
      if (match) {
        const duty = match[2].toUpperCase();
        return { value: text, kind: duty.toLowerCase(), loadable: false, swappable: false, fallback: true, backupClass: match[1].toUpperCase(), red: true };
      }
    }
    if (red) return { value: text, kind: 'redBackup', loadable: false, swappable: false, fallback: false, backupClass: null, red: true, displayClass: text };
    if (upper === 'M') return { value: text, kind: 'meeting', loadable: false, swappable: false, fallback: true, backupClass: null, red: false };
    if (upper === 'B1') return { value: text, kind: 'backup1', loadable: false, swappable: false, fallback: true, backupClass: null, red: false };
    if (upper === 'B2') return { value: text, kind: 'backup2', loadable: false, swappable: false, fallback: true, backupClass: null, red: false };
    if (upper === 'FCM') return { value: text, kind: 'fcm', loadable: false, swappable: false, fallback: false, backupClass: null, red: false };
    if (text.includes(',') || /^[1-6][A-D]-[A-D]$/.test(upper)) return { value: text, kind: 'combined', loadable: true, swappable: false, fallback: false, backupClass: null, red: false };
    if (/^[1-6][A-D]$/.test(upper)) return { value: text, kind: 'class', loadable: true, swappable: true, fallback: false, backupClass: null, red: false, classCode: upper };
    return { value: text, kind: 'duty', loadable: false, swappable: false, fallback: false, backupClass: null, red: false };
  }

  function xmlDoc(text) { return new DOMParser().parseFromString(text, 'application/xml'); }

  async function readRedCells(buffer, sheetName) {
    if (!window.JSZip) return { red: new Set(), warning: '未能載入 Excel 樣式解析器。' };
    const zip = await JSZip.loadAsync(buffer);
    const stylesFile = zip.file('xl/styles.xml');
    if (!stylesFile) return { red: new Set(), warning: 'Excel 檔案沒有樣式資料。' };
    const styles = xmlDoc(await stylesFile.async('string'));
    const fonts = [...styles.getElementsByTagNameNS('*', 'font')];
    const redFontIds = new Set();
    fonts.forEach((font, index) => {
      const color = [...font.children].find((node) => node.localName === 'color');
      if (!color) return;
      const rgb = (color.getAttribute('rgb') || '').toUpperCase();
      if (rgb.endsWith('FF0000')) redFontIds.add(index);
    });
    const cellXfs = styles.getElementsByTagNameNS('*', 'cellXfs')[0];
    if (!cellXfs) return { red: new Set(), warning: 'Excel 樣式資料不完整。' };
    const redStyleIds = new Set();
    [...cellXfs.children].forEach((xf, index) => {
      if (redFontIds.has(Number(xf.getAttribute('fontId') || 0))) redStyleIds.add(index);
    });
    const workbookFile = zip.file('xl/workbook.xml');
    const relsFile = zip.file('xl/_rels/workbook.xml.rels');
    if (!workbookFile || !relsFile) return { red: new Set(), warning: 'Excel 工作表關係資料不完整。' };
    const workbook = xmlDoc(await workbookFile.async('string'));
    const rels = xmlDoc(await relsFile.async('string'));
    const sheet = [...workbook.getElementsByTagNameNS('*', 'sheet')].find((node) => (node.getAttribute('name') || '') === sheetName);
    if (!sheet) return { red: new Set(), warning: '找不到指定的 Excel 工作表。' };
    const relId = sheet.getAttribute('r:id') || sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const relationship = [...rels.getElementsByTagNameNS('*', 'Relationship')].find((node) => node.getAttribute('Id') === relId);
    if (!relationship) return { red: new Set(), warning: '找不到 Excel 工作表檔案。' };
    let target = relationship.getAttribute('Target') || '';
    if (target.startsWith('/')) target = target.slice(1);
    else if (!target.startsWith('xl/')) target = `xl/${target}`;
    const sheetFile = zip.file(target);
    if (!sheetFile) return { red: new Set(), warning: '未能讀取 Excel 工作表內容。' };
    const sheetDoc = xmlDoc(await sheetFile.async('string'));
    const red = new Set();
    for (const cell of sheetDoc.getElementsByTagNameNS('*', 'c')) {
      if (redStyleIds.has(Number(cell.getAttribute('s') || -1))) red.add((cell.getAttribute('r') || '').toUpperCase());
    }
    return { red, warning: '' };
  }

  async function parseWorkbook(file) {
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array', cellStyles: true, cellFormula: false, cellNF: false });
    const sheetName = wb.SheetNames.includes('課堂總表') ? '課堂總表' : wb.SheetNames[0];
    const ws = wb.Sheets[sheetName];
    if (!ws || !ws['!ref']) throw new Error('Excel 內找不到可用時間表。');
    const { red, warning: redWarning } = await readRedCells(buffer, sheetName);
    const range = XLSX.utils.decode_range(ws['!ref']);
    const getCell = (r, c) => ws[XLSX.utils.encode_cell({ r: r - 1, c: c - 1 })];
    const getValue = (r, c) => { const cell = getCell(r, c); return cell ? clean(cell.v) : ''; };
    const days = [], starts = [];
    for (let c = 1; c <= range.e.c; c += 1) {
      const value = getValue(2, c + 1);
      if (/^[AB][1-5]$/.test(value)) { days.push(value); starts.push(c + 1); }
    }
    if (days.length !== 10) throw new Error('課堂總表格式不符：找不到 A1 至 B5 十個循環日。');
    const periodOffsets = new Map();
    for (let c = starts[0]; c <= starts[0] + 12; c += 1) {
      const value = Number(getValue(3, c));
      if (Number.isInteger(value) && value >= 1 && value <= 9) periodOffsets.set(value, c - starts[0]);
    }
    if (periodOffsets.size !== 9) throw new Error('課堂總表格式不符：找不到第 1 至 9 節。');
    const teachers = [], assignments = [];
    for (let r = 4; r <= range.e.r + 1; r += 1) {
      const teacher = getValue(r, 1);
      if (!teacher) continue;
      if (teacher.includes('=') || teacher.length > 24) break;
      teachers.push(teacher);
      for (let d = 0; d < days.length; d += 1) {
        for (const [period, offset] of periodOffsets) {
          const c = starts[d] + offset, raw = getValue(r, c);
          if (!raw) continue;
          const cellAddress = XLSX.utils.encode_cell({ r: r - 1, c: c - 1 });
          const info = classifyAssignment(raw, red.has(cellAddress), period);
          assignments.push({ id: `${teacher}|${days[d]}|${period}`, teacher, day: days[d], period, ...info });
        }
      }
    }
    if (!teachers.length) throw new Error('Excel 內找不到教師資料。');
    return { teachers, days, periods: [1,2,3,4,5,6,7,8,9], assignments, timetableIssue: getValue(1, 127), redWarning };
  }

  function pdfTextItems(textContent) {
    return textContent.items.filter((item) => item && typeof item.str === 'string')
      .map((item) => ({ str: item.str.trim(), x: item.transform[4], y: item.transform[5] })).filter((item) => item.str);
  }

  function parsePDFCalendarItems(items, pageImage) {
    const allText = items.map((item) => item.str).join(' ');
    const compactText = allText.replace(/\s+/g, '');
    const yearMatch = compactText.match(/\((20\d{2})-(20\d{2})\)/);
    if (!yearMatch) throw new Error('H1 標題找不到學年，例如 Calendar (2026-2027)。');
    const y1 = Number(yearMatch[1]);
    const colsL = [81.5,109.9,138.3,166.6,194.9,223.3,251.7], colsR = [567.5,596.0,624.3,652.6,681.0,709.4,737.7];
    const boundsL = [71.4,99.7,128.1,156.4,184.8,213.1,241.5,268.8], boundsR = [557.5,585.8,614.1,642.5,670.9,699.2,727.7,754.9];
    const rows = new Map(), labels = new Map(), cells = new Map(), specials = [], markers = new Map();
    const keyFor = (side, y) => `${side}|${Math.round(y * 10) / 10}`;

    for (const item of items) {
      const side = item.x < 500 ? 'L' : 'R';
      const cols = side === 'L' ? colsL : colsR;
      const diffs = cols.map((col) => Math.abs(item.x - col));
      let ci = 0;
      for (let i = 1; i < diffs.length; i += 1) if (diffs[i] < diffs[ci]) ci = i;
      const cellMatch = item.str.match(/^(\d{1,2})(S|H)?(?:\s+([AB][1-5]))?$/);
      if (cellMatch && diffs[ci] <= 8 && item.y <= 532 && item.y >= 72) {
        const day = Number(cellMatch[1]);
        if (day >= 1 && day <= 31) {
          const key = keyFor(side, item.y);
          if (!rows.has(key)) rows.set(key, new Map());
          rows.get(key).set(ci, day);
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key).push({ ci, day, status: cellMatch[2] || null, y: item.y, key });
          if (cellMatch[3]) specials.push({ side, key, ci, day, cycleDay: cellMatch[3] });
        }
      }
      if ((item.str === 'S' || item.str === 'H') && diffs[ci] <= 20 && item.y <= 532 && item.y >= 72) {
        markers.set(`${side}|${keyFor(side, item.y)}|${ci}`, item.str);
      }
      if (/^\d{1,2}[AB]$/.test(item.str) && (item.x < 70 || (item.x > 530 && item.x < 560))) {
        labels.set(keyFor(item.x < 70 ? 'L' : 'R', item.y), item.str);
      }
      if (/^[AB][1-5]$/.test(item.str) && !(item.x < 70 || (item.x > 530 && item.x < 560))) {
        let nearest = null;
        for (const candidate of items) {
          if (!/^\d{1,2}$/.test(candidate.str) || Math.abs(candidate.y - item.y) >= 1.5) continue;
          if (candidate.x >= item.x || item.x - candidate.x >= 22) continue;
          const distance = Math.abs(candidate.x - item.x);
          if (!nearest || distance < nearest.distance) nearest = { distance, day: Number(candidate.str), y: candidate.y };
        }
        if (nearest) specials.push({ side, key: keyFor(side, nearest.y), ci, day: nearest.day, cycleDay: item.str });
      }
    }

    if (!rows.size) throw new Error('H1 內找不到日曆資料。');
    const firstSideRows = [...rows.entries()].filter(([key]) => key.startsWith('L|')).sort((a, b) => Number(b[0].split('|')[1]) - Number(a[0].split('|')[1]));
    if (!firstSideRows.length) throw new Error('H1 左頁找不到日曆資料。');
    const firstObs = firstSideRows[0][1];
    const base = new Date(Date.UTC(y1, 7, 30));
    let anchor = null;
    for (let delta = -20; delta <= 20; delta += 1) {
      const candidate = addDays(base, delta);
      let ok = true;
      for (const [ci, day] of firstObs) if (addDays(candidate, ci).getUTCDate() !== day) { ok = false; break; }
      if (ok) { anchor = candidate; break; }
    }
    if (!anchor) throw new Error('H1 起始週無法判斷。');

    let weekStart = anchor;
    const rowStarts = new Map(), dateCells = [];
    for (const side of ['L', 'R']) {
      const sideRows = [...rows.entries()].filter(([key]) => key.startsWith(`${side}|`)).sort((a, b) => Number(b[0].split('|')[1]) - Number(a[0].split('|')[1]));
      for (const [key, obs] of sideRows) {
        let chosen = null;
        for (let delta = 0; delta <= 56; delta += 1) {
          const candidate = addDays(weekStart, delta * 7);
          let ok = true;
          for (const [ci, day] of obs) if (addDays(candidate, ci).getUTCDate() !== day) { ok = false; break; }
          if (ok) { chosen = candidate; break; }
        }
        if (!chosen) continue;
        weekStart = chosen;
        rowStarts.set(key, chosen);
        for (const cell of cells.get(key) || []) dateCells.push({ date: isoFromUTC(addDays(chosen, cell.ci)), side, cell });
      }
    }

    const visibleDates = new Set(dateCells.map((entry) => entry.date));
    const bounds = { L: boundsL, R: boundsR };
    const background = new Map();

    function sampleBackground(entry) {
      const box = bounds[entry.side], ci = entry.cell.ci;
      const x0 = box[ci], x1 = box[ci + 1], y0 = entry.cell.y + 6, y1 = entry.cell.y - 7;
      const topLeft = pageImage.viewport.convertToViewportPoint(x0, y0);
      const bottomRight = pageImage.viewport.convertToViewportPoint(x1, y1);
      const left = Math.max(0, Math.floor(Math.min(topLeft[0], bottomRight[0])));
      const right = Math.min(pageImage.canvas.width, Math.ceil(Math.max(topLeft[0], bottomRight[0])));
      const top = Math.max(0, Math.floor(Math.min(topLeft[1], bottomRight[1])));
      const bottom = Math.min(pageImage.canvas.height, Math.ceil(Math.max(topLeft[1], bottomRight[1])));
      const width = Math.max(1, right - left), height = Math.max(1, bottom - top);
      const data = pageImage.context.getImageData(left, top, width, height).data;
      let yellow = 0, gray = 0, total = 0;
      for (let p = 0; p < data.length; p += 16) {
        const r = data[p], g = data[p + 1], b = data[p + 2];
        total += 1;
        if (r >= 245 && g >= 245 && b <= 30) yellow += 1;
        if (Math.abs(r - g) < 4 && Math.abs(g - b) < 4 && r >= 80 && r <= 248) gray += 1;
      }
      return { yellow: yellow / total > 0.5, gray: gray / total > 0.6 };
    }

    for (const entry of dateCells) background.set(entry.date, sampleBackground(entry));

    const calendar = new Map();
    for (const entry of dateCells) {
      calendar.set(entry.date, {
        cycleDay: null,
        special: false,
        status: entry.cell.status || markers.get(`${entry.side}|${entry.cell.key}|${entry.cell.ci}`),
        yellow: background.get(entry.date).yellow,
        gray: background.get(entry.date).gray,
      });
    }

    for (const [key, label] of labels) {
      const start = rowStarts.get(key);
      if (!start) continue;
      const ab = label.slice(-1);
      for (let i = 0; i < 5; i += 1) {
        const iso = isoFromUTC(addDays(start, i + 1));
        const entry = calendar.get(iso);
        if (entry) entry.cycleDay = `${ab}${i + 1}`;
      }
    }

    for (const special of specials) {
      const start = rowStarts.get(special.key);
      if (!start) continue;
      const iso = isoFromUTC(addDays(start, special.ci));
      const entry = calendar.get(iso);
      if (entry) {
        entry.cycleDay = special.cycleDay;
        entry.special = true;
      }
    }

    const visibleSorted = [...visibleDates].sort();
    const firstTwo = new Set(visibleSorted.slice(0, 2));
    const out = [], excluded = [];
    for (const [date, info] of [...calendar.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (!info.cycleDay) continue;
      const dt = parseISO(date);
      let reason = null;
      if (firstTwo.has(date)) reason = 'first2';
      else if (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) reason = 'weekend';
      else if (info.status === 'S' || info.status === 'H') reason = `status${info.status}`;
      else if (info.yellow) reason = 'yellow';
      else if (info.gray && !info.special) reason = 'grayExam';
      if (reason) { excluded.push({ date, cycleDay: info.cycleDay, reason }); continue; }
      out.push({ date, cycleDay: info.cycleDay, special: Boolean(info.special) });
    }

    return {
      calendar: out,
      meta: {
        start: isoFromUTC(anchor), years: [y1, Number(yearMatch[2])], special: specials.length,
        teachingDays: out.length, excluded,
      },
    };
  }

  async function parsePDFCalendar(file) {
    if (!window.pdfjsLib) throw new Error('PDF 解析器未能載入。');
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
    const buffer = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise;
    const page = await pdf.getPage(1);
    const textContent = await page.getTextContent();
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    await page.render({ canvasContext: context, viewport }).promise;
    return parsePDFCalendarItems(pdfTextItems(textContent), { viewport, canvas, context });
  }

  function composeSeasonData(workbook, calendar) {
    return {
      meta: {
        school: '上水鄉事委員會公益社中學', schoolEn: 'Shap Pat Heung Rural Committee Kung Yik She Secondary School',
        title: '調堂配對系統', schemaVersion: DATA_SCHEMA, timetableIssue: workbook.timetableIssue || '',
        sourceTimetable: elements.xlsxInput.files[0]?.name || 'data file.xlsx', sourceCalendar: elements.pdfInput.files[0]?.name || 'H1.pdf',
        generatedAt: localISODate(), teachers: workbook.teachers.length, calendarMeta: calendar.meta, redWarning: workbook.redWarning || '',
      },
      teachers: workbook.teachers, days: workbook.days, periods: workbook.periods,
      periodLabels: ['第一節','第二節','第三節','第四節','第五節','第六節','第七節','第八節','第九節'],
      assignments: workbook.assignments, calendar: calendar.calendar,
    };
  }

  async function applyUpdateFiles(xlsxFile, pdfFile) {
    if (!xlsxFile || !pdfFile) {
      elements.updateStatus.hidden = false; elements.updateStatus.className = 'update-status error';
      elements.updateStatus.textContent = '請同時選擇 Excel 課堂總表及 H1 校曆 PDF。'; return;
    }
    elements.applyUpdateButton.disabled = true; elements.updateStatus.hidden = false;
    elements.updateStatus.className = 'update-status'; elements.updateStatus.textContent = '正在整理課堂及校曆資料，請稍候…';
    try {
      const [workbook, calendar] = await Promise.all([parseWorkbook(xlsxFile), parsePDFCalendar(pdfFile)]);
      if (!calendar.calendar.length) throw new Error('H1 未能產生任何循環日。');
      const newData = composeSeasonData(workbook, calendar);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
      state.updateData = newData; setData(newData, '本機更新');
      elements.updateStatus.className = 'update-status success';
      elements.updateStatus.textContent = `更新完成：${newData.teachers.length} 位教師、${newData.assignments.length} 個安排、${newData.calendar.length} 個上課日。${workbook.redWarning || ''}`;
      elements.downloadDataButton.hidden = false;
      elements.applyUpdateButton.disabled = false;
    } catch (error) {
      console.error(error); elements.updateStatus.className = 'update-status error';
      elements.updateStatus.textContent = `更新失敗：${error.message || '資料格式無法讀取。'}`; elements.applyUpdateButton.disabled = false;
    }
  }

  async function processUpdate() {
    await applyUpdateFiles(elements.xlsxInput.files[0], elements.pdfInput.files[0]);
  }

  async function processFolderUpdate() {
    if (!location.protocol.startsWith('http')) {
      elements.updateStatus.hidden = false;
      elements.updateStatus.className = 'update-status error';
      elements.updateStatus.textContent = '直接開啟檔案時不能自動讀取資料夾，請使用上方兩個檔案選擇欄。';
      return;
    }
    elements.updateStatus.hidden = false;
    elements.updateStatus.className = 'update-status';
    elements.updateStatus.textContent = '正在讀取 data 資料夾內的課堂表及 H1 校曆…';
    try {
      const [xlsxResponse, pdfResponse] = await Promise.all([
        fetch('data/data file.xlsx', { cache: 'no-store' }),
        fetch('data/H1.pdf', { cache: 'no-store' }),
      ]);
      if (!xlsxResponse.ok || !pdfResponse.ok) throw new Error('data 資料夾內找不到 data file.xlsx 或 H1.pdf。');
      const xlsxFile = new File([await xlsxResponse.arrayBuffer()], 'data file.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const pdfFile = new File([await pdfResponse.arrayBuffer()], 'H1.pdf', { type: 'application/pdf' });
      await applyUpdateFiles(xlsxFile, pdfFile);
    } catch (error) {
      console.error(error);
      elements.updateStatus.className = 'update-status error';
      elements.updateStatus.textContent = `更新失敗：${error.message || '未能讀取資料夾檔案。'}`;
    }
  }

  function downloadDataFile() {
    const target = state.updateData || state.data;
    const content = `window.APP_DATA = ${JSON.stringify(target)};\n`;
    const blob = new Blob([content], { type: 'text/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob), anchor = document.createElement('a');
    anchor.href = url; anchor.download = 'data.js'; document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
  }

  function attachEvents() {
    $$('.mode-button').forEach((button) => button.addEventListener('click', () => setMode(button.dataset.mode)));
    elements.teacherSelect.addEventListener('change', onTeacherChange);
    elements.dateSelect.addEventListener('change', onDateChange);
    elements.searchButton.addEventListener('click', runSearch);
    elements.meetingTeacherSearch.addEventListener('input', renderMeetingTeacherList);
    elements.meetingTeacherList.addEventListener('change', (event) => {
      const checkbox = event.target.closest('input[type="checkbox"]');
      if (checkbox) toggleMeetingTeacher(checkbox.value, checkbox.checked);
    });
    elements.meetingSelectedChips.addEventListener('click', (event) => {
      const remove = event.target.closest('[data-remove-meeting-teacher]');
      if (remove) toggleMeetingTeacher(remove.dataset.removeMeetingTeacher, false);
    });
    elements.clearMeetingTeachers.addEventListener('click', () => {
      state.meetingTeachers = [];
      renderMeetingTeacherList();
      updateMeetingSelectionUI();
    });
    elements.meetingSearchButton.addEventListener('click', runMeetingSearch);
    elements.helpButton.addEventListener('click', () => showDialog(elements.helpDialog));
    elements.updateButton.addEventListener('click', () => showDialog(elements.updateDialog));
    elements.applyUpdateButton.addEventListener('click', processUpdate);
    elements.folderUpdateButton.addEventListener('click', processFolderUpdate);
    elements.downloadDataButton.addEventListener('click', downloadDataFile);
    elements.resetDataButton.addEventListener('click', () => {
      localStorage.removeItem(STORAGE_KEY); state.updateData = null; setData(window.APP_DATA, '內置資料');
      elements.updateStatus.hidden = false; elements.updateStatus.className = 'update-status success';
      elements.updateStatus.textContent = '已還原為系統內置資料。'; elements.downloadDataButton.hidden = true; elements.applyUpdateButton.disabled = false;
    });
    const refreshUpdateButton = () => { elements.applyUpdateButton.disabled = !(elements.xlsxInput.files[0] && elements.pdfInput.files[0]); };
    elements.xlsxInput.addEventListener('change', refreshUpdateButton);
    elements.pdfInput.addEventListener('change', refreshUpdateButton);
    elements.copyMessageButton.addEventListener('click', async () => { await copyText(elements.messageText.textContent); showToast('訊息已複製'); });
    document.addEventListener('click', (event) => {
      const closeTarget = event.target.closest('[data-close-dialog]');
      if (closeTarget) closeDialog(document.getElementById(closeTarget.dataset.closeDialog));
    });
    for (const dialog of [elements.helpDialog, elements.messageDialog, elements.updateDialog]) {
      dialog.addEventListener('click', (event) => {
        const rect = dialog.getBoundingClientRect();
        const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
        if (!inside) closeDialog(dialog);
      });
    }
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  function init() {
    const saved = loadSavedData(), initial = saved || window.APP_DATA;
    if (!initial) { elements.resultsContent.innerHTML = '<div class="inline-empty">找不到時間表資料，請使用「更新年度資料」載入 Excel 及 H1。</div>'; return; }
    attachEvents(); setData(initial, saved ? '本機更新' : '內置資料'); registerServiceWorker();
  }

  init();
})();
