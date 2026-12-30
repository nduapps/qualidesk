/* QualiDesk – Non-Conformance Reports (NCR): field building, PDF (jsPDF + AutoTable) and Word (docx). */
(function (root) {
  'use strict';
  const U = root.AcadUtil;
  const FIELD_KEYS = ['facultyDept', 'dateIdentified', 'nonConformance', 'evidence', 'responsible', 'corrective', 'target', 'escalation', 'status', 'verification'];

  function nextRef(settings, iso) {
    const n = settings.ncr;
    n.seq = (n.seq || 0) + 1;
    const d = U.fromISO(iso || U.todayISO());
    return (n.refFormat || 'QA/NCR/{YYYY}/{SEQ}')
      .replace('{YYYY}', d.getFullYear())
      .replace('{YY}', String(d.getFullYear()).slice(2))
      .replace('{MM}', U.pad(d.getMonth() + 1))
      .replace('{SEQ}', String(n.seq).padStart(3, '0'));
  }

  function targetFor(dateIso, settings) {
    const n = settings.ncr;
    if (n.targetMode === 'postingEnd' && settings.postingEnd && settings.postingEnd >= (dateIso || U.todayISO())) return settings.postingEnd;
    return U.addDays(dateIso || U.todayISO(), n.fallbackDays || 14);
  }

  function lectureLine(l, use24) {
    const t = U.displayRange(l.start, l.end, use24);
    return (l.course || 'Lecture') + ' – ' + root.AcadReports.classLabel(l) + ' class, ' + U.formatDate(l.date, 'DD/MM/YYYY') + (t ? ' (' + t + ')' : '') + (l.lecturer ? ', ' + l.lecturer : '');
  }

  /* Create an NCR record for one missed lecture, or one per department per week (lectures = list). */
  function create(lectures, reps, settings) {
    const use24 = !!settings.time24;
    const first = lectures[0];
    const rep = reps.find((r) => r.id === first.repId) || {};
    const fac = first.faculty || rep.faculty || settings.institution.college || settings.institution.faculty || '';
    const fmt = settings.dateFormat;
    const fields = {};
    fields.facultyDept = [fac, first.department].filter(Boolean).join(' / ');
    if (lectures.length === 1) {
      const t = U.displayRange(first.start, first.end, use24) || first.timeText || '';
      fields.dateIdentified = U.formatDate(first.date, fmt) + (t ? ' (' + t + ')' : '');
      fields.nonConformance = 'Missed lecture for ' + root.AcadReports.classLabel(first) + ' class' + (first.course ? ' – ' + first.course : '') + (first.venue ? ' (' + first.venue + ')' : '') + (first.remarks ? '. Reason given: ' + first.remarks : '');
      fields.responsible = first.lecturer || '';
    } else {
      const dates = lectures.map((l) => l.date).sort();
      fields.dateIdentified = U.formatDate(dates[0], fmt) + (dates[0] !== dates[dates.length - 1] ? ' – ' + U.formatDate(dates[dates.length - 1], fmt) : '');
      fields.nonConformance = lectures.length + ' missed lectures:\n' + lectures.map((l, i) => (i + 1) + '. ' + lectureLine(l, use24)).join('\n');
      fields.responsible = Array.from(new Set(lectures.map((l) => l.lecturer).filter(Boolean))).join(', ');
    }
    const repNames = Array.from(new Set(lectures.map((l) => (reps.find((r) => r.id === l.repId) || {}).name).filter(Boolean)));
    const repKinds = Array.from(new Set(lectures.map((l) => reps.find((r) => r.id === l.repId)).filter(Boolean).map((r) => root.AcadReports.typeOf(r, settings))));
    const received = lectures.map((l) => l.receivedAt).filter(Boolean).sort()[0] || U.todayISO();
    fields.evidence = (repKinds.length === 1 ? repKinds[0] : root.AcadReports.reporterWord(settings)) + ' WhatsApp report' + (repNames.length ? ' – ' + repNames.join(', ') : '') + ', received ' + U.formatDate(received.slice(0, 10), fmt);
    fields.corrective = (settings.ncr.correctiveActions || [])[0] || 'Missed lecture to be rescheduled';
    fields.target = targetFor(lectures.map((l) => l.date).sort()[0], settings);
    fields.escalation = 0;
    fields.status = 'Open';
    fields.verification = { heldOn: '', verifiedBy: '', date: '', notes: '' };
    const extra = {};
    (settings.ncr.extra || []).forEach((label) => { extra[label] = ''; });
    return {
      id: U.uid(),
      ref: nextRef(settings, first.date),
      lectureIds: lectures.map((l) => l.id),
      weekStart: first.weekStart,
      department: first.department || '',
      fields, extra,
      status: 'Open',
      history: [{ ts: new Date().toISOString(), action: 'Created', detail: 'Status Open, escalation ' + (settings.escalation[0] || {}).label }],
      sharedAt: null,
      shares: [],
      createdAt: new Date().toISOString()
    };
  }

  function isOverdue(ncr) {
    return ncr.status !== 'Closed' && ncr.fields.target && ncr.fields.target < U.todayISO();
  }

  // Who should receive the NCR at its current escalation level.
  function contactFor(ncr, settings) {
    const lvl = settings.escalation[ncr.fields.escalation] || {};
    if (lvl.useHodDirectory || ncr.fields.escalation === 0) {
      const h = (settings.hods || []).find((x) => U.norm(x.department) === U.norm(ncr.department));
      if (h) {
        const acting = h.actingName && h.actingFrom && h.actingTo && U.todayISO() >= h.actingFrom && U.todayISO() <= h.actingTo;
        return acting
          ? { name: h.actingName, title: 'Acting ' + (settings.terms.hod || 'HOD'), email: h.actingEmail || h.email, phone: h.actingPhone || h.phone, level: lvl.label }
          : { name: h.name, title: h.title || settings.terms.hod, email: h.email, phone: h.phone, level: lvl.label };
      }
    }
    return { name: lvl.name || '', title: lvl.title || lvl.label || '', email: lvl.email || '', phone: lvl.phone || '', level: lvl.label };
  }

  function summaryText(ncr, settings) {
    const c = contactFor(ncr, settings);
    const f = ncr.fields;
    const lines = [
      'Dear ' + ([c.title, c.name].filter(Boolean).join(' ') || 'Sir/Madam') + ',',
      '',
      'Non-conformance ' + ncr.ref + ' (' + f.facultyDept + ')',
      'Date identified: ' + f.dateIdentified,
      'Non-conformance: ' + f.nonConformance,
      'Responsible: ' + (f.responsible || '-'),
      'Corrective action required: ' + f.corrective,
      'Target completion date: ' + U.formatDate(f.target, settings.dateFormat),
      'Escalation level: ' + ((settings.escalation[f.escalation] || {}).label || ''),
      'Status: ' + f.status,
      '',
      (ncr.kind === 'finding' ? 'The form is attached. Kindly confirm the corrective action and the date it will be completed.' : 'The form is attached. Kindly confirm the makeup date.'),
      '',
      [settings.officer && settings.officer.name, settings.officer && settings.officer.title].filter(Boolean).join(', ')
    ];
    return lines.join('\n').trim();
  }

  function verificationText(v, settings, ncr) {
    v = v || {};
    return [
      (ncr && ncr.kind === 'finding' ? 'Corrective action completed on: ' : 'Makeup class held on: ') + (v.heldOn ? U.formatDate(v.heldOn, settings.dateFormat) : '____________________'),
      'Verified by: ' + (v.verifiedBy || '____________________'),
      'Date: ' + (v.date ? U.formatDate(v.date, settings.dateFormat) : '____________________'),
      (v.notes ? 'Notes: ' + v.notes + '\n' : '') + 'Signature: ____________________'
    ].join('\n');
  }

  function rowsFor(ncr, settings) {
    const L = settings.ncr.labels, f = ncr.fields, hidden = settings.ncr.hidden || [];
    const rows = [];
    const add = (key, label, value, kind) => { if (!hidden.includes(key)) rows.push({ key, label, value, kind }); };
    add('facultyDept', L.facultyDept, f.facultyDept);
    add('dateIdentified', L.dateIdentified, f.dateIdentified);
    add('nonConformance', L.nonConformance, f.nonConformance);
    add('evidence', L.evidence, f.evidence);
    add('responsible', L.responsible, f.responsible);
    add('corrective', L.corrective, f.corrective);
    add('target', L.target, f.target ? U.formatDate(f.target, settings.dateFormat) : '');
    add('escalation', L.escalation, { options: settings.escalation.map((e) => e.label), selected: f.escalation }, 'check');
    add('status', L.status, { options: settings.ncr.statuses, selected: settings.ncr.statuses.indexOf(f.status) }, 'check');
    Object.keys(ncr.extra || {}).forEach((k) => rows.push({ key: 'extra', label: k, value: ncr.extra[k] }));
    add('verification', L.verification, verificationText(f.verification, settings, ncr));
    return rows;
  }

  /* ---------- PDF ---------- */

  function imageType(dataUrl) { return /^data:image\/jpe?g/i.test(dataUrl) ? 'JPEG' : 'PNG'; }

  function imageSize(dataUrl) {
    return new Promise((resolve) => {
      if (!dataUrl || typeof Image === 'undefined') return resolve(null);
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  async function drawHeader(doc, settings, title, ref) {
    const inst = settings.institution;
    const pageW = doc.internal.pageSize.getWidth();
    let y = 16;
    const size = await imageSize(inst.logo);
    const nameLines = [inst.name, inst.college, inst.faculty].filter(Boolean).map(U.pdfSafe);
    title = U.pdfSafe(title); if (ref) ref = U.pdfSafe(ref);
    if (inst.logo && size) {
      const h = 18, w = Math.min(40, h * size.w / size.h);
      const textW = nameLines.length ? Math.max(...nameLines.map((t, i) => doc.setFont('helvetica', i ? 'normal' : 'bold').setFontSize(i ? 10 : 13).getTextWidth(t))) : 0;
      const total = w + (textW ? 4 + textW : 0);
      const x = (pageW - total) / 2;
      doc.addImage(inst.logo, imageType(inst.logo), x, y - 4, w, h);
      nameLines.forEach((t, i) => { doc.setFont('helvetica', i ? 'normal' : 'bold').setFontSize(i ? 10 : 13); doc.text(t, x + w + 4, y + 2 + i * 5); });
      y += Math.max(h, nameLines.length * 5) + 4;
    } else if (nameLines.length) {
      nameLines.forEach((t, i) => { doc.setFont('helvetica', i ? 'normal' : 'bold').setFontSize(i ? 10 : 13); doc.text(t, pageW / 2, y + i * 5, { align: 'center' }); });
      y += nameLines.length * 5 + 3;
    }
    doc.setDrawColor(150).line(18, y, pageW - 18, y);
    y += 8;
    doc.setFont('helvetica', 'bold').setFontSize(12.5);
    const tl = doc.splitTextToSize(title, pageW - 36);
    doc.text(tl, pageW / 2, y, { align: 'center' });
    y += tl.length * 6;
    if (ref) { doc.setFont('helvetica', 'normal').setFontSize(10); doc.text('Ref: ' + ref, pageW - 18, y, { align: 'right' }); y += 4; }
    return y + 3;
  }

  function drawChecks(doc, cell, opts) {
    const pad = 3, box = 3.6;
    let x = cell.x + pad, y = cell.y + pad + 1;
    doc.setFont('helvetica', 'normal').setFontSize(10.5).setDrawColor(0).setLineWidth(0.3);
    opts.options.forEach((label, i) => {
      const w = box + 2 + doc.getTextWidth(label) + 6;
      if (x + w > cell.x + cell.width - pad) { x = cell.x + pad; y += 7; }
      doc.rect(x, y, box, box);
      if (i === opts.selected) { doc.setLineWidth(0.5); doc.line(x + 0.6, y + 0.6, x + box - 0.6, y + box - 0.6); doc.line(x + box - 0.6, y + 0.6, x + 0.6, y + box - 0.6); doc.setLineWidth(0.3); }
      doc.text(U.pdfSafe(label), x + box + 2, y + box - 0.4);
      x += w;
    });
  }

  async function addNcrPage(doc, ncr, settings, first) {
    if (!first) doc.addPage();
    const y = await drawHeader(doc, settings, settings.ncr.title, ncr.ref);
    const rows = rowsFor(ncr, settings);
    doc.autoTable({
      startY: y,
      margin: { left: 18, right: 18 },
      theme: 'grid',
      head: [['Field', 'Details']],
      body: rows.map((r) => [U.pdfSafe(r.label), r.kind === 'check' ? '' : U.pdfSafe(r.value || '')]),
      styles: { font: 'helvetica', fontSize: 10.5, cellPadding: 3, valign: 'middle', lineColor: [120, 120, 120], lineWidth: 0.2, textColor: 20 },
      headStyles: { fillColor: [235, 235, 235], textColor: 20, fontStyle: 'bold' },
      columnStyles: { 0: { cellWidth: 58, fontStyle: 'bold' }, 1: { cellWidth: 'auto' } },
      didParseCell: (d) => { if (d.section === 'body' && rows[d.row.index].kind === 'check' && d.column.index === 1) d.cell.styles.minCellHeight = 12; if (d.section === 'body' && rows[d.row.index].key === 'verification' && d.column.index === 1) d.cell.styles.minCellHeight = 30; },
      didDrawCell: (d) => { if (d.section === 'body' && d.column.index === 1 && rows[d.row.index].kind === 'check') drawChecks(doc, d.cell, rows[d.row.index].value); }
    });
    const pageH = doc.internal.pageSize.getHeight();
    doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(110);
    const prep = 'Prepared ' + U.formatDate(U.todayISO(), settings.dateFormat) + (settings.officer && settings.officer.name ? ' by ' + settings.officer.name + (settings.officer.title ? ', ' + settings.officer.title : '') : '');
    doc.text(U.pdfSafe(prep), 18, pageH - 12);
    if (root.ACAD_CONFIG && root.ACAD_CONFIG.PREMIUM_ENFORCED && !settings.premium) doc.text(root.ACAD_CONFIG.FOOTER_TEXT, doc.internal.pageSize.getWidth() - 18, pageH - 12, { align: 'right' });
    doc.setTextColor(0);
  }

  async function pdfBlob(ncrs, settings) {
    const { jsPDF } = root.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    for (let i = 0; i < ncrs.length; i++) await addNcrPage(doc, ncrs[i], settings, i === 0);
    return doc.output('blob');
  }

  /* ---------- Word ---------- */

  function dataUrlBytes(dataUrl) {
    const b64 = dataUrl.split(',')[1] || '';
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function docxBlob(ncrs, settings) {
    const D = root.docx;
    const inst = settings.institution;
    const size = await imageSize(inst.logo);
    const border = { style: D.BorderStyle.SINGLE, size: 4, color: '777777' };
    const borders = { top: border, bottom: border, left: border, right: border };
    const sections = [];
    for (const ncr of ncrs) {
      const children = [];
      const headRuns = [];
      if (inst.logo && size) {
        const h = 60, w = Math.round(Math.min(140, h * size.w / size.h));
        headRuns.push(new D.ImageRun({ type: imageType(inst.logo) === 'JPEG' ? 'jpg' : 'png', data: dataUrlBytes(inst.logo), transformation: { width: w, height: h } }));
        headRuns.push(new D.TextRun({ text: '   ' }));
      }
      if (inst.name) headRuns.push(new D.TextRun({ text: inst.name, bold: true, size: 30 }));
      if (headRuns.length) children.push(new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: headRuns }));
      [inst.college, inst.faculty].filter(Boolean).forEach((t) => children.push(new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [new D.TextRun({ text: t, size: 22 })] })));
      children.push(new D.Paragraph({ alignment: D.AlignmentType.CENTER, spacing: { before: 240, after: 120 }, children: [new D.TextRun({ text: settings.ncr.title, bold: true, size: 26 })] }));
      children.push(new D.Paragraph({ alignment: D.AlignmentType.RIGHT, spacing: { after: 160 }, children: [new D.TextRun({ text: 'Ref: ' + ncr.ref, size: 20 })] }));
      const rows = rowsFor(ncr, settings);
      const tRows = [new D.TableRow({ tableHeader: true, children: ['Field', 'Details'].map((t) => new D.TableCell({ borders, shading: { fill: 'EBEBEB', type: D.ShadingType.CLEAR, color: 'auto' }, margins: { top: 80, bottom: 80, left: 100, right: 100 }, children: [new D.Paragraph({ children: [new D.TextRun({ text: t, bold: true })] })] })) })];
      rows.forEach((r) => {
        let detail;
        if (r.kind === 'check') {
          detail = [new D.Paragraph({ children: r.value.options.map((o, i) => new D.TextRun({ text: (i === r.value.selected ? '☒ ' : '☐ ') + o + '     ', font: 'Segoe UI Symbol' })) })];
        } else {
          detail = String(r.value || '').split('\n').map((ln) => new D.Paragraph({ spacing: { after: 40 }, children: [new D.TextRun({ text: ln })] }));
        }
        tRows.push(new D.TableRow({
          children: [
            new D.TableCell({ borders, width: { size: 32, type: D.WidthType.PERCENTAGE }, margins: { top: 100, bottom: 100, left: 100, right: 100 }, children: [new D.Paragraph({ children: [new D.TextRun({ text: r.label, bold: true })] })] }),
            new D.TableCell({ borders, width: { size: 68, type: D.WidthType.PERCENTAGE }, margins: { top: 100, bottom: 100, left: 100, right: 100 }, children: detail })
          ]
        }));
      });
      children.push(new D.Table({ width: { size: 100, type: D.WidthType.PERCENTAGE }, rows: tRows }));
      children.push(new D.Paragraph({ spacing: { before: 240 }, children: [new D.TextRun({ text: 'Prepared ' + U.formatDate(U.todayISO(), settings.dateFormat) + (settings.officer && settings.officer.name ? ' by ' + settings.officer.name + (settings.officer.title ? ', ' + settings.officer.title : '') : ''), size: 18, color: '666666' })] }));
      sections.push({ properties: { page: { margin: { top: 900, bottom: 900, left: 1000, right: 1000 } } }, footers: U.docxFooters(D, settings), children });
    }
    const doc = new D.Document({ creator: 'QualiDesk', title: settings.ncr.title, styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } }, sections });
    return D.Packer.toBlob(doc);
  }

  function fileBase(ncrs) {
    return ncrs.length === 1 ? 'NCR ' + ncrs[0].ref.replace(/[\/\\:*?"<>|]+/g, '-') : 'NCR forms ' + ncrs.length;
  }

  root.AcadNCR = { drawHeader, create, nextRef, targetFor, isOverdue, contactFor, summaryText, rowsFor, pdfBlob, docxBlob, fileBase, FIELD_KEYS };
})(typeof window !== 'undefined' ? window : globalThis);
