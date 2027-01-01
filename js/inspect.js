/* QualiDesk – inspections the officer does personally: checklists answered Yes / No / N/A, a score, and NCRs for problems.
 * settings.workStyle: 'reports' (people send reports), 'inspections' (the officer inspects) or 'both'.
 * settings.checklists holds the owner's checklists { id, name, text }; ready-made ones are in js/checklists.js.
 * Records are in the "inspections" store (database version 5). */
(function () {
  'use strict';
  const U = window.AcadUtil, DB = window.AcadDB, N = window.AcadNCR, R = window.AcadReports, C = window.AcadChecklists;
  const A = window.AcadApp, ui = A.ui;
  const { t, $, $$, esc, toast, fmt } = ui;
  const S = () => ui.settings();
  const main = () => $('#main');
  const go = (h) => { location.hash = h; };
  const view = { limit: 10 };

  const NCR_MODES = [['one', 'Raise one NCR for all problems'], ['each', 'Raise one NCR for each problem'], ['none', 'Do not raise an NCR']];
  const ANSWERS = [['yes', 'Yes'], ['no', 'No'], ['na', 'N/A']];

  /* ---------- checklists ---------- */
  // "# Heading" lines become sections; every other line is a question.
  function parse(text) {
    let s = '';
    const out = [];
    String(text || '').split('\n').map((x) => x.trim()).filter(Boolean).forEach((l) => { if (l[0] === '#') s = l.replace(/^#+\s*/, ''); else out.push({ s, q: l }); });
    return out;
  }
  function own() { return S().checklists || []; }
  function ready() { const have = new Set(own().map((x) => x.id)); return C.forSector(S().sector).filter((x) => !have.has(x.id)); }
  function others() { const have = new Set(own().map((x) => x.id).concat(ready().map((x) => x.id))); return C.CHECKLISTS.filter((x) => !have.has(x.id)); }
  function find(id) { return own().find((x) => x.id === id) || C.CHECKLISTS.find((x) => x.id === id) || null; }

  function score(items) {
    const yes = items.filter((x) => x.a === 'yes').length, no = items.filter((x) => x.a === 'no').length, na = items.filter((x) => x.a === 'na').length;
    return { yes, no, na, open: items.length - yes - no - na, pct: yes + no ? Math.round(yes / (yes + no) * 100) : null };
  }
  function pctText(p) { return p == null ? t('No score') : (+p || 0) + '%'; }
  function pctChip(p) { return '<span class="chip ' + (p == null ? 'chip-grey' : p >= 80 ? 'chip-green' : p >= 50 ? 'chip-amber' : 'chip-red') + '">' + pctText(p) + '</span>'; }

  function pickRow(x, mine) {
    return '<li class="lecrow"><button class="pick grow" data-start="' + esc(x.id) + '"><span class="strong">' + esc(x.name) + '</span><span class="small muted">' + parse(x.text).length + ' ' + t('questions') + '</span></button>' +
      '<a class="btn small ghost" href="#/checklist/' + encodeURIComponent(x.id) + '">' + t(mine ? 'Edit' : 'View') + '</a></li>';
  }

  // Choose a checklist: tap to start, or view and edit it first.
  async function choose() {
    const mine = own(), rd = ready(), ot = others();
    main().innerHTML = '<a class="back" href="#/inspections">‹ ' + t('Inspections') + '</a><h1>' + t('Choose a checklist') + '</h1>' +
      (mine.length ? '<div class="card"><h2>' + t('My checklists') + '</h2><ul class="list">' + mine.map((x) => pickRow(x, true)).join('') + '</ul></div>' : '') +
      '<div class="card"><h2>' + t('Ready-made') + '</h2><ul class="list">' + rd.map((x) => pickRow(x)).join('') + '</ul>' +
      '<details><summary class="small">' + t('Checklists for other kinds of work') + '</summary><ul class="list">' + ot.map((x) => pickRow(x)).join('') + '</ul></details>' +
      '<p class="small muted">' + t('Ready-made checklists are general starting points, not official standards. Edit them to match the rules you work under.') + '</p></div>' +
      '<a class="btn ghost block" href="#/checklist/new">' + t('Write my own checklist') + '</a>';
    $$('[data-start]').forEach((b) => b.onclick = () => begin(b.dataset.start));
  }

  async function begin(id) {
    const c = find(id), items = c ? parse(c.text) : [];
    if (!items.length) { toast(t('This checklist has no questions yet.')); return; }
    const now = new Date().toISOString();
    const x = { id: U.uid(), checklistId: c.id, name: c.name, date: U.todayISO(), place: '', department: '', items: items.map((i) => ({ s: i.s, q: i.q, a: '', note: '' })), notes: '', status: 'draft', score: null, ncrIds: [], createdAt: now, term: S().currentTerm || S().session || '' };
    await DB.put('inspections', x);
    go('#/inspect/' + x.id);
  }

  async function editChecklist(params) {
    const id = decodeURIComponent(params[0] || 'new');
    const src = id === 'new' ? { id: '', name: '', text: '' } : find(id);
    if (!src) { go('#/inspect-new'); return; }
    const mine = own().some((x) => x.id === src.id);
    main().innerHTML = '<a class="back" href="#/inspect-new">‹ ' + t('Checklists') + '</a><h1>' + t(id === 'new' ? 'New checklist' : 'Edit checklist') + '</h1>' +
      '<div class="card"><label class="fld"><span>' + t('Name') + '</span><input id="ck-name" value="' + esc(src.name) + '"></label>' +
      '<label class="fld"><span>' + t('Questions, one per line') + '</span><textarea id="ck-text" rows="16">' + esc(src.text) + '</textarea></label>' +
      '<p class="small muted">' + t('Word each question so that Yes is the good answer. Start a line with # to make a heading.') + '</p>' +
      '<button class="btn block" id="ck-save">' + t('Save') + '</button></div>' +
      (mine ? '<button class="btn ghost danger block" id="ck-del">' + t('Remove from my checklists') + '</button>' : '');
    $('#ck-save').onclick = async () => {
      const name = $('#ck-name').value.trim(), text = $('#ck-text').value.trim();
      if (!name) { toast(t('Enter a name.')); return; }
      if (!parse(text).length) { toast(t('Add at least one question.')); return; }
      const rec = { id: src.id || 'c' + U.uid().slice(0, 8), name, text };
      const l = own().slice(), i = l.findIndex((x) => x.id === rec.id);
      if (i >= 0) l[i] = rec; else l.push(rec);
      S().checklists = l; await ui.saveSettings(); await DB.log('Checklist saved', name); toast(t('Saved')); go('#/inspect-new');
    };
    const del = $('#ck-del'); if (del) del.onclick = async () => {
      if (!confirm(t('Remove this checklist? Inspections already done are kept.'))) return;
      S().checklists = own().filter((x) => x.id !== src.id); await ui.saveSettings(); await DB.log('Checklist removed', src.name); go('#/inspect-new');
    };
  }

  /* ---------- list ---------- */
  async function list() {
    const all = (await DB.all('inspections')).sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
    const drafts = all.filter((x) => x.status !== 'done'), done = all.filter((x) => x.status === 'done');
    const row = (x) => '<li><a class="lecrow plain" href="#/inspect/' + x.id + '"><span class="grow"><span class="strong">' + esc(x.name) + '</span><br><span class="small muted">' + esc([x.place, fmt(x.date)].filter(Boolean).join(' · ')) + '</span></span>' +
      (x.status === 'done' ? pctChip(x.score) : '<span class="chip chip-blue">' + (x.items.length - score(x.items).open) + '/' + x.items.length + '</span>') + '</a></li>';
    main().innerHTML = ui.tabs('collect', '#/inspections') + '<h1>' + t('Inspections') + '</h1>' +
      '<a class="btn block" href="#/inspect-new">' + t('Start an inspection') + '</a>' +
      (drafts.length ? '<div class="card gap"><h2>' + t('To finish') + '</h2><ul class="list">' + drafts.map(row).join('') + '</ul></div>' : '') +
      '<div class="card gap"><h2>' + t('Finished') + '</h2>' + (done.length ? '<ul class="list">' + done.slice(0, view.limit).map(row).join('') + '</ul>' : '<p class="muted">' + t('None yet.') + '</p>') +
      (done.length > view.limit ? '<button class="btn ghost block" id="in-more">' + t('Show more') + '</button>' : '') + '</div>';
    const m = $('#in-more'); if (m) m.onclick = () => { view.limit += 20; list(); };
  }

  /* ---------- one inspection ---------- */
  async function one(params) {
    const x = await DB.get('inspections', params[0]);
    if (!x) { go('#/inspections'); return; }
    return x.status === 'done' ? result(x) : run(x);
  }

  async function run(x) {
    let sec = null;
    const mode = S().inspectNcr || 'one';
    main().innerHTML = '<a class="back" href="#/inspections">‹ ' + t('Inspections') + '</a><h1>' + esc(x.name) + '</h1>' +
      '<div class="card"><label class="fld"><span>' + t('Place inspected') + '</span><input id="in-place" value="' + esc(x.place) + '"></label><div class="grid2 tight">' +
      '<label class="fld"><span>' + t('Date') + '</span><input type="date" id="in-date" value="' + esc(x.date) + '"></label>' +
      '<label class="fld"><span>' + esc(S().terms.department) + '</span><input id="in-dept" list="in-dl" value="' + esc(x.department) + '"></label></div>' +
      '<datalist id="in-dl">' + S().departments.map((d) => '<option value="' + esc(d) + '">').join('') + '</datalist></div>' +
      x.items.map((it, i) => {
        const head = it.s && it.s !== sec ? '<h2 class="sect">' + esc(it.s) + '</h2>' : '';
        sec = it.s;
        return head + '<div class="card q" id="q' + i + '"><p id="ql' + i + '">' + esc(it.q) + '</p><div class="answers" role="group" aria-labelledby="ql' + i + '">' +
          ANSWERS.map(([k, l]) => '<button class="ans ans-' + k + '" data-q="' + i + '" data-a="' + k + '" aria-pressed="' + (it.a === k) + '">' + t(l) + '</button>').join('') + '</div>' +
          '<label class="fld" data-nb="' + i + '"' + (it.a === 'no' ? '' : ' hidden') + '><span>' + t('What is wrong?') + '</span><textarea rows="2" data-note="' + i + '">' + esc(it.note) + '</textarea></label></div>';
      }).join('') +
      '<div class="card"><label class="fld"><span>' + t('Other notes (optional)') + '</span><textarea id="in-notes" rows="2">' + esc(x.notes) + '</textarea></label>' +
      '<label class="fld"><span>' + t('When an answer is No') + '</span><select id="in-mode">' + NCR_MODES.map(([k, l]) => '<option value="' + k + '"' + (k === mode ? ' selected' : '') + '>' + t(l) + '</option>').join('') + '</select></label>' +
      '<button class="linkbtn" id="in-del">' + t('Delete this inspection') + '</button></div>' +
      '<div class="sticky even"><span class="tally" id="in-tally" role="status"></span><button class="btn" id="in-finish">' + t('Finish') + '</button></div>';

    const tally = () => { const s = score(x.items); $('#in-tally').textContent = (x.items.length - s.open) + ' ' + t('of') + ' ' + x.items.length + (s.pct == null ? '' : ' · ' + s.pct + '%'); };
    // saves run one after another, so a slow phone never stores an older answer last
    let queue = Promise.resolve();
    const save = () => { const copy = JSON.parse(JSON.stringify(x)); queue = queue.then(() => DB.put('inspections', copy)).catch((e) => toast(e.message || String(e), 5000)); return queue; };
    tally();
    $$('[data-a]').forEach((b) => b.onclick = () => {
      const i = +b.dataset.q, it = x.items[i];
      it.a = it.a === b.dataset.a ? '' : b.dataset.a;
      $$('[data-q="' + i + '"]').forEach((y) => y.setAttribute('aria-pressed', String(it.a === y.dataset.a)));
      $('[data-nb="' + i + '"]').hidden = it.a !== 'no';
      $('#q' + i).classList.remove('todo');
      tally(); save();
    });
    $$('[data-note]').forEach((n) => n.oninput = () => { x.items[+n.dataset.note].note = n.value; save(); });
    [['#in-place', 'place'], ['#in-dept', 'department'], ['#in-notes', 'notes'], ['#in-date', 'date']].forEach(([s, k]) => { $(s).oninput = () => { if (k === 'date' && !$(s).value) return; x[k] = $(s).value; save(); }; });
    $('#in-mode').onchange = async () => { S().inspectNcr = $('#in-mode').value; await ui.saveSettings(); };
    $('#in-del').onclick = async () => { if (!confirm(t('Delete this inspection?'))) return; await queue; await DB.del('inspections', x.id); await DB.log('Inspection deleted', x.name); go('#/inspections'); };
    $('#in-finish').onclick = async () => {
      if (!x.place.trim()) { toast(t('Enter the place inspected.')); $('#in-place').focus(); return; }
      const s = score(x.items);
      if (s.open) {
        x.items.forEach((it, i) => $('#q' + i).classList.toggle('todo', !it.a));
        const first = x.items.findIndex((it) => !it.a);
        if (s.open === x.items.length || !confirm(s.open + ' ' + t('question(s) have no answer. Finish and mark them N/A?'))) { $('#q' + first).scrollIntoView({ block: 'center' }); if (s.open === x.items.length) toast(t('Answer the questions first.')); return; }
        x.items.forEach((it) => { if (!it.a) it.a = 'na'; });
      }
      $('#in-finish').disabled = true;
      await queue;
      await finish(x, $('#in-mode').value);
      one([x.id]); window.scrollTo(0, 0);
    };
  }

  function ncrFor(x, items) {
    const s = S(), i = s.institution;
    const text = (it) => it.q + (it.note.trim() ? ' – ' + it.note.trim() : '');
    const extra = {}; (s.ncr.extra || []).forEach((l) => { extra[l] = ''; });
    return {
      id: U.uid(), ref: N.nextRef(s, x.date), kind: 'finding', inspectionId: x.id, findingIds: [], lectureIds: [], weekStart: x.weekStart, department: x.department,
      fields: {
        facultyDept: [i.college || i.faculty || i.name, x.department].filter(Boolean).join(' / '), dateIdentified: U.formatDate(x.date, s.dateFormat),
        nonConformance: x.name + ' (' + x.place + '): ' + (items.length === 1 ? 'the answer was No to: ' + text(items[0]) : items.length + ' problems found. The answer was No to:\n' + items.map((it, n) => (n + 1) + '. ' + text(it)).join('\n')),
        evidence: 'Inspection on ' + U.formatDate(x.date, s.dateFormat) + (s.officer && s.officer.name ? ' by ' + s.officer.name : '') + (x.score == null ? '' : ', score ' + x.score + '%'),
        responsible: '', corrective: 'Cause to be investigated and corrected', target: U.addDays(x.date, s.ncr.fallbackDays || 14),
        escalation: 0, status: 'Open', verification: { heldOn: '', verifiedBy: '', date: '', notes: '' }
      },
      extra, status: 'Open', term: x.term, history: [{ ts: new Date().toISOString(), action: 'Created', detail: 'From inspection: ' + x.name }], sharedAt: null, shares: [], createdAt: new Date().toISOString()
    };
  }

  async function finish(x, mode) {
    const s = score(x.items), bad = x.items.filter((it) => it.a === 'no');
    x.place = x.place.trim(); x.department = x.department.trim();
    x.status = 'done'; x.score = s.pct; x.finishedAt = new Date().toISOString(); x.weekStart = U.weekStartOf(x.date, S().weekStart); x.officer = (S().officer || {}).name || '';
    const ncrs = !bad.length || mode === 'none' ? [] : mode === 'each' ? bad.map((it) => ncrFor(x, [it])) : [ncrFor(x, bad)];
    x.ncrIds = ncrs.map((n) => n.id);
    if (ncrs.length) await DB.putMany('ncrs', ncrs);
    await DB.put('inspections', x);
    await ui.saveSettings(); // keeps the NCR number counter
    await DB.log('Inspection finished', x.name + ', ' + x.place + ', ' + (s.pct == null ? 'no score' : s.pct + '%') + ', ' + ncrs.length + ' NCR(s)');
    toast(t('Saved') + (ncrs.length ? '. ' + ncrs.length + ' ' + t('NCR(s) created') : ''));
  }

  async function result(x) {
    const s = score(x.items), bad = x.items.filter((it) => it.a === 'no');
    const ncrs = (await Promise.all((x.ncrIds || []).map((id) => DB.get('ncrs', id)))).filter(Boolean);
    const prev = (await DB.all('inspections')).filter((y) => y.status === 'done' && y.id !== x.id && y.checklistId === x.checklistId && U.norm(y.place) === U.norm(x.place) && y.score != null && y.date + y.createdAt < x.date + x.createdAt)
      .sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt))[0];
    const label = { yes: 'Yes', no: 'No', na: 'N/A', '': '' };
    main().innerHTML = '<a class="back" href="#/inspections">‹ ' + t('Inspections') + '</a><h1>' + esc(x.name) + '</h1>' +
      '<div class="card"><div class="big">' + pctText(x.score) + '</div><p class="muted">' + esc([x.place, x.department, fmt(x.date)].filter(Boolean).join(' · ')) + '</p>' +
      '<div class="chips"><span class="chip chip-green">' + s.yes + ' ' + t('Yes') + '</span><span class="chip chip-red">' + s.no + ' ' + t('No') + '</span><span class="chip chip-grey">' + s.na + ' ' + t('N/A') + '</span></div>' +
      (prev ? '<p class="small muted">' + t('Last time here') + ': ' + pctText(prev.score) + ' (' + esc(fmt(prev.date)) + ')</p>' : '') + '</div>' +
      (bad.length ? '<div class="card"><h2>' + t('Problems') + '</h2><ul class="list">' + bad.map((it) => '<li>' + esc(it.q) + (it.note ? '<div class="small muted">' + esc(it.note) + '</div>' : '') + '</li>').join('') + '</ul>' +
        (ncrs.length ? '<div class="chips">' + ncrs.map((n) => '<a class="chip chip-amber" href="#/ncr/' + n.id + '">' + esc(n.ref) + ' · ' + esc(n.status) + '</a>').join('') + '</div>' : '') + '</div>' : '') +
      (x.notes ? '<div class="card"><h2>' + t('Notes') + '</h2><p>' + esc(x.notes) + '</p></div>' : '') +
      '<div class="grid2"><button class="btn" id="in-share">' + t('Share PDF') + '</button><button class="btn ghost" id="in-dl">' + t('Download PDF') + '</button></div>' +
      '<details class="card gap"><summary>' + t('All answers') + '</summary><ul class="list small">' + x.items.map((it) => '<li><strong>' + t(label[it.a]) + '</strong> – ' + esc(it.q) + '</li>').join('') + '</ul></details>' +
      '<button class="btn ghost danger block" id="in-del">' + t('Delete this inspection') + '</button>';
    const pdf = async (mode) => {
      try {
        toast(t('Preparing file…')); await ui.need.pdf();
        const blob = await pdfBlob(x), name = ('Inspection ' + x.name + ' ' + x.place + ' ' + x.date).replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').slice(0, 110).trim() + '.pdf';
        if (mode === 'share') await ui.shareFile(blob, name, x.name + ', ' + x.place + ': ' + pctText(x.score)); else ui.download(blob, name);
      } catch (e) { console.error(e); toast(e.message || String(e), 5000); }
    };
    $('#in-share').onclick = () => pdf('share');
    $('#in-dl').onclick = () => pdf('download');
    $('#in-del').onclick = async () => { if (!confirm(t('Delete this inspection? Its NCRs are kept.'))) return; await DB.del('inspections', x.id); await DB.log('Inspection deleted', x.name); go('#/inspections'); };
  }

  async function pdfBlob(x) {
    const s = S(), P = U.pdfSafe, sc = score(x.items);
    const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
    let y = await N.drawHeader(doc, s, 'Inspection report: ' + x.name);
    const grid = { theme: 'grid', margin: { left: 18, right: 18, bottom: 18 }, styles: { font: 'helvetica', fontSize: 10, cellPadding: 2.2, lineColor: [150, 150, 150], lineWidth: 0.2, textColor: 20, valign: 'middle' }, headStyles: { fillColor: [235, 235, 235], textColor: 20, fontStyle: 'bold' } };
    doc.autoTable(Object.assign({}, grid, { startY: y, body: [
      ['Place inspected', P(x.place)], [P(s.terms.department), P(x.department)], ['Date', U.formatDate(x.date, s.dateFormat)], ['Inspected by', P([x.officer, x.officer && (s.officer || {}).title].filter(Boolean).join(', '))],
      ['Score', (x.score == null ? 'No score' : x.score + '%') + '  (' + sc.yes + ' Yes, ' + sc.no + ' No, ' + sc.na + ' N/A)']
    ].filter((r) => r[1]), columnStyles: { 0: { cellWidth: 45, fontStyle: 'bold' } } }));
    const body = []; let sec = '', n = 0;
    x.items.forEach((it) => {
      if (it.s !== sec) { sec = it.s; if (sec) body.push([{ content: P(sec), colSpan: 4, styles: { fontStyle: 'bold', fillColor: [226, 237, 248] } }]); }
      body.push([++n, P(it.q), { yes: 'Yes', no: 'No', na: 'N/A' }[it.a] || '', P(it.a === 'no' ? it.note : '')]);
    });
    doc.autoTable(Object.assign({}, grid, { startY: doc.lastAutoTable.finalY + 5, head: [['No.', 'Question', 'Answer', 'What is wrong']], body, rowPageBreak: 'avoid', columnStyles: { 0: { cellWidth: 11 }, 2: { cellWidth: 18 }, 3: { cellWidth: 55 } },
      didParseCell: (d) => { if (d.section === 'body' && d.column.index === 2 && d.cell.raw === 'No') { d.cell.styles.textColor = [179, 38, 30]; d.cell.styles.fontStyle = 'bold'; } } }));
    y = doc.lastAutoTable.finalY + 7;
    if (x.notes) {
      const l = doc.setFont('helvetica', 'normal').setFontSize(10).splitTextToSize(P('Notes: ' + x.notes), 174);
      l.forEach((line) => { if (y > 278) { doc.addPage(); y = 20; } doc.text(line, 18, y); y += 5; });
    }
    U.pdfFooter(doc, s);
    return doc.output('blob');
  }

  /* ---------- home screen ---------- */
  async function homeCard() {
    const all = await DB.all('inspections');
    const month = U.todayISO().slice(0, 7), done = all.filter((x) => x.status === 'done' && x.date.slice(0, 7) === month);
    const sc = done.filter((x) => x.score != null), avg = sc.length ? Math.round(sc.reduce((a, x) => a + x.score, 0) / sc.length) : null;
    const drafts = all.length - all.filter((x) => x.status === 'done').length;
    return '<div class="card"><h2>' + t('Inspections this month') + '</h2><div class="chips"><span class="chip chip-green">' + done.length + ' ' + t('finished') + '</span>' + (avg == null ? '' : '<span class="chip chip-blue">' + t('average') + ' ' + avg + '%</span>') +
      (drafts ? '<a class="chip chip-amber" href="#/inspections">' + drafts + ' ' + t('to finish') + '</a>' : '') + '</div><a class="btn block" href="#/inspect-new">' + t('Start an inspection') + '</a></div>';
  }

  /* ---------- Excel ---------- */
  function sheets(listIn, ncrs, s) {
    const byId = {}; ncrs.forEach((n) => { byId[n.id] = n; });
    const refs = (x) => (x.ncrIds || []).map((id) => (byId[id] || {}).ref).filter(Boolean).join(', ');
    const problems = [];
    listIn.forEach((x) => x.items.filter((it) => it.a === 'no').forEach((it) => problems.push([problems.length + 1, U.fromISO(x.date), x.place, x.department, x.name, it.q, it.note, refs(x)])));
    const dep = s.terms.department.toUpperCase();
    return [
      { name: 'Inspections', head: ['S.No', 'DATE', 'PLACE', dep, 'CHECKLIST', 'SCORE (%)', 'YES', 'NO', 'N/A', 'NCR REF'], widths: [6, 13, 26, 24, 32, 10, 8, 8, 8, 24],
        rows: listIn.map((x, i) => { const c = score(x.items); return [i + 1, U.fromISO(x.date), x.place, x.department, x.name, x.score == null ? '' : x.score, c.yes, c.no, c.na, refs(x)]; }) },
      { name: 'Inspection problems', head: ['S.No', 'DATE', 'PLACE', dep, 'CHECKLIST', 'QUESTION ANSWERED NO', 'WHAT IS WRONG', 'NCR REF'], widths: [6, 13, 26, 24, 32, 44, 40, 24], rows: problems }
    ];
  }

  function between(all, from, to) { return all.filter((x) => x.status === 'done' && x.date >= from && x.date <= to).sort((a, b) => (a.date + a.createdAt).localeCompare(b.date + b.createdAt)); }

  A.addRoute('inspections', list);
  A.addRoute('inspect', one, 'inspections');
  A.addRoute('inspect-new', choose, 'inspections');
  A.addRoute('checklist', editChecklist, 'inspections');
  window.AcadInspect = { parse, score, homeCard, sheets, between, pctChip };
})();
