/* QualiDesk – report formats for every kind of reporter.
 * The built-in "missed lecture" format (settings.template) is handled by parser.js and reports.js.
 * Every other format (lecturer reports, invigilation incidents, facility faults, factory inspections…) is a list of
 * numbered fields; each report in it becomes a "finding". A format decides whether a finding raises an NCR or is only logged. */
(function (root) {
  'use strict';
  const U = root.AcadUtil;

  // What a field holds, so findings can fill the NCR and the Excel sheet sensibly.
  const ROLES = [
    ['', 'Other detail'], ['date', 'Date'], ['location', 'Location or venue'], ['department', 'Department or unit'],
    ['description', 'What happened (the finding)'], ['responsible', 'Person or unit responsible'], ['severity', 'Severity'], ['action', 'Action taken or proposed']
  ];
  const NOTHING = ['Nothing to report', 'Nil', 'None', 'No issues', 'No issue', 'No incident', 'All in order', 'Nothing to declare'];

  function f(label, role) { return { label, role: role || '' }; }

  function universityFormats() {
    return [
      {
        id: 'lecturer', name: 'Lecturer report', types: ['Lecturer'], action: 'log', nothing: NOTHING.slice(),
        corrective: 'Makeup class to be arranged',
        message: 'Good day. Please send this week\'s report on any lecture you could not hold or had to reschedule, using the format below, or reply "Nothing to report".',
        fields: [f('DATE', 'date'), f('COURSE CODE AND TITLE'), f('CLASS / LEVEL'), f('DEPARTMENT', 'department'), f('WHAT HAPPENED (not held, rescheduled, cut short)', 'description'), f('REASON'), f('MAKEUP DATE PROPOSED', 'action'), f('REMARKS')]
      },
      {
        id: 'invigilation', name: 'Invigilation incident report', types: ['Chief invigilator', 'Invigilator'], action: 'ncr', nothing: NOTHING.slice(),
        corrective: 'Incident to be investigated and reported to the examinations committee',
        message: 'Good day. Please report any examination incident using the format below, or reply "Nothing to report".',
        fields: [f('DATE', 'date'), f('EXAMINATION / PAPER'), f('VENUE', 'location'), f('INCIDENT (malpractice, late start, shortage of scripts…)', 'description'), f('STUDENTS OR STAFF INVOLVED'), f('ACTION TAKEN', 'action'), f('REMARKS')]
      },
      {
        id: 'facility', name: 'Facility or venue fault report', types: ['Facility officer', 'Faculty officer', 'Lab scientist'], action: 'ncr', nothing: NOTHING.slice(),
        corrective: 'Fault to be repaired',
        message: 'Good day. Please report any fault in lecture halls, labs or other facilities using the format below, or reply "Nothing to report".',
        fields: [f('DATE', 'date'), f('VENUE / FACILITY', 'location'), f('DEPARTMENT', 'department'), f('FAULT (power, projector, seats, water…)', 'description'), f('EFFECT ON TEACHING OR EXAMS'), f('UNIT RESPONSIBLE FOR REPAIR', 'responsible'), f('REMARKS')]
      },
      {
        id: 'coverage', name: 'Course coverage report', types: ['Course coordinator', 'HOD'], action: 'log', nothing: NOTHING.slice(),
        corrective: 'Coverage gap to be closed',
        message: 'Good day. Please send this week\'s course coverage report using the format below.',
        fields: [f('WEEK / DATE', 'date'), f('COURSE CODE AND TITLE'), f('DEPARTMENT', 'department'), f('TOPICS PLANNED'), f('TOPICS COVERED'), f('CONTINUOUS ASSESSMENT DONE'), f('GAPS OR PROBLEMS', 'description'), f('REMARKS')]
      }
    ];
  }

  function generalFormat() {
    return {
      id: 'general', name: 'Quality report', types: [], action: 'ncr', nothing: NOTHING.slice(),
      corrective: 'Cause to be investigated and corrected',
      message: 'Good day. Please send this week\'s quality report using the format below, or reply "Nothing to report".',
      fields: [f('DATE', 'date'), f('LOCATION / AREA', 'location'), f('DEPARTMENT / UNIT', 'department'), f('ISSUE OBSERVED', 'description'), f('PERSON OR UNIT RESPONSIBLE', 'responsible'), f('SEVERITY (low, medium, high)', 'severity'), f('ACTION TAKEN', 'action'), f('REMARKS')]
    };
  }

  function startFormats(sector) {
    if (sector === 'university') return universityFormats();
    if (sector === 'school') return [];
    return [generalFormat()];
  }

  function education(S) { return !S.modules || S.modules.education !== false; }

  function lectureFormat(S) {
    return {
      id: 'lecture', kind: 'lecture', name: 'Missed lecture report', action: 'ncr', builtIn: true,
      fields: (S.template.fields || []).map((x) => ({ label: x.label, role: x.key === 'date' ? 'date' : '' })),
      nothing: S.template.noMissed || [], message: S.reminderMessage
    };
  }

  function formats(S) { return (education(S) ? [lectureFormat(S)] : []).concat(S.formats || []); }
  function getFormat(id, S) { return formats(S).find((x) => x.id === id) || null; }

  function typeList(S) {
    const list = (S.reporterTypes || []).map((x) => String(x).trim()).filter(Boolean);
    return list.length ? list : [(S.terms && S.terms.rep) || 'Class rep'];
  }

  // Which format a reporter type uses.
  function formatOfType(type, S) {
    const all = formats(S);
    const chosen = (S.typeFormat || {})[type];
    if (chosen && all.some((x) => x.id === chosen)) return chosen;
    const n = U.norm(type);
    const named = (S.formats || []).find((x) => (x.types || []).some((t) => U.norm(t) === n));
    if (named) return named.id;
    if (education(S) && (/\brep\b|representative|prefect|monitor/.test(n) || !(S.formats || []).length)) return 'lecture';
    if (education(S) && n === U.norm(typeList(S)[0])) return 'lecture';
    return (S.formats && S.formats[0] && S.formats[0].id) || 'lecture';
  }
  function formatOfRep(r, S) { return formatOfType((r && r.type) || typeList(S)[0], S); }

  function templateText(fmt) { return fmt.fields.map((x, i) => (i + 1) + '. ' + x.label + ':').join('\n'); }
  function messageFor(fmt) { return (fmt.message ? fmt.message + '\n\n' : '') + templateText(fmt); }

  // Status words shown in the weekly checklist
  function statusLabel(st, fmt) {
    if (!fmt || fmt.kind === 'lecture') return null;
    return { nomissed: 'Nothing to report', missed: fmt.action === 'ncr' ? 'Issues reported' : 'Report received', notsubmitted: 'Not submitted', pending: 'Pending' }[st];
  }

  /* ---------- reading pasted reports ---------- */

  function shortLabel(l) { return U.norm(String(l).replace(/\(.*?\)/g, '')); }
  function labelIndex(text, fmt) {
    const n = U.norm(text);
    if (!n || !/[a-z]/.test(n)) return -1;
    for (let i = 0; i < fmt.fields.length; i++) {
      const t = shortLabel(fmt.fields[i].label), full = U.norm(fmt.fields[i].label);
      if (t && (n === t || n === full || t.startsWith(n) || n.startsWith(t))) return i;
    }
    let best = -1, bestS = 0;
    fmt.fields.forEach((x, i) => { const s = U.similarity(n, shortLabel(x.label)); if (s > bestS) { bestS = s; best = i; } });
    return bestS >= 0.7 ? best : -1;
  }

  // Split a paste into WhatsApp messages (by sender lines); text with no sender lines is one message.
  function splitMessages(text) {
    const P = root.AcadParser;
    const out = [];
    let cur = null;
    U.cleanText(text).split('\n').forEach((line) => {
      const sm = P.SENDER.exec(line);
      if (sm) { cur = { sender: sm[3].trim(), senderTime: sm[1] + ' ' + sm[2], lines: [], raw: [] }; out.push(cur); if (sm[4]) cur.lines.push(sm[4]); cur.raw.push(line); return; }
      if (!cur) { cur = { sender: null, senderTime: null, lines: [], raw: [] }; out.push(cur); }
      cur.lines.push(line); cur.raw.push(line);
    });
    return out.filter((m) => m.lines.some((l) => l.trim()));
  }

  function scoreFormat(msg, fmt) {
    let s = 0;
    msg.lines.forEach((line) => {
      const body = line.replace(root.AcadParser.NUMBERED, '$2');
      const i = body.indexOf(':');
      if (i > 0 && labelIndex(body.slice(0, i), fmt) >= 0) s += 2;
    });
    return s;
  }

  function isNothing(line, phrases) { return root.AcadParser.isNoMissed(line.replace(root.AcadParser.NUMBERED, '$2'), phrases); }

  function roleIndex(fmt, role) { return fmt.fields.findIndex((x) => x.role === role); }
  function roleValue(fields, fmt, role) { const i = roleIndex(fmt, role); return i >= 0 ? (fields[fmt.fields[i].label] || '') : ''; }

  function parseGeneral(msg, fmt, ctx) {
    const P = root.AcadParser;
    const items = [];
    let cur = null, lastIdx = -1;
    const close = () => { if (cur && Object.keys(cur.fields).length) items.push(cur); cur = null; lastIdx = -1; };
    const open = () => { cur = { type: 'finding', formatId: fmt.id, sender: msg.sender, senderTime: msg.senderTime, fields: {}, raw: [], flags: [] }; };
    msg.lines.forEach((line) => {
      if (!line.trim()) return;
      if (isNothing(line, fmt.nothing) && !(cur && Object.keys(cur.fields).length && /:/.test(line))) {
        close();
        items.push({ type: 'nothing', formatId: fmt.id, sender: msg.sender, senderTime: msg.senderTime, fields: {}, raw: [line.trim()], flags: [] });
        return;
      }
      const nm = P.NUMBERED.exec(line);
      let body = nm ? nm[2] : line, idx = -1, value = body;
      const c = body.indexOf(':');
      if (c > 0) { const li = labelIndex(body.slice(0, c), fmt); if (li >= 0) { idx = li; value = body.slice(c + 1); } }
      if (idx < 0 && nm && fmt.fields[+nm[1] - 1]) idx = +nm[1] - 1;
      if (idx >= 0) {
        if (!cur || (nm && +nm[1] === 1 && Object.keys(cur.fields).length) || cur.fields[fmt.fields[idx].label] !== undefined) { close(); open(); }
        cur.fields[fmt.fields[idx].label] = U.cleanText(value).replace(/\s+/g, ' ').trim();
        cur.raw.push(line.trim()); lastIdx = idx;
      } else if (cur && lastIdx >= 0) {
        const k = fmt.fields[lastIdx].label;
        cur.fields[k] = (cur.fields[k] ? cur.fields[k] + ' ' : '') + line.trim();
        cur.raw.push(line.trim());
      }
    });
    close();
    items.forEach((it) => {
      it.raw = it.raw.join('\n');
      it.include = true;
      const rep = root.AcadParser.matchRep({ sender: it.sender, fields: {} }, { reps: ctx.reps });
      it.repId = rep.repId;
      if (!it.repId) it.flags.push('rep');
      if (it.type !== 'finding') return;
      const dtxt = roleValue(it.fields, fmt, 'date');
      it.date = dtxt ? U.parseDate(dtxt, { dateFormat: ctx.dateFormat, refYear: ctx.refYear, weekStartIso: ctx.weekStartIso }) : null;
      if (!it.date) it.flags.push('date');
      if (roleIndex(fmt, 'description') >= 0 && !roleValue(it.fields, fmt, 'description')) it.flags.push('description');
      if (it.date && ctx.weekStartIso && (it.date < ctx.weekStartIso || it.date > U.addDays(ctx.weekStartIso, 6))) it.flags.push('outside-week');
    });
    return items;
  }

  /*
   * Route a paste: messages in the missed-lecture format go back as text for parser.js; the rest are read here.
   * ctx: { settings, reps, dateFormat, refYear, weekStartIso }
   */
  function route(text, ctx) {
    const S = ctx.settings, P = root.AcadParser;
    const all = formats(S);
    const general = all.filter((x) => x.kind !== 'lecture');
    const hasLecture = all.some((x) => x.kind === 'lecture');
    let lectureText = '';
    const items = [];
    splitMessages(text).forEach((msg) => {
      let fid = null;
      if (msg.sender) {
        const rep = P.matchRep({ sender: msg.sender, fields: {} }, { reps: ctx.reps });
        if (rep.repId && rep.confidence !== 'low') fid = formatOfRep(ctx.reps.find((r) => r.id === rep.repId), S);
      }
      if (!fid) {
        let best = hasLecture ? 'lecture' : (general[0] && general[0].id), bestS = hasLecture ? scoreFormat(msg, all[0]) : -1;
        general.forEach((g) => { const sc = scoreFormat(msg, g); if (sc > bestS) { bestS = sc; best = g.id; } });
        if (bestS <= 0 && msg.lines.length <= 2) {
          // a one-line reply: which format's "nothing" phrase is it?
          const line = msg.lines.join(' ');
          const g = general.find((x) => isNothing(line, x.nothing));
          if (!(hasLecture && isNothing(line, all[0].nothing)) && g) best = g.id;
        }
        fid = best;
      }
      if (fid === 'lecture' || !fid) lectureText += msg.raw.join('\n') + '\n';
      else items.push(...parseGeneral(msg, getFormat(fid, S), ctx));
    });
    return { lectureText: lectureText.trim(), items };
  }

  /* ---------- findings ---------- */

  function summary(fd, fmt) {
    const desc = roleValue(fd.fields, fmt, 'description');
    if (desc) return desc;
    const other = fmt.fields.filter((x) => x.role !== 'date').map((x) => fd.fields[x.label]).filter(Boolean);
    return other.slice(0, 2).join(' – ');
  }

  function ncrFor(fd, fmt, reps, S) {
    const N = root.AcadNCR;
    const rep = reps.find((r) => r.id === fd.repId) || {};
    const dept = roleValue(fd.fields, fmt, 'department') || rep.department || '';
    const loc = roleValue(fd.fields, fmt, 'location');
    const fac = rep.faculty || S.institution.college || S.institution.faculty || S.institution.name || '';
    const fmtD = S.dateFormat;
    const details = fmt.fields.filter((x) => x.role !== 'date' && x.role !== 'description' && fd.fields[x.label]).map((x) => x.label.replace(/\s*\(.*?\)/g, '') + ': ' + fd.fields[x.label]);
    const type = (root.AcadReports && root.AcadReports.typeOf(rep, S)) || 'Reporter';
    const fields = {
      facultyDept: [fac, dept].filter(Boolean).join(' / '),
      dateIdentified: U.formatDate(fd.date, fmtD),
      nonConformance: fmt.name + ': ' + (summary(fd, fmt) || 'see details') + (loc && summary(fd, fmt).indexOf(loc) < 0 ? ' (' + loc + ')' : '') + (details.length ? '\n' + details.join('\n') : ''),
      evidence: (rep.id ? type : 'Reporter') + ' report' + (rep.name ? ' – ' + rep.name : '') + ', received ' + U.formatDate((fd.receivedAt || U.todayISO()).slice(0, 10), fmtD),
      responsible: roleValue(fd.fields, fmt, 'responsible'),
      corrective: fmt.corrective || 'Cause to be investigated and corrected',
      target: U.addDays(fd.date || U.todayISO(), (S.ncr && S.ncr.fallbackDays) || 14),
      escalation: 0, status: 'Open', verification: { heldOn: '', verifiedBy: '', date: '', notes: '' }
    };
    const extra = {}; ((S.ncr && S.ncr.extra) || []).forEach((l) => { extra[l] = ''; });
    return {
      id: U.uid(), ref: N.nextRef(S, fd.date), kind: 'finding', formatId: fmt.id, findingIds: [fd.id], lectureIds: [],
      weekStart: fd.weekStart, department: dept, fields, extra, status: 'Open',
      history: [{ ts: new Date().toISOString(), action: 'Created', detail: fmt.name + '; status Open, escalation ' + ((S.escalation[0] || {}).label || '') }],
      sharedAt: null, shares: [], createdAt: new Date().toISOString()
    };
  }

  // A blank format for the editor
  function newFormat(name) {
    return { id: 'f' + U.uid().slice(0, 8), name: name || 'New report format', types: [], action: 'ncr', nothing: NOTHING.slice(), corrective: 'Cause to be investigated and corrected', message: 'Good day. Please send your report using the format below, or reply "Nothing to report".', fields: [f('DATE', 'date'), f('DETAILS', 'description'), f('REMARKS')] };
  }

  root.AcadQA = { ROLES, NOTHING, startFormats, universityFormats, generalFormat, newFormat, education, lectureFormat, formats, getFormat, formatOfType, formatOfRep, templateText, messageFor, statusLabel, splitMessages, parseGeneral, route, summary, roleValue, roleIndex, ncrFor, labelIndex };
})(typeof window !== 'undefined' ? window : globalThis);
