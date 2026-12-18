/* QualiDesk – lecture schedules (Module 2): posting model, faculty pattern, departmental schedules,
 * checks, Word/Excel import and PDF/Word/Excel export. Runs fully on the device. */
(function (root) {
  'use strict';
  const U = root.AcadUtil;

  const DEFAULT_SLOTS = [
    ['08:00', '09:30', ''], ['09:30', '10:30', ''], ['11:00', '12:00', ''], ['12:00', '13:00', ''], ['13:00', '14:00', 'Lunch Hour'], ['14:00', '17:00', '']
  ];
  const COLORS = { title: 'E5B8B7', week: 'E6B8B7', fixed: 'D9D9D9', holiday: 'FDE9D9', brk: 'EAF1DD' };

  function slotLabel(s) {
    if (s.label) return s.label;
    const f = (t) => t ? t.replace(':', '.') : '';
    return f(s.start) + '-' + f(s.end);
  }

  function newPosting(settings, opts) {
    opts = opts || {};
    const start = opts.startDate || U.weekStartOf(U.todayISO(), 1);
    return {
      id: U.uid(),
      name: opts.name || 'New posting',
      title: opts.title || '',
      level: opts.level || '',
      session: opts.session || settings.session || '',
      cohort: opts.cohort || '',
      startDate: start,
      weeks: opts.weeks || 10,
      dateFormat: 'DD.MM.YYYY',
      days: (settings.teachingDays || [1, 2, 3, 4, 5]).slice(),
      parts: opts.parts || [{ code: '', title: '', fromWeek: 1, toWeek: opts.weeks || 10 }],
      slots: DEFAULT_SLOTS.map((s, i) => ({ id: 's' + (i + 1), start: s[0], end: s[1], label: '', fixed: s[2] })),
      pattern: {},
      exceptions: {},
      holidays: [],
      breaks: [],
      departments: opts.departments || [],
      entries: {},
      signatures: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  function titleFor(p, settings) {
    if (p.title) return p.title;
    return [settings.institution.name, settings.institution.faculty || settings.institution.college, p.level, p.session, 'TIMETABLE'].filter(Boolean).join(' ').toUpperCase();
  }

  /* ---------- weeks and dates ---------- */
  function weekList(p) {
    const out = [];
    let monday = U.weekStartOf(p.startDate, 1);
    let n = 0, guard = 0, lastPart = (p.parts || [])[0] || {};
    while (n < p.weeks && guard++ < 160) {
      const fri = U.addDays(monday, 4);
      const brk = (p.breaks || []).find((b) => b.from <= monday && b.to >= fri);
      if (brk) {
        out.push({ isBreak: true, monday, label: brk.label || 'BREAK', from: brk.from, to: brk.to, part: lastPart });
      } else {
        n++;
        const part = (p.parts || []).find((x) => n >= +x.fromWeek && n <= +x.toWeek) || (p.parts || [])[0] || {};
        lastPart = part;
        out.push({ n, monday, part, partWeek: part.fromWeek ? n - (+part.fromWeek) + 1 : n });
      }
      monday = U.addDays(monday, 7);
    }
    // collapse consecutive break weeks into one
    const merged = [];
    out.forEach((w) => { const last = merged[merged.length - 1]; if (w.isBreak && last && last.isBreak && last.label === w.label) return; merged.push(w); });
    return merged;
  }

  function weekHeading(p, w) {
    if (w.isBreak) {
      const prev = w.part || {};
      return [prev.code, prev.title].filter(Boolean).join('-') + (prev.code || prev.title ? ' – ' : '') + 'WEEK *';
    }
    const part = w.part || {};
    const head = [part.code, part.title].filter(Boolean).join('-');
    return (head ? head + ' – ' : '') + 'WEEK ' + w.partWeek;
  }

  function weekDates(p, w) {
    if (w.isBreak) return [];
    const out = [];
    for (let i = 0; i < 7; i++) {
      const iso = U.addDays(w.monday, i);
      if (p.days.includes(U.fromISO(iso).getDay())) out.push(iso);
    }
    return out;
  }

  function lastDate(p) {
    const ws = weekList(p).filter((w) => !w.isBreak);
    if (!ws.length) return p.startDate;
    const d = weekDates(p, ws[ws.length - 1]);
    return d[d.length - 1] || ws[ws.length - 1].monday;
  }

  function weekOfDate(p, iso) {
    return weekList(p).find((w) => !w.isBreak && iso >= w.monday && iso <= U.addDays(w.monday, 6));
  }

  /* ---------- departments named in a cell ---------- */
  function deptList(settings, p) {
    const m = new Map();
    ((p && p.departments) || []).concat(settings.departments || []).forEach((d) => { if (d && !m.has(U.norm(d))) m.set(U.norm(d), d); });
    return Array.from(m.values());
  }

  function deptsIn(text, settings, p) {
    const n = ' ' + U.norm(text) + ' ';
    if (!n.trim()) return [];
    const found = [];
    deptList(settings, p).forEach((d) => {
      const names = [d].concat(((settings.aliases || []).find((a) => U.norm(a.canonical) === U.norm(d)) || {}).variants || []);
      if (names.some((x) => U.norm(x) && n.includes(' ' + U.norm(x) + ' '))) found.push(d);
    });
    // keep the longest names when one is inside another ("Pathology" vs "Chemical Pathology")
    return found.filter((d) => !found.some((o) => o !== d && U.norm(o).includes(U.norm(d)) && n.includes(' ' + U.norm(o) + ' ')));
  }

  function isExam(text) { return /\bexam|\bexamination|\btest\b|\bassessment\b/i.test(text || ''); }

  function holidayOn(p, iso, settings) {
    return (p.holidays || []).find((h) => h.date === iso) || (settings.holidays || []).find((h) => h.date === iso) || null;
  }

  /* Resolve what the faculty schedule says for a date and slot. */
  function cellAt(p, iso, slot, settings, opts) {
    opts = opts || {};
    if (slot.fixed) return { kind: 'fixed', text: slot.fixed, depts: [] };
    if (!opts.ignoreHoliday) {
      const h = holidayOn(p, iso, settings);
      if (h) return { kind: 'holiday', text: 'PUBLIC HOLIDAY', name: h.name, depts: [] };
    }
    const day = U.fromISO(iso).getDay();
    const raw = (src) => (src && src[slot.id]) || null;
    let base = opts.ignoreException ? null : raw((p.exceptions || {})[iso]);
    let kind = base ? 'exception' : 'pattern';
    if (!base) base = raw((p.pattern || {})[day]);
    let text = base ? (base.text || '') : '';
    let lecturer = base ? (base.lecturer || '') : '';
    let cont = false;
    if (!text.trim()) {
      // an empty slot continues the block above it on the same day (until a fixed slot such as lunch)
      const idx = p.slots.findIndex((s) => s.id === slot.id);
      for (let i = idx - 1; i >= 0; i--) {
        const s = p.slots[i];
        if (s.fixed) break;
        const src = (!opts.ignoreException && (p.exceptions || {})[iso] && p.exceptions[iso][s.id]) ? p.exceptions[iso][s.id] : (p.pattern[day] || {})[s.id];
        if (src && (src.text || '').trim()) { text = src.text; lecturer = lecturer || src.lecturer || ''; cont = true; break; }
      }
    }
    if (!text.trim()) return { kind: 'empty', text: '', depts: [] };
    const depts = deptsIn(text, settings, p);
    return { kind, text, lecturer, cont, depts, exam: isExam(text), shared: depts.length > 1 };
  }

  function key(iso, slot) { return iso + '|' + slot.id; }

  // A slot the department fills in itself (not shared, not an exam, not a holiday).
  function ownsSlot(cell, dept) {
    return (cell.kind === 'pattern' || cell.kind === 'exception') && !cell.exam && cell.depts.length === 1 && U.norm(cell.depts[0]) === U.norm(dept);
  }

  function deptDates(p, dept, settings) {
    const out = [];
    weekList(p).forEach((w) => weekDates(p, w).forEach((iso) => {
      const involved = p.slots.some((s) => {
        const c = cellAt(p, iso, s, settings);
        const base = cellAt(p, iso, s, settings, { ignoreHoliday: true });
        return c.depts.some((d) => U.norm(d) === U.norm(dept)) || base.depts.some((d) => U.norm(d) === U.norm(dept));
      });
      if (involved) out.push({ iso, week: w });
    }));
    return out;
  }

  function deptsInPosting(p, settings) {
    const set = new Map();
    weekList(p).forEach((w) => weekDates(p, w).forEach((iso) => p.slots.forEach((s) => cellAt(p, iso, s, settings).depts.forEach((d) => set.set(U.norm(d), d)))));
    Object.keys(p.entries || {}).forEach((d) => set.set(U.norm(d), d));
    return Array.from(set.values()).sort();
  }

  function entry(p, dept, iso, slot) {
    const e = (p.entries || {})[dept];
    return (e && e[key(iso, slot)]) || null;
  }

  function setEntry(p, dept, iso, slot, data) {
    p.entries = p.entries || {};
    p.entries[dept] = p.entries[dept] || {};
    const k = key(iso, slot);
    if (!data || (!data.topic && !data.lecturer && !data.venue)) delete p.entries[dept][k];
    else p.entries[dept][k] = { topic: data.topic || '', lecturer: data.lecturer || '', venue: data.venue || '' };
  }

  /* Combined view: the faculty cell, with the department's topic and lecturer when filled in. */
  function combinedAt(p, iso, slot, settings) {
    const c = cellAt(p, iso, slot, settings);
    if (c.depts.length === 1 && ownsSlot(c, c.depts[0])) {
      const e = entry(p, c.depts[0], iso, slot);
      if (e && (e.topic || e.lecturer)) return Object.assign({}, c, { source: 'department', dept: c.depts[0], topic: e.topic, lecturer: e.lecturer || '', venue: e.venue || '' });
      return Object.assign({}, c, { source: 'faculty', dept: c.depts[0] });
    }
    return Object.assign({}, c, { source: c.kind === 'fixed' || c.kind === 'holiday' ? 'fixed' : 'faculty' });
  }

  /* Lectures between two dates, for checking missed-lecture reports and the weekly report. */
  function lectureRows(postings, fromIso, toIso, settings) {
    const rows = [];
    postings.forEach((p) => weekList(p).forEach((w) => weekDates(p, w).forEach((iso) => {
      if (iso < fromIso || iso > toIso) return;
      p.slots.forEach((s) => {
        const c = combinedAt(p, iso, s, settings);
        if (c.kind === 'fixed' || c.kind === 'holiday' || c.kind === 'empty' || c.exam || !c.depts.length) return;
        c.depts.forEach((d) => rows.push({
          id: p.id + iso + s.id + d, postingId: p.id, date: iso, start: s.start, end: s.end, slotId: s.id, department: d, level: p.level,
          course: c.source === 'department' ? c.topic : c.text, lecturer: c.lecturer || '', venue: c.venue || '', live: true
        }));
      });
    })));
    return rows;
  }

  /* ---------- checks ---------- */
  function checks(p, all, settings) {
    const res = { clashes: [], orphans: [], empty: [], workload: [] };
    const from = p.startDate, to = lastDate(p);
    // lecturer clashes across every posting and department
    const rows = lectureRows(all, from, to, settings).filter((r) => r.lecturer && !/^all\b|all staff/i.test(r.lecturer));
    const byDate = {};
    rows.forEach((r) => { (byDate[r.date] = byDate[r.date] || []).push(r); });
    const seen = new Set();
    Object.keys(byDate).forEach((d) => {
      const list = byDate[d];
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (U.norm(a.lecturer) !== U.norm(b.lecturer)) continue;
        if (a.postingId === b.postingId && a.slotId === b.slotId) continue;
        if (!U.overlaps(a.start, a.end, b.start, b.end)) continue;
        if (a.postingId !== p.id && b.postingId !== p.id) continue;
        const k = [a.id, b.id].sort().join('~');
        if (seen.has(k)) continue; seen.add(k);
        res.clashes.push({ date: d, lecturer: a.lecturer, a, b });
      }
    });
    // topics that lost their slot after a faculty change, and empty slots
    const slotById = {}; p.slots.forEach((s) => { slotById[s.id] = s; });
    Object.keys(p.entries || {}).forEach((dept) => Object.keys(p.entries[dept]).forEach((k) => {
      const [iso, sid] = k.split('|');
      const s = slotById[sid];
      const c = s ? cellAt(p, iso, s, settings) : { kind: 'gone', depts: [] };
      const inRange = weekList(p).some((w) => weekDates(p, w).includes(iso));
      if (!s || !inRange || !ownsSlot(c, dept)) res.orphans.push({ dept, iso, slotId: sid, slot: s, entry: p.entries[dept][k], now: c.text || c.kind });
    }));
    deptsInPosting(p, settings).forEach((dept) => deptDates(p, dept, settings).forEach(({ iso }) => p.slots.forEach((s) => {
      const c = cellAt(p, iso, s, settings);
      if (!ownsSlot(c, dept)) return;
      const e = entry(p, dept, iso, s) || {};
      if (!e.topic || !e.lecturer) res.empty.push({ dept, iso, slot: s, missing: !e.topic && !e.lecturer ? 'topic and lecturer' : !e.topic ? 'topic' : 'lecturer' });
    })));
    // workload
    const wl = {};
    lectureRows([p], from, to, settings).forEach((r) => {
      if (!r.lecturer || /all staff/i.test(r.lecturer)) return;
      const k = U.norm(r.lecturer);
      wl[k] = wl[k] || { lecturer: r.lecturer, slots: 0, minutes: 0, depts: new Set() };
      wl[k].slots++; wl[k].minutes += (U.toMinutes(r.end) - U.toMinutes(r.start)) || 0; wl[k].depts.add(r.department);
    });
    res.workload = Object.values(wl).map((x) => ({ lecturer: x.lecturer, slots: x.slots, hours: Math.round(x.minutes / 6) / 10, depts: Array.from(x.depts).join(', ') })).sort((a, b) => b.hours - a.hours);
    return res;
  }

  /* ---------- export model (vertical layout like the samples) ---------- */
  function dateLabel(p, iso) { return U.dayName(iso) + ' / ' + U.formatDate(iso, p.dateFormat || 'DD.MM.YYYY'); }

  // mode: 'faculty' | 'department' | 'combined'
  function exportModel(p, settings, mode, dept) {
    const blocks = [{ type: 'title', text: titleFor(p, settings) }];
    const withLecturer = mode !== 'faculty';
    const weeks = weekList(p);
    const deptSet = mode === 'department' ? new Set(deptDates(p, dept, settings).map((x) => x.iso)) : null;
    weeks.forEach((w) => {
      if (w.isBreak) {
        if (mode === 'department' && !(p.breaks || []).length) return;
        blocks.push({ type: 'week', text: weekHeading(p, w) });
        const lbl = 'Monday-Sunday / ' + U.formatDate(w.from, p.dateFormat) + '-' + U.formatDate(w.to, p.dateFormat);
        const rows = p.slots.map((s) => ({ hour: slotLabel(s), content: s.fixed || (w.label || 'BREAK').toUpperCase(), lecturer: '', style: s.fixed ? 'fixed' : 'brk', bold: !!s.fixed }));
        blocks.push({ type: 'day', label: lbl, rows });
        return;
      }
      const dates = weekDates(p, w).filter((iso) => !deptSet || deptSet.has(iso));
      if (!dates.length) return;
      blocks.push({ type: 'week', text: weekHeading(p, w) });
      dates.forEach((iso) => {
        let prevText = null;
        const rows = p.slots.map((s) => {
          const c = mode === 'faculty' ? cellAt(p, iso, s, settings) : combinedAt(p, iso, s, settings);
          if (c.kind === 'fixed') { prevText = null; return { hour: slotLabel(s), content: c.text, lecturer: '', style: 'fixed', bold: true }; }
          if (c.kind === 'holiday') return { hour: slotLabel(s), content: c.text, lecturer: '', style: 'holiday', bold: true };
          if (mode === 'department') {
            if (ownsSlot(c, dept)) { const e = entry(p, dept, iso, s) || {}; prevText = null; return { hour: slotLabel(s), content: e.topic || '', lecturer: e.lecturer || '', style: 'normal', bold: false }; }
            const show = c.cont && prevText === c.text ? '' : c.text;
            prevText = c.text;
            return { hour: slotLabel(s), content: show, lecturer: show ? (c.lecturer || '') : '', style: 'normal', bold: true };
          }
          if (mode === 'combined' && c.source === 'department') { prevText = null; return { hour: slotLabel(s), content: c.topic, lecturer: c.lecturer, style: 'normal', bold: false }; }
          // faculty: show a department's name once at the start of its block, as in the sample
          const show = c.cont && prevText === c.text ? '' : c.text;
          prevText = c.text;
          return { hour: slotLabel(s), content: show, lecturer: withLecturer && show ? (c.lecturer || '') : '', style: 'normal', bold: true };
        });
        blocks.push({ type: 'day', label: dateLabel(p, iso), iso, rows });
      });
    });
    const sig = mode === 'department' ? signatureFor(p, dept, settings) : null;
    return { blocks, withLecturer, signature: sig, name: fileName(p, mode, dept) };
  }

  function signatureFor(p, dept, settings) {
    const s = (p.signatures || {})[dept];
    if (s && (s.name || s.title)) return s;
    const h = (settings.hods || []).find((x) => U.norm(x.department) === U.norm(dept));
    return { name: h ? h.name : '', title: (settings.terms.hod || 'HOD') + ', ' + String(dept).toUpperCase() };
  }

  function fileName(p, mode, dept) {
    const base = [p.level, p.session, p.cohort].filter(Boolean).join(' ') || p.name;
    const what = mode === 'department' ? dept + ' lecture schedule' : mode === 'combined' ? 'Combined lecture schedule' : 'Faculty lecture schedule';
    return (what + ' ' + base).replace(/[\/\\:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
  }

  /* PDF */
  function pdfBlob(model) {
    const { jsPDF } = root.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const body = [];
    const hex = (h) => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    const cols = model.withLecturer ? 4 : 3;
    model.blocks.forEach((b) => {
      if (b.type === 'title') body.push([{ content: b.text, colSpan: cols, styles: { fillColor: hex(COLORS.title), fontStyle: 'bold', halign: 'center', fontSize: 10.5 } }]);
      else if (b.type === 'week') body.push([{ content: 'DATE', styles: { fontStyle: 'bold' } }, { content: 'HOUR', styles: { fontStyle: 'bold' } }, { content: b.text, colSpan: cols - 2, styles: { fillColor: hex(COLORS.week), fontStyle: 'bold' } }]);
      else b.rows.forEach((r, i) => {
        const fill = r.style === 'fixed' ? hex(COLORS.fixed) : r.style === 'holiday' ? hex(COLORS.holiday) : r.style === 'brk' ? hex(COLORS.brk) : null;
        const st = (extra) => Object.assign({ fontStyle: r.bold ? 'bold' : 'normal' }, fill ? { fillColor: fill } : {}, extra || {});
        const row = [];
        if (i === 0) row.push({ content: b.label.replace(' / ', '\n'), rowSpan: b.rows.length, styles: { fontStyle: 'bold', valign: 'middle' } });
        row.push({ content: r.hour, styles: fill ? { fillColor: fill } : {} });
        row.push({ content: r.content, styles: st() });
        if (model.withLecturer) row.push({ content: r.lecturer, styles: st({ fontStyle: 'normal' }) });
        body.push(row);
      });
    });
    body.forEach((row) => row.forEach((c) => { c.content = U.pdfSafe(c.content); }));
    doc.autoTable({
      body, theme: 'grid', margin: { left: 14, right: 14, top: 14, bottom: 16 },
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 1.6, lineColor: [90, 90, 90], lineWidth: 0.15, textColor: 15, valign: 'middle' },
      columnStyles: model.withLecturer ? { 0: { cellWidth: 26 }, 1: { cellWidth: 22 }, 2: { cellWidth: 'auto' }, 3: { cellWidth: 42 } } : { 0: { cellWidth: 28 }, 1: { cellWidth: 24 }, 2: { cellWidth: 'auto' } }
    });
    if (model.signature && (model.signature.name || model.signature.title)) {
      let y = doc.lastAutoTable.finalY + 14;
      if (y > 270) { doc.addPage(); y = 30; }
      doc.setFont('helvetica', 'bold').setFontSize(10.5);
      doc.text(U.pdfSafe(model.signature.name || ''), 14, y);
      doc.setFont('helvetica', 'normal');
      doc.text(U.pdfSafe(model.signature.title || ''), 14, y + 5.5);
    }
    U.pdfFooter(doc, root.AcadApp && root.AcadApp._settings ? root.AcadApp._settings() : null);
    return doc.output('blob');
  }

  /* Word */
  function docxBlob(model) {
    const D = root.docx;
    const border = { style: D.BorderStyle.SINGLE, size: 4, color: '000000' };
    const borders = { top: border, bottom: border, left: border, right: border };
    const widths = model.withLecturer ? [1500, 1250, 4700, 2196] : [1600, 1350, 6696];
    const total = widths.reduce((a, b) => a + b, 0);
    const cell = (text, w, opt) => {
      opt = opt || {};
      const lines = String(text || '').split('\n');
      return new D.TableCell({
        borders, width: { size: w, type: D.WidthType.DXA }, columnSpan: opt.span, rowSpan: opt.rowSpan,
        verticalAlign: D.VerticalAlign.CENTER,
        shading: opt.fill ? { fill: opt.fill, type: D.ShadingType.CLEAR, color: 'auto' } : undefined,
        margins: { top: 30, bottom: 30, left: 70, right: 70 },
        children: lines.map((ln) => new D.Paragraph({ alignment: opt.center ? D.AlignmentType.CENTER : D.AlignmentType.LEFT, children: [new D.TextRun({ text: ln, bold: !!opt.bold, size: 18, font: 'Calibri' })] }))
      });
    };
    const rows = [];
    model.blocks.forEach((b) => {
      if (b.type === 'title') rows.push(new D.TableRow({ children: [cell(b.text, total, { span: widths.length, fill: COLORS.title, bold: true, center: true })] }));
      else if (b.type === 'week') rows.push(new D.TableRow({ cantSplit: true, children: [cell('DATE', widths[0], { bold: true }), cell('HOUR', widths[1], { bold: true }), cell(b.text, total - widths[0] - widths[1], { span: widths.length - 2, fill: COLORS.week, bold: true })] }));
      else b.rows.forEach((r, i) => {
        const fill = r.style === 'fixed' ? COLORS.fixed : r.style === 'holiday' ? COLORS.holiday : r.style === 'brk' ? COLORS.brk : undefined;
        const children = [];
        if (i === 0) children.push(cell(b.label.replace(' / ', '\n'), widths[0], { rowSpan: b.rows.length, bold: true }));
        children.push(cell(r.hour, widths[1], { fill }));
        children.push(cell(r.content, widths[2], { fill, bold: r.bold }));
        if (model.withLecturer) children.push(cell(r.lecturer, widths[3], { fill }));
        rows.push(new D.TableRow({ cantSplit: true, children }));
      });
    });
    const children = [new D.Table({ width: { size: total, type: D.WidthType.DXA }, columnWidths: widths, rows })];
    if (model.signature && (model.signature.name || model.signature.title)) {
      children.push(new D.Paragraph({ spacing: { before: 400 }, children: [new D.TextRun({ text: model.signature.name || '', bold: true, font: 'Calibri', size: 22 })] }));
      children.push(new D.Paragraph({ children: [new D.TextRun({ text: model.signature.title || '', font: 'Calibri', size: 22 })] }));
    }
    const doc = new D.Document({ creator: 'QualiDesk', title: model.name, sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 900, bottom: 900, left: 1100, right: 1100 } } }, footers: U.docxFooters(D, root.AcadApp && root.AcadApp._settings ? root.AcadApp._settings() : null), children }] });
    return D.Packer.toBlob(doc);
  }

  /* Excel */
  function xlsxBlob(model) {
    const XLSX = root.XLSX;
    const aoa = [], merges = [], styles = [];
    const ncol = model.withLecturer ? 4 : 3;
    const thin = { style: 'thin', color: { rgb: '000000' } };
    const B = { top: thin, bottom: thin, left: thin, right: thin };
    const push = (vals, st) => { aoa.push(vals.concat(Array(ncol - vals.length).fill(''))); styles.push(st); };
    model.blocks.forEach((b) => {
      if (b.type === 'title') { merges.push({ s: { r: aoa.length, c: 0 }, e: { r: aoa.length, c: ncol - 1 } }); push([b.text], { fill: COLORS.title, bold: true, center: true }); }
      else if (b.type === 'week') { if (ncol > 3) merges.push({ s: { r: aoa.length, c: 2 }, e: { r: aoa.length, c: ncol - 1 } }); push(['DATE', 'HOUR', b.text], { bold: true, fillFrom: 2, fill: COLORS.week }); }
      else {
        const r0 = aoa.length;
        b.rows.forEach((r, i) => {
          const fill = r.style === 'fixed' ? COLORS.fixed : r.style === 'holiday' ? COLORS.holiday : r.style === 'brk' ? COLORS.brk : null;
          push([i === 0 ? b.label.replace(' / ', '\n') : '', r.hour, r.content].concat(model.withLecturer ? [r.lecturer] : []), { fill, fillFrom: 1, contentBold: r.bold, dateBold: true });
        });
        if (b.rows.length > 1) merges.push({ s: { r: r0, c: 0 }, e: { r: r0 + b.rows.length - 1, c: 0 } });
      }
    });
    if (model.signature && (model.signature.name || model.signature.title)) { push([''], { plain: true }); push([model.signature.name || ''], { plain: true, bold: true }); push([model.signature.title || ''], { plain: true }); }
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    aoa.forEach((row, r) => row.forEach((v, c) => {
      const ref = XLSX.utils.encode_cell({ r, c });
      if (!ws[ref]) ws[ref] = { t: 's', v: '' };
      const st = styles[r] || {};
      const s = { font: { name: 'Calibri', sz: 10, bold: !!(st.bold || (c === 0 && st.dateBold) || (c === 2 && st.contentBold)) }, alignment: { wrapText: true, vertical: 'center', horizontal: st.center ? 'center' : 'left' } };
      if (!st.plain) s.border = B;
      if (st.fill && c >= (st.fillFrom || 0)) s.fill = { patternType: 'solid', fgColor: { rgb: st.fill } };
      ws[ref].s = s;
    }));
    ws['!merges'] = merges;
    ws['!cols'] = (model.withLecturer ? [16, 13, 52, 26] : [18, 14, 60]).map((w) => ({ wch: w }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Timetable');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true });
    return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  /* ---------- import ---------- */

  // Read the tables of a .docx file without extra libraries (ZIP + inflate built into the browser).
  async function readDocxTables(buf) {
    const files = await unzip(buf, ['word/document.xml']);
    const xml = files['word/document.xml'];
    if (!xml) throw new Error('This does not look like a Word (.docx) file.');
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const dom = new DOMParser().parseFromString(xml, 'application/xml');
    const runText = (p) => Array.from(p.getElementsByTagNameNS(W, 't')).map((t) => t.textContent).join('');
    const textOf = (el) => el.localName === 'p' ? runText(el) : Array.from(el.getElementsByTagNameNS(W, 'p')).map(runText).join('\n');
    const tables = [];
    const paras = [];
    const bodyEl = dom.getElementsByTagNameNS(W, 'body')[0];
    Array.from(bodyEl.childNodes).forEach((n) => { if (n.localName === 'p') { const t = textOf(n).trim(); if (t) paras.push(t); } });
    Array.from(dom.getElementsByTagNameNS(W, 'tbl')).forEach((tbl) => {
      const rows = [];
      let above = [];
      Array.from(tbl.childNodes).filter((n) => n.localName === 'tr').forEach((tr) => {
        const row = [];
        let col = 0;
        Array.from(tr.childNodes).filter((n) => n.localName === 'tc').forEach((tc) => {
          const pr = Array.from(tc.childNodes).find((n) => n.localName === 'tcPr');
          let span = 1, vmerge = null;
          if (pr) {
            const gs = Array.from(pr.childNodes).find((n) => n.localName === 'gridSpan');
            if (gs) span = +gs.getAttributeNS(W, 'val') || 1;
            const vm = Array.from(pr.childNodes).find((n) => n.localName === 'vMerge');
            if (vm) vmerge = vm.getAttributeNS(W, 'val') || 'continue';
          }
          let text = textOf(tc).replace(/ /g, ' ').trim();
          if (vmerge === 'continue') text = above[col] || '';
          for (let i = 0; i < span; i++) { row[col + i] = i === 0 ? text : ''; }
          col += span;
        });
        rows.push(row);
        above = row;
      });
      tables.push(rows);
    });
    return { tables, paras };
  }

  async function unzip(buf, wanted) {
    const dv = new DataView(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('This file could not be opened as a Word document.');
    const count = dv.getUint16(eocd + 10, true);
    let off = dv.getUint32(eocd + 16, true);
    const out = {};
    for (let n = 0; n < count; n++) {
      const method = dv.getUint16(off + 10, true), csize = dv.getUint32(off + 20, true);
      const nlen = dv.getUint16(off + 28, true), elen = dv.getUint16(off + 30, true), clen = dv.getUint16(off + 32, true);
      const local = dv.getUint32(off + 42, true);
      const name = new TextDecoder().decode(new Uint8Array(buf, off + 46, nlen));
      off += 46 + nlen + elen + clen;
      if (!wanted.includes(name)) continue;
      const lnl = dv.getUint16(local + 26, true), lel = dv.getUint16(local + 28, true);
      const data = new Uint8Array(buf, local + 30 + lnl + lel, csize);
      let bytes;
      if (method === 0) bytes = data;
      else {
        const ds = new DecompressionStream('deflate-raw');
        bytes = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer());
      }
      out[name] = new TextDecoder().decode(bytes);
    }
    return out;
  }

  // Turn table rows (Date | Hour | Content | Lecturer) into dated lines.
  function rowsToLines(rows, settings) {
    const lines = [];
    let heading = null, lastDate = null;
    rows.forEach((r) => {
      const cells = r.map((c) => U.cleanText(c || '').trim());
      const nonEmpty = cells.filter(Boolean);
      if (!nonEmpty.length) return;
      const joined = cells.join(' ');
      const wk = /week\s*([0-9*]+)/i.exec(joined);
      if (wk && (/^date$/i.test(cells[0]) || !U.parseDate(cells[0], { dateFormat: 'DD/MM/YYYY' }))) {
        heading = cells.find((c) => /week/i.test(c)) || joined;
        return;
      }
      const dateCell = cells[0];
      let dates = (dateCell.match(/\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4}/g) || []).map((x) => U.parseDate(x, { dateFormat: 'DD/MM/YYYY' })).filter(Boolean);
      if (!dates.length && !dateCell && lastDate && /\d/.test(cells[1] || '')) dates = [lastDate];
      if (!dates.length) return;
      if (!dates[1]) lastDate = dates[0];
      // the hour cell is the first cell after the date that holds a time
      let hi = 1;
      while (hi < cells.length && !/\d/.test(cells[hi])) hi++;
      const hourText = cells[hi] || '';
      const tr = U.parseTimeRange(normaliseTimes(hourText), { dayStart: settings.dayStart, dayEnd: settings.dayEnd });
      const rest = cells.slice(hi + 1).filter((c, i, a) => c || i < a.length);
      const content = rest[0] || '';
      const lecturer = rest.slice(1).filter(Boolean).join(' ');
      lines.push({ date: dates[0], dateTo: dates[1] || null, start: tr ? tr.start : null, end: tr ? tr.end : null, hour: hourText, content, lecturer, heading });
    });
    return lines;
  }

  function normaliseTimes(s) { return String(s || '').replace(/\b(\d{1,2})(\d{2})\b/g, (m, h, mm) => (+h <= 23 && +mm <= 59 ? h + ':' + mm : m)); }

  function parseHeading(h) {
    if (!h) return null;
    const m = /^(.*?)\s*[–-]+\s*WEEK\s*([0-9*]+)/i.exec(h.replace(/\s+/g, ' '));
    if (!m) return null;
    const head = m[1].trim();
    const cm = /^([A-Z]{2,5}\s?\d{2,4})\s*-\s*(.*)$/i.exec(head);
    return { code: cm ? cm[1].replace(/\s/g, '') : '', title: cm ? cm[2].trim() : head, week: m[2] };
  }

  const FIXED_WORDS = /^(lunch( hour)?|break|tea break)$/i;

  /* Build a posting (faculty schedule) from imported lines. */
  function postingFromLines(lines, settings, opts) {
    if (!lines.length) throw new Error('No dated rows were found. The table needs Date and Hour columns.');
    const p = newPosting(settings, opts);
    // slots in order of first appearance
    const slotMap = new Map();
    lines.filter((l) => l.start).forEach((l) => {
      const k = l.start + '-' + (l.end || '');
      if (!slotMap.has(k)) slotMap.set(k, { start: l.start, end: l.end || '', fixedVotes: 0, total: 0 });
      const s = slotMap.get(k); s.total++; if (FIXED_WORDS.test(l.content.trim())) s.fixedVotes++;
    });
    const slots = Array.from(slotMap.values()).sort((a, b) => a.start.localeCompare(b.start));
    p.slots = slots.map((s, i) => ({ id: 's' + (i + 1), start: s.start, end: s.end, label: '', fixed: s.fixedVotes >= s.total * 0.6 ? titleish((lines.find((l) => l.start === s.start && FIXED_WORDS.test(l.content.trim())) || {}).content || 'Lunch Hour') : '' }));
    const slotFor = (l) => p.slots.find((s) => s.start === l.start && (s.end || '') === (l.end || ''));
    // breaks (date ranges) and holidays
    lines.filter((l) => l.dateTo).forEach((l) => { if (!p.breaks.some((b) => b.from === l.date)) p.breaks.push({ from: l.date, to: l.dateTo, label: titleish(l.content || 'Break') }); });
    let dated = lines.filter((l) => !l.dateTo && slotFor(l));
    // whole weeks where every teaching slot says "break/vacation/recess" become breaks (not counted as weeks)
    const BREAKWORD = /\b(break|vacation|recess|holidays)\b/i;
    const byMonday = {};
    dated.forEach((l) => { const m = U.weekStartOf(l.date, 1); (byMonday[m] = byMonday[m] || []).push(l); });
    Object.keys(byMonday).forEach((m) => {
      const teach = byMonday[m].filter((l) => !slotFor(l).fixed);
      const texts = Array.from(new Set(teach.map((l) => l.content.trim().toUpperCase()).filter(Boolean)));
      const starWeek = byMonday[m].some((l) => /week\s*\*/i.test(l.heading || ''));
      if (teach.length && texts.length === 1 && (BREAKWORD.test(texts[0]) || starWeek)) {
        p.breaks.push({ from: m, to: U.addDays(m, 6), label: titleish(texts[0]) });
        dated = dated.filter((l) => U.weekStartOf(l.date, 1) !== m);
      }
    });
    const allDates = Array.from(new Set(dated.map((l) => l.date))).sort();
    p.startDate = U.weekStartOf(allDates[0], 1);
    p.days = Array.from(new Set(allDates.map((d) => U.fromISO(d).getDay()))).sort();
    // calendar weeks with no rows at all inside the schedule are breaks too
    const have = new Set(allDates.map((d) => U.weekStartOf(d, 1)));
    for (let m = p.startDate; m <= U.weekStartOf(allDates[allDates.length - 1], 1); m = U.addDays(m, 7)) {
      if (!have.has(m) && !p.breaks.some((b) => b.from <= m && b.to >= U.addDays(m, 4))) {
        const near = p.breaks.find((b) => b.to === U.addDays(m, -1) || b.from === U.addDays(m, 7)) || p.breaks.find((b) => b.from <= U.addDays(m, 6) && b.to >= m);
        p.breaks.push({ from: m, to: U.addDays(m, 6), label: near ? near.label : 'Break' });
      }
    }
    // join touching breaks with the same label
    p.breaks.sort((x, y) => x.from.localeCompare(y.from));
    p.breaks = p.breaks.reduce((acc, b) => { const last = acc[acc.length - 1]; if (last && last.label === b.label && U.addDays(last.to, 1) >= b.from) { if (b.to > last.to) last.to = b.to; } else acc.push(Object.assign({}, b)); return acc; }, []);
    // parts from the week headings
    const parts = [];
    let weekNo = 0, lastHeading = null;
    const mondays = Array.from(new Set(allDates.map((d) => U.weekStartOf(d, 1)))).sort();
    const headingByMonday = {};
    dated.forEach((l) => { const m = U.weekStartOf(l.date, 1); if (l.heading && !headingByMonday[m]) headingByMonday[m] = l.heading; });
    mondays.forEach((m) => {
      if (p.breaks.some((b) => b.from <= m && b.to >= U.addDays(m, 4))) return;
      weekNo++;
      const h = parseHeading(headingByMonday[m] || lastHeading);
      lastHeading = headingByMonday[m] || lastHeading;
      const key = h ? (h.code + '|' + U.norm(h.title)) : '';
      const cur = parts[parts.length - 1];
      if (cur && cur.key === key) cur.toWeek = weekNo;
      else parts.push({ key, code: h ? h.code : '', title: h ? h.title : '', fromWeek: weekNo, toWeek: weekNo });
    });
    p.weeks = weekNo;
    p.parts = parts.map((x) => ({ code: x.code, title: x.title, fromWeek: x.fromWeek, toWeek: x.toWeek }));
    // cell text per date/slot
    const cells = {};
    dated.forEach((l) => {
      const s = slotFor(l);
      if (s.fixed) return;
      const txt = l.content.trim();
      if (/^public holiday/i.test(txt)) { if (!p.holidays.some((h) => h.date === l.date)) p.holidays.push({ date: l.date, name: 'Public holiday' }); return; }
      (cells[l.date] = cells[l.date] || {})[s.id] = { text: txt, lecturer: l.lecturer || '' };
    });
    // weekly pattern = most common text per weekday and slot
    p.days.forEach((wd) => {
      p.pattern[wd] = {};
      p.slots.forEach((s) => {
        if (s.fixed) return;
        const votes = {};
        Object.keys(cells).filter((d) => U.fromISO(d).getDay() === wd).forEach((d) => { const c = cells[d][s.id]; const t = c ? c.text : ''; votes[t] = (votes[t] || 0) + 1; });
        const best = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];
        if (best) p.pattern[wd][s.id] = { text: best, lecturer: '' };
      });
    });
    // teaching departments = the names used in the weekly pattern (split on "/")
    const names = new Map();
    Object.values(p.pattern).forEach((day) => Object.values(day).forEach((c) => String(c.text || '').split('/').forEach((x) => {
      const t = x.trim();
      if (t && !/self study|revision|exam|break|holiday|lunch|free|clinic|posting/i.test(t) && t.length < 60) names.set(U.norm(t), titleish(t));
    })));
    p.departments = Array.from(names.values());
    // exceptions where a date differs from the pattern
    Object.keys(cells).forEach((d) => {
      const wd = U.fromISO(d).getDay();
      p.slots.forEach((s) => {
        if (s.fixed) return;
        const c = cells[d][s.id] || { text: '', lecturer: '' };
        const pt = (p.pattern[wd] || {})[s.id] || { text: '' };
        if (c.text !== (pt.text || '') || c.lecturer) {
          p.exceptions[d] = p.exceptions[d] || {};
          p.exceptions[d][s.id] = { text: c.text || ' ', lecturer: c.lecturer || '' };
        }
      });
    });
    return p;
  }

  function titleish(s) { s = String(s || '').trim(); return s === s.toUpperCase() ? U.titleCase(s) : s; }

  /* Put a department's topics and lecturers into an existing posting. Returns counts. */
  function importDepartment(p, dept, lines, settings) {
    let placed = 0, outside = 0;
    lines.forEach((l) => {
      if (l.dateTo || !l.start) return;
      const s = p.slots.find((x) => x.start === l.start) || p.slots.find((x) => U.overlaps(x.start, x.end, l.start, l.end));
      if (!s || s.fixed) return;
      const c = cellAt(p, l.date, s, settings);
      const txt = l.content.trim();
      if (/^public holiday/i.test(txt)) { if (!(p.holidays || []).some((h) => h.date === l.date)) (p.holidays = p.holidays || []).push({ date: l.date, name: 'Public holiday' }); return; }
      if (!txt || c.kind === 'holiday') return;
      if (U.norm(txt) === U.norm(c.text)) return; // just repeats the faculty cell
      if (/public holiday|lunch/i.test(txt)) return;
      setEntry(p, dept, l.date, s, { topic: txt, lecturer: l.lecturer });
      if (ownsSlot(c, dept)) placed++; else outside++;
    });
    return { placed, outside };
  }

  function guessDepartment(paras, lines, settings, p) {
    const sig = paras.find((t) => /\b(hod|head)\b/i.test(t));
    if (sig) { const d = deptsIn(sig, settings, p); if (d.length) return d[0]; }
    const votes = {};
    lines.forEach((l) => deptsIn(l.content, settings, p).forEach((d) => { votes[d] = (votes[d] || 0) + 1; }));
    return Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0] || '';
  }

  function sheetRowsToLines(rows, settings) {
    // Excel/CSV: find columns by heading
    const head = (rows[0] || []).map((h) => U.norm(h));
    const find = (re) => head.findIndex((h) => re.test(h));
    const di = find(/^date|day/), hi = find(/hour|time|period/), ci = find(/content|course|topic|subject|title/), li = find(/lecturer|staff|tutor/);
    if (di < 0 || hi < 0) return rowsToLines(rows, settings);
    return rowsToLines(rows.slice(1).map((r) => [r[di], r[hi], ci >= 0 ? r[ci] : '', li >= 0 ? r[li] : '']), settings);
  }

  root.AcadSchedule = {
    newPosting, titleFor, deptList, weekList, weekHeading, weekDates, weekOfDate, lastDate, slotLabel, deptsIn, cellAt, ownsSlot, deptDates, deptsInPosting,
    entry, setEntry, combinedAt, lectureRows, checks, exportModel, signatureFor, pdfBlob, docxBlob, xlsxBlob, key,
    readDocxTables, rowsToLines, sheetRowsToLines, postingFromLines, importDepartment, guessDepartment, holidayOn, isExam, DEFAULT_SLOTS
  };
})(typeof window !== 'undefined' ? window : globalThis);
