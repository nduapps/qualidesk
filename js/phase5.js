/* QualiDesk – Phase 5 (premium features): workspaces, own templates, footer control, trends, end-of-term report pack,
 * class rep contact tools (optional module). All unlocked while PREMIUM_ENFORCED is false (web app stage). */
(function () {
  'use strict';
  const U = window.AcadUtil, DB = window.AcadDB, R = window.AcadReports, N = window.AcadNCR, CFG = window.ACAD_CONFIG, Z = window.AcadZip;
  const A = window.AcadApp, ui = A.ui;
  const { t, $, $$, esc, toast } = ui;
  const S = () => ui.settings();
  const main = () => $('#main');
  const fmt = (iso) => iso ? U.formatDate(iso, S().dateFormat) : '';

  /* ---------- premium ---------- */
  function premium() { return !CFG.PREMIUM_ENFORCED || !!S().premium; }
  function gate(feature) {
    if (premium()) return true;
    toast(t(feature) + ' ' + t('is a premium feature. Upgrade in the Play Store app to use it.'), 4500);
    return false;
  }

  /* ---------- workspaces (one database per faculty) ---------- */
  function wsList() {
    try { const l = JSON.parse(localStorage.getItem('acaddesk.workspaces') || 'null'); if (Array.isArray(l) && l.length) return l; } catch (e) { /* ignore */ }
    return [{ id: 'default', name: S().institution.faculty || S().institution.college || S().institution.name || t('Main workspace') }];
  }
  function wsSave(l) { try { localStorage.setItem('acaddesk.workspaces', JSON.stringify(l)); return true; } catch (e) { toast(t('This browser does not allow more than one workspace.')); return false; } }
  function wsSwitch(id) { try { localStorage.setItem('acaddesk.current', id); } catch (e) { return; } location.hash = '#/'; location.reload(); }
  function wsCurrent() { return wsList().find((w) => w.id === DB.WORKSPACE) || wsList()[0]; }

  async function workspacesForm(el) {
    const list = wsList();
    el.innerHTML = '<div class="card"><p class="small muted">' + t('Keep each faculty, college or department you manage in its own workspace. Each has its own class reps, reports, NCRs, timetables, exams and settings. Backups are made per workspace.') + '</p>' +
      '<ul class="list">' + list.map((w) => '<li class="lecrow"><div class="grow"><input data-wsname="' + esc(w.id) + '" value="' + esc(w.name) + '" aria-label="' + t('Workspace name') + '">' + (w.id === DB.WORKSPACE ? '<span class="chip chip-green small">' + t('Open now') + '</span>' : '') + '</div>' +
        (w.id === DB.WORKSPACE ? '' : '<div class="rowactions"><button class="btn small" data-wsgo="' + esc(w.id) + '">' + t('Switch') + '</button><button class="btn small ghost danger" data-wsdel="' + esc(w.id) + '">' + t('Delete') + '</button></div>') + '</li>').join('') + '</ul>' +
      '<button class="btn ghost small" id="ws-rename">' + t('Save names') + '</button></div>' +
      '<div class="card"><h2>' + t('New workspace') + '</h2><label class="fld"><span>' + t('Name (e.g. Faculty of Basic Medical Sciences)') + '</span><input id="ws-new"></label>' +
      '<label class="check"><input type="checkbox" id="ws-copy" checked> ' + t('Copy the institution details, terminology, regional settings, halls and templates from this workspace') + '</label>' +
      '<button class="btn block" id="ws-add">' + t('Create and open') + '</button></div>';
    $('#ws-rename').onclick = () => { const l = wsList(); $$('[data-wsname]').forEach((i) => { const w = l.find((x) => x.id === i.dataset.wsname); if (w) w.name = i.value.trim() || w.name; }); if (wsSave(l)) { toast(t('Saved')); A.ui.route(); } };
    $$('[data-wsgo]').forEach((b) => b.onclick = () => wsSwitch(b.dataset.wsgo));
    $$('[data-wsdel]').forEach((b) => b.onclick = async () => {
      const w = wsList().find((x) => x.id === b.dataset.wsdel);
      const typed = prompt(t('This deletes everything in') + ' "' + w.name + '". ' + t('Type the workspace name to confirm.'));
      if (typed == null || typed.trim() !== w.name) { if (typed != null) toast(t('Name did not match. Nothing deleted.')); return; }
      await new Promise((res) => { const r = indexedDB.deleteDatabase('acaddesk-' + w.id); r.onsuccess = r.onerror = r.onblocked = () => res(); });
      wsSave(wsList().filter((x) => x.id !== w.id)); await DB.log('Workspace deleted', w.name); workspacesForm(el);
    });
    $('#ws-add').onclick = () => {
      const name = $('#ws-new').value.trim();
      if (!name) { toast(t('Enter a name.')); return; }
      if (wsList().length >= 1 && !gate('More than one workspace')) return;
      const id = 'ws' + Date.now().toString(36);
      const l = wsList(); l.push({ id, name });
      if (!wsSave(l)) return;
      if ($('#ws-copy').checked) {
        const s = S();
        const seed = { starter: s.starter, category: s.category, sector: s.sector, formats: s.formats, typeFormat: s.typeFormat, modules: Object.assign({}, s.modules, { contacts: false }), fromWorkspace: true, workStyle: s.workStyle, checklists: s.checklists, inspectNcr: s.inspectNcr, institution: Object.assign({}, s.institution, { faculty: name }), terms: s.terms, reporterTypes: s.reporterTypes, report: Object.assign({}, s.report), spelling: s.spelling, dateFormat: s.dateFormat, time24: s.time24, teachingDays: s.teachingDays, dayStart: s.dayStart, dayEnd: s.dayEnd, weekStart: s.weekStart, callingCode: s.callingCode, country: s.country, timeZone: s.timeZone, halls: s.halls, template: s.template, ncr: Object.assign({}, s.ncr, { seq: 0 }), escalation: s.escalation, reminderMessage: s.reminderMessage, officer: s.officer, templates: s.templates, accessibility: s.accessibility, voiceLocale: s.voiceLocale, premium: s.premium };
        try { localStorage.setItem('acaddesk.seed.' + id, JSON.stringify(seed)); } catch (e) { /* too large: start blank */ }
      }
      wsSwitch(id);
    };
  }

  /* ---------- your own templates ---------- */
  const NCR_TOKENS = ['ref', 'facultyDept', 'dateIdentified', 'nonConformance', 'evidence', 'responsible', 'corrective', 'target', 'escalation', 'escalationTicks', 'status', 'statusTicks', 'heldOn', 'heldLabel', 'verifiedBy', 'verifiedDate', 'notes', 'today', 'officerName', 'officerTitle', 'institution', 'college', 'faculty'];
  const REPORT_FIELDS = [['', '(leave empty)'], ['sn', 'S.No'], ['date', 'Date'], ['day', 'Day'], ['time', 'Lecture time'], ['venue', 'Venue'], ['level', 'Level'], ['department', 'Department'], ['lecturer', 'Lecturer'], ['course', 'Course code & name (summary sentence)'], ['remarks', 'Remarks']];

  function b64FromBuf(buf) { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); }
  function bufFromB64(b) { return Uint8Array.from(atob(b), (c) => c.charCodeAt(0)).buffer; }
  const xmlEsc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  function ncrValues(n, s) {
    const f = n.fields, v = f.verification || {};
    const ticks = (opts, sel) => opts.map((o, i) => (i === sel ? '☒ ' : '☐ ') + o).join('    ');
    return {
      ref: n.ref, facultyDept: f.facultyDept, dateIdentified: f.dateIdentified, nonConformance: f.nonConformance, evidence: f.evidence, responsible: f.responsible, corrective: f.corrective,
      target: fmt(f.target), escalation: (s.escalation[f.escalation] || {}).label || '', escalationTicks: ticks(s.escalation.map((e) => e.label), f.escalation),
      status: f.status, statusTicks: ticks(s.ncr.statuses, s.ncr.statuses.indexOf(f.status)), heldOn: fmt(v.heldOn), heldLabel: n.kind === 'finding' ? 'Corrective action completed on' : 'Makeup class held on', verifiedBy: v.verifiedBy || '', verifiedDate: fmt(v.date), notes: v.notes || '',
      today: fmt(U.todayISO()), officerName: (s.officer || {}).name || '', officerTitle: (s.officer || {}).title || '', institution: s.institution.name, college: s.institution.college, faculty: s.institution.faculty
    };
  }

  // Replace {{tokens}} paragraph by paragraph (Word often splits a token across several runs).
  function fillXml(xml, values) {
    return xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (p) => {
      const texts = []; p.replace(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g, (m, x) => { texts.push(x); return m; });
      const full = texts.join('');
      if (!full.includes('{{')) return p;
      const decoded = full.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
      const out = decoded.replace(/\{\{\s*([A-Za-z]+)\s*\}\}/g, (m, k) => (k in values ? String(values[k] == null ? '' : values[k]) : m));
      if (out === decoded) return p;
      const rich = out.split('\n').map(xmlEsc).join('</w:t><w:br/><w:t xml:space="preserve">');
      let first = true;
      return p.replace(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g, () => { if (first) { first = false; return '<w:t xml:space="preserve">' + rich + '</w:t>'; } return '<w:t xml:space="preserve"></w:t>'; });
    });
  }

  async function ncrTemplateBlob(ncrs, s) {
    const tpl = s.templates && s.templates.ncr;
    const files = await Z.read(bufFromB64(tpl.data));
    const out = files.map((f) => {
      if (!/^word\/(document|header\d*|footer\d*)\.xml$/.test(f.name)) return f;
      let xml = new TextDecoder().decode(f.bytes);
      if (f.name === 'word/document.xml' && ncrs.length > 1) {
        const m = /<w:body>([\s\S]*?)(<w:sectPr[\s\S]*<\/w:sectPr>)?\s*<\/w:body>/.exec(xml);
        if (m) {
          const body = m[1];
          const pages = ncrs.map((n) => fillXml(body, ncrValues(n, s))).join('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
          xml = xml.replace(m[0], '<w:body>' + pages + (m[2] || '') + '</w:body>');
        }
      } else xml = fillXml(xml, ncrValues(ncrs[0], s));
      return { name: f.name, bytes: new TextEncoder().encode(xml) };
    });
    return Z.write(out, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  }

  async function sampleNcrTemplate() {
    await ui.need.docx();
    const D = window.docx, s = S();
    const border = { style: D.BorderStyle.SINGLE, size: 4, color: '777777' }, borders = { top: border, bottom: border, left: border, right: border };
    const row = (a, b) => new D.TableRow({ children: [a, b].map((x, i) => new D.TableCell({ borders, width: { size: i ? 6000 : 3000, type: D.WidthType.DXA }, children: [new D.Paragraph({ children: [new D.TextRun({ text: x, bold: i === 0 })] })] })) });
    const L = s.ncr.labels;
    const doc = new D.Document({ sections: [{ children: [
      new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [new D.TextRun({ text: '{{institution}}', bold: true, size: 28 })] }),
      new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [new D.TextRun({ text: s.ncr.title, bold: true, size: 24 })] }),
      new D.Paragraph({ alignment: D.AlignmentType.RIGHT, children: [new D.TextRun('Ref: {{ref}}')] }),
      new D.Table({ width: { size: 9000, type: D.WidthType.DXA }, columnWidths: [3000, 6000], rows: [row('Field', 'Details'), row(L.facultyDept, '{{facultyDept}}'), row(L.dateIdentified, '{{dateIdentified}}'), row(L.nonConformance, '{{nonConformance}}'), row(L.evidence, '{{evidence}}'), row(L.responsible, '{{responsible}}'), row(L.corrective, '{{corrective}}'), row(L.target, '{{target}}'), row(L.escalation, '{{escalationTicks}}'), row(L.status, '{{statusTicks}}'), row(L.verification, '{{heldLabel}}: {{heldOn}}   Verified by: {{verifiedBy}}   Date: {{verifiedDate}}')] }),
      new D.Paragraph({ spacing: { before: 300 }, children: [new D.TextRun('{{officerName}}, {{officerTitle}} – {{today}}')] })
    ] }] });
    ui.download(await D.Packer.toBlob(doc), 'NCR template sample.docx');
  }

  // Your own weekly report layout: title rows, headings, column order and widths from an Excel file.
  function readReportTemplate(XLSX, buf) {
    const wb = XLSX.read(buf, { type: 'array', raw: false, cellStyles: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false });
    const hi = aoa.findIndex((r) => r.filter((c) => String(c).trim()).length >= 3 && r.some((c) => /date|remark|lecture|course|venue/i.test(c)));
    if (hi < 0) throw new Error('No heading row found (it needs headings such as Date, Course, Remarks).');
    const header = aoa[hi].map((c) => String(c).trim());
    while (header.length && !header[header.length - 1]) header.pop();
    const guess = (h) => { const n = U.norm(h); return /^s ?n|^s no|serial/.test(n) ? 'sn' : /^date/.test(n) ? 'date' : /^day$/.test(n) ? 'day' : /time|hour/.test(n) ? 'time' : /venue|hall|room/.test(n) ? 'venue' : /level|class/.test(n) ? 'level' : /department|dept|programme/.test(n) ? 'department' : /lecturer/.test(n) ? 'lecturer' : /course|subject|title/.test(n) ? 'course' : /remark|comment/.test(n) ? 'remarks' : ''; };
    return {
      titleRows: aoa.slice(0, hi).map((r) => r.map((c) => String(c))),
      merges: (ws['!merges'] || []).filter((m) => m.s.r < hi),
      header, mapping: header.map(guess),
      widths: (ws['!cols'] || []).map((c) => (c && Math.round(c.wch || c.width || (c.wpx ? c.wpx / 7 : 0))) || 14)
    };
  }

  async function reportTemplateBlob(rows, ctx) {
    const XLSX = window.XLSX, s = ctx.settings, tpl = s.templates.report;
    const wb = R.buildWorkbook(rows, ctx); // gives the extra sheets too
    const days = R.teachingDates(ctx.weekStart, s);
    const from = ctx.from && ctx.period !== 'weekly' ? ctx.from : (days[0] || ctx.weekStart), to = ctx.from && ctx.period !== 'weekly' ? (ctx.until || ctx.to) : (days[days.length - 1] || U.addDays(ctx.weekStart, 4));
    const plabel = ctx.label || U.rangeLabel(from, to);
    const tok = (x) => String(x).replace(/\{\{\s*(week|period)\s*\}\}/gi, plabel).replace(/\{\{\s*report\s*\}\}/gi, (R.PERIOD_TITLE[ctx.period || 'weekly'] || 'Weekly') + ' QA report').replace(/\{\{\s*from\s*\}\}/gi, fmt(from)).replace(/\{\{\s*to\s*\}\}/gi, fmt(to)).replace(/\{\{\s*institution\s*\}\}/gi, s.institution.name || '');
    const val = (r, f) => ({ sn: r.sn, date: r.dateText || fmt(r.date), day: r.dateTo ? '' : U.dayName(r.date), time: r.time, venue: r.venue, level: r.level, department: r.department, lecturer: r.lecturer, course: r.course, remarks: r.remarks }[f] ?? '');
    const aoa = tpl.titleRows.map((r) => r.map(tok)).concat([tpl.header]).concat(rows.map((r) => tpl.mapping.map((f) => (f ? val(r, f) : ''))));
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const thin = { style: 'thin', color: { rgb: '000000' } }, B = { top: thin, bottom: thin, left: thin, right: thin };
    const hi = tpl.titleRows.length;
    const range = XLSX.utils.decode_range(ws['!ref']);
    for (let r = 0; r <= range.e.r; r++) for (let c = 0; c <= range.e.c; c++) {
      const ref = XLSX.utils.encode_cell({ r, c }); if (!ws[ref]) { if (r < hi) continue; ws[ref] = { t: 's', v: '' }; }
      ws[ref].s = r < hi ? { font: { bold: true, sz: 12 }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true } }
        : { font: { bold: r === hi, sz: 11 }, alignment: { wrapText: true, vertical: r === hi ? 'center' : 'top', horizontal: r === hi ? 'center' : 'left' }, border: B };
    }
    ws['!merges'] = tpl.merges;
    ws['!cols'] = tpl.header.map((h, i) => ({ wch: tpl.widths[i] || 16 }));
    wb.Sheets[wb.SheetNames[0]] = ws;
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true });
    return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  async function templatesForm(el) {
    const s = S(); s.templates = s.templates || {};
    const tn = s.templates.ncr, tr = s.templates.report;
    el.innerHTML = (premium() ? '' : '<div class="card warn"><p>' + t('Your own templates are a premium feature.') + '</p></div>') +
      '<div class="card"><h2>' + t('NCR form (Word)') + '</h2>' +
      (tn ? '<p class="small">✓ ' + esc(tn.name) + ' · ' + t('tokens found') + ': ' + esc((tn.tokens || []).join(', ') || t('none')) + '</p><button class="btn small ghost danger" id="tn-del">' + t('Stop using this template') + '</button>' : '<p class="small muted">' + t('Using the built-in form. Upload your own Word file with {{tokens}} where the details should go.') + '</p>') +
      '<label class="btn ghost filebtn block">' + t('Upload Word template (.docx)') + '<input type="file" id="tn-file" accept=".docx" hidden></label>' +
      '<button class="btn small ghost block" id="tn-sample">' + t('Download a sample template to edit') + '</button>' +
      '<details><summary class="small">' + t('Tokens you can use') + '</summary><p class="small idgrid">' + NCR_TOKENS.map((k) => '{{' + k + '}}').join(' · ') + '</p></details></div>' +
      '<div class="card"><h2>' + t('QA report (Excel)') + '</h2>' +
      (tr ? '<p class="small">✓ ' + esc(tr.name) + '</p><p class="small muted">' + t('Match each column of your template to the information it holds:') + '</p>' +
        tr.header.map((h, i) => '<label class="fld"><span>' + esc(h || t('Column') + ' ' + (i + 1)) + '</span><select data-map="' + i + '">' + REPORT_FIELDS.map(([v, l]) => '<option value="' + v + '"' + (v === tr.mapping[i] ? ' selected' : '') + '>' + t(l) + '</option>').join('') + '</select></label>').join('') +
        (tr.titleRows.length ? '<p class="small muted">' + t('Title rows above the table are kept. Write {{period}} (or {{week}}), {{from}}, {{to}} or {{report}} in them to fill in the dates and report name.') + '</p>' : '') +
        '<div class="grid2"><button class="btn small" id="tr-save">' + t('Save mapping') + '</button><button class="btn small ghost danger" id="tr-del">' + t('Stop using this template') + '</button></div>'
        : '<p class="small muted">' + t('Using the built-in layout. Upload your own Excel report to use its title rows, headings, column order and widths. (Colours and fonts in your file are not copied.)') + '</p>') +
      '<label class="btn ghost filebtn block">' + t('Upload Excel template (.xlsx)') + '<input type="file" id="tr-file" accept=".xlsx" hidden></label></div>';
    $('#tn-sample').onclick = sampleNcrTemplate;
    $('#tn-file').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      if (!gate('Your own templates')) return;
      if (f.size > 3 * 1024 * 1024) { toast(t('Please use a template under 3 MB.')); return; }
      try {
        const buf = await f.arrayBuffer();
        const files = await Z.read(buf);
        const doc = files.find((x) => x.name === 'word/document.xml');
        if (!doc) throw new Error(t('This is not a Word (.docx) file.'));
        const plain = new TextDecoder().decode(doc.bytes).replace(/<[^>]+>/g, '');
        const tokens = Array.from(new Set((plain.match(/\{\{\s*([A-Za-z]+)\s*\}\}/g) || []).map((x) => x.replace(/[{}\s]/g, ''))));
        if (!tokens.length) { toast(t('No {{tokens}} found in the file. Download the sample to see how.'), 5000); return; }
        s.templates.ncr = { name: f.name, data: b64FromBuf(buf), tokens };
        await ui.saveSettings(); await DB.log('Template', 'NCR Word template added'); toast(t('Template saved. Share Word on an NCR now uses it.'), 4000); templatesForm(el);
      } catch (err) { toast(err.message || String(err), 5000); }
    };
    const tnd = $('#tn-del'); if (tnd) tnd.onclick = async () => { delete s.templates.ncr; await ui.saveSettings(); templatesForm(el); };
    $('#tr-file').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      if (!gate('Your own templates')) return;
      try { await ui.need.xlsx(); const tpl = readReportTemplate(window.XLSX, await f.arrayBuffer()); tpl.name = f.name; s.templates.report = tpl; await ui.saveSettings(); await DB.log('Template', 'QA report Excel template added'); toast(t('Template read. Check the column matching.'), 4000); templatesForm(el); }
      catch (err) { toast(err.message || String(err), 5000); }
    };
    const trs = $('#tr-save'); if (trs) trs.onclick = async () => { tr.mapping = $$('[data-map]').map((x) => x.value); await ui.saveSettings(); toast(t('Saved')); };
    const trd = $('#tr-del'); if (trd) trd.onclick = async () => { delete s.templates.report; await ui.saveSettings(); templatesForm(el); };
  }

  /* ---------- statistics shared by Trends and the report pack ---------- */
  async function stats(from, to) {
    const s = S();
    const lectures = (await DB.all('lectures')).filter((l) => l.date >= from && l.date <= to);
    const reps = await DB.all('reps');
    const weeks = (await DB.all('weeks')).filter((w) => w.id >= U.weekStartOf(from, s.weekStart) && w.id <= to).sort((a, b) => a.id.localeCompare(b.id));
    const ncrs = (await DB.all('ncrs')).filter((n) => (n.weekStart || n.createdAt.slice(0, 10)) >= U.weekStartOf(from, s.weekStart) && (n.weekStart || n.createdAt.slice(0, 10)) <= to);
    // a start date counts only for a rep who took over from another (handover); otherwise the rep covers the class throughout
    const activeIn = (r, wk) => (!r.previousRepId || !r.activeFrom || r.activeFrom <= U.addDays(wk, 6)) && (!r.activeTo || r.activeTo >= wk) && (!r.replacedBy || !r.activeTo || r.activeTo >= wk);
    const weekRows = weeks.map((w) => {
      const rs = reps.filter((r) => activeIn(r, w.id));
      const reported = rs.filter((r) => ['nomissed', 'missed'].includes(w.statuses[r.id])).length;
      return { week: w.id, reps: rs.length, reported, pct: rs.length ? Math.round(reported / rs.length * 100) : 0, missed: lectures.filter((l) => l.weekStart === w.id).length };
    });
    const group = (fn) => { const m = {}; lectures.forEach((l) => { const k = fn(l) || t('Not stated'); m[k] = (m[k] || 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
    const byMonth = {}; lectures.forEach((l) => { const k = l.date.slice(0, 7); byMonth[k] = (byMonth[k] || 0) + 1; });
    const mk = lectures.filter((l) => l.makeupStatus !== 'waived');
    const repRows = reps.filter((r) => weeks.some((w) => activeIn(r, w.id))).map((r) => {
      const ws = weeks.filter((w) => activeIn(r, w.id));
      const rep = ws.filter((w) => ['nomissed', 'missed'].includes(w.statuses[r.id])).length;
      const onTime = ws.filter((w) => ['nomissed', 'missed'].includes(w.statuses[r.id]) && w.at && w.at[r.id] && w.at[r.id].slice(0, 10) <= deadline(w.id)).length;
      const withTime = ws.filter((w) => ['nomissed', 'missed'].includes(w.statuses[r.id]) && w.at && w.at[r.id]).length;
      return { rep: r, weeks: ws.length, reported: rep, pct: ws.length ? Math.round(rep / ws.length * 100) : 0, onTimePct: withTime ? Math.round(onTime / withTime * 100) : null, missedWeeks: ws.filter((w) => !['nomissed', 'missed'].includes(w.statuses[r.id])).map((w) => w.id) };
    }).sort((a, b) => a.pct - b.pct);
    return {
      from, to, lectures, weeks: weekRows, ncrs, repRows,
      byDept: group((l) => l.department), byLevel: group((l) => l.level), byLecturer: group((l) => l.lecturer), byClass: group((l) => R.classLabel(l)),
      byMonth: Object.entries(byMonth).sort(),
      makeup: { total: mk.length, held: mk.filter((l) => l.makeupStatus === 'held').length, scheduled: mk.filter((l) => l.makeupStatus === 'scheduled').length, notheld: mk.filter((l) => l.makeupStatus === 'notheld').length, waived: lectures.length - mk.length },
      ncr: { total: ncrs.length, closed: ncrs.filter((n) => n.status === S().ncr.statuses.slice(-1)[0]).length, escalated: ncrs.filter((n) => (n.history || []).some((h) => h.action === 'Escalated')).length, overdue: ncrs.filter(N.isOverdue).length, shared: ncrs.filter((n) => n.sharedAt).length }
    };
  }

  // Class reps are expected to report by this date for the week (default: the week's last teaching day).
  function deadline(weekStart) {
    const c = S().contacts || {};
    const day = c.deadlineDay == null ? 5 : c.deadlineDay;
    return U.addDays(weekStart, (day - S().weekStart + 7) % 7);
  }

  function rangePicker(id, from, to) {
    const s = S();
    return '<div class="grid2"><label class="fld"><span>' + t('From') + '</span><input type="date" id="' + id + '-from" value="' + esc(from) + '"></label><label class="fld"><span>' + t('To') + '</span><input type="date" id="' + id + '-to" value="' + esc(to) + '"></label></div>' +
      '<div class="toolbar"><button class="btn small ghost" data-rng="term">' + t('This term') + '</button><button class="btn small ghost" data-rng="12w">' + t('Last 12 weeks') + '</button><button class="btn small ghost" data-rng="all">' + t('Everything') + '</button></div>';
  }
  async function defaultRange(kind) {
    const s = S(), today = U.todayISO();
    if (kind === '12w') return [U.addDays(U.weekStartOf(today, s.weekStart), -77), today];
    const first = (await DB.all('lectures')).map((l) => l.date).concat((await DB.all('weeks')).map((w) => w.id)).sort()[0] || today;
    if (kind === 'all') return [first, today];
    return [s.termStart || first, today];
  }
  const rng = { from: null, to: null };
  function bindRange(id, rerender) {
    $('#' + id + '-from').onchange = (e) => { rng.from = e.target.value; rerender(); };
    $('#' + id + '-to').onchange = (e) => { rng.to = e.target.value; rerender(); };
    $$('[data-rng]').forEach((b) => b.onclick = async () => { [rng.from, rng.to] = await defaultRange(b.dataset.rng); rerender(); });
  }

  function bars(rows, opts) {
    opts = opts || {};
    const max = Math.max(1, ...rows.map((r) => r[1]));
    return '<div class="bars">' + rows.map(([k, v]) => '<div class="barrow"><span class="barlabel">' + esc(k) + '</span><span class="bartrack" role="img" aria-label="' + esc(k + ': ' + v + (opts.pct ? '%' : '')) + '"><span class="barfill" style="width:' + Math.round((opts.pct ? v : v / max * 100)) + '%"></span></span><span class="barval">' + v + (opts.pct ? '%' : '') + '</span></div>').join('') + '</div>';
  }

  /* ---------- trends ---------- */
  async function trends() {
    if (!rng.from) [rng.from, rng.to] = await defaultRange('term');
    const st = await stats(rng.from, rng.to);
    const locked = !premium();
    const wkLabel = (w) => fmt(w);
    main().innerHTML = '<a class="back" href="#/report">‹ ' + t('QA report') + '</a><h1>' + t('Trends and analytics') + '</h1>' +
      (locked ? '<div class="card warn"><p>' + t('Trends are a premium feature.') + '</p></div>' : '') +
      '<div class="card">' + rangePicker('tr', rng.from, rng.to) + '</div>' +
      (locked ? '' :
        '<div class="grid2 stats"><div class="card"><div class="big">' + st.lectures.length + '</div><div class="small muted">' + t('missed lectures') + '</div></div>' +
        '<div class="card"><div class="big">' + (st.weeks.length ? Math.round(st.weeks.reduce((a, w) => a + w.pct, 0) / st.weeks.length) : 0) + '%</div><div class="small muted">' + t('average reporting by class reps') + '</div></div>' +
        '<div class="card"><div class="big">' + (st.makeup.total ? Math.round(st.makeup.held / st.makeup.total * 100) : 0) + '%</div><div class="small muted">' + t('missed lectures made up') + '</div></div>' +
        '<div class="card"><div class="big">' + st.ncr.closed + '/' + st.ncr.total + '</div><div class="small muted">' + t('NCRs closed') + ' · ' + st.ncr.escalated + ' ' + t('escalated') + '</div></div></div>' +
        '<div class="card"><h2>' + t('Missed lectures per week') + '</h2>' + (st.weeks.length ? bars(st.weeks.map((w) => [wkLabel(w.week), w.missed])) : '<p class="muted">' + t('No weeks recorded.') + '</p>') + '</div>' +
        '<div class="card"><h2>' + t('Class reps reporting each week') + '</h2>' + (st.weeks.length ? bars(st.weeks.map((w) => [wkLabel(w.week), w.pct]), { pct: true }) : '') + '</div>' +
        '<div class="card"><h2>' + t('Missed lectures by month') + '</h2>' + (st.byMonth.length ? bars(st.byMonth.map(([k, v]) => [U.titleCase(U.MONTHS[+k.slice(5) - 1]).slice(0, 3) + ' ' + k.slice(0, 4), v])) : '<p class="muted">' + t('None.') + '</p>') + '</div>' +
        '<div class="card"><h2>' + t('By department') + '</h2>' + bars(st.byDept.slice(0, 10)) + '<h2>' + t('By class') + '</h2>' + bars(st.byClass.slice(0, 10)) + '<h2>' + t('By lecturer') + '</h2>' + bars(st.byLecturer.slice(0, 10)) + '</div>' +
        '<div class="card"><h2>' + t('Class rep reporting') + '</h2><table class="tbl small"><thead><tr><th>' + t('Class') + '</th><th>' + t('Weeks reported') + '</th><th>' + t('On time') + '</th></tr></thead><tbody>' +
        st.repRows.map((r) => '<tr><td>' + esc([r.rep.level, r.rep.department].filter(Boolean).join(' ')) + '<div class="muted">' + esc(r.rep.name || '') + '</div></td><td>' + r.reported + '/' + r.weeks + ' (' + r.pct + '%)</td><td>' + (r.onTimePct == null ? '–' : r.onTimePct + '%') + '</td></tr>').join('') + '</tbody></table></div>') +
      '<a class="btn block" href="#/pack">' + t('Make the end-of-term report pack (PDF)') + '</a>';
    bindRange('tr', trends);
  }

  /* ---------- end-of-term report pack ---------- */
  async function pack() {
    if (!rng.from) [rng.from, rng.to] = await defaultRange('term');
    const s = S();
    main().innerHTML = '<a class="back" href="#/report">‹ ' + t('QA report') + '</a><h1>' + t('End-of-term report pack') + '</h1>' +
      (premium() ? '' : '<div class="card warn"><p>' + t('The report pack is a premium feature.') + '</p></div>') +
      '<div class="card"><p class="small muted">' + t('One PDF for committees, the Dean or accreditation: summary figures, charts, class rep reporting, missed lectures, NCRs and makeup classes.') + '</p>' +
      '<label class="fld"><span>' + t('Title') + '</span><input id="pk-title" value="' + esc(t('Quality Assurance Report') + (s.currentTerm ? ' – ' + s.currentTerm : s.session ? ' – ' + s.session : '')) + '"></label>' +
      rangePicker('pk', rng.from, rng.to) +
      '<fieldset><legend>' + t('Include') + '</legend>' + [['charts', 'Charts'], ['reps', 'Class rep reporting'], ['missed', 'List of missed lectures'], ['ncrs', 'NCR log'], ['makeups', 'Makeup classes']].map(([k, l]) => '<label class="check"><input type="checkbox" data-pk="' + k + '" checked> ' + t(l) + '</label>').join('<br>') + '</fieldset>' +
      '<div class="grid2"><button class="btn" id="pk-dl">' + t('Download PDF') + '</button><button class="btn ghost" id="pk-share">' + t('Share PDF') + '</button></div></div>';
    bindRange('pk', pack);
    const go = async (mode) => {
      if (!gate('The report pack')) return;
      try {
        toast(t('Preparing file…'));
        await ui.need.pdf();
        const inc = {}; $$('[data-pk]').forEach((c) => { inc[c.dataset.pk] = c.checked; });
        const blob = await packPdf(await stats(rng.from, rng.to), $('#pk-title').value.trim(), inc);
        const name = U.cleanText($('#pk-title').value).replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 70) + '.pdf';
        await DB.log('Report pack', name);
        if (mode === 'share') await ui.shareFile(blob, name, name); else ui.download(blob, name);
      } catch (e) { console.error(e); toast(e.message || String(e), 5000); }
    };
    $('#pk-dl').onclick = () => go('dl'); $('#pk-share').onclick = () => go('share');
  }

  async function packPdf(st, title, inc) {
    const s = S(), P = U.pdfSafe;
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    const inst = s.institution;
    // cover
    let y = 40;
    if (inst.logo) { try { doc.addImage(inst.logo, 'PNG', W / 2 - 15, 18, 30, 18); y = 46; } catch (e) { /* ignore */ } }
    doc.setFont('helvetica', 'bold').setFontSize(14);
    [inst.name, inst.college, inst.faculty].filter(Boolean).forEach((x, i) => { doc.setFontSize(i ? 11.5 : 14); doc.text(P(x).toUpperCase(), W / 2, y + i * 6.5, { align: 'center' }); });
    y += 30;
    doc.setFontSize(18).text(doc.splitTextToSize(P(title), W - 40), W / 2, y, { align: 'center' });
    doc.setFont('helvetica', 'normal').setFontSize(12).text(P(U.longDate(st.from) + ' – ' + U.longDate(st.to)), W / 2, y + 14, { align: 'center' });
    doc.setFontSize(10).text(P(t('Prepared by') + ' ' + [(s.officer || {}).name, (s.officer || {}).title].filter(Boolean).join(', ') + ' · ' + U.longDate(U.todayISO())), W / 2, y + 22, { align: 'center' });
    // summary
    doc.addPage();
    const h2 = (txt, yy) => { doc.setFont('helvetica', 'bold').setFontSize(13).text(P(txt), 14, yy); return yy + 4; };
    const avg = st.weeks.length ? Math.round(st.weeks.reduce((a, w) => a + w.pct, 0) / st.weeks.length) : 0;
    doc.autoTable({ startY: h2(t('Summary'), 18), theme: 'grid', styles: { fontSize: 10 }, headStyles: { fillColor: [31, 78, 121] }, head: [[t('Measure'), t('Value')]], body: [
      [t('Weeks covered'), st.weeks.length], [t('Classes (class reps)'), st.repRows.length], [t('Average weekly reporting by class reps'), avg + '%'], [t('Missed lectures reported'), st.lectures.length],
      [t('Makeup classes held'), st.makeup.held + ' / ' + st.makeup.total + (st.makeup.total ? ' (' + Math.round(st.makeup.held / st.makeup.total * 100) + '%)' : '')], [t('Makeup classes scheduled, not yet held'), st.makeup.scheduled], [t('Makeup classes not held'), st.makeup.notheld],
      [t('NCRs raised'), st.ncr.total], [t('NCRs shared with HODs'), st.ncr.shared], [t('NCRs closed'), st.ncr.closed], [t('NCRs escalated'), st.ncr.escalated], [t('NCRs overdue'), st.ncr.overdue]
    ].map((r) => r.map((x) => P(String(x)))) });
    let yy = doc.lastAutoTable.finalY + 10;
    const chart = (titleTxt, rows, pct) => {
      if (!rows.length) return;
      const h = 8 + rows.length * 6.5;
      if (yy + h > H - 20) { doc.addPage(); yy = 18; }
      doc.setFont('helvetica', 'bold').setFontSize(11).text(P(titleTxt), 14, yy); yy += 5;
      const max = Math.max(1, ...rows.map((r) => r[1])), x0 = 62, wMax = W - x0 - 26;
      doc.setFont('helvetica', 'normal').setFontSize(8.5);
      rows.forEach(([k, v]) => {
        doc.text(P(String(k)).slice(0, 34), 14, yy + 3.6);
        const w = (pct ? v / 100 : v / max) * wMax;
        doc.setFillColor(31, 78, 121); doc.rect(x0, yy, Math.max(w, 0.5), 4.5, 'F');
        doc.text(String(v) + (pct ? '%' : ''), x0 + Math.max(w, 0.5) + 2, yy + 3.6);
        yy += 6.5;
      });
      yy += 6;
    };
    if (inc.charts) {
      chart(t('Missed lectures per week'), st.weeks.map((w) => [fmt(w.week), w.missed]));
      chart(t('Class reps reporting each week'), st.weeks.map((w) => [fmt(w.week), w.pct]), true);
      chart(t('Missed lectures by department'), st.byDept.slice(0, 12));
      chart(t('Missed lectures by lecturer'), st.byLecturer.slice(0, 12));
    }
    const table = (titleTxt, head, body) => { doc.addPage(); doc.autoTable({ startY: h2(titleTxt, 18), theme: 'grid', styles: { fontSize: 8.5, cellPadding: 1.6 }, headStyles: { fillColor: [31, 78, 121] }, head: [head.map(P)], body: body.length ? body.map((r) => r.map((x) => P(String(x == null ? '' : x)))) : [[t('None')].concat(Array(head.length - 1).fill(''))] }); };
    if (inc.reps) table(t('Class rep reporting'), [t('Class'), t('Class rep'), t('Weeks reported'), t('On time'), t('Weeks not reported')], st.repRows.map((r) => [[r.rep.level, r.rep.department].filter(Boolean).join(' '), r.rep.name || '', r.reported + '/' + r.weeks + ' (' + r.pct + '%)', r.onTimePct == null ? '-' : r.onTimePct + '%', r.missedWeeks.map(fmt).join(', ')]));
    if (inc.missed) table(t('Missed lectures'), [t('Date'), t('Time'), t('Class'), t('Course'), t('Lecturer'), t('Remarks')], st.lectures.slice().sort((a, b) => a.date.localeCompare(b.date)).map((l) => [fmt(l.date), U.displayRange(l.start, l.end, s.time24), R.classLabel(l), l.course, l.lecturer, l.remarks]));
    if (inc.ncrs) table(t('NCR log'), [t('Ref'), t('Faculty/Department'), t('Responsible'), t('Target'), t('Escalation'), t('Status'), t('Shared')], st.ncrs.map((n) => [n.ref, n.fields.facultyDept, n.fields.responsible, fmt(n.fields.target), (s.escalation[n.fields.escalation] || {}).label, n.status, n.sharedAt ? fmt(n.sharedAt.slice(0, 10)) : t('No')]));
    if (inc.makeups) table(t('Makeup classes'), [t('Missed on'), t('Class'), t('Course'), t('Lecturer'), t('Makeup'), t('Status')], st.lectures.map((l) => [fmt(l.date), R.classLabel(l), l.course, l.lecturer, l.makeupDate ? fmt(l.makeupDate) : '', t({ pending: 'To schedule', scheduled: 'Scheduled', held: 'Held', notheld: 'Not held', waived: 'Waived' }[l.makeupStatus || 'pending'])]));
    // page numbers
    const n = doc.getNumberOfPages();
    for (let i = 2; i <= n; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(120); doc.text(P(title) + ' · ' + i + '/' + n, W / 2, H - 8, { align: 'center' }); doc.setTextColor(0); }
    U.pdfFooter(doc, s);
    return doc.output('blob');
  }

  /* ---------- Module 6: class rep contact tools (optional, off by default) ---------- */
  function contactsOn() { return !!((S().modules || {}).contacts); }

  async function modulesForm(el) {
    const s = S(); s.modules = s.modules || {}; s.contacts = s.contacts || { deadlineDay: 5, remindDay: 5, remindTime: '12:00' };
    const days = U.DAYS.map((d, i) => [i, U.titleCase(d)]);
    const opt = (id, v) => days.map(([i, l]) => '<option value="' + i + '"' + (i === v ? ' selected' : '') + '>' + l + '</option>').join('');
    el.innerHTML = '<div class="list">' + ui.styleRadios('md-style') + '</div><p class="small muted">' + t('Changing this only shows or hides screens. Nothing is deleted.') + '</p>' +
      '<div class="card"><label class="check"><input type="checkbox" id="md-edu"' + (s.modules.education !== false ? ' checked' : '') + '> <strong>' + t('Teaching tools') + '</strong></label>' +
      '<p class="small muted">' + t('Lecture timetables, exams and seating, missed-lecture reports and makeup classes. Switch off for a factory, hospital or any organisation that does not teach. Switching it off keeps their information.') + '</p></div>' +
      '<div class="card"><label class="check"><input type="checkbox" id="md-c"' + (s.modules.contacts ? ' checked' : '') + '> <strong>' + t('Class rep contact tools') + '</strong></label>' +
      '<p class="small muted">' + t('Reporting history and on-time rate for each class rep, a list of reps who have not reported by a set time each week with one-tap WhatsApp reminders, broadcast messages to all or some reps, and a handover pack for new reps. Off by default. Switching it off later keeps its information.') + '</p>' +
      (s.modules.contacts ? '<div class="grid2"><label class="fld"><span>' + t('Class reps should report by') + '</span><select id="md-dl">' + opt('dl', s.contacts.deadlineDay) + '</select></label>' +
        '<label class="fld"><span>' + t('Show who has not reported from') + '</span><select id="md-rd">' + opt('rd', s.contacts.remindDay) + '</select></label>' +
        '<label class="fld"><span>' + t('at') + '</span><input type="time" id="md-rt" value="' + esc(s.contacts.remindTime || '12:00') + '"></label></div>' +
        '<a class="btn block" href="#/contacts">' + t('Open class rep contact tools') + '</a>' : '') + '</div>';
    $$('input[name=md-style]').forEach((r) => r.onchange = async () => { s.workStyle = r.value; await ui.saveSettings(); await DB.log('How you work', r.value); A.ui.route(); toast(t('Saved')); });
    $('#md-edu').onchange = async (e) => { s.modules.education = e.target.checked; await ui.saveSettings(); await DB.log('Optional module', 'teaching tools ' + (e.target.checked ? 'on' : 'off')); location.reload(); };
    $('#md-c').onchange = async (e) => {
      if (e.target.checked && !gate('Class rep contact tools')) { e.target.checked = false; return; }
      s.modules.contacts = e.target.checked; await ui.saveSettings(); await DB.log('Optional module', 'class rep contact tools ' + (e.target.checked ? 'on' : 'off')); modulesForm(el);
    };
    ['#md-dl', '#md-rd', '#md-rt'].forEach((id) => { const x = $(id); if (x) x.onchange = async () => { s.contacts = { deadlineDay: +$('#md-dl').value, remindDay: +$('#md-rd').value, remindTime: $('#md-rt').value || '12:00' }; await ui.saveSettings(); toast(t('Saved')); }; });
  }

  function remindDue() {
    const s = S(), c = s.contacts || {};
    const now = new Date(), wk = U.weekStartOf(U.todayISO(), s.weekStart);
    const at = U.addDays(wk, ((c.remindDay == null ? 5 : c.remindDay) - s.weekStart + 7) % 7);
    return U.todayISO() > at || (U.todayISO() === at && U.pad(now.getHours()) + ':' + U.pad(now.getMinutes()) >= (c.remindTime || '12:00'));
  }

  function templateMsg() { return S().template.fields.map((f, i) => (i + 1) + '. ' + f.label + ':').join('\n'); }
  function handoverText(r) {
    const s = S();
    return t('Welcome') + (r && r.name ? ' ' + r.name : '') + '. ' + t('As') + ' ' + R.typeOf(r, s).toLowerCase() + ' ' + t('for') + ' ' + [r && r.level, r && r.department].filter(Boolean).join(' ') + ', ' +
      t('please send me a report every week by') + ' ' + U.titleCase(U.DAYS[(s.contacts || {}).deadlineDay == null ? 5 : s.contacts.deadlineDay]) + '. ' +
      t('If all lectures held, reply "No missed lecture". For each missed lecture, copy and fill this format:') + '\n\n' + templateMsg() + '\n\n' + t('Thank you.') + ((s.officer || {}).name ? '\n' + s.officer.name : '');
  }

  async function contacts() {
    const s = S();
    if (!contactsOn()) { main().innerHTML = '<div class="card"><p>' + t('Class rep contact tools are switched off.') + '</p><a class="btn" href="#/settings/modules">' + t('Optional modules') + '</a></div>'; return; }
    const wk = U.weekStartOf(U.todayISO(), s.weekStart);
    const week = (await DB.get('weeks', wk)) || { statuses: {} };
    const reps = (await DB.all('reps')).filter((r) => !r.archived).sort((a, b) => U.levelSortKey(a.level) - U.levelSortKey(b.level));
    const [from, to] = await defaultRange('term');
    const st = await stats(from, to);
    const pending = reps.filter((r) => !week.statuses[r.id] || week.statuses[r.id] === 'pending');
    const levels = Array.from(new Set(reps.map((r) => r.level).filter(Boolean)));
    const reminder = s.reminderMessage + '\n\n' + templateMsg();
    main().innerHTML = '<a class="back" href="#/settings">‹ ' + t('More') + '</a><h1>' + t('Class rep contact tools') + '</h1>' +
      '<div class="card"><h2>' + t('Not reported this week') + ' (' + pending.length + ')</h2>' +
      (!remindDue() ? '<p class="small muted">' + t('This list is ready from') + ' ' + U.titleCase(U.DAYS[(s.contacts || {}).remindDay == null ? 5 : s.contacts.remindDay]) + ' ' + esc((s.contacts || {}).remindTime || '12:00') + '. ' + t('Showing it now anyway.') + '</p>' : '') +
      (pending.length ? '<ul class="list">' + pending.map((r) => '<li class="lecrow"><div class="grow"><div class="strong">' + esc([r.level, r.department].filter(Boolean).join(' ')) + '</div><div class="small muted">' + esc(r.name || '') + '</div></div>' +
        (r.phone ? '<a class="btn small" target="_blank" rel="noopener" href="' + esc(ui.waLink(r.phone, reminder)) + '">' + t('Remind') + '</a>' : '<span class="small muted">' + t('no phone') + '</span>') + '</li>').join('') + '</ul>' : '<p class="muted">' + t('Everyone has reported.') + '</p>') + '</div>' +
      '<div class="card"><h2>' + t('Broadcast a message') + '</h2><label class="fld"><span>' + t('Message') + '</span><textarea id="bc-msg" rows="5">' + esc(reminder) + '</textarea></label>' +
      '<fieldset><legend>' + t('Send to') + '</legend><label class="check"><input type="checkbox" id="bc-all" checked> ' + t('All class reps') + '</label>' + levels.map((l) => '<label class="check"><input type="checkbox" data-bcl="' + esc(l) + '"> ' + esc(l) + '</label>').join('') + '</fieldset>' +
      '<div class="grid2"><button class="btn ghost" id="bc-copy">' + t('Copy (for a WhatsApp group)') + '</button><button class="btn ghost" id="bc-list">' + t('Send one by one') + '</button></div><button class="btn small ghost block" id="bc-mail">' + t('Email (BCC) reps with an email address') + '</button><div id="bc-out"></div></div>' +
      '<div class="card"><h2>' + t('Reporting history this term') + '</h2><table class="tbl small"><thead><tr><th>' + t('Class / rep') + '</th><th>' + t('Reported') + '</th><th>' + t('On time') + '</th><th></th></tr></thead><tbody>' +
      st.repRows.filter((x) => !x.rep.archived).map((x) => '<tr><td>' + esc([x.rep.level, x.rep.department].filter(Boolean).join(' ')) + '<div class="muted">' + esc(x.rep.name || '') + '</div>' + (x.missedWeeks.length ? '<details><summary class="small">' + x.missedWeeks.length + ' ' + t('weeks not reported') + '</summary>' + esc(x.missedWeeks.map(fmt).join(', ')) + '</details>' : '') + '</td><td>' + x.reported + '/' + x.weeks + '</td><td>' + (x.onTimePct == null ? '–' : x.onTimePct + '%') + '</td>' +
        '<td>' + (x.rep.phone ? '<a class="btn small ghost" target="_blank" rel="noopener" href="' + esc(ui.waLink(x.rep.phone, handoverText(x.rep))) + '">' + t('Handover pack') + '</a>' : '') + '</td></tr>').join('') + '</tbody></table>' +
      '<p class="small muted">' + t('On time means reported by') + ' ' + U.titleCase(U.DAYS[(s.contacts || {}).deadlineDay == null ? 5 : s.contacts.deadlineDay]) + ' ' + t('of the same week (counted from when you recorded the report in QualiDesk).') + '</p></div>';
    const recipients = () => {
      if ($('#bc-all').checked) return reps;
      const ls = $$('[data-bcl]').filter((c) => c.checked).map((c) => c.dataset.bcl);
      return reps.filter((r) => ls.includes(r.level));
    };
    $$('[data-bcl]').forEach((c) => c.onchange = () => { if (c.checked) $('#bc-all').checked = false; });
    $('#bc-copy').onclick = async () => { try { await navigator.clipboard.writeText($('#bc-msg').value); toast(t('Copied. Paste it in the class reps\' WhatsApp group.')); } catch (e) { toast(t('Copy not available on this device')); } };
    $('#bc-list').onclick = () => {
      const list = recipients().filter((r) => r.phone);
      $('#bc-out').innerHTML = list.length ? '<p class="small muted">' + t('Tap each name in turn; WhatsApp opens with the message ready to send.') + '</p><ul class="list">' + list.map((r) => '<li><a target="_blank" rel="noopener" class="bcl" href="' + esc(ui.waLink(r.phone, $('#bc-msg').value)) + '">' + esc([r.level, r.department].filter(Boolean).join(' ') + ' – ' + (r.name || r.phone)) + '</a></li>').join('') + '</ul>' : '<p class="muted">' + t('No phone numbers for these reps.') + '</p>';
      $$('.bcl').forEach((a) => a.addEventListener('click', () => { a.classList.add('done'); a.textContent = '✓ ' + a.textContent.replace(/^✓ /, ''); }));
    };
    $('#bc-mail').onclick = () => {
      const em = recipients().map((r) => r.email).filter(Boolean);
      if (!em.length) { toast(t('No email addresses in the register. Add them under Class rep register.'), 4000); return; }
      location.href = 'mailto:?bcc=' + encodeURIComponent(em.join(',')) + '&subject=' + encodeURIComponent(t('Weekly missed-lecture report')) + '&body=' + encodeURIComponent($('#bc-msg').value);
    };
  }

  async function contactReminders() {
    if (!contactsOn() || !remindDue()) return [];
    const s = S(), wk = U.weekStartOf(U.todayISO(), s.weekStart);
    const week = (await DB.get('weeks', wk)) || { statuses: {} };
    const n = (await DB.all('reps')).filter((r) => !r.archived && (!week.statuses[r.id] || week.statuses[r.id] === 'pending')).length;
    return n ? ['<a href="#/contacts">' + n + ' ' + t('class reps have not reported yet – send reminders') + '</a>'] : [];
  }

  async function analyticsForm(el) {
    el.innerHTML = '<div class="card"><a class="btn block" href="#/trends">' + t('Trends and analytics') + '</a><a class="btn ghost block" href="#/pack">' + t('End-of-term report pack (PDF)') + '</a></div>';
  }

  /* ---------- premium status (shown in the Play Store build) ---------- */
  async function planForm(el) {
    el.innerHTML = '<div class="card">' + (CFG.PREMIUM_ENFORCED
      ? (S().premium ? '<p class="chip chip-green">' + t('Premium active') + '</p>' : '<p>' + t('You are using the free plan. Premium unlocks unlimited class reps, departments, papers and halls, unlimited voice commands, your own templates, no footer on exports, more than one workspace, trends, the end-of-term report pack, calendar export and the class rep contact tools.') + '</p><p class="small muted">' + t('Subscriptions are available in the Play Store version of QualiDesk.') + '</p>')
      : '<p class="chip chip-green">' + t('All features unlocked (web app)') + '</p><p class="small muted">' + t('Free-plan limits apply only in the Play Store version.') + '</p>') + '</div>';
  }

  /* ---------- wiring ---------- */
  const prevRem = A.hooks.reminders;
  A.hooks.reminders = async () => (prevRem ? await prevRem() : []).concat(await contactReminders());
  A.hooks.brand = (s) => { const l = wsList(); const base = s.institution.name ? 'QualiDesk · ' + s.institution.name : 'QualiDesk'; return l.length > 1 ? 'QualiDesk · ' + (wsCurrent() || {}).name + ' ▾' : base; };
  A.hooks.ncrDocx = (ncrs, s) => (s.templates && s.templates.ncr && premium() ? ncrTemplateBlob(ncrs, s) : null);
  A.hooks.reportBlob = (rows, ctx) => (ctx.lectureMode !== false && ctx.settings.templates && ctx.settings.templates.report && premium() ? reportTemplateBlob(rows, ctx) : null);
  A.hooks.seed = () => { try { const k = 'acaddesk.seed.' + DB.WORKSPACE; const v = localStorage.getItem(k); if (v) { localStorage.removeItem(k); return JSON.parse(v); } } catch (e) { /* ignore */ } return null; };
  A.hooks.premium = premium;
  A.addRoute('trends', trends, 'report');
  A.addRoute('pack', pack, 'report');
  A.addRoute('contacts', contacts, 'settings');
  A.addSettings('workspaces', 'Workspaces (faculties)', workspacesForm, 'institution');
  A.addSettings('templates2', 'Your own Word and Excel templates', templatesForm, 'schedule');
  A.addSettings('analytics', 'Trends and end-of-term report pack', analyticsForm, 'schedule');
  A.addSettings('modules', 'How you work', modulesForm, 'backup');
  A.addSettings('plan', 'Plan', planForm, 'about');
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#brand') && wsList().length > 1) location.hash = '#/settings/workspaces'; });
  window.AcadPhase5 = { premium, gate, fillXml, ncrValues, readReportTemplate, stats, wsList };
})();
