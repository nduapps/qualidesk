/* QualiDesk – Timetable screens (Phase 2): postings, faculty schedule, departmental schedules, checks, exports, commands. */
(function () {
  'use strict';
  const U = window.AcadUtil, DB = window.AcadDB, SC = window.AcadSchedule, CMD = window.AcadCommands, CFG = window.ACAD_CONFIG;
  const A = window.AcadApp, ui = A.ui;
  const { t, $, $$, esc, toast } = ui;
  const S = () => ui.settings();
  const main = () => $('#main');
  const undoStacks = {};
  const view = { deptOnlyEmpty: false, preview: null };

  /* ---------- storage helpers ---------- */
  async function getP(id) { return DB.get('postings', id); }
  async function saveP(p, what) {
    p.updatedAt = new Date().toISOString();
    await DB.put('postings', p);
    if (what) await DB.log('Timetable: ' + what, p.name);
  }
  function snapshot(p) {
    const st = undoStacks[p.id] = undoStacks[p.id] || [];
    st.push(JSON.stringify(p));
    if (st.length > 25) st.shift();
  }
  async function undo(p) {
    const st = undoStacks[p.id] || [];
    if (!st.length) { toast(t('Nothing to undo.')); return null; }
    const prev = JSON.parse(st.pop());
    await DB.put('postings', prev); await DB.log('Timetable: undo', prev.name);
    toast(t('Undone'));
    return prev;
  }
  const enc = encodeURIComponent;
  const fmtD = (iso, p) => U.formatDate(iso, (p && p.dateFormat) || S().dateFormat);
  const dayLabel = (iso, p) => U.dayName(iso) + ' ' + fmtD(iso, p);
  function headBack(href, label) { return '<a class="back" href="' + href + '">‹ ' + esc(label) + '</a>'; }

  /* ---------- free-tier checks (only in the Play Store build) ---------- */
  function limitReached(kind, count) {
    if (!CFG.PREMIUM_ENFORCED || S().premium) return false;
    const lim = CFG.FREE_LIMITS[kind];
    if (lim != null && count >= lim) { toast(t('The free plan allows') + ' ' + lim + '. ' + t('Upgrade to add more.'), 4000); return true; }
    return false;
  }

  /* ---------- timetable home ---------- */
  async function timetable() {
    const list = (await DB.all('postings')).sort((a, b) => b.startDate.localeCompare(a.startDate));
    const today = U.todayISO();
    main().innerHTML = ui.tabs('teaching', '#/timetable') + '<h1>' + t('Lecture schedules') + '</h1>' +
      '<p class="small muted">' + t('Each posting has one faculty schedule (which department teaches when) and a schedule for every department (topics and lecturers).') + '</p>' +
      (list.length ? '<ul class="list">' + list.map((p) => {
        const end = SC.lastDate(p);
        const live = today >= p.startDate && today <= end;
        return '<li class="lecrow"><a class="grow" href="#/posting/' + p.id + '"><div class="strong">' + esc(p.name) + '</div><div class="small muted">' + esc([p.level, p.session, p.cohort].filter(Boolean).join(' · ')) + '</div>' +
          '<div class="small">' + esc(fmtD(p.startDate, p)) + ' – ' + esc(fmtD(end, p)) + ' · ' + p.weeks + ' ' + t('weeks') + '</div>' + (live ? '<span class="chip chip-green">' + t('Running now') + '</span>' : '') + '</a></li>';
      }).join('') + '</ul>' : '<div class="card"><p>' + t('No schedules yet. Import your current faculty timetable from Word or Excel, or start a new one.') + '</p></div>') +
      '<div class="grid2"><button class="btn" id="newp">' + t('New posting') + '</button><label class="btn ghost filebtn">' + t('Import faculty timetable') + '<input type="file" id="impfac" accept=".docx,.xlsx,.xls,.csv" hidden></label></div>' +
      '<p class="small muted">' + t('Import reads a Word table (Date, Hour, Content) like your current timetable, or an Excel/CSV sheet with those columns.') + '</p>';
    $('#newp').onclick = async () => {
      if (limitReached('facultySchedules', list.length)) return;
      const p = SC.newPosting(S(), { name: t('New posting') });
      await saveP(p, 'posting created'); location.hash = '#/posting/' + p.id + '/setup';
    };
    $('#impfac').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      if (limitReached('facultySchedules', list.length)) return;
      try {
        toast(t('Reading file…'));
        const { lines } = await readFile(f);
        const p = SC.postingFromLines(lines, S(), {});
        // details from the file name, e.g. "Faculty lecture schedule 2026_2027 SET 8"
        const fname = f.name.replace(/\.[a-z]+$/i, '').replace(/[_]+/g, ' ');
        const lv = /(\d{3})\s*level/i.exec(fname) || /\b(\d{3})L\b/i.exec(fname);
        const ses = /\b(20\d{2})\s*[-/ ]\s*(20\d{2})\b/.exec(fname);
        const set = /\b(set|cohort|batch|group)\s*(\d+)\b/i.exec(fname);
        if (lv) p.level = lv[1] + 'L';
        if (ses) p.session = ses[1] + '-' + ses[2];
        if (set) p.cohort = set[1].toUpperCase() + ' ' + set[2];
        const partName = (p.parts[0] && p.parts[0].code) || '';
        p.name = [partName, p.level, p.session, p.cohort].filter(Boolean).join(' ') || fname.replace(/^[0-9a-f]{6,}-/i, '').replace(/^\d+\.\s*/, '').slice(0, 60);
        await saveP(p, 'faculty timetable imported');
        toast(p.weeks + ' ' + t('weeks imported. Check the set-up.'), 4000);
        location.hash = '#/posting/' + p.id + '/setup';
      } catch (err) { console.error(err); toast(err.message || String(err), 5000); }
    };
  }

  async function readFile(f) {
    const buf = await f.arrayBuffer();
    if (/\.docx$/i.test(f.name)) {
      const { tables, paras } = await SC.readDocxTables(buf);
      const rows = [].concat(...tables);
      return { lines: SC.rowsToLines(rows, S()), paras };
    }
    await ui.need.xlsx();
    const wb = window.XLSX.read(buf, { type: 'array', cellDates: false, raw: false });
    const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: false });
    return { lines: SC.sheetRowsToLines(rows, S()), paras: [] };
  }

  /* ---------- posting overview ---------- */
  async function posting(params) {
    const p = await getP(params[0]);
    if (!p) { location.hash = '#/timetable'; return; }
    const sub = params[1];
    if (sub === 'setup') return setupView(p);
    if (sub === 'pattern') return patternView(p);
    if (sub === 'week') return weekView(p, +params[2] || currentWeekN(p));
    if (sub === 'dept') return deptView(p, decodeURIComponent(params[2] || ''));
    if (sub === 'checks') return checksView(p);
    const st = S();
    const depts = SC.deptsInPosting(p, st);
    const ch = SC.checks(p, await DB.all('postings'), st);
    const emptyBy = {}; ch.empty.forEach((e) => { emptyBy[e.dept] = (emptyBy[e.dept] || 0) + 1; });
    const ownBy = {};
    depts.forEach((d) => { let n = 0; SC.deptDates(p, d, st).forEach(({ iso }) => p.slots.forEach((s) => { if (SC.ownsSlot(SC.cellAt(p, iso, s, st), d)) n++; })); ownBy[d] = n; });
    main().innerHTML = headBack('#/timetable', t('Timetable')) + '<h1>' + esc(p.name) + '</h1>' +
      '<p class="small muted">' + esc([p.level, p.session, p.cohort].filter(Boolean).join(' · ')) + ' · ' + esc(fmtD(p.startDate, p)) + ' – ' + esc(fmtD(SC.lastDate(p), p)) + '</p>' +
      '<div class="card"><h2>' + t('Faculty schedule') + '</h2><div class="grid2">' +
      '<a class="btn" href="#/posting/' + p.id + '/week/' + currentWeekN(p) + '">' + t('Week view') + '</a><a class="btn ghost" href="#/posting/' + p.id + '/pattern">' + t('Weekly pattern') + '</a></div>' +
      exportButtons('fac') + '</div>' +
      '<div class="card"><h2>' + t('Departmental schedules') + '</h2>' +
      (depts.length ? '<ul class="list">' + depts.map((d) => {
        const total = ownBy[d] || 0, empty = emptyBy[d] || 0, done = total - empty;
        return '<li class="lecrow"><a class="grow" href="#/posting/' + p.id + '/dept/' + enc(d) + '"><div class="strong">' + esc(d) + '</div>' +
          '<div class="bar"><span style="width:' + (total ? Math.round(done / total * 100) : 0) + '%"></span></div><div class="small muted">' + done + ' ' + t('of') + ' ' + total + ' ' + t('slots filled') + '</div></a></li>';
      }).join('') + '</ul>' : '<p class="muted">' + t('No departments yet. Fill in the weekly pattern first.') + '</p>') + '</div>' +
      '<div class="card"><h2>' + t('Checks') + '</h2><div class="chips">' +
      '<span class="chip ' + (ch.clashes.length ? 'chip-red' : 'chip-green') + '">' + ch.clashes.length + ' ' + t('lecturer clashes') + '</span>' +
      '<span class="chip ' + (ch.orphans.length ? 'chip-red' : 'chip-green') + '">' + ch.orphans.length + ' ' + t('topics without a slot') + '</span>' +
      '<span class="chip ' + (ch.empty.length ? 'chip-amber' : 'chip-green') + '">' + ch.empty.length + ' ' + t('empty slots') + '</span></div>' +
      '<a class="btn ghost block" href="#/posting/' + p.id + '/checks">' + t('Open checks and lecturer workload') + '</a></div>' +
      '<div class="card"><h2>' + t('Combined timetable') + '</h2><p class="small muted">' + t('The faculty schedule with every department\'s topics and lecturers filled in.') + '</p>' + exportButtons('comb') + '</div>' +
      '<div class="grid2"><a class="btn ghost" href="#/posting/' + p.id + '/setup">' + t('Set-up') + '</a><button class="btn ghost" id="dupp">' + t('Copy as new posting') + '</button></div>' +
      '<button class="btn ghost danger block" id="delp">' + t('Delete this posting') + '</button>';
    bindExports(p, 'fac', 'faculty');
    bindExports(p, 'comb', 'combined');
    $('#dupp').onclick = async () => {
      if (limitReached('facultySchedules', (await DB.all('postings')).length)) return;
      const c = JSON.parse(JSON.stringify(p));
      c.id = U.uid(); c.name = p.name + ' (copy)'; c.entries = {}; c.exceptions = {}; c.holidays = []; c.createdAt = c.updatedAt = new Date().toISOString();
      c.startDate = U.weekStartOf(U.addDays(SC.lastDate(p), 7), 1);
      c.breaks = [];
      await saveP(c, 'posting copied'); toast(t('Copied. Topics, holidays and one-off changes were left out.'), 4000); location.hash = '#/posting/' + c.id + '/setup';
    };
    $('#delp').onclick = async () => {
      if (!confirm(t('Delete') + ' ' + p.name + '? ' + t('This removes its faculty and departmental schedules.'))) return;
      await DB.del('postings', p.id); await DB.log('Timetable: posting deleted', p.name); location.hash = '#/timetable';
    };
  }

  function currentWeekN(p) {
    const w = SC.weekOfDate(p, U.todayISO());
    return w ? w.n : 1;
  }

  function exportButtons(id) {
    return '<div class="grid2 tight exp"><button class="btn small ghost" data-exp="' + id + '" data-kind="pdf">' + t('PDF') + '</button><button class="btn small ghost" data-exp="' + id + '" data-kind="docx">' + t('Word') + '</button>' +
      '<button class="btn small ghost" data-exp="' + id + '" data-kind="xlsx">' + t('Excel') + '</button><button class="btn small ghost" data-exp="' + id + '" data-kind="share">' + t('Share PDF') + '</button></div>';
  }

  function bindExports(p, id, mode, dept) {
    $$('[data-exp="' + id + '"]').forEach((b) => b.onclick = async () => {
      try {
        toast(t('Preparing file…'));
        const model = SC.exportModel(p, S(), mode, dept);
        let blob, ext;
        if (b.dataset.kind === 'docx') { await ui.need.docx(); blob = await SC.docxBlob(model); ext = '.docx'; }
        else if (b.dataset.kind === 'xlsx') { await ui.need.xlsx(); blob = SC.xlsxBlob(model); ext = '.xlsx'; }
        else { await ui.need.pdf(); blob = SC.pdfBlob(model); ext = '.pdf'; }
        await DB.log('Timetable exported', model.name + ext);
        if (b.dataset.kind === 'share') await ui.shareFile(blob, model.name + ext, model.name); else ui.download(blob, model.name + ext);
      } catch (e) { console.error(e); toast(e.message || String(e), 5000); }
    });
  }

  /* ---------- set-up ---------- */
  async function setupView(p) {
    const st = S();
    const days = U.DAYS.map((d) => U.titleCase(d));
    const partRow = (x, i) => '<div class="card tight" data-part="' + i + '"><div class="grid2"><label class="fld"><span>' + t('Code') + '</span><input data-pf="code" value="' + esc(x.code) + '" placeholder="MED400"></label>' +
      '<label class="fld"><span>' + t('Title') + '</span><input data-pf="title" value="' + esc(x.title) + '"></label>' +
      '<label class="fld"><span>' + t('From week') + '</span><input type="number" min="1" data-pf="fromWeek" value="' + esc(x.fromWeek) + '"></label>' +
      '<label class="fld"><span>' + t('To week') + '</span><input type="number" min="1" data-pf="toWeek" value="' + esc(x.toWeek) + '"></label></div>' +
      '<button class="btn small ghost danger" data-delpart="' + i + '">' + t('Remove part') + '</button></div>';
    const slotRow = (x, i) => '<li data-slot="' + i + '" class="slotrow"><input type="time" data-sf="start" value="' + esc(x.start) + '" aria-label="' + t('Start') + '"><input type="time" data-sf="end" value="' + esc(x.end) + '" aria-label="' + t('End') + '">' +
      '<input data-sf="fixed" value="' + esc(x.fixed) + '" placeholder="' + t('Fixed text (e.g. Lunch Hour)') + '" aria-label="' + t('Fixed text') + '"><button class="btn small ghost danger" data-delslot="' + i + '" aria-label="' + t('Remove') + '">✕</button></li>';
    const brRow = (x, i) => '<div class="grid3" data-br="' + i + '"><input type="date" data-bf="from" value="' + esc(x.from) + '" aria-label="' + t('From') + '"><input type="date" data-bf="to" value="' + esc(x.to) + '" aria-label="' + t('To') + '"><input data-bf="label" value="' + esc(x.label) + '" placeholder="' + t('Christmas break') + '"><button class="btn small ghost danger" data-delbr="' + i + '">✕</button></div>';
    main().innerHTML = headBack('#/posting/' + p.id, p.name) + '<h1>' + t('Posting set-up') + '</h1>' +
      '<div class="card">' +
      '<label class="fld"><span>' + t('Name (for your list)') + '</span><input id="ps-name" value="' + esc(p.name) + '"></label>' +
      '<div class="grid2"><label class="fld"><span>' + esc(st.terms.level) + '</span><input id="ps-level" value="' + esc(p.level) + '" placeholder="400L"></label>' +
      '<label class="fld"><span>' + t('Session') + '</span><input id="ps-session" value="' + esc(p.session) + '" placeholder="2026-2027"></label>' +
      '<label class="fld"><span>' + t('Set / cohort') + '</span><input id="ps-cohort" value="' + esc(p.cohort) + '" placeholder="SET 8"></label>' +
      '<label class="fld"><span>' + t('Date style on the timetable') + '</span><select id="ps-df">' + ['DD.MM.YYYY', 'DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'].map((x) => '<option' + (x === p.dateFormat ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></label></div>' +
      '<label class="fld"><span>' + t('Title row on the printed timetable (leave empty to build it automatically)') + '</span><input id="ps-title" value="' + esc(p.title) + '" placeholder="' + esc(SC.titleFor(Object.assign({}, p, { title: '' }), st)) + '"></label>' +
      '<div class="grid2"><label class="fld"><span>' + t('First day of the posting') + '</span><input type="date" id="ps-start" value="' + esc(p.startDate) + '"></label>' +
      '<label class="fld"><span>' + t('Number of teaching weeks (breaks not counted)') + '</span><input type="number" min="1" max="60" id="ps-weeks" value="' + esc(p.weeks) + '"></label></div>' +
      '<fieldset><legend>' + t('Teaching days') + '</legend><div class="chips">' + days.map((d, i) => '<label class="check"><input type="checkbox" data-pd="' + i + '"' + (p.days.includes(i) ? ' checked' : '') + '> ' + d.slice(0, 3) + '</label>').join('') + '</div></fieldset></div>' +
      '<h2>' + t('Parts (week headings)') + '</h2><p class="small muted">' + t('Each part prints as "CODE-TITLE – WEEK n". Week numbers restart at 1 in each part.') + '</p>' +
      p.parts.map(partRow).join('') + '<button class="btn ghost small" id="addpart">' + t('Add part') + '</button>' +
      '<h2>' + t('Time slots') + '</h2><p class="small muted">' + t('A slot with fixed text (such as Lunch Hour) shows that text every day.') + '</p><ol class="slots">' + p.slots.map(slotRow).join('') + '</ol><button class="btn ghost small" id="addslot">' + t('Add slot') + '</button>' +
      '<h2>' + t('Breaks (not counted as weeks)') + '</h2>' + (p.breaks || []).map(brRow).join('') + '<button class="btn ghost small" id="addbr">' + t('Add break') + '</button>' +
      '<label class="fld"><span>' + t('Public holidays for this posting – one per line: YYYY-MM-DD Name (holidays in Settings also apply)') + '</span><textarea id="ps-hol" rows="3">' + esc((p.holidays || []).map((h) => h.date + ' ' + (h.name || '')).join('\n')) + '</textarea></label>' +
      '<label class="fld"><span>' + t('Teaching departments in this posting (one per line)') + '</span><textarea id="ps-depts" rows="5">' + esc((p.departments || []).join('\n')) + '</textarea><small class="muted">' + t('Used to work out which department owns each slot. Shared slots are written with "/" (e.g. Chemical Pathology/Anatomical Pathology).') + '</small></label>' +
      '<div class="sticky"><a class="btn ghost" href="#/posting/' + p.id + '">' + t('Back') + '</a><button class="btn" id="pssave">' + t('Save set-up') + '</button></div>';
    const collect = () => {
      p.name = $('#ps-name').value.trim() || p.name; p.level = $('#ps-level').value.trim(); p.session = $('#ps-session').value.trim(); p.cohort = $('#ps-cohort').value.trim();
      p.dateFormat = $('#ps-df').value; p.title = $('#ps-title').value.trim(); p.startDate = $('#ps-start').value || p.startDate; p.weeks = Math.max(1, +$('#ps-weeks').value || p.weeks);
      p.days = $$('[data-pd]').filter((c) => c.checked).map((c) => +c.dataset.pd);
      p.parts = $$('[data-part]').map((el) => { const o = {}; $$('[data-pf]', el).forEach((i) => { o[i.dataset.pf] = i.type === 'number' ? +i.value || 1 : i.value.trim(); }); return o; });
      const oldSlots = p.slots;
      p.slots = $$('[data-slot]').map((el, i) => { const o = { id: (oldSlots[+el.dataset.slot] || {}).id || ('s' + Date.now().toString(36) + i), label: (oldSlots[+el.dataset.slot] || {}).label || '' }; $$('[data-sf]', el).forEach((x) => { o[x.dataset.sf] = x.value.trim(); }); return o; }).filter((x) => x.start);
      p.slots.sort((a, b) => a.start.localeCompare(b.start));
      p.breaks = $$('[data-br]').map((el) => { const o = {}; $$('[data-bf]', el).forEach((x) => { o[x.dataset.bf] = x.value.trim(); }); return o; }).filter((b) => b.from && b.to);
      p.holidays = ui.lines($('#ps-hol').value).map((l) => { const m = /^(\d{4}-\d{2}-\d{2})\s*(.*)$/.exec(l); return m ? { date: m[1], name: m[2] || 'Public holiday' } : null; }).filter(Boolean);
      p.departments = ui.lines($('#ps-depts').value);
    };
    $('#addpart').onclick = () => { collect(); const last = p.parts[p.parts.length - 1] || { toWeek: 0 }; p.parts.push({ code: last.code || '', title: '', fromWeek: (+last.toWeek || 0) + 1, toWeek: p.weeks }); setupView(p); };
    $$('[data-delpart]').forEach((b) => b.onclick = () => { collect(); p.parts.splice(+b.dataset.delpart, 1); setupView(p); });
    $('#addslot').onclick = () => { collect(); const last = p.slots[p.slots.length - 1]; p.slots.push({ id: 's' + Date.now().toString(36), start: last ? last.end : '08:00', end: '', label: '', fixed: '' }); setupView(p); };
    $$('[data-delslot]').forEach((b) => b.onclick = () => { collect(); p.slots.splice(+b.dataset.delslot, 1); setupView(p); });
    $('#addbr').onclick = () => { collect(); p.breaks.push({ from: '', to: '', label: 'Break' }); setupView(p); };
    $$('[data-delbr]').forEach((b) => b.onclick = () => { collect(); p.breaks.splice(+b.dataset.delbr, 1); setupView(p); });
    $('#pssave').onclick = async () => {
      snapshot(await getP(p.id) || p);
      collect();
      if (!p.days.length) { toast(t('Choose at least one teaching day.')); return; }
      await saveP(p, 'set-up saved'); toast(t('Saved')); location.hash = '#/posting/' + p.id;
    };
  }

  /* ---------- weekly pattern (faculty) ---------- */
  async function patternView(p) {
    const st = S();
    const depts = SC.deptList(st, p);
    const opts = depts.concat(['SELF STUDY', 'REVISION']).map((d) => '<option value="' + esc(String(d).toUpperCase()) + '">').join('');
    main().innerHTML = headBack('#/posting/' + p.id, p.name) + '<h1>' + t('Weekly pattern') + '</h1>' +
      '<p class="small muted">' + t('What each department teaches in a normal week. Leave a slot empty to continue the subject above it. Use "/" for a shared slot. One-off changes are made in Week view.') + '</p>' +
      commandBar() +
      '<datalist id="dl-subj">' + opts + '</datalist>' +
      p.days.map((wd) => '<div class="card"><h2>' + esc(U.titleCase(U.DAYS[wd])) + '</h2>' + p.slots.map((s) => {
        if (s.fixed) return '<div class="slotline fixed"><span class="hour">' + esc(SC.slotLabel(s)) + '</span><span>' + esc(s.fixed) + '</span></div>';
        const c = ((p.pattern || {})[wd] || {})[s.id] || {};
        return '<label class="slotline"><span class="hour">' + esc(SC.slotLabel(s)) + '</span><input list="dl-subj" data-pat="' + wd + '|' + s.id + '" value="' + esc(c.text || '') + '" placeholder="' + t('(continues above)') + '"></label>';
      }).join('') + '</div>').join('') +
      '<div class="sticky"><a class="btn ghost" href="#/posting/' + p.id + '">' + t('Back') + '</a><button class="btn" id="patsave">' + t('Save pattern') + '</button></div>';
    bindCommandBar(p, { view: 'pattern' });
    $('#patsave').onclick = async () => {
      snapshot(p);
      p.pattern = {};
      $$('[data-pat]').forEach((i) => { const [wd, sid] = i.dataset.pat.split('|'); const v = i.value.trim(); if (v) { p.pattern[wd] = p.pattern[wd] || {}; p.pattern[wd][sid] = { text: v, lecturer: '' }; } });
      // new subject names become teaching departments automatically
      const known = new Set(SC.deptList(S(), p).map(U.norm));
      Object.values(p.pattern).forEach((d) => Object.values(d).forEach((c) => c.text.split('/').forEach((x) => { const v = x.trim(); if (v && !/self study|revision|exam|break|holiday/i.test(v) && !known.has(U.norm(v))) { p.departments.push(U.titleCase(v)); known.add(U.norm(v)); } })));
      await saveP(p, 'weekly pattern saved'); toast(t('Saved')); location.hash = '#/posting/' + p.id;
    };
  }

  /* ---------- week view (faculty, with departments' topics) ---------- */
  async function weekView(p, n) {
    const st = S();
    const weeks = SC.weekList(p).filter((w) => !w.isBreak);
    const w = weeks.find((x) => x.n === n) || weeks[0];
    if (!w) { location.hash = '#/posting/' + p.id + '/setup'; return; }
    const dates = SC.weekDates(p, w);
    const editing = view.editCell;
    const srcChip = (c) => c.kind === 'exception' ? '<span class="chip chip-blue small">' + t('this date only') + '</span>' : c.kind === 'holiday' ? '<span class="chip chip-red small">' + t('holiday') + '</span>' : c.source === 'department' ? '<span class="chip chip-green small">' + esc(c.dept) + '</span>' : '';
    main().innerHTML = headBack('#/posting/' + p.id, p.name) + '<h1>' + esc(SC.weekHeading(p, w)) + '</h1>' +
      '<div class="weekbar"><a class="btn small ghost" href="#/posting/' + p.id + '/week/' + Math.max(1, w.n - 1) + '" aria-label="' + t('Previous week') + '">‹</a><span class="weeklabel">' + t('Week') + ' ' + w.n + ' · ' + esc(fmtD(dates[0], p)) + ' – ' + esc(fmtD(dates[dates.length - 1], p)) + '</span>' +
      '<a class="btn small ghost" href="#/posting/' + p.id + '/week/' + Math.min(weeks.length, w.n + 1) + '" aria-label="' + t('Next week') + '">›</a></div>' +
      commandBar() +
      dates.map((iso) => {
        const hol = SC.holidayOn(p, iso, st);
        return '<div class="card"><div class="cardhead"><h2>' + esc(dayLabel(iso, p)) + '</h2><label class="check small"><input type="checkbox" data-hol="' + iso + '"' + (hol ? ' checked' : '') + (hol && !(p.holidays || []).some((h) => h.date === iso) ? ' disabled title="' + t('Set in Settings') + '"' : '') + '> ' + t('Public holiday') + '</label></div>' +
          p.slots.map((s) => {
            const c = SC.combinedAt(p, iso, s, st);
            const k = iso + '|' + s.id;
            if (editing === k) {
              const exc = ((p.exceptions || {})[iso] || {})[s.id];
              return '<div class="slotedit"><div class="hour strong">' + esc(SC.slotLabel(s)) + '</div>' +
                '<label class="fld"><span>' + t('Faculty entry for this slot') + '</span><input id="ce-text" list="dl-subj2" value="' + esc(c.kind === 'holiday' ? '' : c.text) + '"></label>' +
                '<label class="fld"><span>' + t('Lecturer (optional, e.g. All Staff for exams)') + '</span><input id="ce-lect" value="' + esc(exc ? exc.lecturer : (c.lecturer || '')) + '"></label>' +
                '<label class="check small"><input type="checkbox" id="ce-every"> ' + t('Change it for every week (weekly pattern)') + '</label>' +
                '<div class="grid2"><button class="btn small ghost" id="ce-cancel">' + t('Cancel') + '</button><button class="btn small" id="ce-save">' + t('Save') + '</button></div>' +
                (exc ? '<button class="btn small ghost block" id="ce-reset">' + t('Undo one-off change (use weekly pattern)') + '</button>' : '') + '</div>';
            }
            const text = c.source === 'department' ? c.topic : (c.cont ? '↳ ' + c.text : c.text);
            return '<button class="slotline' + (s.fixed ? ' fixed' : '') + (c.kind === 'holiday' ? ' holiday' : '') + '" data-cell="' + k + '"' + (s.fixed ? ' disabled' : '') + '><span class="hour">' + esc(SC.slotLabel(s)) + '</span><span class="grow">' + esc(text || '—') +
              (c.lecturer ? '<span class="small muted"> · ' + esc(c.lecturer) + '</span>' : '') + ' ' + srcChip(c) + '</span></button>';
          }).join('') + '</div>';
      }).join('') +
      '<datalist id="dl-subj2">' + SC.deptList(st, p).concat(['SELF STUDY', 'REVISION', 'END OF POSTING EXAM']).map((d) => '<option value="' + esc(String(d).toUpperCase()) + '">').join('') + '</datalist>' +
      '<p class="small muted">' + t('Tap a slot to change it for that date only. Department topics are entered in each department\'s schedule.') + '</p>';
    bindCommandBar(p, { view: 'week', weekN: w.n });
    $$('[data-cell]').forEach((b) => b.onclick = () => { view.editCell = b.dataset.cell; weekView(p, w.n); });
    const cancel = $('#ce-cancel'); if (cancel) cancel.onclick = () => { view.editCell = null; weekView(p, w.n); };
    const save = $('#ce-save');
    if (save) save.onclick = async () => {
      const [iso, sid] = view.editCell.split('|');
      const text = $('#ce-text').value.trim(), lect = $('#ce-lect').value.trim();
      snapshot(p);
      if ($('#ce-every').checked) {
        const wd = U.fromISO(iso).getDay();
        p.pattern[wd] = p.pattern[wd] || {};
        if (text) p.pattern[wd][sid] = { text, lecturer: '' }; else delete p.pattern[wd][sid];
        if (p.exceptions[iso]) delete p.exceptions[iso][sid];
      } else {
        p.exceptions[iso] = p.exceptions[iso] || {};
        p.exceptions[iso][sid] = { text: text || ' ', lecturer: lect };
      }
      view.editCell = null;
      await saveP(p, 'slot changed ' + iso); weekView(p, w.n);
    };
    const reset = $('#ce-reset');
    if (reset) reset.onclick = async () => { const [iso, sid] = view.editCell.split('|'); snapshot(p); delete p.exceptions[iso][sid]; if (!Object.keys(p.exceptions[iso]).length) delete p.exceptions[iso]; view.editCell = null; await saveP(p, 'one-off change removed'); weekView(p, w.n); };
    $$('[data-hol]').forEach((c) => c.onchange = async () => {
      snapshot(p);
      const iso = c.dataset.hol;
      p.holidays = (p.holidays || []).filter((h) => h.date !== iso);
      if (c.checked) p.holidays.push({ date: iso, name: 'Public holiday' });
      await saveP(p, (c.checked ? 'holiday added ' : 'holiday removed ') + iso); weekView(p, w.n);
    });
  }

  /* ---------- departmental schedule ---------- */
  async function deptView(p, dept) {
    const st = S();
    if (!dept) { location.hash = '#/posting/' + p.id; return; }
    const dates = SC.deptDates(p, dept, st);
    const sig = SC.signatureFor(p, dept, st);
    // free plan: one departmental schedule
    const filledDepts = Object.keys(p.entries || {}).filter((d) => Object.keys(p.entries[d]).length);
    const readOnly = CFG.PREMIUM_ENFORCED && !st.premium && filledDepts.length >= CFG.FREE_LIMITS.departmentSchedules && !filledDepts.some((d) => U.norm(d) === U.norm(dept));
    const lecturers = new Set();
    Object.values(p.entries || {}).forEach((d) => Object.values(d).forEach((e) => { if (e.lecturer) lecturers.add(e.lecturer); }));
    let lastWeek = null, emptyCount = 0;
    const body = dates.map(({ iso, week }) => {
      let head = '';
      if (week !== lastWeek) { head = '<h2 class="weekhead">' + esc(SC.weekHeading(p, week)) + '</h2>'; lastWeek = week; }
      const rows = p.slots.map((s) => {
        const c = SC.cellAt(p, iso, s, st);
        if (SC.ownsSlot(c, dept)) {
          const e = SC.entry(p, dept, iso, s) || {};
          const empty = !e.topic || !e.lecturer;
          if (empty) emptyCount++;
          if (view.deptOnlyEmpty && !empty) return '';
          return '<div class="slotedit' + (empty ? ' emptyslot' : '') + '"><div class="hour strong">' + esc(SC.slotLabel(s)) + '</div>' +
            '<textarea rows="2" data-topic="' + iso + '|' + s.id + '" placeholder="' + t('Topic') + '" aria-label="' + t('Topic') + ' ' + esc(SC.slotLabel(s)) + '">' + esc(e.topic || '') + '</textarea>' +
            '<input data-lect="' + iso + '|' + s.id + '" list="dl-lect" value="' + esc(e.lecturer || '') + '" placeholder="' + t('Lecturer') + '" aria-label="' + t('Lecturer') + '"></div>';
        }
        if (view.deptOnlyEmpty) return '';
        return '<div class="slotline ' + (c.kind === 'fixed' ? 'fixed' : c.kind === 'holiday' ? 'holiday' : 'readonly') + '"><span class="hour">' + esc(SC.slotLabel(s)) + '</span><span class="grow">' + esc(c.cont ? '↳ ' + c.text : (c.text || '—')) + (c.lecturer ? ' · ' + esc(c.lecturer) : '') + '</span></div>';
      }).join('');
      if (!rows) return head;
      return head + '<div class="card"><h3>' + esc(dayLabel(iso, p)) + '</h3>' + rows + '</div>';
    }).join('');
    main().innerHTML = headBack('#/posting/' + p.id, p.name) + '<h1>' + esc(dept) + '</h1>' +
      '<p class="small muted">' + dates.length + ' ' + t('teaching days') + ' · ' + emptyCount + ' ' + t('slots still need a topic or lecturer') + '</p>' +
      commandBar() +
      '<div class="toolbar"><label class="check small"><input type="checkbox" id="onlyempty"' + (view.deptOnlyEmpty ? ' checked' : '') + '> ' + t('Show only slots still to fill') + '</label></div>' +
      '<datalist id="dl-lect">' + Array.from(lecturers).sort().map((l) => '<option value="' + esc(l) + '">').join('') + '</datalist>' +
      (body || '<div class="card"><p class="muted">' + t('This department has no slots in the faculty schedule.') + '</p></div>') +
      '<div class="card"><h2>' + t('Signed by') + '</h2><div class="grid2"><label class="fld"><span>' + t('Name') + '</span><input id="sg-name" value="' + esc(sig.name || '') + '"></label><label class="fld"><span>' + t('Title') + '</span><input id="sg-title" value="' + esc(sig.title || '') + '"></label></div></div>' +
      '<div class="card"><h2>' + t('Export') + '</h2>' + exportButtons('dep') +
      '<label class="btn ghost filebtn block">' + t('Import this department\'s schedule (Word/Excel)') + '<input type="file" id="impdep" accept=".docx,.xlsx,.xls,.csv" hidden></label></div>';
    bindCommandBar(p, { view: 'department', dept });
    bindExports(p, 'dep', 'department', dept);
    if (readOnly) { $$('[data-topic],[data-lect],#impdep').forEach((x) => { x.disabled = true; }); main().insertAdjacentHTML('afterbegin', '<div class="card warn"><p>' + t('The free plan includes one departmental schedule. Upgrade to fill in more departments.') + '</p></div>'); }
    $('#onlyempty').onchange = (e) => { view.deptOnlyEmpty = e.target.checked; deptView(p, dept); };
    let pending = null;
    const saveSoon = () => { clearTimeout(pending); pending = setTimeout(async () => { await saveP(p); }, 400); };
    const slotById = {}; p.slots.forEach((s) => { slotById[s.id] = s; });
    const onEdit = (el) => {
      const [iso, sid] = (el.dataset.topic || el.dataset.lect).split('|');
      const s = slotById[sid];
      const e = SC.entry(p, dept, iso, s) || {};
      if (!view.snapTaken) { snapshot(p); view.snapTaken = true; setTimeout(() => { view.snapTaken = false; }, 15000); }
      SC.setEntry(p, dept, iso, s, { topic: el.dataset.topic ? el.value.trim() : e.topic, lecturer: el.dataset.lect ? el.value.trim() : e.lecturer, venue: e.venue });
      el.closest('.slotedit').classList.toggle('emptyslot', !((SC.entry(p, dept, iso, s) || {}).topic && (SC.entry(p, dept, iso, s) || {}).lecturer));
      saveSoon();
    };
    $$('[data-topic],[data-lect]').forEach((el) => { el.onchange = () => onEdit(el); });
    const saveSig = async () => { p.signatures = p.signatures || {}; p.signatures[dept] = { name: $('#sg-name').value.trim(), title: $('#sg-title').value.trim() }; await saveP(p); };
    $('#sg-name').onchange = saveSig; $('#sg-title').onchange = saveSig;
    $('#impdep').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        toast(t('Reading file…'));
        const { lines, paras } = await readFile(f);
        const guess = SC.guessDepartment(paras, lines, S(), p);
        if (guess && U.norm(guess) !== U.norm(dept) && !confirm(t('This file looks like the') + ' ' + guess + ' ' + t('schedule. Import it into') + ' ' + dept + '?')) return;
        snapshot(p);
        const r = SC.importDepartment(p, dept, lines, S());
        const sigLine = paras.findIndex((x) => /\b(hod|head)\b/i.test(x));
        if (sigLine > 0) { p.signatures = p.signatures || {}; p.signatures[dept] = { name: paras[sigLine - 1], title: paras[sigLine] }; }
        await saveP(p, dept + ' schedule imported');
        toast(r.placed + ' ' + t('slots filled') + (r.outside ? ', ' + r.outside + ' ' + t('outside this department\'s slots (see Checks)') : ''), 5000);
        deptView(p, dept);
      } catch (err) { console.error(err); toast(err.message || String(err), 5000); }
    };
  }

  /* ---------- checks ---------- */
  async function checksView(p) {
    const st = S();
    const all = await DB.all('postings');
    const ch = SC.checks(p, all, st);
    const nameOf = (id) => (all.find((x) => x.id === id) || {}).name || '';
    const sl = (id) => SC.slotLabel(p.slots.find((s) => s.id === id) || {});
    const emptyBy = {}; ch.empty.forEach((e) => { (emptyBy[e.dept] = emptyBy[e.dept] || []).push(e); });
    main().innerHTML = headBack('#/posting/' + p.id, p.name) + '<h1>' + t('Checks') + '</h1>' +
      '<div class="card"><h2>' + t('Lecturer clashes') + ' (' + ch.clashes.length + ')</h2>' + (ch.clashes.length ? '<ul class="list small">' + ch.clashes.map((c) =>
        '<li><strong>' + esc(c.lecturer) + '</strong> · ' + esc(dayLabel(c.date, p)) + '<br>' + esc(c.a.department) + ' ' + esc(U.displayRange(c.a.start, c.a.end, st.time24)) + (c.a.postingId !== p.id ? ' (' + esc(nameOf(c.a.postingId)) + ')' : '') +
        ' ↔ ' + esc(c.b.department) + ' ' + esc(U.displayRange(c.b.start, c.b.end, st.time24)) + (c.b.postingId !== p.id ? ' (' + esc(nameOf(c.b.postingId)) + ')' : '') + '</li>').join('') + '</ul>' : '<p class="muted">' + t('No clashes.') + '</p>') + '</div>' +
      '<div class="card"><h2>' + t('Topics without a slot') + ' (' + ch.orphans.length + ')</h2><p class="small muted">' + t('These topics were entered for a slot that no longer belongs to the department (the faculty schedule changed). Re-enter them in a free slot, then remove them here.') + '</p>' +
      (ch.orphans.length ? '<ul class="list small">' + ch.orphans.map((o, i) => '<li class="lecrow"><div class="grow"><strong>' + esc(o.dept) + '</strong> · ' + esc(dayLabel(o.iso, p)) + ' ' + esc(sl(o.slotId)) + '<br>' + esc(o.entry.topic) + (o.entry.lecturer ? ' – ' + esc(o.entry.lecturer) : '') + '<br><span class="muted">' + t('Slot now') + ': ' + esc(o.now) + '</span></div><button class="btn small ghost danger" data-delorph="' + i + '">' + t('Remove') + '</button></li>').join('') + '</ul>' : '<p class="muted">' + t('None.') + '</p>') + '</div>' +
      '<div class="card"><h2>' + t('Empty slots') + ' (' + ch.empty.length + ')</h2>' + (ch.empty.length ? Object.keys(emptyBy).map((d) => '<details><summary><strong>' + esc(d) + '</strong> – ' + emptyBy[d].length + '</summary><ul class="list small">' +
        emptyBy[d].slice(0, 60).map((e) => '<li>' + esc(dayLabel(e.iso, p)) + ' ' + esc(SC.slotLabel(e.slot)) + ' – ' + t('needs') + ' ' + t(e.missing) + '</li>').join('') + '</ul><a class="btn small ghost" href="#/posting/' + p.id + '/dept/' + enc(d) + '">' + t('Fill in') + ' ' + esc(d) + '</a></details>').join('') : '<p class="muted">' + t('All slots are filled.') + '</p>') + '</div>' +
      '<div class="card"><h2>' + t('Lecturer workload') + '</h2>' + (ch.workload.length ? '<table class="tbl"><thead><tr><th>' + t('Lecturer') + '</th><th>' + t('Slots') + '</th><th>' + t('Hours') + '</th></tr></thead><tbody>' +
        ch.workload.map((w) => '<tr><td>' + esc(w.lecturer) + '<div class="small muted">' + esc(w.depts) + '</div></td><td>' + w.slots + '</td><td>' + w.hours + '</td></tr>').join('') + '</tbody></table><p class="small muted">' + t('The same person written in different ways (e.g. "DR JAMILA" and "Dr Jamila Mohammed") is counted separately. Use "replace … with …" to make names consistent.') + '</p>' : '<p class="muted">' + t('No lecturers entered yet.') + '</p>') + '</div>';
    $$('[data-delorph]').forEach((b) => b.onclick = async () => {
      const o = ch.orphans[+b.dataset.delorph];
      snapshot(p); delete p.entries[o.dept][o.iso + '|' + o.slotId];
      await saveP(p, 'orphan topic removed'); checksView(p);
    });
  }

  /* ---------- command bar (voice and typed commands) ---------- */
  function commandBar() {
    const hasVoice = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    return '<div class="cmdbar card"><div class="cmdrow">' +
      (hasVoice ? '<button class="btn mic" id="cmd-mic" aria-label="' + t('Speak a command') + '">🎤</button>' : '') +
      '<input id="cmd-text" placeholder="' + t('Type or speak a command') + '" aria-label="' + t('Command') + '" autocomplete="off">' +
      '<button class="btn" id="cmd-run">' + t('Go') + '</button></div>' +
      '<div class="cmdlinks"><button class="linkbtn" id="cmd-ex">' + t('Examples') + '</button><button class="linkbtn" id="cmd-undo">' + t('Undo last change') + '</button></div>' +
      '<div id="cmd-out"></div></div>';
  }

  function bindCommandBar(p, ctxBase) {
    const out = $('#cmd-out');
    const run = async (text) => {
      const ctx = Object.assign({ posting: p, settings: S() }, ctxBase);
      const r = CMD.parse(text, ctx);
      if (!r.ok) { out.innerHTML = '<p class="small warntext">' + esc(t(r.error)) + '</p>'; return; }
      if (r.undo) { const prev = await undo(p); if (prev) A.ui.route(); return; }
      if (r.nav) {
        if (r.nav.view === 'department') location.hash = '#/posting/' + p.id + '/dept/' + enc(r.nav.dept);
        else if (r.nav.view === 'week') location.hash = '#/posting/' + p.id + '/week/' + r.nav.weekN;
        else location.hash = '#/posting/' + p.id + '/week/' + (ctxBase.weekN || currentWeekN(p));
        return;
      }
      out.innerHTML = '<div class="preview"><p class="small strong">' + t('Check the change') + ':</p><ul class="list small">' + r.change.summary.map((x) => '<li><strong>' + esc(x.label) + '</strong><br><span class="muted">' + esc(x.before) + '</span> → ' + esc(x.after) + '</li>').join('') + '</ul>' +
        '<div class="grid2"><button class="btn small ghost" id="cmd-no">' + t('Cancel') + '</button><button class="btn small" id="cmd-yes">' + t('Confirm') + '</button></div></div>';
      $('#cmd-no').onclick = () => { out.innerHTML = ''; };
      $('#cmd-yes').onclick = async () => {
        snapshot(p);
        r.change.apply(p);
        await saveP(p, 'command: ' + text);
        toast(t('Done')); A.ui.route();
      };
    };
    $('#cmd-run').onclick = () => run($('#cmd-text').value);
    $('#cmd-text').onkeydown = (e) => { if (e.key === 'Enter') run($('#cmd-text').value); };
    $('#cmd-ex').onclick = () => {
      out.innerHTML = '<ul class="list small examples">' + CMD.EXAMPLES.map((x) => '<li><button class="linkbtn" data-ex="' + esc(x) + '">' + esc(x) + '</button></li>').join('') + '</ul>';
      $$('[data-ex]').forEach((b) => b.onclick = () => { $('#cmd-text').value = b.dataset.ex; $('#cmd-text').focus(); });
    };
    $('#cmd-undo').onclick = async () => { const prev = await undo(p); if (prev) A.ui.route(); };
    const mic = $('#cmd-mic');
    if (mic) mic.onclick = () => {
      if (!navigator.onLine) { toast(t('Voice needs the internet on most phones. Type the command instead.'), 4000); $('#cmd-text').focus(); return; }
      if (voiceLimitReached()) return;
      const R = window.SpeechRecognition || window.webkitSpeechRecognition;
      const rec = new R();
      rec.lang = S().voiceLocale || S().spelling || 'en-GB';
      rec.interimResults = false; rec.maxAlternatives = 1;
      mic.classList.add('listening'); mic.textContent = '…';
      rec.onresult = (ev) => { const txt = ev.results[0][0].transcript; $('#cmd-text').value = txt; countVoice(); run(txt); };
      rec.onerror = (ev) => { toast(ev.error === 'not-allowed' ? t('Allow microphone access for QualiDesk in Chrome settings.') : t('Voice not available now. Type the command instead.'), 4000); };
      rec.onend = () => { mic.classList.remove('listening'); mic.textContent = '🎤'; };
      try { rec.start(); } catch (e) { mic.classList.remove('listening'); mic.textContent = '🎤'; }
    };
  }

  function voiceLimitReached() {
    if (!CFG.PREMIUM_ENFORCED || S().premium) return false;
    const u = S().voiceUsage || {}, month = U.todayISO().slice(0, 7);
    if (u.month === month && u.count >= CFG.FREE_LIMITS.voiceCommandsPerMonth) { toast(t('Free voice commands used up this month. Typed commands still work.'), 4000); return true; }
    return false;
  }
  async function countVoice() {
    const s = S(), month = U.todayISO().slice(0, 7);
    s.voiceUsage = s.voiceUsage && s.voiceUsage.month === month ? { month, count: s.voiceUsage.count + 1 } : { month, count: 1 };
    await ui.saveSettings();
  }

  A.addRoute('timetable', timetable);
  A.addRoute('posting', posting, 'timetable');
})();
