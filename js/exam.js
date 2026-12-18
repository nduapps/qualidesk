/* QualiDesk – exam timetable (Module 1) and exam seating (Module 4): model, checks, import, export. */
(function (root) {
  'use strict';
  const U = root.AcadUtil;
  const TYPES = ['MCQ', 'SAQ', 'Essay', 'OSCE', 'Practical', 'Oral', 'CBT', 'Other'];
  const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

  function roman(n) { return ROMAN[n] || String(n); }
  // "1", "I", "11" (typed for II), "2", "ii" -> 1, 2 …
  function paperNumber(s) {
    s = String(s || '').trim().toUpperCase();
    if (/^1+$/.test(s) && s.length <= 3) return s.length;      // 1, 11, 111 as typed for I, II, III
    if (/^\d+$/.test(s)) return +s;
    const i = ROMAN.indexOf(s);
    return i > 0 ? i : 1;
  }

  // "09:00" -> "9.00AM"
  function examTime(t, use24) {
    if (!t) return '';
    let [h, m] = t.split(':').map(Number);
    if (use24) return U.pad(h) + '.' + U.pad(m);
    const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return h + '.' + U.pad(m) + ap;
  }
  function examRange(a, b, use24) { return examTime(a, use24) + (b ? '-' + examTime(b, use24) : ''); }

  function newExam(settings, opts) {
    opts = opts || {};
    return {
      id: U.uid(),
      title: opts.title || 'Examination timetable',
      level: opts.level || '',
      layout: 'grid',
      orientation: 'portrait',
      sessions: [{ id: 'm', name: 'Morning', start: '09:00', end: '13:00' }, { id: 'a', name: 'Afternoon', start: '14:00', end: '17:00' }],
      papers: [],
      dayVenues: {},
      days: [],
      signatory: { name: '', title: 'Dean' },
      listColumns: ['sn', 'date', 'day', 'time', 'code', 'subject', 'paper', 'type', 'level', 'venue', 'students', 'invigilators', 'remarks'],
      versions: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  function newPaper(o) {
    return Object.assign({ id: U.uid(), date: '', sessionId: '', subject: '', code: '', paperNo: 1, type: '', start: '', end: '', level: '', department: '', venue: '', students: '', invigilators: '', remarks: '' }, o || {});
  }

  function examDates(e) {
    return Array.from(new Set((e.days || []).concat(e.papers.map((p) => p.date)).filter(Boolean))).sort();
  }

  function sortPapers(list) { return list.slice().sort((a, b) => (a.date + (a.start || '') + a.paperNo).localeCompare(b.date + (b.start || '') + b.paperNo)); }

  function venueOf(e, p) { return p.venue || (e.dayVenues || {})[p.date] || ''; }

  // Group papers in a session cell by subject, in time order.
  function cell(e, date, sessionId) {
    const ps = sortPapers(e.papers.filter((p) => p.date === date && p.sessionId === sessionId));
    const groups = [];
    ps.forEach((p) => {
      let g = groups.find((x) => U.norm(x.subject) === U.norm(p.subject));
      if (!g) { g = { subject: p.subject, code: p.code, papers: [] }; groups.push(g); }
      g.papers.push(p);
    });
    return groups;
  }

  function sessionFor(e, start) {
    if (!start) return e.sessions[0] ? e.sessions[0].id : '';
    const m = U.toMinutes(start);
    const s = e.sessions.find((x) => m >= U.toMinutes(x.start) && m < U.toMinutes(x.end));
    if (s) return s.id;
    // nearest session
    return e.sessions.slice().sort((a, b) => Math.abs(U.toMinutes(a.start) - m) - Math.abs(U.toMinutes(b.start) - m))[0].id;
  }

  function dateRangeText(e) {
    const d = examDates(e);
    if (!d.length) return '';
    if (d.length === 1) return U.longDate(d[0]);
    const a = U.fromISO(d[0]), b = U.fromISO(d[d.length - 1]);
    const mon = (x) => U.titleCase(U.MONTHS[x.getMonth()]);
    if (a.getFullYear() === b.getFullYear()) {
      return U.ordinal(a.getDate()) + ' ' + mon(a) + (a.getMonth() === b.getMonth() ? '' : '') + ' - ' + U.ordinal(b.getDate()) + ' ' + mon(b) + ' ' + b.getFullYear();
    }
    return U.longDate(d[0]) + ' - ' + U.longDate(d[d.length - 1]);
  }

  /* ---------- checks ---------- */
  function hallsFor(venue, settings) {
    return String(venue || '').split(/\s*(?:&|,|\band\b|\/|\+)\s*/i).map((x) => x.trim()).filter(Boolean)
      .map((n) => ({ name: n, hall: (settings.halls || []).find((h) => U.norm(h.name) === U.norm(n)) }));
  }

  function checks(e, settings) {
    const out = [];
    const ps = sortPapers(e.papers);
    const sess = {}; e.sessions.forEach((s) => { sess[s.id] = s; });
    const label = (p) => (p.subject || 'Paper') + ' ' + 'Paper ' + roman(p.paperNo);
    ps.forEach((p) => {
      const s = sess[p.sessionId];
      if (s && p.start && (U.toMinutes(p.start) < U.toMinutes(s.start) || U.toMinutes(p.end || p.start) > U.toMinutes(s.end))) {
        out.push({ level: 'error', paperIds: [p.id], text: label(p) + ' on ' + U.formatDate(p.date, settings.dateFormat) + ' (' + examRange(p.start, p.end) + ') is outside the ' + s.name + ' session (' + examRange(s.start, s.end) + ').' });
      }
      if (p.start && p.end && U.toMinutes(p.end) <= U.toMinutes(p.start)) out.push({ level: 'error', paperIds: [p.id], text: label(p) + ': end time is not after start time.' });
      const cap = hallsFor(venueOf(e, p), settings);
      const total = cap.reduce((a, x) => a + ((x.hall && +x.hall.capacity) || 0), 0);
      if (p.students && total && +p.students > total) out.push({ level: 'error', paperIds: [p.id], text: label(p) + ': ' + p.students + ' students but ' + venueOf(e, p) + ' seats only ' + total + '.' });
    });
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i], b = ps[j];
      if (a.date !== b.date || !a.start || !b.start || !U.overlaps(a.start, a.end, b.start, b.end)) continue;
      const la = a.level || e.level, lb = b.level || e.level;
      if (U.norm(la) === U.norm(lb)) out.push({ level: 'error', paperIds: [a.id, b.id], text: (la ? la + ': ' : 'Same class: ') + label(a) + ' and ' + label(b) + ' overlap on ' + U.formatDate(a.date, settings.dateFormat) + '.' });
      else {
        const va = hallsFor(venueOf(e, a), settings).map((x) => U.norm(x.name)), vb = hallsFor(venueOf(e, b), settings).map((x) => U.norm(x.name));
        if (va.some((v) => vb.includes(v)) && U.norm(a.subject) !== U.norm(b.subject)) out.push({ level: 'warn', paperIds: [a.id, b.id], text: 'Shared venue at the same time: ' + label(a) + ' and ' + label(b) + ' (' + venueOf(e, a) + '). Fine if the seating mixes them.' });
      }
      const ia = String(a.invigilators || '').split(/[,;]/).map(U.norm).filter(Boolean), ib = String(b.invigilators || '').split(/[,;]/).map(U.norm).filter(Boolean);
      const both = ia.filter((x) => ib.includes(x));
      if (both.length && U.norm(venueOf(e, a)) !== U.norm(venueOf(e, b))) out.push({ level: 'error', paperIds: [a.id, b.id], text: 'Invigilator in two places: ' + both.join(', ') + ' (' + label(a) + ' / ' + label(b) + ').' });
    }
    return out;
  }

  /* ---------- versions ---------- */
  function addVersion(e, label) {
    e.versions = e.versions || [];
    e.versions.unshift({ ts: new Date().toISOString(), label: label || '', data: JSON.stringify({ title: e.title, level: e.level, sessions: e.sessions, papers: e.papers, dayVenues: e.dayVenues, days: e.days, signatory: e.signatory }) });
    if (e.versions.length > 30) e.versions.length = 30;
  }

  function restoreVersion(e, i) {
    const v = JSON.parse(e.versions[i].data);
    Object.assign(e, v);
  }

  function compare(e, i, settings) {
    const old = JSON.parse(e.versions[i].data);
    const key = (p) => p.id;
    const sname = (ex, p) => ((ex.sessions || []).find((s) => s.id === p.sessionId) || {}).name || '';
    const desc = (p, ex) => U.formatDate(p.date, settings.dateFormat) + ' ' + sname(ex || e, p) + ' ' + (p.subject || '') + ' Paper ' + roman(p.paperNo) + ' ' + (p.type || '') + ' ' + examRange(p.start, p.end);
    const oldMap = new Map(old.papers.map((p) => [key(p), p])), newMap = new Map(e.papers.map((p) => [key(p), p]));
    const diff = [];
    e.papers.forEach((p) => { const o = oldMap.get(key(p)); if (!o) diff.push({ kind: 'added', text: desc(p) }); else if (JSON.stringify(o) !== JSON.stringify(p)) diff.push({ kind: 'changed', text: desc(o, old) + ' → ' + desc(p, e) + (venueOf(old, o) !== venueOf(e, p) ? ' (venue ' + venueOf(old, o) + ' → ' + venueOf(e, p) + ')' : '') }); });
    old.papers.forEach((p) => { if (!newMap.has(key(p))) diff.push({ kind: 'removed', text: desc(p, old) }); });
    Object.keys(Object.assign({}, old.dayVenues, e.dayVenues)).forEach((d) => { if ((old.dayVenues || {})[d] !== (e.dayVenues || {})[d]) diff.push({ kind: 'changed', text: 'Venue ' + U.formatDate(d, settings.dateFormat) + ': ' + ((old.dayVenues || {})[d] || '-') + ' → ' + ((e.dayVenues || {})[d] || '-') }); });
    return diff;
  }

  /* ---------- import ---------- */
  function parseCellText(text, settings) {
    // "SUBJECT / PAPER 1 / MCQ / 9.00AM-10.30AM / PAPER 11 / SAQ / 10.30AM-1.00PM"
    const lines = String(text || '').split(/\n|\s\/\s/).map((x) => U.cleanText(x).trim()).filter(Boolean);
    const subj = [], papers = [];
    let cur = null;
    lines.forEach((ln) => {
      const pm = /^paper\s*([ivx\d]+)\b\s*(.*)$/i.exec(ln);
      if (pm) { cur = { paperNo: paperNumber(pm[1]), type: '', start: '', end: '' }; papers.push(cur); if (pm[2]) handle(pm[2]); return; }
      if (!cur) { subj.push(ln); return; }
      handle(ln);
    });
    function handle(ln) {
      const tr = /\d/.test(ln) ? U.parseTimeRange(ln, { dayStart: '07:00', dayEnd: '19:00' }) : null;
      if (tr && /[ap]\.?m|:|\d\.\d\d|-/i.test(ln)) { cur.start = tr.start; cur.end = tr.end || ''; return; }
      const ty = TYPES.find((x) => U.norm(ln) === U.norm(x)) || (/objective|multiple/i.test(ln) ? 'MCQ' : /short answer/i.test(ln) ? 'SAQ' : null);
      if (ty) { cur.type = ty; return; }
      cur.type = cur.type ? cur.type + ' ' + ln : ln;
    }
    let subject = subj.join(' ').replace(/\s*&\s*/g, ' & ').replace(/\s+/g, ' ').trim();
    // words typed without a space in the source ("MEDICALMICROBIOLOGY", "BLOODTRANSFUSION")
    subject = subject.replace(/([A-Za-z]{3,})(MICROBIOLOGY|PARASITOLOGY|PATHOLOGY|PHARMACOLOGY|TRANSFUSION|THERAPEUTICS|PHYSIOLOGY|BIOCHEMISTRY|ANATOMY|MEDICINE|SURGERY)\b/gi, '$1 $2');
    subject = subject.replace(/([a-z])([A-Z])/g, '$1 $2');
    if (!papers.length && subject) papers.push({ paperNo: 1, type: '', start: '', end: '' });
    return { subject, papers };
  }

  // Word exam timetable laid out as a grid (Day & Date | session columns | Venue).
  function fromDocx(tables, paras, settings) {
    const e = newExam(settings);
    const grid = tables.find((t) => t.some((r) => r.some((c) => /day|date/i.test(c))) && t.some((r) => r.some((c) => /paper/i.test(c)))) || tables[tables.length - 1];
    if (!grid) throw new Error('No exam table found in this file.');
    const hi = grid.findIndex((r) => r.some((c) => /day|date/i.test(c)) && !r.some((c) => /paper/i.test(c)));
    const header = grid[hi >= 0 ? hi : 0];
    const venueCol = header.findIndex((c) => /venue|hall|room/i.test(c));
    const sessCols = [];
    header.forEach((c, i) => {
      if (i === 0 || i === venueCol) return;
      const tr = U.parseTimeRange(c, { dayStart: '07:00', dayEnd: '19:00' });
      if (tr || /session|subject|time/i.test(c)) sessCols.push({ col: i, tr });
    });
    if (sessCols.length) {
      e.sessions = sessCols.map((s, i) => ({ id: 's' + (i + 1), name: s.tr ? (U.toMinutes(s.tr.start) < 720 ? 'Morning' : U.toMinutes(s.tr.start) < 960 ? 'Afternoon' : 'Evening') : 'Session ' + (i + 1), start: s.tr ? s.tr.start : '', end: s.tr ? (s.tr.end || '') : '' }));
    }
    grid.slice((hi >= 0 ? hi : 0) + 1).forEach((r) => {
      const dm = /(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/.exec(r[0] || '');
      if (!dm) return;
      const date = U.parseDate(dm[1], { dateFormat: settings.dateFormat === 'MM/DD/YYYY' ? 'MM/DD/YYYY' : 'DD/MM/YYYY' });
      if (!date) return;
      e.days.push(date);
      if (venueCol >= 0 && r[venueCol]) e.dayVenues[date] = r[venueCol].replace(/\s*&\s*/g, ' & ').trim();
      sessCols.forEach((s, i) => {
        const c = parseCellText(r[s.col], settings);
        c.papers.forEach((pp) => e.papers.push(newPaper({ date, sessionId: e.sessions[i].id, subject: c.subject, paperNo: pp.paperNo, type: pp.type, start: pp.start, end: pp.end })));
      });
    });
    const bold = paras.filter((x) => x.trim());
    const titleLine = bold.find((x) => /timetable|examination|exam\b|\bca\b|test/i.test(x));
    if (titleLine) e.title = titleLine.trim();
    // signatory: the last two short lines (name, then title)
    const tail = bold.filter((x) => x !== titleLine && !/\d{4}/.test(x)).slice(-2);
    if (tail.length === 2) e.signatory = { name: tail[0].trim(), title: tail[1].trim() };
    const lv = /(\d)(?:st|nd|rd|th)\s*(mbbs|bds|year)/i.exec(e.title);
    if (lv) e.level = U.ordinal(+lv[1]) + ' ' + (lv[2].toUpperCase() === 'YEAR' ? 'Year' : lv[2].toUpperCase());
    return e;
  }

  // Excel/CSV list: one row per paper.
  function fromRows(rows, settings) {
    const e = newExam(settings);
    const head = (rows[0] || []).map(U.norm);
    const f = (re) => head.findIndex((h) => re.test(h));
    const ix = { date: f(/^date|day/), time: f(/^time|hour|period/), start: f(/^start/), end: f(/^end|finish/), code: f(/code/), subject: f(/title|subject|course(?! code)|paper name/), paper: f(/^paper$|paper no|paper number/), type: f(/type|format/), level: f(/level|class|year/), venue: f(/venue|hall|room/), students: f(/students|candidates|number/), inv: f(/invigilat/), remarks: f(/remark|note/) };
    if (ix.date < 0) throw new Error('A Date column is needed.');
    rows.slice(1).forEach((r) => {
      const g = (k) => (ix[k] >= 0 ? U.cleanText(r[ix[k]]).trim() : '');
      const date = U.parseDate(g('date'), { dateFormat: settings.dateFormat });
      if (!date) return;
      let tr = g('time') ? U.parseTimeRange(g('time'), { dayStart: '07:00', dayEnd: '19:00' }) : null;
      if (!tr && g('start')) tr = { start: (U.parseTimeRange(g('start'), { dayStart: '07:00', dayEnd: '19:00' }) || {}).start, end: (U.parseTimeRange(g('end'), { dayStart: '07:00', dayEnd: '19:00' }) || {}).start };
      const p = newPaper({ date, subject: g('subject'), code: g('code'), paperNo: paperNumber(g('paper') || '1'), type: g('type'), start: tr ? tr.start : '', end: tr ? tr.end || '' : '', level: g('level'), venue: g('venue'), students: g('students'), invigilators: g('inv'), remarks: g('remarks') });
      p.sessionId = sessionFor(e, p.start);
      e.papers.push(p);
    });
    e.layout = 'list';
    return e;
  }

  /* ---------- export ---------- */
  function cellLines(group, use24) {
    const out = [{ text: String(group.subject || '').toUpperCase(), bold: true }];
    group.papers.forEach((p) => {
      out.push({ text: 'PAPER ' + roman(p.paperNo) });
      if (p.type) out.push({ text: p.type.toUpperCase() });
      if (p.start) out.push({ text: examRange(p.start, p.end, use24) });
    });
    return out;
  }

  function listRows(e, settings) {
    const use24 = !!settings.time24;
    return sortPapers(e.papers).map((p, i) => ({
      sn: i + 1, date: U.formatDate(p.date, settings.dateFormat), day: U.dayName(p.date), time: examRange(p.start, p.end, use24), code: p.code, subject: p.subject,
      paper: 'Paper ' + roman(p.paperNo), type: p.type, level: p.level || e.level, department: p.department, venue: venueOf(e, p), students: p.students, invigilators: p.invigilators, remarks: p.remarks
    }));
  }
  const LIST_LABELS = { sn: 'S/N', date: 'DATE', day: 'DAY', time: 'TIME', code: 'COURSE CODE', subject: 'COURSE TITLE', paper: 'PAPER', type: 'TYPE', level: 'LEVEL', department: 'DEPARTMENT', venue: 'VENUE', students: 'STUDENTS', invigilators: 'INVIGILATORS', remarks: 'REMARKS' };

  function gridModel(e, settings) {
    const use24 = !!settings.time24;
    const header = ['Day&DATE'].concat(e.sessions.map((s) => 'SUBJECT/TIME\n' + examRange(s.start, s.end, use24))).concat(['VENUE']);
    const rows = examDates(e).map((d) => [
      [{ text: U.dayName(d).toUpperCase(), bold: true }, { text: formatD(d, 'D/M/YYYY'), bold: true }]
    ].concat(e.sessions.map((s) => { const groups = cell(e, d, s.id); return groups.length ? [].concat(...groups.map((g, gi) => (gi ? [{ text: '' }] : []).concat(cellLines(g, use24)))) : [{ text: '' }]; }))
      .concat([[{ text: (e.dayVenues || {})[d] || Array.from(new Set(e.papers.filter((p) => p.date === d).map((p) => p.venue).filter(Boolean))).join(' & ') }]]));
    return { header, rows };
  }

  function sanitizeName(s) { return String(s || 'Exam timetable').replace(/[\/\\:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80); }

  function formatD(iso, fmt) {
    if (fmt === 'D/M/YYYY') { const d = U.fromISO(iso); return d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear(); }
    return U.formatDate(iso, fmt);
  }

  function imgSize(dataUrl) {
    return new Promise((resolve) => {
      if (!dataUrl || typeof Image === 'undefined') return resolve(null);
      const img = new Image(); img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight }); img.onerror = () => resolve(null); img.src = dataUrl;
    });
  }
  function dataUrlBytes(dataUrl) { const b = atob(dataUrl.split(',')[1] || ''); const o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; }

  function usedColumns(e, settings) {
    const rows = listRows(e, settings);
    return e.listColumns.filter((c) => LIST_LABELS[c] && (c === 'sn' || rows.some((r) => r[c] != null && String(r[c]).trim())));
  }

  async function pdfBlob(e, settings) {
    const { jsPDF } = root.jspdf;
    const land = e.orientation === 'landscape' || (e.layout === 'list' && usedColumns(e, settings).length > 8);
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: land ? 'landscape' : 'portrait' });
    const W = doc.internal.pageSize.getWidth();
    const inst = settings.institution;
    const P = U.pdfSafe;
    let y = 14;
    // letterhead: logo | names | address
    const size = await imgSize(inst.logo);
    if (inst.logo && size) { const h = 20, w = Math.min(40, h * size.w / size.h); doc.addImage(inst.logo, /jpe?g/i.test(inst.logo.slice(0, 30)) ? 'JPEG' : 'PNG', 12, y - 2, w, h); }
    doc.setFont('helvetica', 'bold').setFontSize(12);
    [inst.name, inst.college, inst.faculty].filter(Boolean).forEach((t, i) => { doc.setFontSize(i ? 10.5 : 12.5); doc.text(P(t).toUpperCase(), W / 2, y + 2 + i * 5.2, { align: 'center' }); });
    doc.setFont('helvetica', 'normal').setFontSize(8);
    const addr = doc.splitTextToSize(P([inst.address, inst.website].filter(Boolean).join('\n')), 48);
    doc.text(addr, W - 12, y, { align: 'right' });
    y += 22;
    doc.setDrawColor(120).line(12, y, W - 12, y); y += 7;
    doc.setFont('helvetica', 'bold').setFontSize(12.5).text(P(e.title).toUpperCase(), W / 2, y, { align: 'center' }); y += 6;
    doc.setFontSize(11).text(P(dateRangeText(e)), W / 2, y, { align: 'center' }); y += 5;
    if (e.layout === 'list') {
      const cols = usedColumns(e, settings);
      const rows = listRows(e, settings);
      doc.autoTable({ startY: y, theme: 'grid', margin: { left: 10, right: 10 }, head: [cols.map((c) => LIST_LABELS[c])], body: rows.map((r) => cols.map((c) => P(r[c] == null ? '' : String(r[c])))),
        styles: { fontSize: 8.5, cellPadding: 1.8, lineColor: [80, 80, 80], lineWidth: 0.15, textColor: 15 }, headStyles: { fillColor: [230, 230, 230], textColor: 15, fontStyle: 'bold' } });
    } else {
      const g = gridModel(e, settings);
      const body = g.rows.map((r) => r.map((c) => P(c.map((x) => x.text).join('\n'))));
      doc.autoTable({ startY: y, theme: 'grid', margin: { left: 12, right: 12 }, head: [g.header.map(P)], body,
        styles: { fontSize: 9.5, cellPadding: 2.4, lineColor: [40, 40, 40], lineWidth: 0.2, textColor: 10, valign: 'middle' },
        headStyles: { fillColor: [255, 255, 255], textColor: 10, fontStyle: 'bold', halign: 'center' },
        columnStyles: { 0: { fontStyle: 'bold', cellWidth: 28 } },
        didParseCell: (d) => { if (d.section === 'body' && d.column.index > 0 && d.column.index <= e.sessions.length) d.cell.styles.halign = 'center'; }
      });
    }
    let sy = doc.lastAutoTable.finalY + 16;
    if (sy > doc.internal.pageSize.getHeight() - 20) { doc.addPage(); sy = 30; }
    doc.setFont('helvetica', 'bold').setFontSize(10.5).text(P(e.signatory.name || ''), W - 14, sy, { align: 'right' });
    doc.setFont('helvetica', 'normal').text(P(e.signatory.title || ''), W - 14, sy + 5.5, { align: 'right' });
    U.pdfFooter(doc, settings);
    return doc.output('blob');
  }

  async function docxBlob(e, settings) {
    const D = root.docx;
    const inst = settings.institution;
    const land = e.orientation === 'landscape' || (e.layout === 'list' && usedColumns(e, settings).length > 8);
    const pageW = land ? 16838 : 11906, margin = 720, usable = pageW - 2 * margin;
    const border = { style: D.BorderStyle.SINGLE, size: 6, color: '000000' }, none = { style: D.BorderStyle.NONE, size: 0, color: 'FFFFFF' };
    const borders = { top: border, bottom: border, left: border, right: border }, nob = { top: none, bottom: none, left: none, right: none };
    const run = (text, o) => new D.TextRun(Object.assign({ text, font: 'Calibri', size: 20 }, o || {}));
    const para = (lines, o) => lines.map((l) => new D.Paragraph({ alignment: (o && o.align) || D.AlignmentType.CENTER, children: [run(l.text, { bold: !!l.bold || (o && o.bold), size: (o && o.size) || 20 })] }));
    // letterhead
    const size = await imgSize(inst.logo);
    const logoCell = [];
    if (inst.logo && size) { const h = 70, w = Math.round(Math.min(150, h * size.w / size.h)); logoCell.push(new D.Paragraph({ children: [new D.ImageRun({ type: /jpe?g/i.test(inst.logo.slice(0, 30)) ? 'jpg' : 'png', data: dataUrlBytes(inst.logo), transformation: { width: w, height: h } })] })); }
    else logoCell.push(new D.Paragraph({ children: [] }));
    const lw = [Math.round(usable * 0.25), Math.round(usable * 0.55)]; lw.push(usable - lw[0] - lw[1]);
    const letter = new D.Table({ width: { size: usable, type: D.WidthType.DXA }, columnWidths: lw, rows: [new D.TableRow({ children: [
      new D.TableCell({ borders: nob, width: { size: lw[0], type: D.WidthType.DXA }, verticalAlign: D.VerticalAlign.CENTER, children: logoCell }),
      new D.TableCell({ borders: nob, width: { size: lw[1], type: D.WidthType.DXA }, verticalAlign: D.VerticalAlign.CENTER, children: para([inst.name, inst.college, inst.faculty].filter(Boolean).map((t, i) => ({ text: t.toUpperCase(), bold: true })), { size: 24 }) }),
      new D.TableCell({ borders: nob, width: { size: lw[2], type: D.WidthType.DXA }, verticalAlign: D.VerticalAlign.CENTER, children: para([inst.address, inst.website].filter(Boolean).map((t) => ({ text: t })), { size: 16, align: D.AlignmentType.RIGHT }) })
    ] })] });
    const children = [letter,
      new D.Paragraph({ border: { bottom: { style: D.BorderStyle.SINGLE, size: 6, color: '777777', space: 4 } }, children: [] }),
      new D.Paragraph({ alignment: D.AlignmentType.CENTER, spacing: { before: 200 }, children: [run(e.title.toUpperCase(), { bold: true, size: 26 })] }),
      new D.Paragraph({ alignment: D.AlignmentType.CENTER, spacing: { after: 200 }, children: [run(dateRangeText(e), { bold: true, size: 24 })] })];
    if (e.layout === 'list') {
      const cols = usedColumns(e, settings);
      const rows = listRows(e, settings);
      const cw = cols.map((c) => ({ sn: 5, date: 10, day: 9, time: 13, code: 9, subject: 22, paper: 8, type: 7, level: 7, department: 12, venue: 10, students: 7, invigilators: 15, remarks: 12 }[c] || 10));
      const tot = cw.reduce((a, b) => a + b, 0);
      const widths = cw.map((x) => Math.floor(usable * x / tot)); widths[widths.length - 1] += usable - widths.reduce((a, b) => a + b, 0);
      const mk = (vals, head) => new D.TableRow({ tableHeader: head, cantSplit: true, children: vals.map((v, i) => new D.TableCell({ borders, width: { size: widths[i], type: D.WidthType.DXA }, shading: head ? { fill: 'E6E6E6', type: D.ShadingType.CLEAR, color: 'auto' } : undefined, margins: { top: 40, bottom: 40, left: 60, right: 60 }, children: [new D.Paragraph({ children: [run(String(v == null ? '' : v), { bold: head, size: 18 })] })] })) });
      children.push(new D.Table({ width: { size: usable, type: D.WidthType.DXA }, columnWidths: widths, rows: [mk(cols.map((c) => LIST_LABELS[c]), true)].concat(rows.map((r) => mk(cols.map((c) => r[c]), false))) }));
    } else {
      const g = gridModel(e, settings);
      const n = e.sessions.length;
      const first = Math.round(usable * 0.17), last = Math.round(usable * 0.15);
      const mid = Math.floor((usable - first - last) / n);
      const widths = [first].concat(Array(n).fill(mid)).concat([usable - first - last - mid * n + last]);
      const headRow = new D.TableRow({ tableHeader: true, children: g.header.map((h, i) => new D.TableCell({ borders, width: { size: widths[i], type: D.WidthType.DXA }, verticalAlign: D.VerticalAlign.CENTER, margins: { top: 60, bottom: 60, left: 80, right: 80 }, children: para(h.split('\n').map((t) => ({ text: t, bold: true }))) })) });
      const rows = g.rows.map((r) => new D.TableRow({ cantSplit: true, children: r.map((c, i) => new D.TableCell({ borders, width: { size: widths[i], type: D.WidthType.DXA }, verticalAlign: D.VerticalAlign.CENTER, margins: { top: 80, bottom: 80, left: 80, right: 80 },
        children: para(c, { align: i === 0 ? D.AlignmentType.LEFT : D.AlignmentType.CENTER, bold: i === 0 || i === r.length - 1 }) })) }));
      children.push(new D.Table({ width: { size: usable, type: D.WidthType.DXA }, columnWidths: widths, rows: [headRow].concat(rows) }));
    }
    children.push(new D.Paragraph({ spacing: { before: 600 }, alignment: D.AlignmentType.RIGHT, children: [run(e.signatory.name || '', { bold: true, size: 22 })] }));
    children.push(new D.Paragraph({ alignment: D.AlignmentType.RIGHT, children: [run(e.signatory.title || '', { size: 22 })] }));
    const doc = new D.Document({ creator: 'QualiDesk', title: e.title, sections: [{ properties: { page: { size: { width: 11906, height: 16838, orientation: land ? D.PageOrientation.LANDSCAPE : D.PageOrientation.PORTRAIT }, margin: { top: margin, bottom: margin, left: margin, right: margin } } }, footers: U.docxFooters(D, settings), children }] });
    return D.Packer.toBlob(doc);
  }

  function xlsxBlob(e, settings) {
    const XLSX = root.XLSX;
    const thin = { style: 'thin', color: { rgb: '000000' } }, B = { top: thin, bottom: thin, left: thin, right: thin };
    const style = (ws, headRows) => {
      const r = XLSX.utils.decode_range(ws['!ref']);
      for (let R = r.s.r; R <= r.e.r; R++) for (let C = r.s.c; C <= r.e.c; C++) {
        const ref = XLSX.utils.encode_cell({ r: R, c: C }); if (!ws[ref]) ws[ref] = { t: 's', v: '' };
        ws[ref].s = { font: { name: 'Calibri', sz: 10, bold: R < headRows }, alignment: { wrapText: true, vertical: 'center', horizontal: R < headRows ? 'center' : 'left' }, border: B };
      }
    };
    const wb = XLSX.utils.book_new();
    const g = gridModel(e, settings);
    const ws1 = XLSX.utils.aoa_to_sheet([g.header].concat(g.rows.map((r) => r.map((c) => c.map((x) => x.text).join('\n')))));
    style(ws1, 1); ws1['!cols'] = [{ wch: 16 }].concat(e.sessions.map(() => ({ wch: 34 }))).concat([{ wch: 16 }]);
    XLSX.utils.book_append_sheet(wb, ws1, 'Timetable');
    const cols = e.listColumns.filter((c) => LIST_LABELS[c]);
    const ws2 = XLSX.utils.aoa_to_sheet([cols.map((c) => LIST_LABELS[c])].concat(listRows(e, settings).map((r) => cols.map((c) => r[c] == null ? '' : r[c]))));
    style(ws2, 1); ws2['!cols'] = cols.map((c) => ({ wch: { sn: 5, subject: 30, invigilators: 24, remarks: 20, time: 18, venue: 14 }[c] || 12 }));
    XLSX.utils.book_append_sheet(wb, ws2, 'Papers');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true });
    return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  function icsBlob(e, settings) {
    const pad = U.pad;
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//QualiDesk//Exam timetable//EN', 'CALSCALE:GREGORIAN'];
    sortPapers(e.papers).forEach((p) => {
      if (!p.date) return;
      const d = p.date.replace(/-/g, '');
      const st = (p.start || '09:00').replace(':', '') + '00', en = (p.end || p.start || '10:00').replace(':', '') + '00';
      lines.push('BEGIN:VEVENT', 'UID:' + p.id + '@acaddesk', 'DTSTAMP:' + stamp, 'DTSTART:' + d + 'T' + st, 'DTEND:' + d + 'T' + en,
        'SUMMARY:' + (p.subject + ' Paper ' + roman(p.paperNo) + (p.type ? ' (' + p.type + ')' : '')).replace(/[,;]/g, ' '), 'LOCATION:' + venueOf(e, p).replace(/[,;]/g, ' '), 'END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    return new Blob([lines.join('\r\n')], { type: 'text/calendar' });
  }

  /* ---------- seating ---------- */
  function newPlan(opts) {
    return Object.assign({ id: U.uid(), title: '', examId: '', paperIds: [], date: '', time: '', lists: [], halls: [], mode: 'even', mix: true, showNames: false, allocation: null, lockedAt: null, createdAt: new Date().toISOString() }, opts || {});
  }

  // Read a class list: find the student ID column, skip blanks and serial numbers.
  function readClassList(rows, preferredCol) {
    if (!rows.length) return { error: 'The file is empty.' };
    const head = rows[0].map((h) => U.norm(h));
    const body = rows.slice(1);
    const colCount = Math.max(...rows.map((r) => r.length));
    const scores = [];
    for (let c = 0; c < colCount; c++) {
      const vals = body.map((r) => U.cleanText(r[c]).trim()).filter(Boolean);
      const idLike = vals.filter((v) => /^[A-Za-z]{0,6}[\/\-]?\d{4,12}([\/\-][A-Za-z0-9]{1,8})*$/.test(v) || /^\d{5,12}$/.test(v)).length;
      const unique = new Set(vals).size;
      const nums = vals.map(Number).filter((x) => !isNaN(x));
      const sequential = nums.length > 3 && nums.every((x, i) => i === 0 || x === nums[i - 1] + 1);
      let s = vals.length ? idLike / vals.length : 0;
      if (/matric|student|reg|zipgrade|\bid\b|admission|number/.test(head[c] || '')) s += 0.5;
      if (/external|serial|^s n$|^sn$|^no$/.test(head[c] || '') || sequential) s -= 1;
      if (unique < vals.length * 0.9) s -= 0.5;
      scores.push({ c, s, count: vals.length });
    }
    scores.sort((a, b) => b.s - a.s);
    const col = preferredCol != null ? preferredCol : scores[0].c;
    const sure = preferredCol != null || (scores[0].s >= 1 && (!scores[1] || scores[0].s - scores[1].s > 0.3));
    const fi = head.findIndex((h) => /first ?name|given|forename/.test(h)), li = head.findIndex((h) => /last ?name|surname|family/.test(h)), ni = head.findIndex((h) => /^(full )?name$|student name/.test(h));
    const seen = new Set(), dups = [], students = [];
    body.forEach((r) => {
      const id = U.cleanText(r[col]).trim();
      if (!id || /^0+$/.test(id) || /^(n\/?a|nil|none|-+)$/i.test(id)) return;
      if (seen.has(id)) { dups.push(id); return; }
      seen.add(id);
      const name = [fi >= 0 ? r[fi] : '', li >= 0 ? r[li] : '', ni >= 0 ? r[ni] : ''].map((x) => U.cleanText(x).trim()).filter(Boolean).join(' ');
      students.push({ id, name });
    });
    return { col, sure, header: rows[0], students, dups, columns: rows[0].map((h, i) => ({ i, name: String(h || 'Column ' + (i + 1)) })) };
  }

  function rand(n) { const a = new Uint32Array(1); (root.crypto || crypto).getRandomValues(a); return a[0] % n; }
  function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function idSort(a, b) { const na = Number(a), nb = Number(b); return !isNaN(na) && !isNaN(nb) ? na - nb : String(a).localeCompare(String(b), undefined, { numeric: true }); }

  // Shuffle and share students across halls. Returns { halls: [{name, capacity, students:[{id,name,list}]}], shortfall }
  function arrange(plan) {
    const lists = plan.lists.map((l, li) => shuffle(l.students.map((s) => Object.assign({ list: l.name || ('List ' + (li + 1)) }, s))));
    let pool;
    if (plan.mix && lists.length > 1) {
      // interleave the classes so each hall gets a mix
      // proportional interleave: always take from the class that is furthest behind its share
      pool = []; const idx = lists.map(() => 0); const total = lists.reduce((a, l) => a + l.length, 0);
      for (let k = 0; k < total; k++) {
        let best = -1, bestRatio = Infinity;
        lists.forEach((l, i) => { if (idx[i] < l.length) { const r = (idx[i] + 0.5) / l.length; if (r < bestRatio) { bestRatio = r; best = i; } } });
        pool.push(lists[best][idx[best]++]);
      }
    } else pool = shuffle([].concat(...lists));
    const halls = plan.halls.filter((h) => h.name).map((h) => ({ name: h.name, capacity: Math.max(0, +h.capacity || 0), students: [] }));
    const totalCap = halls.reduce((a, h) => a + h.capacity, 0);
    const n = pool.length;
    let quotas;
    if (plan.mode === 'fill') {
      let left = n; quotas = halls.map((h) => { const q = Math.min(h.capacity, left); left -= q; return q; });
    } else {
      const seat = Math.min(n, totalCap);
      quotas = halls.map((h) => Math.floor(seat * h.capacity / (totalCap || 1)));
      let rem = seat - quotas.reduce((a, b) => a + b, 0);
      const order = halls.map((h, i) => i).sort((a, b) => halls[b].capacity - halls[a].capacity);
      for (let k = 0; rem > 0 && k < order.length * 3; k++) { const i = order[k % order.length]; if (quotas[i] < halls[i].capacity) { quotas[i]++; rem--; } }
    }
    // spread the interleaved pool across halls round-robin by quota so classes mix inside each hall
    let p = 0;
    halls.forEach((h, i) => { h.students = pool.slice(p, p + quotas[i]); p += quotas[i]; });
    const unplaced = pool.slice(p);
    halls.forEach((h) => h.students.sort((a, b) => idSort(a.id, b.id)));
    return { halls, shortfall: Math.max(0, n - totalCap), unplaced, total: n, at: new Date().toISOString() };
  }

  function lookup(plan, id) {
    if (!plan.allocation) return null;
    const q = U.norm(id);
    for (const h of plan.allocation.halls) { const s = h.students.find((x) => U.norm(x.id) === q); if (s) return { hall: h.name, student: s }; }
    return null;
  }

  async function seatingPdf(plan, settings) {
    const { jsPDF } = root.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth(), P = U.pdfSafe;
    const al = plan.allocation;
    al.halls.forEach((h, hi) => {
      if (hi) doc.addPage();
      doc.setFont('helvetica', 'bold').setFontSize(11).text(P([settings.institution.name, settings.institution.faculty].filter(Boolean).join(' – ')), W / 2, 14, { align: 'center' });
      doc.setFontSize(20).text(P(h.name), W / 2, 26, { align: 'center' });
      doc.setFontSize(12).text(P(plan.title || ''), W / 2, 34, { align: 'center' });
      doc.setFont('helvetica', 'normal').setFontSize(10.5).text(P([plan.date ? U.formatDate(plan.date, settings.dateFormat) : '', plan.time].filter(Boolean).join('  ·  ') + '  ·  ' + h.students.length + ' students'), W / 2, 41, { align: 'center' });
      const names = plan.showNames && h.students.some((s) => s.name);
      const perRow = names ? 2 : 5;
      const body = [];
      for (let i = 0; i < h.students.length; i += perRow) {
        const row = [];
        for (let k = 0; k < perRow; k++) { const s = h.students[i + k]; row.push(s ? (names ? s.id + '  ' + P(s.name) : s.id) : ''); }
        body.push(row);
      }
      doc.autoTable({ startY: 47, theme: 'grid', body: body.length ? body : [['']], margin: { left: 14, right: 14 }, styles: { fontSize: names ? 10 : 11.5, cellPadding: 2.2, halign: names ? 'left' : 'center', lineColor: [150, 150, 150], lineWidth: 0.15, textColor: 10 } });
    });
    U.pdfFooter(doc, settings);
    return doc.output('blob');
  }

  function seatingXlsx(plan) {
    const XLSX = root.XLSX;
    const wb = XLSX.utils.book_new();
    const al = plan.allocation;
    const sum = [['HALL', 'CAPACITY', 'ALLOCATED', 'SPARE']].concat(al.halls.map((h) => [h.name, h.capacity, h.students.length, h.capacity - h.students.length]));
    sum.push(['TOTAL', al.halls.reduce((a, h) => a + h.capacity, 0), al.halls.reduce((a, h) => a + h.students.length, 0), '']);
    if (al.shortfall) sum.push(['NOT SEATED', '', al.shortfall, '']);
    const ws = XLSX.utils.aoa_to_sheet(sum); ws['!cols'] = [{ wch: 22 }, { wch: 10 }, { wch: 10 }, { wch: 8 }];
    XLSX.utils.book_append_sheet(wb, ws, 'Summary');
    al.halls.forEach((h) => {
      const rows = [['S/N', 'STUDENT ID'].concat(plan.showNames ? ['NAME'] : []).concat(plan.lists.length > 1 ? ['CLASS'] : [])].concat(h.students.map((s, i) => [i + 1, s.id].concat(plan.showNames ? [s.name || ''] : []).concat(plan.lists.length > 1 ? [s.list] : [])));
      const w = XLSX.utils.aoa_to_sheet(rows); w['!cols'] = [{ wch: 6 }, { wch: 16 }, { wch: 28 }, { wch: 18 }];
      XLSX.utils.book_append_sheet(wb, w, String(h.name).replace(/[\\\/?*\[\]:]/g, '-').slice(0, 31) || 'Hall');
    });
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  root.AcadExam = {
    TYPES, roman, paperNumber, examTime, examRange, newExam, newPaper, examDates, sortPapers, venueOf, cell, sessionFor, dateRangeText, hallsFor, checks,
    addVersion, restoreVersion, compare, parseCellText, fromDocx, fromRows, gridModel, listRows, LIST_LABELS, pdfBlob, docxBlob, xlsxBlob, icsBlob, sanitizeName, formatD,
    newPlan, readClassList, arrange, lookup, seatingPdf, seatingXlsx, idSort
  };
})(typeof window !== 'undefined' ? window : globalThis);
