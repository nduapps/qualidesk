/* QualiDesk – Exams screens (Phase 3): exam timetables (grid and list), versions, commands, exports; seating arrangement. */
(function () {
  'use strict';
  const U = window.AcadUtil, DB = window.AcadDB, E = window.AcadExam, CMD = window.AcadCommands, CFG = window.ACAD_CONFIG;
  const A = window.AcadApp, ui = A.ui;
  const { t, $, $$, esc, toast } = ui;
  const S = () => ui.settings();
  const main = () => $('#main');
  const undo = {};
  const st8 = { edit: null, addDay: false };

  async function getE(id) { return DB.get('exams', id); }
  async function saveE(e, what, version) {
    e.updatedAt = new Date().toISOString();
    // keep a dated version at most every 10 minutes (and always when asked)
    const last = (e.versions || [])[0];
    if (version || !last || Date.now() - new Date(last.ts).getTime() > 10 * 60 * 1000) E.addVersion(e, typeof version === 'string' ? version : (what || ''));
    await DB.put('exams', e);
    if (what) await DB.log('Exams: ' + what, e.title);
  }
  function snap(e) { const s = undo[e.id] = undo[e.id] || []; s.push(JSON.stringify(e)); if (s.length > 25) s.shift(); }
  async function doUndo(e) {
    const s = undo[e.id] || [];
    if (!s.length) { toast(t('Nothing to undo.')); return false; }
    await DB.put('exams', JSON.parse(s.pop())); toast(t('Undone')); return true;
  }
  const fmt = (iso) => U.formatDate(iso, S().dateFormat);
  const back = (href, label) => '<a class="back" href="' + href + '">‹ ' + esc(label) + '</a>';
  function premiumBlock(kind, count) {
    if (!CFG.PREMIUM_ENFORCED || S().premium) return false;
    const lim = CFG.FREE_LIMITS[kind];
    if (lim != null && count > lim) { toast(t('The free plan allows') + ' ' + lim + '. ' + t('Upgrade to add more.'), 4000); return true; }
    return false;
  }

  /* ---------- exams home ---------- */
  async function exams() {
    const list = (await DB.all('exams')).sort((a, b) => (E.examDates(b)[0] || b.createdAt).localeCompare(E.examDates(a)[0] || a.createdAt));
    const plans = (await DB.all('seating')).sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt));
    main().innerHTML = ui.tabs('teaching', '#/exams') + '<h1>' + t('Exams') + '</h1>' +
      '<div class="card"><h2>' + t('Exam timetables') + '</h2>' +
      (list.length ? '<ul class="list">' + list.map((e) => { const d = E.examDates(e); return '<li><a href="#/exam/' + e.id + '"><div class="strong">' + esc(e.title) + '</div><div class="small muted">' + esc(d.length ? E.dateRangeText(e) : t('No dates yet')) + ' · ' + e.papers.length + ' ' + t('papers') + '</div></a></li>'; }).join('') + '</ul>' : '<p class="muted">' + t('None yet.') + '</p>') +
      '<div class="grid2"><button class="btn" id="newe">' + t('New exam timetable') + '</button><label class="btn ghost filebtn">' + t('Import (Word/Excel)') + '<input type="file" id="impe" accept=".docx,.xlsx,.xls,.csv" hidden></label></div></div>' +
      '<div class="card"><h2>' + t('Seating arrangements') + '</h2>' +
      (plans.length ? '<ul class="list">' + plans.map((p) => '<li><a href="#/seat/' + p.id + '"><div class="strong">' + esc(p.title || t('Untitled')) + '</div><div class="small muted">' + esc([p.date ? fmt(p.date) : '', p.time].filter(Boolean).join(' · ')) + ' · ' + p.lists.reduce((a, l) => a + l.students.length, 0) + ' ' + t('students') + (p.lockedAt ? ' · ' + t('locked') : '') + '</div></a></li>').join('') + '</ul>' : '<p class="muted">' + t('None yet.') + '</p>') +
      '<button class="btn ghost block" id="newseat">' + t('New seating arrangement') + '</button></div>' +
      '<div class="card"><h2>' + t('Find a student\'s hall') + '</h2><div class="cmdrow"><input id="lk" placeholder="' + esc(S().terms.studentId) + '" inputmode="text"><button class="btn" id="lkgo">' + t('Find') + '</button></div><div id="lkout"></div></div>' +
      '<a class="btn ghost block" href="#/settings/halls">' + t('Exam halls and capacities') + '</a>';
    $('#newe').onclick = async () => {
      const e = E.newExam(S(), { title: t('Examination timetable') });
      e.signatory = { name: '', title: t('Dean') + (S().institution.faculty ? ', ' + S().institution.faculty : '') };
      await saveE(e, 'created', 'Created'); location.hash = '#/exam/' + e.id + '/settings';
    };
    $('#impe').onchange = async (ev) => {
      const f = ev.target.files[0]; if (!f) return;
      try {
        toast(t('Reading file…'));
        const buf = await f.arrayBuffer();
        let e;
        if (/\.docx$/i.test(f.name)) {
          const { tables, paras } = await window.AcadSchedule.readDocxTables(buf);
          e = E.fromDocx(tables, paras, S());
          // institution address/website from the letterhead, if not set yet
          const lh = (tables[0] || [])[0] || [];
          const inst = S().institution;
          if (!inst.address && lh[2]) { const parts = lh[2].split('\n'); inst.website = inst.website || (parts.find((x) => /www\.|https?:/i.test(x)) || ''); inst.address = parts.filter((x) => !/www\.|https?:/i.test(x)).join(' '); await ui.saveSettings(); }
        } else {
          await ui.need.xlsx();
          const wb = window.XLSX.read(buf, { type: 'array', raw: false });
          e = E.fromRows(window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: false }), S());
        }
        await saveE(e, 'imported', 'Imported from ' + f.name);
        toast(e.papers.length + ' ' + t('papers imported'), 3500); location.hash = '#/exam/' + e.id;
      } catch (err) { console.error(err); toast(err.message || String(err), 5000); }
    };
    $('#newseat').onclick = async () => { const p = E.newPlan({ title: t('Seating arrangement') }); await DB.put('seating', p); location.hash = '#/seat/' + p.id; };
    const find = async () => {
      const q = $('#lk').value.trim(); if (!q) return;
      const hits = [];
      (await DB.all('seating')).forEach((p) => { const r = E.lookup(p, q); if (r) hits.push({ p, r }); });
      $('#lkout').innerHTML = hits.length ? '<ul class="list">' + hits.map((h) => '<li><strong class="big">' + esc(h.r.hall) + '</strong><div class="small">' + esc(h.p.title) + ' · ' + esc(h.p.date ? fmt(h.p.date) : '') + ' ' + esc(h.p.time || '') + '</div></li>').join('') + '</ul>' : '<p class="muted">' + t('Not found in any arrangement.') + '</p>';
    };
    $('#lkgo').onclick = find; $('#lk').onkeydown = (ev) => { if (ev.key === 'Enter') find(); };
  }

  /* ---------- exam editor ---------- */
  async function exam(params) {
    const e = await getE(params[0]);
    if (!e) { location.hash = '#/exams'; return; }
    if (params[1] === 'settings') return examSettings(e);
    if (params[1] === 'versions') return versions(e);
    const st = S();
    const ch = E.checks(e, st);
    const errs = ch.filter((c) => c.level === 'error'), warns = ch.filter((c) => c.level === 'warn');
    const flagged = new Set(errs.flatMap((c) => c.paperIds));
    const dates = E.examDates(e);
    const sessMap = {}; e.sessions.forEach((s) => { sessMap[s.id] = s; });
    let body;
    if (e.layout === 'list') {
      const rows = E.sortPapers(e.papers);
      body = '<ul class="list">' + rows.map((p, i) => paperEditOr(e, p, '<li class="lecrow' + (flagged.has(p.id) ? ' flaggedrow' : '') + '"><span class="sn">' + (i + 1) + '</span><button class="grow linkrow" data-ep="' + p.id + '"><div class="strong">' + esc([p.code, p.subject].filter(Boolean).join(' ')) + ' – ' + t('Paper') + ' ' + E.roman(p.paperNo) + (p.type ? ' ' + esc(p.type) : '') + '</div>' +
        '<div class="small muted">' + esc(U.dayName(p.date) + ' ' + fmt(p.date)) + ' · ' + esc(E.examRange(p.start, p.end, st.time24)) + ' · ' + esc(E.venueOf(e, p) || t('no venue')) + (p.students ? ' · ' + esc(p.students) + ' ' + t('students') : '') + '</div></button></li>')).join('') + '</ul>' +
        '<button class="btn ghost block" id="addrow">' + t('Add paper') + '</button>';
    } else {
      body = dates.map((d) => '<div class="card"><div class="cardhead"><h2>' + esc(U.dayName(d)) + ' ' + esc(fmt(d)) + '</h2><button class="btn small ghost danger" data-delday="' + d + '" aria-label="' + t('Remove day') + '">✕</button></div>' +
        '<label class="fld"><span>' + t('Venue') + '</span><input data-venue="' + d + '" value="' + esc((e.dayVenues || {})[d] || '') + '" placeholder="422 & 103"></label>' +
        e.sessions.map((s) => {
          const groups = E.cell(e, d, s.id);
          return '<div class="sesscell"><div class="small strong">' + esc(s.name) + ' · ' + esc(E.examRange(s.start, s.end, st.time24)) + '</div>' +
            (groups.length ? groups.map((g) => '<div class="examgroup"><div class="strong">' + esc(g.subject) + '</div>' + g.papers.map((p) => paperEditOr(e, p,
              '<button class="slotline' + (flagged.has(p.id) ? ' flaggedrow' : '') + '" data-ep="' + p.id + '"><span class="hour">' + t('Paper') + ' ' + E.roman(p.paperNo) + '</span><span class="grow">' + esc(p.type || '') + ' · ' + esc(E.examRange(p.start, p.end, st.time24)) + (p.students ? ' · ' + esc(p.students) + ' ' + t('students') : '') + '</span></button>')).join('') + '</div>').join('') : '<p class="small muted">' + t('No paper') + '</p>') +
            '<button class="linkbtn" data-addp="' + d + '|' + s.id + '">+ ' + t('Add paper') + '</button>' + (groups.length ? ' · <button class="linkbtn" data-seat="' + d + '|' + s.id + '">' + t('Seating for this session') + '</button>' : '') + '</div>';
        }).join('') + '</div>').join('') +
        (st8.addDay ? '<div class="card"><label class="fld"><span>' + t('Exam date') + '</span><input type="date" id="newday"></label><div class="grid2"><button class="btn ghost small" id="nd-cancel">' + t('Cancel') + '</button><button class="btn small" id="nd-ok">' + t('Add day') + '</button></div></div>' : '<button class="btn ghost block" id="addday">' + t('Add exam day') + '</button>');
    }
    main().innerHTML = back('#/exams', t('Exams')) + '<h1>' + esc(e.title) + '</h1><p class="small muted">' + esc(E.dateRangeText(e)) + (e.level ? ' · ' + esc(e.level) : '') + '</p>' +
      '<div class="tabs"><button class="tab' + (e.layout !== 'list' ? ' active' : '') + '" data-layout="grid">' + t('Session grid') + '</button><button class="tab' + (e.layout === 'list' ? ' active' : '') + '" data-layout="list">' + t('List with S/N') + '</button></div>' +
      commandBar() +
      (errs.length || warns.length ? '<div class="card ' + (errs.length ? 'warn' : '') + '"><h2>' + t('Checks') + '</h2><ul class="list small">' + errs.map((c) => '<li class="warntext">⚠ ' + esc(c.text) + '</li>').join('') + warns.map((c) => '<li class="muted">' + esc(c.text) + '</li>').join('') + '</ul></div>' : '<p class="small chip chip-green">' + t('No clashes found') + '</p>') +
      body +
      '<div class="card"><h2>' + t('Export') + '</h2><div class="grid2 tight exp"><button class="btn small ghost" data-ex="pdf">PDF</button><button class="btn small ghost" data-ex="docx">Word</button><button class="btn small ghost" data-ex="xlsx">Excel</button><button class="btn small ghost" data-ex="share">' + t('Share PDF') + '</button></div>' +
      '<button class="btn small ghost block" data-ex="ics">' + t('Add exam dates to calendar (.ics)') + '</button></div>' +
      '<div class="grid2"><a class="btn ghost" href="#/exam/' + e.id + '/settings">' + t('Title, sessions, signatory') + '</a><a class="btn ghost" href="#/exam/' + e.id + '/versions">' + t('Versions') + ' (' + (e.versions || []).length + ')</a></div>' +
      '<button class="btn ghost danger block" id="dele">' + t('Delete this exam timetable') + '</button>';
    bindCommandBar(e);
    $$('[data-layout]').forEach((b) => b.onclick = async () => { e.layout = b.dataset.layout; await DB.put('exams', e); exam(params); });
    $$('[data-ep]').forEach((b) => b.onclick = () => { st8.edit = b.dataset.ep; exam(params); });
    $$('[data-addp]').forEach((b) => b.onclick = async () => {
      const [d, sid] = b.dataset.addp.split('|');
      const s = sessMap[sid];
      const g = E.cell(e, d, sid);
      const last = g.length ? g[g.length - 1].papers.slice(-1)[0] : null;
      const p = E.newPaper({ date: d, sessionId: sid, subject: g.length ? g[0].subject : '', paperNo: last ? last.paperNo + 1 : 1, start: last ? last.end : s.start, end: s.end });
      if (premiumBlock('papersPerSession', e.papers.filter((x) => x.date === d && x.sessionId === sid).length + 1)) return;
      snap(e); e.papers.push(p); await DB.put('exams', e); st8.edit = p.id; exam(params);
    });
    $$('[data-seat]').forEach((b) => b.onclick = async () => {
      const [d, sid] = b.dataset.seat.split('|');
      const g = E.cell(e, d, sid);
      const plan = E.newPlan({ title: g.map((x) => x.subject).join(' / ') + ' – ' + e.title, examId: e.id, paperIds: [].concat(...g.map((x) => x.papers.map((p) => p.id))), date: d, time: E.examRange(sessMap[sid].start, sessMap[sid].end, st.time24) });
      const venue = (e.dayVenues || {})[d] || '';
      plan.halls = E.hallsFor(venue, st).map((x) => ({ name: x.name, capacity: x.hall ? +x.hall.capacity || '' : '' }));
      await DB.put('seating', plan); location.hash = '#/seat/' + plan.id;
    });
    $$('[data-venue]').forEach((i) => i.onchange = async () => { snap(e); e.dayVenues = e.dayVenues || {}; e.dayVenues[i.dataset.venue] = i.value.trim(); await saveE(e, 'venue changed'); exam(params); });
    $$('[data-delday]').forEach((b) => b.onclick = async () => {
      const d = b.dataset.delday;
      if (!confirm(t('Remove') + ' ' + fmt(d) + ' ' + t('and its papers?'))) return;
      snap(e); e.papers = e.papers.filter((p) => p.date !== d); e.days = (e.days || []).filter((x) => x !== d); delete (e.dayVenues || {})[d];
      await saveE(e, 'day removed'); exam(params);
    });
    const ad = $('#addday'); if (ad) ad.onclick = () => { st8.addDay = true; exam(params); };
    const ndc = $('#nd-cancel'); if (ndc) ndc.onclick = () => { st8.addDay = false; exam(params); };
    const ndo = $('#nd-ok'); if (ndo) ndo.onclick = async () => { const v = $('#newday').value; if (!v) return; snap(e); e.days = Array.from(new Set((e.days || []).concat([v]))); st8.addDay = false; await saveE(e, 'day added'); exam(params); };
    const ar = $('#addrow'); if (ar) ar.onclick = async () => { const d = E.examDates(e).slice(-1)[0] || U.todayISO(); const p = E.newPaper({ date: d, sessionId: e.sessions[0].id, start: e.sessions[0].start, end: e.sessions[0].end }); snap(e); e.papers.push(p); await DB.put('exams', e); st8.edit = p.id; exam(params); };
    bindPaperForm(e, params);
    $$('[data-ex]').forEach((b) => b.onclick = () => exportExam(e, b.dataset.ex));
    $('#dele').onclick = async () => { if (!confirm(t('Delete') + ' ' + e.title + '?')) return; await DB.del('exams', e.id); await DB.log('Exams: deleted', e.title); location.hash = '#/exams'; };
  }

  function paperEditOr(e, p, html) {
    if (st8.edit !== p.id) return html;
    const st = S();
    const opt = (v, cur) => '<option' + (v === cur ? ' selected' : '') + '>' + esc(v) + '</option>';
    return '<div class="card paperform" id="pform">' +
      '<div class="grid2"><label class="fld"><span>' + t('Subject / course title') + '</span><input id="pf-subject" value="' + esc(p.subject) + '"></label>' +
      '<label class="fld"><span>' + t('Course code') + '</span><input id="pf-code" value="' + esc(p.code) + '"></label>' +
      '<label class="fld"><span>' + t('Date') + '</span><input type="date" id="pf-date" value="' + esc(p.date) + '"></label>' +
      '<label class="fld"><span>' + t('Session') + '</span><select id="pf-sess">' + e.sessions.map((s) => '<option value="' + s.id + '"' + (s.id === p.sessionId ? ' selected' : '') + '>' + esc(s.name) + '</option>').join('') + '</select></label>' +
      '<label class="fld"><span>' + t('Paper number') + '</span><select id="pf-no">' + [1, 2, 3, 4, 5, 6].map((n) => '<option value="' + n + '"' + (n === p.paperNo ? ' selected' : '') + '>Paper ' + E.roman(n) + '</option>').join('') + '</select></label>' +
      '<label class="fld"><span>' + t('Type') + '</span><input id="pf-type" list="dl-types" value="' + esc(p.type) + '"><datalist id="dl-types">' + E.TYPES.map((x) => '<option value="' + x + '">').join('') + '</datalist></label>' +
      '<label class="fld"><span>' + t('Start') + '</span><input type="time" id="pf-start" value="' + esc(p.start) + '"></label>' +
      '<label class="fld"><span>' + t('End') + '</span><input type="time" id="pf-end" value="' + esc(p.end) + '"></label>' +
      '<label class="fld"><span>' + esc(st.terms.level) + '</span><input id="pf-level" value="' + esc(p.level) + '" placeholder="' + esc(e.level || '') + '"></label>' +
      '<label class="fld"><span>' + t('Venue (if not the day\'s venue)') + '</span><input id="pf-venue" value="' + esc(p.venue) + '"></label>' +
      '<label class="fld"><span>' + t('Number of students') + '</span><input type="number" min="0" id="pf-students" value="' + esc(p.students) + '"></label>' +
      '<label class="fld"><span>' + t('Invigilators (comma separated)') + '</span><input id="pf-inv" value="' + esc(p.invigilators) + '"></label></div>' +
      '<label class="fld"><span>' + t('Remarks') + '</span><input id="pf-rem" value="' + esc(p.remarks) + '"></label>' +
      '<div class="grid2"><button class="btn ghost small" id="pf-cancel">' + t('Close') + '</button><button class="btn small" id="pf-save">' + t('Save') + '</button></div>' +
      '<button class="btn ghost danger small block" id="pf-del">' + t('Delete this paper') + '</button></div>';
  }

  function bindPaperForm(e, params) {
    const f = $('#pform'); if (!f) return;
    f.scrollIntoView({ block: 'center' });
    const p = e.papers.find((x) => x.id === st8.edit);
    $('#pf-cancel').onclick = () => { st8.edit = null; exam(params); };
    $('#pf-del').onclick = async () => { snap(e); e.papers = e.papers.filter((x) => x.id !== p.id); st8.edit = null; await saveE(e, 'paper deleted'); exam(params); };
    $('#pf-save').onclick = async () => {
      snap(e);
      const v = (id) => $('#' + id).value.trim();
      Object.assign(p, { subject: v('pf-subject').toUpperCase(), code: v('pf-code').toUpperCase(), date: v('pf-date') || p.date, sessionId: v('pf-sess'), paperNo: +v('pf-no'), type: v('pf-type'), start: v('pf-start'), end: v('pf-end'), level: v('pf-level'), venue: v('pf-venue'), students: v('pf-students'), invigilators: v('pf-inv'), remarks: v('pf-rem') });
      if (!(e.days || []).includes(p.date)) e.days = (e.days || []).concat([p.date]);
      st8.edit = null; await saveE(e, 'paper saved'); exam(params);
    };
  }

  async function exportExam(e, kind) {
    try {
      toast(t('Preparing file…'));
      const st = S(), name = E.sanitizeName(e.title);
      let blob, ext;
      if (kind === 'docx') { await ui.need.docx(); blob = await E.docxBlob(e, st); ext = '.docx'; }
      else if (kind === 'xlsx') { await ui.need.xlsx(); blob = E.xlsxBlob(e, st); ext = '.xlsx'; }
      else if (kind === 'ics') {
        if (CFG.PREMIUM_ENFORCED && !st.premium) { toast(t('Calendar export is a premium feature.')); return; }
        blob = E.icsBlob(e, st); ext = '.ics';
      } else { await ui.need.pdf(); blob = await E.pdfBlob(e, st); ext = '.pdf'; }
      await DB.log('Exams: exported', name + ext);
      if (kind === 'share') await ui.shareFile(blob, name + ext, e.title); else ui.download(blob, name + ext);
    } catch (err) { console.error(err); toast(err.message || String(err), 5000); }
  }

  /* ---------- exam settings ---------- */
  async function examSettings(e) {
    const cols = Object.keys(E.LIST_LABELS);
    main().innerHTML = back('#/exam/' + e.id, e.title) + '<h1>' + t('Exam timetable settings') + '</h1><div class="card">' +
      '<label class="fld"><span>' + t('Title') + '</span><input id="es-title" value="' + esc(e.title) + '"></label>' +
      '<label class="fld"><span>' + t('Class / level (used for clash checks)') + '</span><input id="es-level" value="' + esc(e.level) + '" placeholder="2nd MBBS"></label>' +
      '<div class="grid2"><label class="fld"><span>' + t('Signed by – name') + '</span><input id="es-sn" value="' + esc(e.signatory.name) + '"></label><label class="fld"><span>' + t('Signed by – title') + '</span><input id="es-st" value="' + esc(e.signatory.title) + '"></label></div>' +
      '<label class="fld"><span>' + t('Page orientation') + '</span><select id="es-or"><option value="portrait"' + (e.orientation !== 'landscape' ? ' selected' : '') + '>' + t('Portrait (as the sample)') + '</option><option value="landscape"' + (e.orientation === 'landscape' ? ' selected' : '') + '>' + t('Landscape') + '</option></select></label></div>' +
      '<div class="card"><h2>' + t('Sessions') + '</h2>' + e.sessions.map((s, i) => '<div class="grid3" data-sess="' + i + '"><input data-sf="name" value="' + esc(s.name) + '" aria-label="' + t('Name') + '"><input type="time" data-sf="start" value="' + esc(s.start) + '" aria-label="' + t('Start') + '"><input type="time" data-sf="end" value="' + esc(s.end) + '" aria-label="' + t('End') + '"><button class="btn small ghost danger" data-delsess="' + i + '">✕</button></div>').join('') +
      '<button class="btn small ghost" id="addsess">' + t('Add session') + '</button></div>' +
      '<div class="card"><h2>' + t('Columns in the list layout') + '</h2><div class="chips">' + cols.map((c) => '<label class="check small"><input type="checkbox" data-col="' + c + '"' + (e.listColumns.includes(c) ? ' checked' : '') + '> ' + esc(E.LIST_LABELS[c]) + '</label>').join('') + '</div></div>' +
      '<div class="sticky"><a class="btn ghost" href="#/exam/' + e.id + '">' + t('Back') + '</a><button class="btn" id="essave">' + t('Save') + '</button></div>';
    const collect = () => {
      e.title = $('#es-title').value.trim() || e.title; e.level = $('#es-level').value.trim();
      e.signatory = { name: $('#es-sn').value.trim(), title: $('#es-st').value.trim() }; e.orientation = $('#es-or').value;
      e.sessions = $$('[data-sess]').map((el) => { const o = { id: (e.sessions[+el.dataset.sess] || {}).id || ('s' + Date.now().toString(36)) }; $$('[data-sf]', el).forEach((x) => { o[x.dataset.sf] = x.value.trim(); }); return o; }).filter((s) => s.start);
      e.listColumns = cols.filter((c) => $('[data-col="' + c + '"]').checked);
    };
    $('#addsess').onclick = () => { collect(); e.sessions.push({ id: 's' + Date.now().toString(36), name: t('Evening'), start: '17:00', end: '19:00' }); examSettings(e); };
    $$('[data-delsess]').forEach((b) => b.onclick = () => { collect(); const s = e.sessions[+b.dataset.delsess]; if (e.papers.some((p) => p.sessionId === s.id)) { toast(t('Move or delete the papers in this session first.')); return; } e.sessions.splice(+b.dataset.delsess, 1); examSettings(e); });
    $('#essave').onclick = async () => { collect(); if (!e.sessions.length) { toast(t('Keep at least one session.')); return; } await saveE(e, 'settings saved'); location.hash = '#/exam/' + e.id; };
  }

  /* ---------- versions ---------- */
  async function versions(e) {
    const st = S();
    main().innerHTML = back('#/exam/' + e.id, e.title) + '<h1>' + t('Versions') + '</h1><p class="small muted">' + t('A dated copy is kept as you work (at most one every 10 minutes), plus any you save yourself.') + '</p>' +
      '<div class="cmdrow card"><input id="vlabel" placeholder="' + t('Label, e.g. Sent to Dean') + '"><button class="btn" id="vsave">' + t('Save version') + '</button></div>' +
      '<ul class="list">' + (e.versions || []).map((v, i) => '<li class="lecrow"><div class="grow"><div class="strong">' + esc(new Date(v.ts).toLocaleString()) + '</div><div class="small muted">' + esc(v.label || '') + '</div><div id="cmp' + i + '"></div></div>' +
        '<div class="rowactions"><button class="btn small ghost" data-cmp="' + i + '">' + t('Compare') + '</button><button class="btn small ghost" data-rst="' + i + '">' + t('Restore') + '</button></div></li>').join('') + '</ul>';
    $('#vsave').onclick = async () => { await saveE(e, 'version saved', $('#vlabel').value.trim() || t('Saved by hand')); versions(e); };
    $$('[data-cmp]').forEach((b) => b.onclick = () => {
      const d = E.compare(e, +b.dataset.cmp, st);
      $('#cmp' + b.dataset.cmp).innerHTML = d.length ? '<ul class="small">' + d.map((x) => '<li><strong>' + t(x.kind) + ':</strong> ' + esc(x.text) + '</li>').join('') + '</ul>' : '<p class="small muted">' + t('Same as now.') + '</p>';
    });
    $$('[data-rst]').forEach((b) => b.onclick = async () => {
      if (!confirm(t('Restore this version? The current timetable is saved as a version first.'))) return;
      E.addVersion(e, t('Before restore'));
      E.restoreVersion(e, +b.dataset.rst + 1);
      await DB.put('exams', e); await DB.log('Exams: version restored', e.title); toast(t('Restored')); location.hash = '#/exam/' + e.id;
    });
  }

  /* ---------- command bar ---------- */
  function commandBar() {
    const hasVoice = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    return '<div class="cmdbar card"><div class="cmdrow">' + (hasVoice ? '<button class="btn mic" id="cmd-mic" aria-label="' + t('Speak a command') + '">🎤</button>' : '') +
      '<input id="cmd-text" placeholder="' + t('Type or speak a command') + '" aria-label="' + t('Command') + '" autocomplete="off"><button class="btn" id="cmd-run">' + t('Go') + '</button></div>' +
      '<div class="cmdlinks"><button class="linkbtn" id="cmd-ex">' + t('Examples') + '</button><button class="linkbtn" id="cmd-undo">' + t('Undo last change') + '</button></div><div id="cmd-out"></div></div>';
  }
  function bindCommandBar(e) {
    const out = $('#cmd-out');
    const run = async (text) => {
      const r = CMD.parseExam(text, { exam: e, settings: S() });
      if (!r.ok) { out.innerHTML = '<p class="small warntext">' + esc(t(r.error)) + '</p>'; return; }
      if (r.undo) { if (await doUndo(e)) A.ui.route(); return; }
      out.innerHTML = '<div class="preview"><p class="small strong">' + t('Check the change') + ':</p><ul class="list small">' + r.change.summary.map((x) => '<li><strong>' + esc(x.label) + '</strong><br><span class="muted">' + esc(x.before) + '</span> → ' + esc(x.after) + '</li>').join('') + '</ul>' +
        '<div class="grid2"><button class="btn small ghost" id="cmd-no">' + t('Cancel') + '</button><button class="btn small" id="cmd-yes">' + t('Confirm') + '</button></div></div>';
      $('#cmd-no').onclick = () => { out.innerHTML = ''; };
      $('#cmd-yes').onclick = async () => { snap(e); r.change.apply(e); await saveE(e, 'command: ' + text); toast(t('Done')); A.ui.route(); };
    };
    $('#cmd-run').onclick = () => run($('#cmd-text').value);
    $('#cmd-text').onkeydown = (ev) => { if (ev.key === 'Enter') run($('#cmd-text').value); };
    $('#cmd-ex').onclick = () => {
      out.innerHTML = '<ul class="list small examples">' + CMD.EXAM_EXAMPLES.map((x) => '<li><button class="linkbtn" data-exm="' + esc(x) + '">' + esc(x) + '</button></li>').join('') + '</ul>';
      $$('[data-exm]').forEach((b) => b.onclick = () => { $('#cmd-text').value = b.dataset.exm; $('#cmd-text').focus(); });
    };
    $('#cmd-undo').onclick = async () => { if (await doUndo(e)) A.ui.route(); };
    const mic = $('#cmd-mic');
    if (mic) mic.onclick = () => {
      if (!navigator.onLine) { toast(t('Voice needs the internet on most phones. Type the command instead.'), 4000); return; }
      const st = S();
      if (CFG.PREMIUM_ENFORCED && !st.premium) { const u = st.voiceUsage || {}; if (u.month === U.todayISO().slice(0, 7) && u.count >= CFG.FREE_LIMITS.voiceCommandsPerMonth) { toast(t('Free voice commands used up this month. Typed commands still work.'), 4000); return; } }
      const R = window.SpeechRecognition || window.webkitSpeechRecognition;
      const rec = new R(); rec.lang = st.voiceLocale || 'en-GB'; rec.interimResults = false;
      mic.classList.add('listening'); mic.textContent = '…';
      rec.onresult = async (ev) => {
        const txt = ev.results[0][0].transcript; $('#cmd-text').value = txt;
        const m = U.todayISO().slice(0, 7); st.voiceUsage = st.voiceUsage && st.voiceUsage.month === m ? { month: m, count: st.voiceUsage.count + 1 } : { month: m, count: 1 }; await ui.saveSettings();
        run(txt);
      };
      rec.onerror = (ev) => toast(ev.error === 'not-allowed' ? t('Allow microphone access for QualiDesk in Chrome settings.') : t('Voice not available now. Type the command instead.'), 4000);
      rec.onend = () => { mic.classList.remove('listening'); mic.textContent = '🎤'; };
      try { rec.start(); } catch (err) { mic.classList.remove('listening'); mic.textContent = '🎤'; }
    };
  }

  /* ---------- seating arrangement ---------- */
  async function seat(params) {
    const p = await DB.get('seating', params[0]);
    if (!p) { location.hash = '#/exams'; return; }
    const st = S();
    const total = p.lists.reduce((a, l) => a + l.students.length, 0);
    const cap = p.halls.reduce((a, h) => a + (+h.capacity || 0), 0);
    const al = p.allocation;
    const locked = !!p.lockedAt;
    const knownHalls = (st.halls || []).filter((h) => !p.halls.some((x) => U.norm(x.name) === U.norm(h.name)));
    main().innerHTML = back('#/exams', t('Exams')) + '<h1>' + t('Seating arrangement') + '</h1>' +
      '<div class="card"><label class="fld"><span>' + t('Title (paper)') + '</span><input id="sp-title" value="' + esc(p.title) + '"' + (locked ? ' disabled' : '') + '></label>' +
      '<div class="grid2"><label class="fld"><span>' + t('Date') + '</span><input type="date" id="sp-date" value="' + esc(p.date) + '"' + (locked ? ' disabled' : '') + '></label><label class="fld"><span>' + t('Time') + '</span><input id="sp-time" value="' + esc(p.time) + '"' + (locked ? ' disabled' : '') + '></label></div></div>' +
      '<div class="card"><h2>' + t('Class lists') + ' (' + total + ' ' + t('students') + ')</h2>' +
      (p.lists.length ? '<ul class="list">' + p.lists.map((l, i) => '<li class="lecrow"><div class="grow"><input data-lname="' + i + '" value="' + esc(l.name) + '" aria-label="' + t('Class name') + '"' + (locked ? ' disabled' : '') + '><div class="small muted">' + l.students.length + ' ' + t('students') + (l.note ? ' · ' + esc(l.note) : '') + '</div></div>' + (locked ? '' : '<button class="btn small ghost danger" data-dellist="' + i + '">✕</button>') + '</li>').join('') + '</ul>' : '<p class="muted small">' + t('Upload a class list in Excel or CSV. Only the student ID column is needed.') + '</p>') +
      (locked ? '' : '<label class="btn ghost filebtn block">' + t('Upload class list (Excel/CSV)') + '<input type="file" id="sp-list" accept=".xlsx,.xls,.csv" hidden></label>') + '<div id="colpick"></div></div>' +
      '<div class="card"><h2>' + t('Halls') + ' (' + cap + ' ' + t('seats') + ')</h2>' +
      p.halls.map((h, i) => '<div class="grid3" data-hall="' + i + '"><input data-hf="name" value="' + esc(h.name) + '" placeholder="' + t('Hall name') + '"' + (locked ? ' disabled' : '') + '><input type="number" min="0" data-hf="capacity" value="' + esc(h.capacity) + '" placeholder="' + t('Capacity') + '"' + (locked ? ' disabled' : '') + '><span></span>' + (locked ? '' : '<button class="btn small ghost danger" data-delhall="' + i + '">✕</button>') + '</div>').join('') +
      (locked ? '' : '<div class="toolbar"><button class="btn small ghost" id="addhall">' + t('Add hall') + '</button>' + knownHalls.map((h) => '<button class="btn small ghost" data-known="' + esc(h.name) + '">+ ' + esc(h.name) + ' (' + esc(h.capacity) + ')</button>').join('') + '</div>') +
      (total && cap && total > cap ? '<p class="warntext small">⚠ ' + t('Not enough seats') + ': ' + (total - cap) + ' ' + t('students short. Add a hall or raise a capacity.') + '</p>' : '') + '</div>' +
      '<div class="card"><h2>' + t('Options') + '</h2>' +
      '<label class="check"><input type="radio" name="mode" value="even"' + (p.mode !== 'fill' ? ' checked' : '') + (locked ? ' disabled' : '') + '> ' + t('Spread students evenly across halls') + '</label><br>' +
      '<label class="check"><input type="radio" name="mode" value="fill"' + (p.mode === 'fill' ? ' checked' : '') + (locked ? ' disabled' : '') + '> ' + t('Fill halls in order') + '</label><br>' +
      '<label class="check"><input type="checkbox" id="sp-mix"' + (p.mix ? ' checked' : '') + (locked ? ' disabled' : '') + '> ' + t('Mix classes so each hall has students from every class') + '</label><br>' +
      '<label class="check"><input type="checkbox" id="sp-names"' + (p.showNames ? ' checked' : '') + '> ' + t('Show names on hall lists (if the class list has them)') + '</label></div>' +
      (locked ? '<div class="card"><p>🔒 ' + t('Locked on') + ' ' + esc(new Date(p.lockedAt).toLocaleString()) + '</p><button class="btn ghost small" id="unlock">' + t('Unlock') + '</button></div>'
        : '<div class="grid2"><button class="btn" id="arrange">' + (al ? t('Reshuffle') : t('Arrange')) + '</button><button class="btn ghost" id="lock"' + (al ? '' : ' disabled') + '>' + t('Lock') + '</button></div>') +
      (al ? '<div class="card"><h2>' + t('Result') + '</h2><p class="small muted">' + t('Arranged') + ' ' + esc(new Date(al.at).toLocaleString()) + '</p>' +
        (al.shortfall ? '<p class="warntext">⚠ ' + al.shortfall + ' ' + t('students could not be seated') + '</p>' : '') +
        '<table class="tbl"><thead><tr><th>' + t('Hall') + '</th><th>' + t('Capacity') + '</th><th>' + t('Allocated') + '</th><th>' + t('Spare') + '</th></tr></thead><tbody>' +
        al.halls.map((h) => '<tr><td>' + esc(h.name) + '</td><td>' + h.capacity + '</td><td>' + h.students.length + '</td><td>' + (h.capacity - h.students.length) + '</td></tr>').join('') + '</tbody></table>' +
        al.halls.map((h) => '<details><summary>' + esc(h.name) + ' – ' + h.students.length + '</summary><p class="small idgrid">' + h.students.map((s) => esc(s.id)).join(' · ') + '</p></details>').join('') +
        '<div class="cmdrow" style="margin-top:.6rem"><input id="sp-lk" placeholder="' + t('Find a student') + ' (' + esc(st.terms.studentId) + ')"><button class="btn" id="sp-lkgo">' + t('Find') + '</button></div><div id="sp-lkout"></div>' +
        '<div class="grid2 tight exp"><button class="btn small ghost" data-sx="pdf">' + t('PDF (one page per hall)') + '</button><button class="btn small ghost" data-sx="xlsx">Excel</button><button class="btn small ghost" data-sx="share">' + t('Share PDF') + '</button></div></div>' : '') +
      '<button class="btn ghost danger block" id="delplan">' + t('Delete this arrangement') + '</button>';

    const collect = () => {
      if (locked) { p.showNames = $('#sp-names').checked; return; }
      p.title = $('#sp-title').value.trim(); p.date = $('#sp-date').value; p.time = $('#sp-time').value.trim();
      $$('[data-lname]').forEach((i) => { p.lists[+i.dataset.lname].name = i.value.trim(); });
      p.halls = $$('[data-hall]').map((el) => ({ name: $('[data-hf=name]', el).value.trim(), capacity: $('[data-hf=capacity]', el).value.trim() }));
      p.mode = ($('input[name=mode]:checked') || {}).value || 'even'; p.mix = $('#sp-mix').checked; p.showNames = $('#sp-names').checked;
    };
    const save = async (rerender) => { collect(); await DB.put('seating', p); if (rerender) seat(params); };
    ['#sp-title', '#sp-date', '#sp-time', '#sp-mix', '#sp-names'].forEach((s) => { const el = $(s); if (el) el.onchange = () => save(false); });
    $$('input[name=mode],[data-lname],[data-hf]').forEach((el) => { el.onchange = () => save(true); });
    const fl = $('#sp-list');
    if (fl) fl.onchange = async () => {
      const f = fl.files[0]; if (!f) return;
      try {
        await ui.need.xlsx();
        const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array', raw: false });
        const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: false });
        const res = E.readClassList(rows);
        if (res.error) { toast(res.error); return; }
        const add = async (r) => {
          collect();
          p.lists.push({ name: f.name.replace(/\.[a-z]+$/i, '').replace(/^[0-9a-f]{6,}-/i, '').replace(/^\d+\.\s*/, ''), students: r.students, note: (r.dups.length ? r.dups.length + ' ' + t('duplicate IDs ignored') + ' · ' : '') + t('ID column') + ': ' + (r.header[r.col] || r.col + 1) });
          p.allocation = null;
          await DB.put('seating', p); await DB.log('Seating: class list added', r.students.length + ' students');
          toast(r.students.length + ' ' + t('students added') + (r.dups.length ? ' (' + r.dups.length + ' ' + t('duplicates ignored') + ')' : ''), 4000); seat(params);
        };
        if (res.sure) return add(res);
        // ask which column holds the student ID
        $('#colpick').innerHTML = '<div class="preview"><p class="small strong">' + t('Which column holds the student ID?') + '</p>' + res.columns.map((c) => '<button class="btn small ghost" data-col="' + c.i + '">' + esc(c.name) + '</button>').join(' ') + '</div>';
        $$('[data-col]').forEach((b) => b.onclick = () => add(E.readClassList(rows, +b.dataset.col)));
      } catch (err) { console.error(err); toast(err.message || String(err), 5000); }
    };
    $$('[data-dellist]').forEach((b) => b.onclick = async () => { collect(); p.lists.splice(+b.dataset.dellist, 1); p.allocation = null; await DB.put('seating', p); seat(params); });
    const ah = $('#addhall'); if (ah) ah.onclick = async () => { collect(); if (premiumBlock('hallsPerPaper', p.halls.length + 1)) return; p.halls.push({ name: '', capacity: '' }); await DB.put('seating', p); seat(params); };
    $$('[data-known]').forEach((b) => b.onclick = async () => { collect(); if (premiumBlock('hallsPerPaper', p.halls.length + 1)) return; const h = st.halls.find((x) => x.name === b.dataset.known); p.halls.push({ name: h.name, capacity: h.capacity }); await DB.put('seating', p); seat(params); });
    $$('[data-delhall]').forEach((b) => b.onclick = async () => { collect(); p.halls.splice(+b.dataset.delhall, 1); await DB.put('seating', p); seat(params); });
    const arr = $('#arrange');
    if (arr) arr.onclick = async () => {
      collect();
      if (!p.lists.length) { toast(t('Upload a class list first.')); return; }
      if (!p.halls.some((h) => h.name && +h.capacity)) { toast(t('Add at least one hall with its capacity.')); return; }
      p.allocation = E.arrange(p);
      // remember hall capacities for next time
      p.halls.forEach((h) => { if (!h.name || !+h.capacity) return; st.halls = st.halls || []; const k = st.halls.find((x) => U.norm(x.name) === U.norm(h.name)); if (k) k.capacity = h.capacity; else st.halls.push({ name: h.name, capacity: h.capacity }); });
      await ui.saveSettings();
      await DB.put('seating', p); await DB.log('Seating: arranged', p.title);
      seat(params);
    };
    const lk = $('#lock'); if (lk) lk.onclick = async () => { collect(); p.lockedAt = new Date().toISOString(); await DB.put('seating', p); await DB.log('Seating: locked', p.title); seat(params); };
    const ul = $('#unlock'); if (ul) ul.onclick = async () => { if (!confirm(t('Unlock this arrangement? Reshuffling will change every student\'s hall.'))) return; p.lockedAt = null; await DB.put('seating', p); seat(params); };
    const find = () => { const r = E.lookup(p, $('#sp-lk').value.trim()); $('#sp-lkout').innerHTML = r ? '<p class="big">' + esc(r.hall) + '</p>' : '<p class="muted">' + t('Not in this arrangement.') + '</p>'; };
    const lg = $('#sp-lkgo'); if (lg) { lg.onclick = find; $('#sp-lk').onkeydown = (ev) => { if (ev.key === 'Enter') find(); }; }
    $$('[data-sx]').forEach((b) => b.onclick = async () => {
      try {
        collect(); await DB.put('seating', p);
        const name = E.sanitizeName('Seating ' + (p.title || '').split(' – ')[0].slice(0, 40) + (p.date ? ' ' + p.date : ''));
        let blob, ext;
        if (b.dataset.sx === 'xlsx') { await ui.need.xlsx(); blob = E.seatingXlsx(p); ext = '.xlsx'; }
        else { await ui.need.pdf(); blob = await E.seatingPdf(p, st); ext = '.pdf'; }
        if (b.dataset.sx === 'share') await ui.shareFile(blob, name + ext, p.title); else ui.download(blob, name + ext);
      } catch (err) { console.error(err); toast(err.message || String(err), 5000); }
    });
    $('#delplan').onclick = async () => { if (!confirm(t('Delete this seating arrangement?'))) return; await DB.del('seating', p.id); location.hash = '#/exams'; };
  }

  A.addRoute('exams', exams);
  A.addRoute('exam', exam, 'exams');
  A.addRoute('seat', seat, 'exams');
})();
