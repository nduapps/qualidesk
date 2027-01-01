/* QualiDesk – Phase 4: makeup class tracker (linked to NCRs), term roll-over, reminders, app lock, accessibility. */
(function () {
  'use strict';
  const U = window.AcadUtil, DB = window.AcadDB, R = window.AcadReports, CFG = window.ACAD_CONFIG;
  const A = window.AcadApp, ui = A.ui;
  const { t, $, $$, esc, toast } = ui;
  const S = () => ui.settings();
  const main = () => $('#main');
  const view = { filter: 'todo', edit: null };

  const MS = {
    pending: { label: 'To schedule', cls: 'chip-amber' },
    scheduled: { label: 'Scheduled', cls: 'chip-blue' },
    held: { label: 'Held', cls: 'chip-green' },
    notheld: { label: 'Not held', cls: 'chip-red' },
    waived: { label: 'Waived', cls: 'chip-grey' }
  };
  const fmt = (iso) => iso ? U.formatDate(iso, S().dateFormat) : '';
  const sameLevel = (a, b) => { const da = U.digits(a), db = U.digits(b); return da && db ? da === db : U.norm(a) === U.norm(b); };
  const status = (l) => l.makeupStatus || 'pending';

  /* ---------- makeup logic ---------- */
  function targetFor(l, ncr) {
    if (ncr && ncr.fields && ncr.fields.target) return ncr.fields.target;
    return U.addDays(l.date, (S().reminders || {}).makeupDays || 14);
  }
  function isOverdue(l, ncr) { return status(l) === 'pending' && targetFor(l, ncr) < U.todayISO(); }
  function needsConfirm(l) { return status(l) === 'scheduled' && l.makeupDate && l.makeupDate < U.todayISO(); }

  // Keep the NCR in step with its makeup classes.
  async function syncNcr(ncrId) {
    if (!ncrId) return;
    const n = await DB.get('ncrs', ncrId);
    if (!n) return;
    const lecs = (await Promise.all((n.lectureIds || []).map((id) => DB.get('lectures', id)))).filter(Boolean);
    if (!lecs.length) return;
    const st = S().ncr.statuses;
    const OPEN = st[0], PROG = st[1] || st[0], CLOSED = st[st.length - 1];
    const sts = lecs.map(status);
    let next = n.status;
    const done = sts.every((x) => x === 'held' || x === 'waived') && sts.some((x) => x === 'held' || x === 'waived');
    if (done) next = CLOSED;
    else if (sts.some((x) => x === 'scheduled' || x === 'held')) next = PROG;
    else if (n.status === CLOSED) next = OPEN;
    const held = lecs.filter((l) => status(l) === 'held').sort((a, b) => (b.makeupDate || '').localeCompare(a.makeupDate || ''))[0];
    n.fields.verification = n.fields.verification || {};
    if (held) {
      n.fields.verification.heldOn = held.makeupDate || n.fields.verification.heldOn || '';
      n.fields.verification.verifiedBy = held.makeupVerifiedBy || n.fields.verification.verifiedBy || '';
      n.fields.verification.date = held.makeupVerifiedOn || n.fields.verification.date || '';
    }
    if (next !== n.status) {
      n.history.push({ ts: new Date().toISOString(), action: 'Status from makeup tracker', detail: n.status + ' → ' + next });
      n.status = next; n.fields.status = next;
    }
    await DB.put('ncrs', n);
  }

  async function postingsFor(l) {
    return (await DB.all('postings')).filter((p) => !p.level || !l.level || sameLevel(p.level, l.level));
  }

  // Clashes with the class's timetable and exams at a proposed time.
  async function clashesAt(l, date, start, end) {
    if (!date || !start) return [];
    const out = [];
    if (window.AcadSchedule) {
      const rows = window.AcadSchedule.lectureRows(await postingsFor(l), date, date, S());
      const seen = new Set();
      rows.forEach((r) => { if (U.overlaps(start, end || start, r.start, r.end) && !seen.has(r.start + r.course)) { seen.add(r.start + r.course); out.push(r.course + ' (' + r.department + ', ' + U.displayRange(r.start, r.end, S().time24) + ')'); } });
    }
    (await DB.all('exams')).forEach((e) => e.papers.forEach((p) => {
      if (p.date === date && p.start && U.overlaps(start, end || start, p.start, p.end) && (!l.level || !(p.level || e.level) || sameLevel(p.level || e.level, l.level))) out.push(t('Exam') + ': ' + p.subject + ' (' + window.AcadExam.examRange(p.start, p.end, S().time24) + ')');
    }));
    return out;
  }

  // Free slots in the class's timetable (empty, self study or free periods) after the missed date.
  async function suggestions(l) {
    if (!window.AcadSchedule) return [];
    const SC = window.AcadSchedule, out = [];
    const from = U.addDays(U.todayISO() > l.date ? U.todayISO() : l.date, 1);
    for (const p of await postingsFor(l)) {
      for (const w of SC.weekList(p)) {
        for (const iso of SC.weekDates(p, w)) {
          if (iso < from || out.length >= 8) continue;
          for (const s of p.slots) {
            if (s.fixed) continue;
            const c = SC.cellAt(p, iso, s, S());
            if (c.kind === 'holiday') continue;
            if (c.kind === 'empty' || /self\s*study|free|private study/i.test(c.text)) out.push({ date: iso, start: s.start, end: s.end, why: c.kind === 'empty' ? t('free') : c.text });
            if (out.length >= 8) break;
          }
        }
      }
    }
    return out;
  }

  /* ---------- makeup screen ---------- */
  async function makeups() {
    const st = S();
    const lecs = (await DB.all('lectures')).sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
    const ncrs = {}; (await DB.all('ncrs')).forEach((n) => { ncrs[n.id] = n; });
    const reps = {}; (await DB.all('reps')).forEach((r) => { reps[r.id] = r; });
    const f = view.filter;
    const list = lecs.filter((l) => {
      const s = status(l), n = ncrs[l.ncrId];
      if (f === 'todo') return s === 'pending' || needsConfirm(l);
      if (f === 'overdue') return isOverdue(l, n);
      if (f === 'scheduled') return s === 'scheduled';
      if (f === 'held') return s === 'held' || s === 'waived';
      if (f === 'notheld') return s === 'notheld';
      return true;
    });
    // summary
    const counted = lecs.filter((l) => status(l) !== 'waived');
    const heldN = counted.filter((l) => status(l) === 'held').length;
    const rate = counted.length ? Math.round(heldN / counted.length * 100) : 0;
    const by = (key) => { const m = {}; counted.forEach((l) => { const k = (key === 'class' ? R.classLabel(l) : l[key]) || t('Not stated'); m[k] = m[k] || { n: 0, held: 0 }; m[k].n++; if (status(l) === 'held') m[k].held++; }); return Object.keys(m).sort().map((k) => [k, m[k]]); };
    const filters = [['todo', 'To do'], ['overdue', 'Overdue'], ['scheduled', 'Scheduled'], ['held', 'Held / waived'], ['notheld', 'Not held'], ['all', 'All']];
    main().innerHTML = '<div class="tabs"><a class="tab" href="#/ncrs">' + t('NCRs') + '</a><a class="tab active" href="#/makeups">' + t('Makeup classes') + '</a></div>' +
      '<h1>' + t('Makeup classes') + '</h1>' +
      '<div class="card"><div class="big">' + rate + '% <span class="muted small">' + t('of missed lectures made up') + ' (' + heldN + ' ' + t('of') + ' ' + counted.length + ')</span></div><div class="bar"><span style="width:' + rate + '%"></span></div>' +
      '<details><summary class="small">' + t('By department and lecturer') + '</summary><table class="tbl small"><tbody>' +
      by('department').map(([k, v]) => '<tr><td>' + esc(k) + '</td><td>' + v.held + '/' + v.n + '</td></tr>').join('') + '<tr><td colspan="2"><strong>' + t('Lecturers') + '</strong></td></tr>' +
      by('lecturer').map(([k, v]) => '<tr><td>' + esc(k) + '</td><td>' + v.held + '/' + v.n + '</td></tr>').join('') + '</tbody></table></details></div>' +
      '<div class="tabs">' + filters.map(([k, l]) => '<button class="tab' + (k === f ? ' active' : '') + '" data-mf="' + k + '">' + t(l) + '</button>').join('') + '</div>' +
      (list.length ? list.map((l) => card(l, ncrs[l.ncrId], reps[l.repId])).join('') : '<div class="card"><p class="muted">' + t('Nothing in this list.') + '</p></div>') +
      '<button class="btn ghost block" id="mkics">' + t('Add scheduled makeups to calendar (.ics)') + '</button>';
    $$('[data-mf]').forEach((b) => b.onclick = () => { view.filter = b.dataset.mf; view.edit = null; makeups(); });
    $$('[data-mk]').forEach((b) => b.onclick = () => { view.edit = b.dataset.mk; makeups(); });
    $('#mkics').onclick = () => exportIcs(lecs.filter((l) => status(l) === 'scheduled' && l.makeupDate));
    if (view.edit) bindForm(lecs.find((l) => l.id === view.edit), ncrs);
  }

  function card(l, n, rep) {
    const s = status(l);
    const over = isOverdue(l, n), conf = needsConfirm(l);
    const head = '<div class="strong">' + esc(l.course || t('Course not stated')) + '</div><div class="small muted">' + esc(R.classLabel(l)) + ' · ' + esc(fmt(l.date)) + ' ' + esc(U.displayRange(l.start, l.end, S().time24)) + (l.lecturer ? ' · ' + esc(l.lecturer) : '') + '</div>' +
      '<div class="chips"><span class="chip ' + MS[s].cls + '">' + t(MS[s].label) + '</span>' + (l.makeupDate ? '<span class="chip chip-grey">' + esc(fmt(l.makeupDate)) + ' ' + esc(U.displayRange(l.makeupStart, l.makeupEnd, S().time24)) + '</span>' : '') +
      (over ? '<span class="chip chip-red">' + t('Overdue') + '</span>' : '') + (conf ? '<span class="chip chip-red">' + t('Confirm if held') + '</span>' : '') +
      (n ? '<a class="chip chip-grey" href="#/ncr/' + n.id + '">' + esc(n.ref) + ' · ' + esc(n.status) + '</a>' : '') + '</div>';
    if (view.edit !== l.id) return '<div class="card"><button class="linkrow block" data-mk="' + l.id + '">' + head + '</button></div>';
    return '<div class="card paperform" id="mkform">' + head +
      '<label class="fld"><span>' + t('Status') + '</span><select id="mk-status">' + Object.keys(MS).map((k) => '<option value="' + k + '"' + (k === s ? ' selected' : '') + '>' + t(MS[k].label) + '</option>').join('') + '</select></label>' +
      '<div class="grid2"><label class="fld"><span>' + t('Makeup date') + '</span><input type="date" id="mk-date" value="' + esc(l.makeupDate || '') + '"></label>' +
      '<label class="fld"><span>' + t('Venue') + '</span><input id="mk-venue" value="' + esc(l.makeupVenue || l.venue || '') + '"></label>' +
      '<label class="fld"><span>' + t('Start') + '</span><input type="time" id="mk-start" value="' + esc(l.makeupStart || l.start || '') + '"></label>' +
      '<label class="fld"><span>' + t('End') + '</span><input type="time" id="mk-end" value="' + esc(l.makeupEnd || l.end || '') + '"></label></div>' +
      '<div id="mk-clash"></div><div id="mk-sugg"></div>' +
      '<div class="grid2"><label class="fld"><span>' + t('Confirmed by (e.g. class rep, HOD)') + '</span><input id="mk-by" value="' + esc(l.makeupVerifiedBy || (rep ? rep.name : '')) + '"></label>' +
      '<label class="fld"><span>' + t('Date confirmed') + '</span><input type="date" id="mk-on" value="' + esc(l.makeupVerifiedOn || '') + '"></label></div>' +
      '<label class="fld"><span>' + t('Notes') + '</span><input id="mk-notes" value="' + esc(l.makeupNotes || '') + '"></label>' +
      '<div class="grid2"><button class="btn ghost small" id="mk-cancel">' + t('Close') + '</button><button class="btn small" id="mk-save">' + t('Save') + '</button></div>' +
      (rep && rep.phone ? '<a class="btn small ghost block" target="_blank" rel="noopener" id="mk-ask" href="#">' + t('Ask the class rep on WhatsApp if it held') + '</a>' : '') + '</div>';
  }

  async function bindForm(l, ncrs) {
    if (!l) return;
    const form = $('#mkform'); form.scrollIntoView({ block: 'center' });
    const showClash = async () => {
      const c = await clashesAt(l, $('#mk-date').value, $('#mk-start').value, $('#mk-end').value);
      $('#mk-clash').innerHTML = c.length ? '<p class="small warntext">⚠ ' + t('Clashes with') + ': ' + esc(c.join('; ')) + '</p>' : ($('#mk-date').value && $('#mk-start').value ? '<p class="small chip chip-green">' + t('No clash in the timetable') + '</p>' : '');
    };
    ['#mk-date', '#mk-start', '#mk-end'].forEach((s) => { $(s).onchange = showClash; });
    showClash();
    const sug = await suggestions(l);
    if (sug.length && status(l) === 'pending') {
      $('#mk-sugg').innerHTML = '<p class="small strong">' + t('Free slots for this class') + ':</p><div class="chips">' + sug.map((x, i) => '<button class="btn small ghost" data-sug="' + i + '">' + esc(U.dayName(x.date).slice(0, 3) + ' ' + fmt(x.date) + ' ' + U.displayRange(x.start, x.end, S().time24)) + ' <span class="muted">(' + esc(x.why) + ')</span></button>').join('') + '</div>';
      $$('[data-sug]').forEach((b) => b.onclick = () => { const x = sug[+b.dataset.sug]; $('#mk-date').value = x.date; $('#mk-start').value = x.start; $('#mk-end').value = x.end; $('#mk-status').value = 'scheduled'; showClash(); });
    }
    const ask = $('#mk-ask');
    if (ask) {
      const rep = (await DB.get('reps', l.repId)) || {};
      ask.href = ui.waLink(rep.phone, t('Good day. Did the makeup class for') + ' ' + (l.course || '') + ' (' + t('missed on') + ' ' + fmt(l.date) + ')' + (l.makeupDate ? ' ' + t('hold on') + ' ' + fmt(l.makeupDate) : '') + '? ' + t('Please reply Yes or No.'));
    }
    $('#mk-cancel').onclick = () => { view.edit = null; makeups(); };
    $('#mk-save').onclick = async () => {
      const v = (id) => $('#' + id).value.trim();
      let s = v('mk-status');
      if (v('mk-date') && s === 'pending') s = 'scheduled';
      if (s === 'scheduled' && !v('mk-date')) { toast(t('Enter the makeup date.')); return; }
      Object.assign(l, { makeupStatus: s, makeupDate: v('mk-date') || null, makeupStart: v('mk-start'), makeupEnd: v('mk-end'), makeupVenue: v('mk-venue'), makeupVerifiedBy: v('mk-by'), makeupVerifiedOn: v('mk-on') || (s === 'held' ? U.todayISO() : ''), makeupNotes: v('mk-notes') });
      await DB.put('lectures', l);
      await syncNcr(l.ncrId);
      await DB.log('Makeup updated', (l.course || '') + ' – ' + s);
      toast(t('Saved') + (l.ncrId ? ' · ' + t('NCR updated') : ''));
      view.edit = null; makeups();
    };
  }

  function exportIcs(list) {
    if (CFG.PREMIUM_ENFORCED && !S().premium) { toast(t('Calendar export is a premium feature.')); return; }
    if (!list.length) { toast(t('No scheduled makeup classes.')); return; }
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//QualiDesk//Makeup classes//EN'];
    list.forEach((l) => {
      const d = l.makeupDate.replace(/-/g, ''), st = (l.makeupStart || '08:00').replace(':', '') + '00', en = (l.makeupEnd || l.makeupStart || '09:00').replace(':', '') + '00';
      L.push('BEGIN:VEVENT', 'UID:mk-' + l.id + '@acaddesk', 'DTSTAMP:' + stamp, 'DTSTART:' + d + 'T' + st, 'DTEND:' + d + 'T' + en, 'SUMMARY:' + ('Makeup: ' + (l.course || '') + ' – ' + R.classLabel(l)).replace(/[,;]/g, ' '), 'LOCATION:' + (l.makeupVenue || '').replace(/[,;]/g, ' '), 'END:VEVENT');
    });
    L.push('END:VCALENDAR');
    ui.download(new Blob([L.join('\r\n')], { type: 'text/calendar' }), 'Makeup classes.ics');
  }

  /* ---------- reminders on the Home screen ---------- */
  async function reminders() {
    const st = S(), out = [];
    const rm = st.reminders || {};
    const today = U.todayISO();
    // QA report due (weekly, monthly, quarterly or annual)
    const hadReps = (await DB.all('reps')).some((r) => !r.archived);
    const period = R.periodOf(st);
    if (period === 'weekly') {
      const thisWeek = U.weekStartOf(today, st.weekStart), lastWeek = U.addDays(thisWeek, -7);
      const due = U.addDays(thisWeek, ((rm.reportDueDay == null ? 1 : rm.reportDueDay) - st.weekStart + 7) % 7);
      const reported = await DB.get('reports', lastWeek);
      if (hadReps && !reported && today >= due) out.push('<a href="#/report" data-week="' + lastWeek + '" class="rem-report">' + t('Weekly QA report due') + ': ' + esc(U.rangeLabel(lastWeek, U.addDays(lastWeek, 4))) + '</a>');
    } else {
      // due once the previous period has ended; shown for 30 days or until it is exported
      const prev = R.shiftPeriod(period, R.periodRange(period, today, st).from, -1, st);
      const due = U.addDays(prev.to, rm.periodDueDays == null ? 1 : rm.periodDueDays);
      const reported = await DB.get('reports', prev.id);
      if (hadReps && !reported && today >= due && today <= U.addDays(prev.to, 30)) out.push('<a href="#/report" data-anchor="' + prev.from + '" class="rem-report">' + t(R.PERIOD_TITLE[period] + ' QA report due') + ': ' + esc(prev.label) + '</a>');
    }
    // makeups
    const lecs = await DB.all('lectures');
    const ncrs = {}; (await DB.all('ncrs')).forEach((n) => { ncrs[n.id] = n; });
    const overdue = lecs.filter((l) => isOverdue(l, ncrs[l.ncrId])).length, conf = lecs.filter(needsConfirm).length, todo = lecs.filter((l) => status(l) === 'pending').length;
    if (overdue) out.push('<a href="#/makeups">' + overdue + ' ' + t(overdue === 1 ? 'makeup class overdue' : 'makeup classes overdue') + '</a>');
    else if (todo) out.push('<a href="#/makeups">' + todo + ' ' + t(todo === 1 ? 'makeup class to schedule' : 'makeup classes to schedule') + '</a>');
    if (conf) out.push('<a href="#/makeups">' + conf + ' ' + t(conf === 1 ? 'makeup class to confirm' : 'makeup classes to confirm') + '</a>');
    // exams soon and seating
    const lead = rm.examLeadDays || 3, until = U.addDays(today, lead);
    const plans = await DB.all('seating');
    (await DB.all('exams')).forEach((e) => {
      const days = Array.from(new Set(e.papers.filter((p) => p.date >= today && p.date <= until).map((p) => p.date))).sort();
      days.forEach((d) => {
        const subj = Array.from(new Set(e.papers.filter((p) => p.date === d).map((p) => p.subject))).join(', ');
        const n = Math.round((U.fromISO(d) - U.fromISO(today)) / 864e5);
        const seated = plans.some((p) => p.examId === e.id && p.date === d && p.allocation);
        out.push('<a href="#/exam/' + e.id + '">' + t('Exam') + ' ' + (n === 0 ? t('today') : n === 1 ? t('tomorrow') : t('in') + ' ' + n + ' ' + t('days')) + ': ' + esc(subj) + (seated ? '' : ' – ' + t('no seating yet')) + '</a>');
      });
    });
    // empty lecture slots this week
    if (window.AcadSchedule) {
      const SC = window.AcadSchedule;
      for (const p of await DB.all('postings')) {
        const w = SC.weekOfDate(p, today);
        if (!w) continue;
        const dates = new Set(SC.weekDates(p, w));
        const empty = SC.checks(p, [p], st).empty.filter((x) => dates.has(x.iso)).length;
        if (empty) out.push('<a href="#/posting/' + p.id + '/checks">' + empty + ' ' + t('lecture slots this week still need a topic or lecturer') + ' (' + esc(p.name) + ')</a>');
      }
    }
    return out;
  }

  async function homeCard() {
    const lecs = await DB.all('lectures');
    if (!lecs.length) return '';
    const counted = lecs.filter((l) => status(l) !== 'waived');
    const held = counted.filter((l) => status(l) === 'held').length;
    const sched = lecs.filter((l) => status(l) === 'scheduled').length, todo = lecs.filter((l) => status(l) === 'pending').length;
    return '<div class="card"><h2>' + t('Makeup classes') + '</h2><div class="chips"><span class="chip chip-amber">' + todo + ' ' + t('to schedule') + '</span><span class="chip chip-blue">' + sched + ' ' + t('scheduled') + '</span><span class="chip chip-green">' + held + ' ' + t('held') + '</span></div><a class="btn ghost block" href="#/makeups">' + t('Open makeup tracker') + '</a></div>';
  }

  /* ---------- settings: reminders, term roll-over, lock, accessibility ---------- */
  function sel(id, label, value, options) { return '<label class="fld"><span>' + esc(label) + '</span><select id="' + id + '">' + options.map(([v, l]) => '<option value="' + v + '"' + (String(v) === String(value) ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></label>'; }

  async function remindersForm(el) {
    const st = S(); st.reminders = st.reminders || {};
    const days = U.DAYS.map((d, i) => [i, U.titleCase(d)]);
    el.innerHTML = '<div class="card"><p class="small muted">' + t('Reminders show on the Home screen when you open QualiDesk.') + '</p>' +
      (R.periodOf(st) === 'weekly' ? sel('rm-day', t('Weekly QA report is due on'), st.reminders.reportDueDay == null ? 1 : st.reminders.reportDueDay, days)
        : '<input type="hidden" id="rm-day" value="' + (st.reminders.reportDueDay == null ? 1 : st.reminders.reportDueDay) + '">') +
      '<label class="fld"><span>' + t('Monthly, quarterly or annual report is due this many days after the period ends') + '</span><input type="number" min="0" max="30" id="rm-pd" value="' + esc(st.reminders.periodDueDays == null ? 1 : st.reminders.periodDueDays) + '"></label>' +
      '<label class="fld"><span>' + t('Remind me of exams this many days ahead') + '</span><input type="number" min="0" max="30" id="rm-lead" value="' + esc(st.reminders.examLeadDays || 3) + '"></label>' +
      '<label class="fld"><span>' + t('A makeup class is overdue this many days after the missed lecture (when its NCR has no target date)') + '</span><input type="number" min="1" max="90" id="rm-mk" value="' + esc(st.reminders.makeupDays || 14) + '"></label>' +
      '<button class="btn block" id="rmsave">' + t('Save') + '</button></div>';
    $('#rmsave').onclick = async () => { st.reminders = { reportDueDay: +$('#rm-day').value, periodDueDays: Math.max(0, Math.min(30, +$('#rm-pd').value || 0)), examLeadDays: Math.max(0, +$('#rm-lead').value || 3), makeupDays: Math.max(1, +$('#rm-mk').value || 14) }; await ui.saveSettings(); await DB.log('Settings saved', 'reminders'); toast(t('Saved')); };
  }

  async function rolloverForm(el) {
    const st = S();
    st.termHistory = st.termHistory || [];
    const cur = st.currentTerm || st.session || t('First term');
    el.innerHTML = '<div class="card"><p>' + t('Start a new term or session. Your class reps, departments, venues, halls, HODs, templates and timetables are kept. Past reports, NCRs and makeup records stay in the app and in your backups.') + '</p>' +
      '<p class="small"><strong>' + t('Current') + ':</strong> ' + esc(cur) + (st.termStart ? ' (' + t('since') + ' ' + esc(fmt(st.termStart)) + ')' : '') + '</p>' +
      '<p class="small warntext">' + t('Save a backup first.') + ' <a href="#/settings/backup">' + t('Backup and restore') + '</a></p>' +
      '<label class="fld"><span>' + t('New term / session name') + '</span><input id="ro-name" placeholder="2026-2027 Second Semester"></label>' +
      '<div class="grid2"><label class="fld"><span>' + t('Starts on') + '</span><input type="date" id="ro-start" value="' + esc(U.todayISO()) + '"></label><label class="fld"><span>' + t('Posting / term ends on') + '</span><input type="date" id="ro-end"></label></div>' +
      '<label class="check"><input type="checkbox" id="ro-reps" checked> ' + t('Keep the class rep register') + '</label><br>' +
      '<label class="check"><input type="checkbox" id="ro-seq" checked> ' + t('Restart NCR numbering at 1') + '</label><br>' +
      '<label class="check"><input type="checkbox" id="ro-hol" checked> ' + t('Clear last term\'s public holidays') + '</label><br>' +
      '<label class="check"><input type="checkbox" id="ro-sch" checked> ' + t('Clear the simple schedule import') + '</label>' +
      '<button class="btn block" id="ro-go">' + t('Start new term') + '</button></div>' +
      (st.termHistory.length ? '<div class="card"><h2>' + t('Past terms') + '</h2><ul class="list small">' + st.termHistory.slice().reverse().map((h) => '<li><strong>' + esc(h.label) + '</strong> · ' + esc(fmt(h.from)) + ' – ' + esc(fmt(h.to)) + '<br><span class="muted">' + h.missed + ' ' + t('missed lectures') + ', ' + h.ncrs + ' ' + t('NCRs') + ', ' + h.reports + ' ' + t('QA reports') + '</span></li>').join('') + '</ul></div>' : '');
    $('#ro-go').onclick = async () => {
      const name = $('#ro-name').value.trim(), start = $('#ro-start').value;
      if (!name || !start) { toast(t('Enter the new term name and start date.')); return; }
      if (!confirm(t('Start') + ' ' + name + '?')) return;
      // the first term starts at the earliest record in the app
      const allLec = await DB.all('lectures'), allRep = await DB.all('reports'), allWeeks = await DB.all('weeks');
      const earliest = [(st.createdAt || '').slice(0, 10)].concat(allLec.map((l) => l.date), allRep.map((r) => r.id), allWeeks.map((w) => w.id)).filter(Boolean).sort()[0];
      const from = st.termStart || earliest || start;
      const inTerm = (iso) => iso >= from && iso < start;
      const lec = (await DB.all('lectures')).filter((l) => inTerm(l.date));
      const ncr = (await DB.all('ncrs')).filter((n) => inTerm(n.weekStart || (n.createdAt || '').slice(0, 10)));
      const rep = (await DB.all('reports')).filter((r) => inTerm(r.id));
      st.termHistory.push({ label: cur, from, to: U.addDays(start, -1), missed: lec.length, ncrs: ncr.length, reports: rep.length });
      st.currentTerm = name; st.termStart = start; st.postingEnd = $('#ro-end').value || '';
      if (/\b(20\d{2})\s*[-/]\s*(20\d{2})\b/.test(name)) st.session = name.match(/\b(20\d{2})\s*[-/]\s*(20\d{2})\b/)[0].replace('/', '-');
      if ($('#ro-seq').checked) st.ncr.seq = 0;
      if ($('#ro-hol').checked) st.holidays = [];
      if ($('#ro-sch').checked) await DB.clear('schedule');
      if (!$('#ro-reps').checked) { for (const r of await DB.all('reps')) { if (!r.archived) { r.archived = true; r.activeTo = U.addDays(start, -1); await DB.put('reps', r); } } }
      await ui.saveSettings(); await DB.log('New term started', name);
      toast(t('New term started'), 3500); location.hash = $('#ro-reps').checked ? '#/' : '#/register';
    };
  }

  /* ---------- app lock ---------- */
  const b64 = (buf) => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function hashPin(pin, saltB64) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(saltB64), iterations: 120000, hash: 'SHA-256' }, base, 256);
    return b64(bits);
  }
  async function bioAvailable() {
    try { return !!(window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch (e) { return false; }
  }
  async function bioRegister() {
    const cred = await navigator.credentials.create({ publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: 'QualiDesk', id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'acaddesk-owner', displayName: 'QualiDesk owner' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 60000
    } });
    return b64(cred.rawId);
  }
  async function bioCheck(id) {
    await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: 'public-key', id: unb64(id) }], userVerification: 'required', timeout: 60000 } });
    return true;
  }

  let lastActive = Date.now(), locked = false;
  function lockOn() { const l = S().lock; return !!(l && l.enabled && l.hash); }

  function showLock() {
    return new Promise((resolve) => {
      if (!lockOn()) return resolve();
      locked = true;
      const l = S().lock;
      let ov = $('#lockscreen');
      if (!ov) { ov = document.createElement('div'); ov.id = 'lockscreen'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', t('QualiDesk is locked')); document.body.appendChild(ov); }
      ov.innerHTML = '<div class="lockbox"><div class="lockicon" aria-hidden="true">🔒</div><h1>' + t('QualiDesk is locked') + '</h1>' +
        '<label class="fld"><span>' + t('Enter your PIN') + '</span><input id="lk-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="8"></label>' +
        '<button class="btn block" id="lk-go">' + t('Unlock') + '</button>' + (l.bioId ? '<button class="btn ghost block" id="lk-bio">' + t('Use fingerprint / face') + '</button>' : '') +
        '<p class="small warntext" id="lk-msg" role="alert"></p><button class="linkbtn" id="lk-forgot">' + t('Forgot PIN?') + '</button></div>';
      ov.hidden = false;
      document.body.classList.add('is-locked');
      const done = () => { ov.hidden = true; locked = false; lastActive = Date.now(); document.body.classList.remove('is-locked'); resolve(); };
      // after 5 wrong tries, wait 1 minute, then 2, 4, 8 and at most 15 (kept when the app is closed)
      const TK = 'acaddesk.pintries', tries = () => { try { return JSON.parse(localStorage.getItem(TK)) || { n: 0, until: 0 }; } catch (e) { return { n: 0, until: 0 }; } };
      const tryPin = async () => {
        const pin = $('#lk-pin').value, tr = tries(), left = Math.min(tr.until - Date.now(), 15 * 60000);
        if (left > 0) { $('#lk-msg').textContent = t('Too many wrong tries. Minutes to wait:') + ' ' + Math.ceil(left / 60000); $('#lk-pin').value = ''; return; }
        if (!pin) return;
        tr.n++; if (tr.n >= 5) tr.until = Date.now() + Math.min(15, 2 ** (tr.n - 5)) * 60000;
        localStorage.setItem(TK, JSON.stringify(tr)); // counted before checking, so quick repeats cannot slip through
        if (await hashPin(pin, l.salt) === l.hash) { localStorage.removeItem(TK); done(); }
        else { $('#lk-msg').textContent = t('Wrong PIN. Try again.'); $('#lk-pin').value = ''; $('#lk-pin').focus(); }
      };
      $('#lk-go').onclick = tryPin;
      $('#lk-pin').onkeydown = (e) => { if (e.key === 'Enter') tryPin(); };
      const bio = $('#lk-bio');
      if (bio) { bio.onclick = async () => { try { await bioCheck(l.bioId); done(); } catch (e) { $('#lk-msg').textContent = t('Fingerprint not recognised. Use your PIN.'); } }; setTimeout(() => bio.click(), 300); }
      else setTimeout(() => $('#lk-pin').focus(), 100);
      $('#lk-forgot').onclick = () => {
        $('#lk-msg').innerHTML = esc(t('The PIN cannot be recovered. To get back in, erase all QualiDesk data on this device, then restore your last backup file. Type ERASE to continue.')) + '<input id="lk-erase" aria-label="ERASE"><button class="btn danger small block" id="lk-erase-go">' + t('Erase this device') + '</button>';
        $('#lk-erase-go').onclick = async () => { if ($('#lk-erase').value !== 'ERASE') return; await DB.wipe(); localStorage.removeItem(TK); location.hash = '#/setup'; location.reload(); };
      };
    });
  }

  function watchIdle() {
    ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((ev) => addEventListener(ev, () => { lastActive = Date.now(); }, { passive: true }));
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (lockOn() && !locked && hiddenAt && Date.now() - hiddenAt > idleMs()) showLock();
    });
    setInterval(() => { if (lockOn() && !locked && Date.now() - lastActive > idleMs()) showLock(); }, 20000);
  }
  function idleMs() { return ((S().lock || {}).idleMinutes || 5) * 60000; }

  async function lockForm(el) {
    const st = S(); st.lock = st.lock || { enabled: false, idleMinutes: 5 };
    const l = st.lock, hasBio = await bioAvailable();
    el.innerHTML = '<div class="card"><p class="small muted">' + t('The lock stops someone who picks up your phone from opening QualiDesk. Your backup password protects backup files separately.') + '</p>' +
      (l.enabled ? '<p class="chip chip-green">' + t('Lock is on') + '</p>' : '<p class="chip chip-grey">' + t('Lock is off') + '</p>') +
      '<div class="grid2"><label class="fld"><span>' + (l.enabled ? t('New PIN (4–8 digits)') : t('Choose a PIN (4–8 digits)')) + '</span><input id="lp-1" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label>' +
      '<label class="fld"><span>' + t('Repeat PIN') + '</span><input id="lp-2" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label></div>' +
      sel('lp-idle', t('Lock again after this long unused'), l.idleMinutes || 5, [[1, '1 ' + t('minute')], [5, '5 ' + t('minutes')], [15, '15 ' + t('minutes')], [60, '1 ' + t('hour')]]) +
      '<button class="btn block" id="lp-save">' + (l.enabled ? t('Change PIN / save') : t('Turn lock on')) + '</button>' +
      (hasBio ? (l.bioId ? '<button class="btn ghost block" id="lp-nobio">' + t('Stop using fingerprint / face') + '</button>' : (l.enabled ? '<button class="btn ghost block" id="lp-bio">' + t('Also unlock with fingerprint / face') + '</button>' : '')) : '<p class="small muted">' + t('Fingerprint unlock is not available on this device or browser.') + '</p>') +
      (l.enabled ? '<button class="btn ghost danger block" id="lp-off">' + t('Turn lock off') + '</button><button class="btn ghost block" id="lp-now">' + t('Lock now') + '</button>' : '') + '</div>';
    $('#lp-save').onclick = async () => {
      const a = $('#lp-1').value, b = $('#lp-2').value;
      if (!a && l.enabled) { l.idleMinutes = +$('#lp-idle').value; await ui.saveSettings(); toast(t('Saved')); return; }
      if (!/^\d{4,8}$/.test(a)) { toast(t('Use 4 to 8 digits.')); return; }
      if (a !== b) { toast(t('The two PINs do not match.')); return; }
      l.salt = b64(crypto.getRandomValues(new Uint8Array(16))); l.hash = await hashPin(a, l.salt); l.enabled = true; l.idleMinutes = +$('#lp-idle').value;
      await ui.saveSettings(); await DB.log('App lock', 'PIN set'); toast(t('Lock is on. Remember your PIN – it cannot be recovered.'), 4500); lockForm(el);
    };
    const bio = $('#lp-bio'); if (bio) bio.onclick = async () => { try { l.bioId = await bioRegister(); await ui.saveSettings(); await DB.log('App lock', 'fingerprint added'); toast(t('Fingerprint / face unlock added')); lockForm(el); } catch (e) { toast(t('Could not set up fingerprint unlock on this device.'), 4000); } };
    const nb = $('#lp-nobio'); if (nb) nb.onclick = async () => { delete l.bioId; await ui.saveSettings(); lockForm(el); };
    const off = $('#lp-off'); if (off) off.onclick = async () => { if (!confirm(t('Turn the lock off?'))) return; st.lock = { enabled: false, idleMinutes: l.idleMinutes || 5 }; await ui.saveSettings(); await DB.log('App lock', 'off'); lockForm(el); };
    const now = $('#lp-now'); if (now) now.onclick = () => showLock();
  }

  /* ---------- accessibility ---------- */
  function applyA11y() {
    const a = S().accessibility || {};
    const h = document.documentElement;
    h.style.fontSize = { large: '112.5%', larger: '125%', largest: '140%' }[a.textSize] || '100%';
    h.classList.toggle('hc', !!a.contrast);
    h.classList.toggle('rm', !!a.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches);
    h.classList.toggle('ul', !!a.underline);
  }
  async function a11yForm(el) {
    const st = S(); st.accessibility = st.accessibility || {};
    const a = st.accessibility;
    el.innerHTML = '<div class="card">' + sel('ax-size', t('Text size'), a.textSize || 'normal', [['normal', t('Normal')], ['large', t('Large')], ['larger', t('Larger')], ['largest', t('Largest')]]) +
      '<label class="check"><input type="checkbox" id="ax-hc"' + (a.contrast ? ' checked' : '') + '> ' + t('High contrast') + '</label><br>' +
      '<label class="check"><input type="checkbox" id="ax-ul"' + (a.underline ? ' checked' : '') + '> ' + t('Underline all links and buttons') + '</label><br>' +
      '<label class="check"><input type="checkbox" id="ax-rm"' + (a.reduceMotion ? ' checked' : '') + '> ' + t('Reduce motion') + '</label>' +
      '<p class="small muted">' + t('Colours are always shown together with words, so nothing depends on colour alone. QualiDesk works with TalkBack and other screen readers.') + '</p></div>';
    const save = async () => { st.accessibility = { textSize: $('#ax-size').value, contrast: $('#ax-hc').checked, underline: $('#ax-ul').checked, reduceMotion: $('#ax-rm').checked }; applyA11y(); await ui.saveSettings(); };
    $$('#ax-size,#ax-hc,#ax-ul,#ax-rm').forEach((x) => { x.onchange = save; });
  }

  /* ---------- register with the app ---------- */
  A.addRoute('makeups', makeups, 'ncrs');
  A.hooks = A.hooks || {};
  A.hooks.reminders = reminders;
  A.hooks.homeCard = homeCard;
  A.hooks.syncNcr = syncNcr;
  A.hooks.beforeStart = async () => { applyA11y(); watchIdle(); await showLock(); };
  A.addSettings('reminders', 'Reminders', remindersForm, 'backup');
  A.addSettings('lock', 'App lock (PIN / fingerprint)', lockForm, 'backup');
  A.addSettings('accessibility', 'Accessibility', a11yForm, 'backup');
  A.addSettings('rollover', 'Start a new term', rolloverForm, 'backup');
  window.AcadPhase4 = { syncNcr, isOverdue, suggestions, clashesAt, applyA11y, showLock, hashPin };
})();
