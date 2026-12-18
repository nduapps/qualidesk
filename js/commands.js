/* QualiDesk – voice and typed commands for the lecture schedules (rule-based, no AI, works offline). */
(function (root) {
  'use strict';
  const U = root.AcadUtil, SC = root.AcadSchedule;

  const WORDNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };

  function clean(text) {
    let s = U.cleanText(text).trim().replace(/[.!?]+$/, '');
    s = s.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b/gi, (m) => String(WORDNUM[m.toLowerCase()]));
    s = s.replace(/\b(\d{1,2})\s*[.]\s*(\d{2})\b/g, '$1:$2'); // 9.30 -> 9:30
    return s;
  }

  function findDept(name, ctx) {
    const list = SC.deptList(ctx.settings, ctx.posting);
    const n = U.norm(name).replace(/\b(department|dept|schedule|timetable)\b/g, '').trim();
    if (!n) return null;
    return list.find((d) => U.norm(d) === n) || list.find((d) => U.similarity(d, n) >= 0.6) || null;
  }

  function weekByNumber(p, n) { return SC.weekList(p).find((w) => !w.isBreak && w.n === n); }

  // "Thursday week 3", "Thursday 1st October", "Friday" (inside the week on screen), "15/10/2026"
  function resolveDate(text, ctx) {
    const p = ctx.posting;
    const s = text.toLowerCase();
    const wm = /\bweek\s*(\d{1,2})\b/.exec(s);
    const wd = U.DAYS.findIndex((d) => new RegExp('\\b' + d.slice(0, 3) + '[a-z]*\\b').test(s));
    const refYear = U.fromISO(p.startDate).getFullYear();
    const explicit = U.parseDate(s.replace(/\bweek\s*\d+\b/, ''), { dateFormat: ctx.settings.dateFormat, refYear });
    if (explicit && /\d/.test(s.replace(/\bweek\s*\d+\b/, ''))) {
      // a date written without a year that falls before the posting starts belongs to the next year
      if (explicit < p.startDate && !/\d{4}/.test(s)) return U.toISO(new Date(U.fromISO(explicit).setFullYear(refYear + 1)));
      return explicit;
    }
    const week = wm ? weekByNumber(p, +wm[1]) : (ctx.weekN ? weekByNumber(p, ctx.weekN) : null);
    if (wd >= 0 && week) return SC.weekDates(p, week).find((d) => U.fromISO(d).getDay() === wd) || null;
    return null;
  }

  function findSlot(p, text) {
    const m = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b/i.exec(text);
    if (!m) return null;
    let h = +m[1]; const min = m[2] ? +m[2] : 0;
    if (m[3] && /p/i.test(m[3]) && h < 12) h += 12;
    else if (!m[3] && h < 7) h += 12;
    const t = U.pad(h) + ':' + U.pad(min);
    return p.slots.find((s) => s.start === t) || p.slots.find((s) => !s.fixed && U.toMinutes(s.start) <= U.toMinutes(t) && U.toMinutes(s.end) > U.toMinutes(t)) || null;
  }

  function change(summary, apply) { return { ok: true, change: { summary, apply } }; }
  function fail(msg) { return { ok: false, error: msg }; }

  /*
   * ctx: { posting, settings, view: 'faculty'|'department'|'week'|'pattern', dept, weekN }
   * returns { ok, error, nav, undo, change: { summary: [{label, before, after}], apply(posting) } }
   */
  function parse(text, ctx) {
    const raw = clean(text);
    const s = raw.toLowerCase();
    const p = ctx.posting, st = ctx.settings;
    if (!s) return fail('Say or type a command.');
    if (/^(undo|undo that|go back)$/.test(s)) return { ok: true, undo: true };

    let m = /^(?:switch|go|open|show)(?: to)? (.+)$/.exec(s);
    if (m) {
      if (/faculty/.test(m[1])) return { ok: true, nav: { view: 'faculty' } };
      const wk = /^week (\d+)$/.exec(m[1].trim());
      if (wk) return { ok: true, nav: { view: 'week', weekN: +wk[1] } };
      const d = findDept(m[1], ctx);
      return d ? { ok: true, nav: { view: 'department', dept: d } } : fail('No department called "' + m[1] + '" in this posting.');
    }

    m = /^(?:mark|make|set) (.+?) (?:as )?(?:a )?public holiday$/.exec(s);
    if (m) {
      const iso = resolveDate(m[1], ctx);
      if (!iso) return fail('Which date? For example: "Mark Thursday 1st October public holiday".');
      return change([{ label: 'Public holiday', before: U.dayName(iso) + ' ' + U.formatDate(iso, st.dateFormat), after: 'All slots show PUBLIC HOLIDAY' }],
        (pp) => { if (!pp.holidays.some((h) => h.date === iso)) pp.holidays.push({ date: iso, name: 'Public holiday' }); });
    }

    m = /^(?:remove|cancel|delete) (?:the )?public holiday (?:on )?(.+)$/.exec(s) || /^(.+?) is not a public holiday$/.exec(s);
    if (m) {
      const iso = resolveDate(m[1], ctx);
      if (!iso) return fail('Which date?');
      return change([{ label: 'Remove public holiday', before: U.formatDate(iso, st.dateFormat), after: 'Normal day' }], (pp) => { pp.holidays = pp.holidays.filter((h) => h.date !== iso); });
    }

    m = /^(?:(?:in )?week (\d+),? )?replace (.+?) with (.+?)(?: (?:in|for) week (\d+))?$/.exec(s);
    if (m) {
      const wkN = +(m[1] || m[4] || 0);
      const from = raw.match(/replace (.+?) with/i)[1].trim();
      const to = raw.replace(/ (?:in|for) week \d+$/i, '').match(/ with (.+)$/i)[1].trim();
      const depts = ctx.dept ? [ctx.dept] : Object.keys(p.entries || {});
      const week = wkN ? weekByNumber(p, wkN) : null;
      if (wkN && !week) return fail('Week ' + wkN + ' is not in this posting.');
      const dates = week ? new Set(SC.weekDates(p, week)) : null;
      const hits = [];
      depts.forEach((d) => Object.keys((p.entries || {})[d] || {}).forEach((k) => {
        const e = p.entries[d][k];
        if (dates && !dates.has(k.split('|')[0])) return;
        if (e.lecturer && U.similarity(e.lecturer, from) >= 0.5) hits.push({ d, k, before: e.lecturer });
      }));
      if (!hits.length) return fail('No slots with "' + from + '"' + (wkN ? ' in week ' + wkN : '') + '.');
      return change(hits.map((h) => ({ label: h.d + ' ' + U.formatDate(h.k.split('|')[0], st.dateFormat) + ' ' + SC.slotLabel(p.slots.find((x) => x.id === h.k.split('|')[1]) || {}), before: h.before, after: to })),
        (pp) => hits.forEach((h) => { if (pp.entries[h.d][h.k]) pp.entries[h.d][h.k].lecturer = to; }));
    }

    m = /^move (.+?) from (.+?) to (.+)$/.exec(s);
    if (m) {
      const dept = findDept(m[1], ctx);
      if (!dept) return fail('No department called "' + m[1] + '".');
      const a = resolveDate(m[2], ctx), b = resolveDate(m[3], ctx);
      if (!a || !b) return fail('Give both days, for example: "Move Chemical Pathology from Friday week 3 to Monday week 4".');
      const slots = p.slots.filter((sl) => !sl.fixed && SC.cellAt(p, a, sl, st).depts.some((d) => U.norm(d) === U.norm(dept)));
      if (!slots.length) return fail(dept + ' has no slots on ' + U.formatDate(a, st.dateFormat) + '.');
      return change([{ label: dept, before: U.dayName(a) + ' ' + U.formatDate(a, st.dateFormat), after: U.dayName(b) + ' ' + U.formatDate(b, st.dateFormat) + ' (' + slots.length + ' slots)' }], (pp) => {
        pp.exceptions[a] = pp.exceptions[a] || {}; pp.exceptions[b] = pp.exceptions[b] || {};
        slots.forEach((sl) => {
          const c = SC.cellAt(pp, a, sl, st);
          pp.exceptions[b][sl.id] = { text: c.text, lecturer: c.lecturer || '' };
          pp.exceptions[a][sl.id] = { text: ' ', lecturer: '' };
          Object.keys(pp.entries || {}).forEach((d) => { const ka = a + '|' + sl.id, kb = b + '|' + sl.id; if (pp.entries[d][ka]) { pp.entries[d][kb] = pp.entries[d][ka]; delete pp.entries[d][ka]; } });
        });
      });
    }

    // "Thursday week 3, 9:30 slot, topic Hyponatraemia, lecturer Dr Nabilah"
    m = /\btopic\b|\blecturer\b/.exec(s);
    if (m) {
      const head = raw.split(/\b(?:topic|lecturer)\b/i)[0];
      const iso = resolveDate(head, ctx);
      const slot = findSlot(p, head.replace(/\bweek\s*\d+/i, '').replace(/\d{1,2}(st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/i, ''));
      if (!iso) return fail('Which day? For example: "Thursday week 3, 9:30 slot, topic …".');
      if (!slot) return fail('Which time slot? For example: "9:30 slot".');
      const topic = (raw.match(/\btopic\b[:,]?\s*(.+?)(?:,?\s*\blecturer\b|$)/i) || [])[1];
      const lect = (raw.match(/\blecturer\b[:,]?\s*(.+?)(?:,?\s*\btopic\b|$)/i) || [])[1];
      const c = SC.cellAt(p, iso, slot, st);
      const dept = ctx.dept && SC.ownsSlot(c, ctx.dept) ? ctx.dept : (c.depts.length === 1 && SC.ownsSlot(c, c.depts[0]) ? c.depts[0] : null);
      if (!dept) return fail('That slot is not a single department\'s lecture (' + (c.text || c.kind) + ').');
      const before = SC.entry(p, dept, iso, slot) || {};
      const after = { topic: topic != null ? topic.trim().replace(/[,;]$/, '') : before.topic || '', lecturer: lect != null ? lect.trim().replace(/[,;]$/, '') : before.lecturer || '', venue: before.venue || '' };
      const label = dept + ', ' + U.dayName(iso) + ' ' + U.formatDate(iso, st.dateFormat) + ', ' + SC.slotLabel(slot);
      const sum = [];
      if (topic != null) sum.push({ label: label + ' – topic', before: before.topic || '(empty)', after: after.topic });
      if (lect != null) sum.push({ label: label + ' – lecturer', before: before.lecturer || '(empty)', after: after.lecturer });
      return change(sum, (pp) => SC.setEntry(pp, dept, iso, slot, after));
    }

    // "Tuesday week 2, 2 pm, set to Haematology practical (every week)"
    m = /^(.+?)\b(?:set to|change to|subject|becomes)\b\s*(.+?)(\s+every week)?$/.exec(s);
    if (m) {
      const iso = resolveDate(m[1], ctx);
      const slot = findSlot(p, m[1].replace(/\bweek\s*\d+/, ''));
      const text = raw.match(/\b(?:set to|change to|subject|becomes)\b\s*(.+?)(\s+every week)?$/i)[1].trim();
      if (!iso || !slot) return fail('Give the day and time, for example: "Tuesday week 2, 2 pm, set to Haematology".');
      if (slot.fixed) return fail(SC.slotLabel(slot) + ' is fixed as ' + slot.fixed + '.');
      const before = SC.cellAt(p, iso, slot, st).text || '(empty)';
      if (m[3]) {
        const wd = U.fromISO(iso).getDay();
        return change([{ label: 'Every ' + U.dayName(iso) + ', ' + SC.slotLabel(slot), before, after: text }], (pp) => { pp.pattern[wd] = pp.pattern[wd] || {}; pp.pattern[wd][slot.id] = { text, lecturer: '' }; });
      }
      return change([{ label: U.dayName(iso) + ' ' + U.formatDate(iso, st.dateFormat) + ', ' + SC.slotLabel(slot), before, after: text }], (pp) => { pp.exceptions[iso] = pp.exceptions[iso] || {}; pp.exceptions[iso][slot.id] = { text, lecturer: '' }; });
    }

    return fail('Command not understood. Tap "Examples" to see what you can say.');
  }

  const EXAMPLES = [
    'Thursday week 3, 9:30 slot, topic Hyponatraemia, lecturer Dr Nabilah',
    'Week 4, replace Dr Jamila with Prof Nwegbu',
    'Mark Thursday 1st October public holiday',
    'Move Chemical Pathology from Friday week 2 to Monday week 3',
    'Tuesday week 2, 2 pm, set to Haematology practical',
    'Tuesday week 2, 2 pm, set to Haematology practical every week',
    'Switch to Chemical Pathology department schedule',
    'Switch to faculty schedule',
    'Undo'
  ];


  /* ---------- exam timetable commands ---------- */
  function abbrevMatch(q, subject) {
    const qq = U.norm(q).replace(/\b(paper|exam|examination)\b/g, '').replace(/\s+/g, '');
    const words = U.norm(subject).split(' ').filter((w) => w.length > 1 && w !== 'and');
    if (!qq) return false;
    if (words.join('').includes(qq)) return true;
    // "chempath" = prefixes of consecutive words ("chem" + "path")
    function eat(rest, wi) {
      if (!rest) return true;
      if (wi >= words.length) return false;
      for (let k = Math.min(rest.length, words[wi].length); k >= 2; k--) if (words[wi].startsWith(rest.slice(0, k)) && eat(rest.slice(k), wi + 1)) return true;
      return eat(rest, wi + 1) && false;
    }
    for (let start = 0; start < words.length; start++) if (eat(qq, start)) return true;
    return U.similarity(q, subject) >= 0.6;
  }

  function examDate(text, ctx) {
    const E = root.AcadExam, e = ctx.exam;
    const s = text.toLowerCase();
    const dates = E.examDates(e);
    const ref = dates[0] ? U.fromISO(dates[0]).getFullYear() : new Date().getFullYear();
    if (/\d/.test(s.replace(/\b\d{1,2}(:\d{2})?\s*(am|pm)\b/g, '').replace(/\b(paper|serial)\s*\d+/g, ''))) {
      const d = U.parseDate(s.replace(/\b\d{1,2}:\d{2}\b/g, ''), { dateFormat: ctx.settings.dateFormat, refYear: ref });
      if (d) return { iso: d };
    }
    const wd = U.DAYS.findIndex((d) => new RegExp('\\b' + d.slice(0, 3) + '[a-z]*\\b').test(s));
    if (wd < 0) return null;
    const hits = dates.filter((d) => U.fromISO(d).getDay() === wd);
    if (hits.length === 1) return { iso: hits[0] };
    if (hits.length > 1) return { error: 'There is more than one ' + U.titleCase(U.DAYS[wd]) + '. Say the date, e.g. "' + U.titleCase(U.DAYS[wd]) + ' ' + U.longDate(hits[1]) + '".' };
    return { error: 'No exam day on a ' + U.titleCase(U.DAYS[wd]) + '. Say the full date.' };
  }

  function examSession(text, e) {
    const s = text.toLowerCase();
    const byName = e.sessions.find((x) => s.includes(U.norm(x.name)) && U.norm(x.name));
    if (byName) return byName;
    if (/\bmorning\b/.test(s)) return e.sessions[0];
    if (/\bafternoon\b/.test(s)) return e.sessions[1] || e.sessions[0];
    if (/\bevening\b/.test(s)) return e.sessions[2] || e.sessions[e.sessions.length - 1];
    return null;
  }

  function timesIn(text) {
    const m = /(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:to|-|till|until)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i.exec(text);
    if (m) return U.parseTimeRange(m[1] + ' - ' + m[2], { dayStart: '08:00', dayEnd: '18:00' });
    const one = /\b(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i.exec(text) || /\b(\d{1,2}:\d{2})\b/.exec(text);
    if (one) { const r = U.parseTimeRange(one[1] + ' - ' + one[1], { dayStart: '08:00', dayEnd: '18:00' }); return r ? { start: r.start, end: null } : null; }
    return null;
  }

  function parseExam(text, ctx) {
    const E = root.AcadExam, e = ctx.exam, st = ctx.settings;
    const raw = clean(text), s = raw.toLowerCase();
    if (!s) return fail('Say or type a command.');
    if (/^(undo|undo that|go back)$/.test(s)) return { ok: true, undo: true };
    const ordered = E.sortPapers(e.papers);
    const pdesc = (p) => (p.subject || p.code || 'Paper') + ' Paper ' + E.roman(p.paperNo) + ' ' + (p.type || '') + ', ' + U.formatDate(p.date, st.dateFormat) + ' ' + E.examRange(p.start, p.end, st.time24);

    let m = /^(?:delete|remove) (?:serial|row|s\/n|number) (\d+)$/.exec(s);
    if (m) {
      const p = ordered[+m[1] - 1]; if (!p) return fail('There is no serial ' + m[1] + '.');
      return change([{ label: 'Delete serial ' + m[1], before: pdesc(p), after: '(removed)' }], (ee) => { ee.papers = ee.papers.filter((x) => x.id !== p.id); });
    }

    m = /^(?:serial|row|s\/n|number) (\d+),? (?:change )?(venue|time|type|subject|title|code|course code|students|invigilators?|remarks?|date)(?: to| is)? (.+)$/.exec(s);
    if (m) {
      const p = ordered[+m[1] - 1]; if (!p) return fail('There is no serial ' + m[1] + '.');
      const field = m[2], value = raw.slice(raw.toLowerCase().lastIndexOf(m[3])).trim();
      const upd = {};
      if (field === 'venue') upd.venue = value;
      else if (field === 'time') { const tr = timesIn(value); if (!tr) return fail('Say the time, e.g. "9 to 11 am".'); upd.start = tr.start; upd.end = tr.end || p.end; upd.sessionId = E.sessionFor(e, tr.start); }
      else if (field === 'type') upd.type = (E.TYPES.find((t) => U.norm(t) === U.norm(value)) || value).toString();
      else if (field === 'subject' || field === 'title') upd.subject = value.toUpperCase();
      else if (field === 'code' || field === 'course code') upd.code = value.toUpperCase().replace(/\s+/g, ' ');
      else if (field === 'students') upd.students = U.digits(value);
      else if (/invigilator/.test(field)) upd.invigilators = value;
      else if (/remark/.test(field)) upd.remarks = value;
      else if (field === 'date') { const d = examDate(value, ctx); if (!d || d.error) return fail(d ? d.error : 'Which date?'); upd.date = d.iso; }
      return change([{ label: 'Serial ' + m[1] + ' – ' + field, before: pdesc(p), after: Object.values(upd).filter(Boolean).join(' ') }], (ee) => Object.assign(ee.papers.find((x) => x.id === p.id), upd));
    }

    m = /^(?:change |set )?venue (?:on |for )?(.+?) (?:to|is|as) (.+)$/.exec(s) || /^(?:change |set )?(?:the )?venue (?:on |for )?(.+?),? (.+)$/.exec(s);
    if (m) {
      const d = examDate(m[1], ctx);
      if (!d || d.error) return fail(d ? d.error : 'Which day? e.g. "Change venue on Tuesday to 422 and 103".');
      const value = raw.match(/ (?:to|is|as) (.+)$/i) ? raw.match(/ (?:to|is|as) (.+)$/i)[1] : m[2];
      const v = value.replace(/\s+and\s+/gi, ' & ').trim();
      return change([{ label: 'Venue on ' + U.dayName(d.iso) + ' ' + U.formatDate(d.iso, st.dateFormat), before: (e.dayVenues || {})[d.iso] || '-', after: v }], (ee) => { ee.dayVenues = ee.dayVenues || {}; ee.dayVenues[d.iso] = v; ee.papers.forEach((p) => { if (p.date === d.iso) p.venue = ''; }); });
    }

    m = /^move (.+?) (?:to|on to) (.+)$/.exec(s);
    if (m) {
      const subj = m[1].replace(/\b(the|paper|papers|exam)\b/g, '').trim();
      const target = examDate(m[2], ctx);
      if (!target || target.error) return fail(target ? target.error : 'Which date?');
      const sess = examSession(m[2], e);
      const hits = e.papers.filter((p) => abbrevMatch(subj, p.subject) || abbrevMatch(subj, p.code));
      if (!hits.length) return fail('No paper matches "' + subj + '".');
      return change(hits.map((p) => ({ label: p.subject + ' Paper ' + E.roman(p.paperNo), before: U.formatDate(p.date, st.dateFormat), after: U.dayName(target.iso) + ' ' + U.formatDate(target.iso, st.dateFormat) + (sess ? ' (' + sess.name + ')' : '') })),
        (ee) => hits.forEach((h) => { const p = ee.papers.find((x) => x.id === h.id); p.date = target.iso; if (sess) { const shift = U.toMinutes(sess.start) - U.toMinutes((ee.sessions.find((x) => x.id === p.sessionId) || sess).start); p.sessionId = sess.id; if (shift && p.start) { const mv = (t) => t ? U.pad(Math.floor((U.toMinutes(t) + shift) / 60)) + ':' + U.pad((U.toMinutes(t) + shift) % 60) : t; p.start = mv(p.start); p.end = mv(p.end); } } if (!(ee.days || []).includes(target.iso)) (ee.days = ee.days || []).push(target.iso); }));
    }

    m = /^add (?:row|paper|exam)[:,]?\s*(.+)$/.exec(s);
    if (m) {
      const parts = raw.replace(/^add (?:row|paper|exam)[:,]?\s*/i, '').split(/\s*,\s*/);
      const p = E.newPaper({});
      const rest = [];
      parts.forEach((x) => {
        const xl = x.toLowerCase();
        if (/^[a-z]{2,5}\s?\d{3}\b/i.test(x) && !p.code) { const cm = /^([a-z]{2,5}\s?\d{3})\s*(.*)$/i.exec(x); p.code = cm[1].toUpperCase(); if (cm[2]) p.subject = cm[2].toUpperCase(); return; }
        const d = examDate(x, ctx); if (d && d.iso && !p.date) { p.date = d.iso; const tr0 = timesIn(x.replace(/\d{1,2}(st|nd|rd|th)?\s+[a-z]+(\s+\d{4})?/i, '')); if (tr0 && tr0.start && /am|pm|:/.test(xl)) { p.start = tr0.start; p.end = tr0.end || ''; } return; }
        const tr = timesIn(x); if (tr && !p.start) { p.start = tr.start; p.end = tr.end || ''; return; }
        const ty = E.TYPES.find((t) => U.norm(t) === U.norm(x)); if (ty) { p.type = ty; return; }
        const pm = /^paper\s*([ivx\d]+)$/i.exec(x); if (pm) { p.paperNo = E.paperNumber(pm[1]); return; }
        rest.push(x);
      });
      if (!p.date) return fail('Add the day or date, e.g. "Add row: CHP 403, Friday, 2 pm, Hall B".');
      if (rest.length) { if (!p.subject && rest.length > 1) p.subject = rest.shift().toUpperCase(); p.venue = rest.join(', '); }
      p.sessionId = E.sessionFor(e, p.start);
      if (!p.subject) p.subject = p.code;
      return change([{ label: 'New paper', before: '(none)', after: pdesc(p) + (p.venue ? ', ' + p.venue : '') }], (ee) => { ee.papers.push(p); if (!(ee.days || []).includes(p.date)) (ee.days = ee.days || []).push(p.date); });
    }

    // "Friday, morning session, Paper 2 SAQ, 10:30 to 1 pm"
    m = /\bpaper\s*([ivx\d]+)\b/i.exec(s);
    if (m) {
      const d = examDate(s.replace(/\bpaper\s*[ivx\d]+\b/i, ''), ctx);
      if (!d || d.error) return fail(d ? d.error : 'Which day?');
      const tr = timesIn(s.replace(/\bpaper\s*[ivx\d]+\b/i, ''));
      const sess = examSession(s, e) || (tr ? e.sessions.find((x) => x.id === E.sessionFor(e, tr.start)) : null);
      if (!sess) return fail('Which session? e.g. "morning session".');
      const no = E.paperNumber(m[1]);
      const ty = E.TYPES.find((t) => new RegExp('\\b' + t.toLowerCase() + '\\b').test(s));
      const cellPapers = e.papers.filter((p) => p.date === d.iso && p.sessionId === sess.id);
      const subjM = /\bsubject\s+(.+?)(?:,|$)/i.exec(raw);
      const subject = subjM ? subjM[1].toUpperCase() : (cellPapers[0] || {}).subject;
      if (!subject) return fail('That session is empty. Add the subject, e.g. "… Paper 1 MCQ, 9 to 10:30 am, subject Chemical Pathology".');
      const existing = cellPapers.find((p) => p.paperNo === no && U.norm(p.subject) === U.norm(subject));
      const upd = { type: ty || (existing ? existing.type : ''), start: tr ? tr.start : (existing ? existing.start : ''), end: tr ? (tr.end || '') : (existing ? existing.end : '') };
      if (existing) return change([{ label: subject + ' Paper ' + E.roman(no), before: pdesc(existing), after: (upd.type || '') + ' ' + E.examRange(upd.start, upd.end, st.time24) }], (ee) => Object.assign(ee.papers.find((x) => x.id === existing.id), upd));
      const np = E.newPaper(Object.assign({ date: d.iso, sessionId: sess.id, subject, paperNo: no }, upd));
      return change([{ label: 'New paper in ' + sess.name + ' session', before: '(none)', after: pdesc(np) }], (ee) => { ee.papers.push(np); });
    }

    return fail('Command not understood. Tap "Examples" to see what you can say.');
  }

  const EXAM_EXAMPLES = [
    'Friday, morning session, Paper 2 SAQ, 10:30 to 1 pm',
    'Change venue on Tuesday to 422 and 103',
    'Move Chemical Pathology to Thursday 3rd September afternoon',
    'Move ChemPath paper to Thursday 3rd September',
    'Add row: CHP 403, Friday, 2 pm, Hall B',
    'Serial 5, change venue to Lecture Theatre 2',
    'Delete serial 7',
    'Undo'
  ];

  root.AcadCommands = { parse, EXAMPLES, clean, parseExam, EXAM_EXAMPLES, abbrevMatch };
})(typeof window !== 'undefined' ? window : globalThis);
