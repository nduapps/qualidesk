/* QualiDesk – QA report (weekly, monthly, quarterly or annual) (data rows + Excel workbook). Needs XLSX (xlsx-js-style) for the workbook. */
(function (root) {
  'use strict';
  const U = root.AcadUtil;

  function classLabel(x) {
    return [x.level, x.programme || x.department].filter(Boolean).join(' ');
  }

  function levelRange(levels) {
    const list = Array.from(new Set(levels.filter(Boolean))).sort((a, b) => U.levelSortKey(a) - U.levelSortKey(b));
    if (!list.length) return '';
    if (list.length === 1) return list[0];
    if (list.every((l) => /^\d+L$/i.test(l))) return list[0] + '-' + list[list.length - 1];
    return list.join(', ');
  }

  function joinAnd(parts) {
    if (parts.length <= 1) return parts.join('');
    return parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
  }

  function teachingDates(weekStart, settings) {
    const out = [];
    for (let i = 0; i < 7; i++) {
      const iso = U.addDays(weekStart, i);
      if ((settings.teachingDays || [1, 2, 3, 4, 5]).includes(U.fromISO(iso).getDay())) out.push(iso);
    }
    return out;
  }


  /* ---------- report periods: weekly, monthly, quarterly, annual ---------- */
  const PERIODS = ['weekly', 'monthly', 'quarterly', 'annual'];
  const PERIOD_TITLE = { weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly', annual: 'Annual' };
  function mName(i) { return U.titleCase(U.MONTHS[((i % 12) + 12) % 12]); }
  function iso(y, m, d) { const x = new Date(y, m, d); return U.toISO ? U.toISO(x) : x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); }
  function addMonths(isoDate, n) { const d = U.fromISO(isoDate); return iso(d.getFullYear(), d.getMonth() + n, 1); }

  // settings.report: { period, yearStartMonth (1-12), rowUnit ('auto'|'day'|'week') }
  function periodOf(settings) { const p = (settings.report || {}).period; return PERIODS.includes(p) ? p : 'weekly'; }
  function yearStartMonth(settings) { const m = +((settings.report || {}).yearStartMonth || 1); return m >= 1 && m <= 12 ? m : 1; }
  function rowUnit(settings, period) {
    const u = (settings.report || {}).rowUnit;
    if (period === 'weekly') return 'day';
    if (u === 'day' || u === 'week') return u;
    return period === 'monthly' ? 'day' : 'week';
  }

  // The period that contains anchorIso.
  function periodRange(period, anchorIso, settings) {
    const d = U.fromISO(anchorIso), y = d.getFullYear(), m = d.getMonth();
    const ysm = yearStartMonth(settings) - 1;
    if (period === 'monthly') {
      const from = iso(y, m, 1), to = iso(y, m + 1, 0);
      return { period, from, to, id: 'M:' + from.slice(0, 7), label: mName(m) + ' ' + y };
    }
    if (period === 'quarterly') {
      const off = (m - ysm + 12) % 12, qStart = m - (off % 3), q = Math.floor(off / 3) + 1;
      const from = iso(y, qStart, 1), to = iso(y, qStart + 3, 0);
      const fy = U.fromISO(from).getFullYear(), ty = U.fromISO(to).getFullYear();
      const startYear = ysm === 0 ? fy : (U.fromISO(from).getMonth() >= ysm ? fy : fy - 1);
      const yl = ysm === 0 ? String(startYear) : startYear + '/' + String(startYear + 1).slice(-2);
      const span = mName(U.fromISO(from).getMonth()).slice(0, 3) + ' ' + (fy !== ty ? fy + ' ' : '') + '– ' + mName(U.fromISO(to).getMonth()).slice(0, 3) + ' ' + ty;
      return { period, from, to, id: 'Q:' + from, label: 'Q' + q + ' ' + yl + ' (' + span + ')', short: 'Q' + q + ' ' + yl };
    }
    if (period === 'annual') {
      const sy = m >= ysm ? y : y - 1;
      const from = iso(sy, ysm, 1), to = iso(sy + 1, ysm, 0);
      return { period, from, to, id: 'Y:' + from, label: ysm === 0 ? String(sy) : sy + '/' + (sy + 1) };
    }
    const from = U.weekStartOf(anchorIso, settings.weekStart), to = U.addDays(from, 6);
    const days = teachingDates(from, settings);
    return { period: 'weekly', from, to, id: from, label: U.rangeLabel(days[0] || from, days[days.length - 1] || U.addDays(from, 4)) };
  }

  function shiftPeriod(period, fromIso, dir, settings) {
    const step = { monthly: 1, quarterly: 3, annual: 12 }[period];
    if (!step) return periodRange('weekly', U.addDays(fromIso, 7 * dir), settings);
    return periodRange(period, addMonths(fromIso, step * dir), settings);
  }

  // Weeks (by week start) that have at least one teaching day inside from..to.
  function weeksIn(from, to, settings) {
    const out = [];
    for (let w = U.weekStartOf(from, settings.weekStart); w <= to; w = U.addDays(w, 7)) {
      if (teachingDates(w, settings).some((x) => x >= from && x <= to)) out.push(w);
    }
    return out;
  }

  // Who sends reports: class reps, course reps, lecturers… (settings.reporterTypes)
  function reporterTypes(settings) {
    const list = (settings.reporterTypes || []).map((x) => String(x).trim()).filter(Boolean);
    return list.length ? list : [(settings.terms && settings.terms.rep) || 'Class rep'];
  }
  function reporterWord(settings) {
    const list = reporterTypes(settings);
    return list.length > 1 ? ((settings.terms && settings.terms.reporter) || 'Reporter') : list[0];
  }
  function typeOf(r, settings) { return (r && r.type) || reporterTypes(settings)[0]; }
  function reporterLabel(r, settings) {
    // a class (level or course) is named by the class; anyone else (a lecturer, an invigilator) by name
    const base = (r.level || r.course) ? [r.level, r.programme || r.department, r.course].filter(Boolean).join(' ')
      : [r.name, r.programme || r.department].filter(Boolean).join(', ');
    return reporterTypes(settings).length > 1 ? base + ' (' + typeOf(r, settings).toLowerCase() + ')' : base;
  }

  // Turn old-style ctx (weekStart + statuses) into the period form.
  function normalise(ctx) {
    if (ctx.from) return ctx;
    const s = ctx.settings, wk = ctx.weekStart;
    const pr = periodRange('weekly', wk, s);
    const weeks = {}; weeks[wk] = { id: wk, statuses: ctx.statuses || {} };
    return Object.assign({}, ctx, { period: 'weekly', from: pr.from, to: pr.to, label: pr.label, id: pr.id, weeks, unit: 'day' });
  }

  function statusesFor(ctx, weekStart) { return ((ctx.weeks || {})[weekStart] || {}).statuses || {}; }
  function notSubmittedIn(ctx, reps, weekStart) {
    const st = statusesFor(ctx, weekStart);
    return reps.filter((r) => !st[r.id] || st[r.id] === 'notsubmitted' || st[r.id] === 'pending');
  }
  function noReportText(ctx, reps, weekStart) {
    const ns = notSubmittedIn(ctx, reps, weekStart);
    return ns.length ? 'No report received from ' + joinAnd(ns.map((r) => reporterLabel(r, ctx.settings))) : '';
  }

  /*
   * ctx: { settings, period, from, to, label, unit ('day'|'week'), lectures, reps, weeks: {weekStart: weekRecord}, ncrs, schedule }
   * Old ctx { settings, weekStart, statuses, … } still works (weekly).
   * Returns one row per teaching day, or one row per week, in the layout of the sample QA report.
   */
  function buildRows(ctxIn) {
    const ctx = normalise(ctxIn);
    const s = ctx.settings;
    const reps = ctx.reps.filter((r) => !r.archived);
    const holidayMap = {};
    (s.holidays || []).forEach((h) => { holidayMap[h.date] = h.name || 'Public holiday'; });
    const use24 = !!s.time24;
    const lecturesIn = ctx.lectures.filter((l) => l.date >= ctx.from && l.date <= ctx.to);
    const venue = (s.sites && s.sites.length) ? s.sites.join(', ') : Array.from(new Set(lecturesIn.map((l) => l.venue).filter(Boolean))).join(', ');
    const level = levelRange(reps.map((r) => r.level));
    const department = Array.from(new Set(reps.map((r) => r.department).filter(Boolean))).join(', ');
    const ncrById = {};
    (ctx.ncrs || []).forEach((n) => { ncrById[n.id] = n; });
    const lecPart = (l, withDate) => (l.course || 'a lecture') + ' affecting ' + classLabel(l) + ' class' +
      ((withDate || l.start) ? ' (' + [withDate ? U.dayName(l.date).slice(0, 3) + ' ' + U.formatDate(l.date, s.dateFormat) : '', l.start ? U.displayTime(l.start, use24) : ''].filter(Boolean).join(', ') + ')' : '');
    const remarkFor = (lecs) => {
      const allShared = lecs.every((l) => l.ncrId && ncrById[l.ncrId] && ncrById[l.ncrId].sharedAt);
      const plural = lecs.length > 1;
      return allShared ? 'HOD notified on the missed lecture' + (plural ? 's' : '') + ' for rescheduling'
        : 'Missed lecture' + (plural ? 's' : '') + ' noted; HOD to be notified';
    };
    const lastDay = ctx.until || ctx.to;
    const base = { time: U.displayRange(s.dayStart, s.dayEnd, use24), venue, level, department, lecturer: 'All' };

    if ((ctx.unit || 'day') === 'week') {
      return weeksIn(ctx.from, lastDay, s).map((wk, i) => {
        const days = teachingDates(wk, s).filter((x) => x >= ctx.from && x <= lastDay);
        const from = days[0], to = days[days.length - 1];
        const row = Object.assign({ sn: i + 1, date: from, dateTo: to, dateText: U.rangeLabel(from, to), course: '', remarks: '', hasMissed: false, holiday: false }, base);
        const hols = days.filter((x) => holidayMap[x]);
        const lecs = lecturesIn.filter((l) => l.date >= from && l.date <= to).sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
        if (hols.length === days.length) {
          row.holiday = true; row.course = row.remarks = hols.map((x) => holidayMap[x]).filter((v, j, a) => a.indexOf(v) === j).join(', ');
          return row;
        }
        if (!lecs.length) row.course = row.remarks = 'All scheduled lectures took place as expected';
        else {
          row.hasMissed = true;
          row.course = 'All scheduled lectures took place as expected except for ' + joinAnd(lecs.map((l) => lecPart(l, true)));
          row.remarks = remarkFor(lecs);
        }
        if (hols.length) row.remarks += '. Public holiday: ' + hols.map((x) => holidayMap[x] + ' (' + U.formatDate(x, s.dateFormat) + ')').join(', ');
        const nr = noReportText(ctx, reps, wk);
        if (nr) row.remarks += '. ' + nr;
        return row;
      });
    }

    const days = [];
    for (let d = ctx.from; d <= lastDay; d = U.addDays(d, 1)) if ((s.teachingDays || [1, 2, 3, 4, 5]).includes(U.fromISO(d).getDay())) days.push(d);
    return days.map((day, i) => {
      const row = Object.assign({ sn: i + 1, date: day, course: '', remarks: '', hasMissed: false, holiday: !!holidayMap[day] }, base);
      if (holidayMap[day]) { row.course = row.remarks = holidayMap[day]; return row; }
      const dayLecs = lecturesIn.filter((l) => l.date === day).sort((a, b) => (a.start || '').localeCompare(b.start || ''));
      if (!dayLecs.length) row.course = row.remarks = 'All scheduled lectures took place as expected';
      else {
        row.hasMissed = true;
        row.course = 'All scheduled lectures took place as expected except for ' + joinAnd(dayLecs.map((l) => lecPart(l, false)));
        row.remarks = remarkFor(dayLecs);
      }
      const nr = noReportText(ctx, reps, U.weekStartOf(day, s.weekStart));
      if (nr) row.remarks += '. ' + nr;
      return row;
    });
  }
  function buildWeeklyRows(ctx) { return buildRows(ctx); }

  // fileName(periodInfo) or the old fileName(weekStart, settings)
  function fileName(p, settings) {
    if (typeof p === 'string') p = periodRange('weekly', p, settings);
    return PERIOD_TITLE[p.period || 'weekly'] + ' QA report of ' + String(p.short || p.label).replace(/[\/:*?"<>|]/g, '-') + '.xlsx';
  }

  function statusLabel(st) {
    return { nomissed: 'No missed lecture', missed: 'Missed lectures reported', notsubmitted: 'Not submitted', pending: 'Pending' }[st] || 'Pending';
  }

  /* ---------- Excel workbook ---------- */

  const BORDER = { top: { style: 'thin', color: { rgb: '000000' } }, bottom: { style: 'thin', color: { rgb: '000000' } }, left: { style: 'thin', color: { rgb: '000000' } }, right: { style: 'thin', color: { rgb: '000000' } } };
  const HEAD = { font: { bold: true, name: 'Calibri', sz: 11 }, alignment: { wrapText: true, vertical: 'center', horizontal: 'center' }, border: BORDER };
  const CELL = { font: { name: 'Calibri', sz: 11 }, alignment: { wrapText: true, vertical: 'top' }, border: BORDER };

  function styledSheet(XLSX, header, rows, widths, opts) {
    opts = opts || {};
    const aoa = [header].concat(rows);
    const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true });
    const range = XLSX.utils.decode_range(ws['!ref']);
    for (let R = range.s.r; R <= range.e.r; R++) {
      for (let C = range.s.c; C <= range.e.c; C++) {
        const ref = XLSX.utils.encode_cell({ r: R, c: C });
        if (!ws[ref]) ws[ref] = { t: 's', v: '' };
        const st = JSON.parse(JSON.stringify(R === 0 ? HEAD : CELL));
        if (R > 0 && opts.highlightRows && opts.highlightRows.includes(R - 1)) st.fill = { patternType: 'solid', fgColor: { rgb: 'FFF2CC' } };
        if (R > 0 && ws[ref].t === 'd') { ws[ref].z = opts.dateFormat || 'dd/mm/yyyy'; st.alignment.horizontal = 'left'; }
        ws[ref].s = st;
      }
    }
    ws['!cols'] = widths.map((w) => ({ wch: w }));
    return ws;
  }

  function excelDateFormat(fmt) {
    return { 'MM/DD/YYYY': 'mm/dd/yyyy', 'YYYY-MM-DD': 'yyyy-mm-dd', 'DD.MM.YYYY': 'dd.mm.yyyy' }[fmt] || 'dd/mm/yyyy';
  }

  function buildWorkbook(rows, ctxIn) {
    const XLSX = root.XLSX;
    const ctx = normalise(ctxIn);
    const s = ctx.settings;
    const WORD = reporterWord(s).toUpperCase();
    const multiType = reporterTypes(s).length > 1;
    const wb = XLSX.utils.book_new();
    const dfmt = excelDateFormat(s.dateFormat);
    const lectureMode = ctx.lectureMode !== false;
    const main = rows.map((r) => [r.sn, r.dateText || U.fromISO(r.date), r.time, r.venue, r.level, r.department, r.lecturer, r.course, r.remarks]);
    const hl = (s.report && s.report.highlight) ? rows.map((r, i) => (r.hasMissed ? i : -1)).filter((i) => i >= 0) : [];
    if (lectureMode) XLSX.utils.book_append_sheet(wb, styledSheet(XLSX,
      ['S.No', 'DATE', 'LECTURE TIME', 'VENUE (Block Name & Room no)', 'LEVEL', 'DEPARTMENT', 'LECTURER NAME', 'COURSE CODE & NAME', 'REMARKS'],
      main, [6, 14, 16, 34, 13, 34, 14, 40, 36], { highlightRows: hl, dateFormat: dfmt }), 'QA report');

    if (!lectureMode) addFindingSheets(XLSX, wb, ctx, dfmt);
    const ins = ctx.inspections || [];
    if (ins.length || s.workStyle === 'inspections') root.AcadInspect.sheets(ins, ctx.ncrs || [], s).forEach((x) => XLSX.utils.book_append_sheet(wb, styledSheet(XLSX, x.head, x.rows, x.widths, { dateFormat: dfmt }), x.name));
    // an officer who only inspects has no reporters to cover
    const noReps = s.workStyle === 'inspections' && !(ctx.allReps || ctx.reps).some((r) => !r.archived);
    if (!noReps && (!s.report || s.report.extraSheets !== false || !lectureMode)) {
      const use24 = !!s.time24;
      const repById = {}; ctx.reps.forEach((r) => { repById[r.id] = r; });
      const ncrById = {}; (ctx.ncrs || []).forEach((n) => { ncrById[n.id] = n; });
      const det = ctx.lectures.filter((l) => l.date >= ctx.from && l.date <= ctx.to).sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || ''))).map((l, i) => {
        const n = l.ncrId && ncrById[l.ncrId];
        return [i + 1, U.fromISO(l.date), U.displayRange(l.start, l.end, use24) || l.timeText || '', l.venue || '', l.faculty || '', l.department || '', l.level || '',
          l.programme || '', l.lecturer || '', l.course || '', l.remarks || '', (repById[l.repId] || {}).name || '',
          n ? n.ref : '', n ? n.status : '', l.makeupDate ? U.fromISO(l.makeupDate) : '', l.makeupStatus || ''];
      });
      if (lectureMode) XLSX.utils.book_append_sheet(wb, styledSheet(XLSX,
        ['S.No', 'DATE', 'LECTURE TIME', 'VENUE', 'FACULTY', 'DEPARTMENT', 'LEVEL', 'PROGRAMME', 'LECTURER NAME', 'COURSE CODE & NAME', 'REMARKS', WORD, 'NCR REF', 'NCR STATUS', 'MAKEUP DATE', 'MAKEUP STATUS'],
        det, [6, 13, 16, 24, 22, 20, 8, 16, 22, 26, 26, 20, 18, 12, 13, 14], { dateFormat: dfmt }), 'Missed lectures');
      if (lectureMode) addFindingSheets(XLSX, wb, ctx, dfmt);

      const reps = (ctx.allReps || ctx.reps).filter((r) => !r.archived).sort((a, b) => U.levelSortKey(a.level) - U.levelSortKey(b.level) || (a.department || '').localeCompare(b.department || ''));
      const wks = weeksIn(ctx.from, ctx.until || ctx.to, s);
      const single = wks.length <= 1;
      const cov = reps.map((r, i) => {
        const count = ctx.lectures.filter((l) => l.repId === r.id && l.date >= ctx.from && l.date <= ctx.to).length + (ctx.findings || []).filter((x) => x.repId === r.id).length;
        let status;
        if (single) { const st = statusesFor(ctx, wks[0] || ctx.from)[r.id] || 'pending'; status = statusLabel(st === 'pending' ? 'notsubmitted' : st); }
        else { const rep = wks.filter((w) => ['nomissed', 'missed'].includes(statusesFor(ctx, w)[r.id])).length; status = 'Reported ' + rep + ' of ' + wks.length + ' weeks (' + Math.round(rep / wks.length * 100) + '%)'; }
        const row = [i + 1, r.level || '', [r.department, r.course].filter(Boolean).join(' – '), r.faculty || ''];
        if (multiType) row.push(typeOf(r, s));
        return row.concat([r.name || '', status, count]);
      });
      const covHead = ['S.No', 'LEVEL', 'DEPARTMENT / PROGRAMME', 'FACULTY'].concat(multiType ? ['TYPE'] : []).concat([WORD, single ? 'STATUS' : 'WEEKS REPORTED', lectureMode && !(ctx.findings || []).length ? 'MISSED LECTURES' : 'ITEMS REPORTED']);
      const covW = [6, 10, 26, 24].concat(multiType ? [16] : []).concat([22, 26, 10]);
      XLSX.utils.book_append_sheet(wb, styledSheet(XLSX, covHead, cov, covW), 'Coverage');

      const sum = summarise(ctx);
      XLSX.utils.book_append_sheet(wb, styledSheet(XLSX, ['ITEM', 'VALUE'], sum, [48, 30]), 'Summary');
    }
    return wb;
  }

  // One sheet per report format (incidents, faults, inspections…) with every item in the period.
  function addFindingSheets(XLSX, wb, ctx, dfmt) {
    const s = ctx.settings, Q = root.AcadQA;
    if (!Q || !ctx.formats) return;
    const repById = {}; (ctx.allReps || ctx.reps || []).forEach((r) => { repById[r.id] = r; });
    const ncrById = {}; (ctx.ncrs || []).forEach((n) => { ncrById[n.id] = n; });
    const used = new Set(wb.SheetNames);
    ctx.formats.filter((f) => f.kind !== 'lecture').forEach((f) => {
      const list = (ctx.findings || []).filter((x) => x.formatId === f.id && x.date >= ctx.from && x.date <= ctx.to);
      const inUse = (ctx.allReps || ctx.reps || []).some((r) => !r.archived && Q.formatOfRep(r, s) === f.id);
      if (!list.length && !inUse) return;
      const di = Q.roleIndex(f, 'date');
      const cols = f.fields.filter((x, i) => i !== di);
      const head = ['S.No', 'DATE', 'REPORTED BY'].concat(cols.map((c) => c.label.replace(/\s*\(.*?\)/g, '').toUpperCase())).concat(['NCR REF', 'NCR STATUS']);
      const body = list.map((x, i) => {
        const r = repById[x.repId] || {}, n = x.ncrId && ncrById[x.ncrId];
        return [i + 1, U.fromISO(x.date), [r.name, r.id ? typeOf(r, s) : ''].filter(Boolean).join(', ')].concat(cols.map((c) => x.fields[c.label] || '')).concat([n ? n.ref : 'Logged', n ? n.status : '']);
      });
      if (!body.length) body.push(['', '', 'Nothing reported in this period'].concat(cols.map(() => '')).concat(['', '']));
      let name = f.name.replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31).trim() || 'Reports';
      for (let k = 2; used.has(name); k++) name = name.slice(0, 28) + ' ' + k;
      used.add(name);
      XLSX.utils.book_append_sheet(wb, styledSheet(XLSX, head, body, [6, 13, 22].concat(cols.map(() => 24)).concat([18, 12]), { dateFormat: dfmt }), name);
    });
  }

  function summarise(ctxIn) {
    const ctx = normalise(ctxIn), s = ctx.settings;
    const reps = (ctx.allReps || ctx.reps).filter((r) => !r.archived);
    const lecs = ctx.lectures.filter((l) => l.date >= ctx.from && l.date <= ctx.to);
    const wks = weeksIn(ctx.from, ctx.until || ctx.to, s);
    const word = reporterWord(s);
    const rows = [[PERIOD_TITLE[ctx.period || 'weekly'] === 'Weekly' ? 'Week' : 'Period', ctx.label || '']];
    if (ctx.until && ctx.until < ctx.to) rows.push(['Covers up to', U.formatDate(ctx.until, s.dateFormat)]);
    rows.push([word + 's in register', reps.length]);
    reporterTypes(s).length > 1 && reporterTypes(s).forEach((ty) => rows.push(['  ' + ty + 's', reps.filter((r) => typeOf(r, s) === ty).length]));
    if (wks.length <= 1) {
      const st = statusesFor(ctx, wks[0] || ctx.from);
      const count = (k) => reps.filter((r) => (st[r.id] || 'pending') === k).length;
      const lm = ctx.lectureMode !== false && !(ctx.findings || []).length;
      rows.push([word + 's that reported', count('nomissed') + count('missed')],
        [word + 's with ' + (lm ? 'no missed lecture' : 'nothing to report'), count('nomissed')],
        [word + 's reporting ' + (lm ? 'missed lectures' : 'issues or items'), count('missed')],
        [word + 's that did not submit', count('notsubmitted') + count('pending')]);
    } else {
      const pcts = wks.map((w) => { const st = statusesFor(ctx, w); return reps.length ? reps.filter((r) => ['nomissed', 'missed'].includes(st[r.id])).length / reps.length * 100 : 0; });
      rows.push(['Weeks in this report', wks.length],
        ['Average weekly reporting by ' + word.toLowerCase() + 's', Math.round(pcts.reduce((a, b) => a + b, 0) / wks.length) + '%'],
        ['Weeks with every ' + word.toLowerCase() + ' reporting', pcts.filter((p) => p >= 100).length]);
    }
    if (ctx.lectureMode !== false) rows.push(['Total missed lectures', lecs.length]);
    (ctx.formats || []).filter((f) => f.kind !== 'lecture').forEach((f) => {
      const list = (ctx.findings || []).filter((x) => x.formatId === f.id);
      if (!list.length && !reps.some((r) => root.AcadQA && root.AcadQA.formatOfRep(r, s) === f.id)) return;
      rows.push([f.name + ' – items reported', list.length]);
      if (f.action === 'ncr' || list.some((x) => x.ncrId)) rows.push([f.name + ' – NCRs raised', list.filter((x) => x.ncrId).length]);
    });
    const group = (key) => {
      const m = {};
      lecs.forEach((l) => { const k = (key === 'class' ? classLabel(l) : l[key]) || 'Not stated'; m[k] = (m[k] || 0) + 1; });
      return Object.keys(m).sort().map((k) => [k, m[k]]);
    };
    if (wks.length > 1) {
      const bm = {}; lecs.forEach((l) => { const k = l.date.slice(0, 7); bm[k] = (bm[k] || 0) + 1; });
      Object.keys(bm).sort().forEach((k) => rows.push(['Missed lectures – month: ' + mName(+k.slice(5) - 1) + ' ' + k.slice(0, 4), bm[k]]));
    }
    group('department').forEach(([k, v]) => rows.push(['Missed lectures – department: ' + k, v]));
    group('level').forEach(([k, v]) => rows.push(['Missed lectures – level: ' + k, v]));
    group('lecturer').forEach(([k, v]) => rows.push(['Missed lectures – lecturer: ' + k, v]));
    const sched = (ctx.schedule || []).filter((x) => x.date >= ctx.from && x.date <= (ctx.until || ctx.to));
    if (ctx.lectureMode !== false) rows.push(['Scheduled lectures in this ' + (ctx.period === 'weekly' || !ctx.period ? 'week' : 'period') + ' (from imported schedule)', sched.length || 'No schedule imported']);
    if (sched.length && ctx.lectureMode !== false) rows.push(['Percentage of scheduled lectures missed', (Math.round((lecs.length / sched.length) * 1000) / 10) + '%']);
    return rows;
  }

  async function workbookBlob(rows, ctx) {
    const wb = buildWorkbook(rows, ctx);
    const out = root.XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true });
    return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  root.AcadReports = { PERIODS, PERIOD_TITLE, periodOf, periodRange, shiftPeriod, weeksIn, rowUnit, yearStartMonth, reporterTypes, reporterWord, reporterLabel, typeOf, buildRows, buildWeeklyRows, buildWorkbook, workbookBlob, fileName, classLabel, levelRange, teachingDates, statusLabel, summarise };
})(typeof window !== 'undefined' ? window : globalThis);
