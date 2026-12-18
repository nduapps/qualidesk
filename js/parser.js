/* QualiDesk – class rep WhatsApp report parser (runs fully on the device). */
(function (root) {
  'use strict';
  const U = root.AcadUtil;

  const KEY_PATTERNS = [
    ['course', /\bcourse\b|\bsubject\b|\bmodule\b/],
    ['lecturer', /\blecturer|\btutor\b|\bteacher\b|\bfacilitator\b/],
    ['time', /\btime\b|\bperiod\b|\bhour\b/],
    ['date', /\bdate\b|\bday\b/],
    ['venue', /\bvenue\b|\bblock\b|\broom\b|\blocation\b/],
    ['faculty', /\bfaculty\b|\bcollege\b|\bschool\b/],
    ['department', /\bdepartment\b|\bdept\b|\bprogramme\b|\bprogram\b|\bunit\b/],
    ['remarks', /\bremarks?\b|\bcomments?\b|\breason\b|\bnote\b/],
    ['level', /\blevel\b|\bclass\b|\byear\b/]
  ];

  const NUMBERED = /^\s*(\d{1,2})\s*[.)]\s*(.*)$/;
  // "[12/01/26, 10:15] John Okeke: text"  or  "12/01/26, 10:15 - John Okeke: text"
  const SENDER = /^\s*\[?(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?\s?m\.?)?)\]?\s*(?:-\s*)?([^:\n]{1,60}?):\s?(.*)$/i;

  function trimValue(v) {
    return U.cleanText(v).replace(/\s+/g, ' ').trim().replace(/[.;,]+$/, '').trim();
  }

  function resolveAlias(value, aliases) {
    const n = U.norm(value);
    if (!n) return value;
    for (const a of aliases || []) {
      if (U.norm(a.canonical) === n) return a.canonical;
      if ((a.variants || []).some((v) => U.norm(v) === n)) return a.canonical;
    }
    return value;
  }

  // Match a free-text department/programme to the configured list (via aliases first).
  function matchDepartment(value, ctx) {
    if (!value) return null;
    const aliased = resolveAlias(value, ctx.aliases);
    const n = U.norm(aliased);
    const list = ctx.departments || [];
    const exact = list.find((d) => U.norm(d) === n);
    if (exact) return exact;
    const close = list.find((d) => U.similarity(d, aliased) >= 0.75);
    if (close) return close;
    return aliased !== value ? aliased : null;
  }

  function isNoMissed(line, phrases) {
    const n = U.norm(line);
    if (!n || n.length > 60) return false;
    return (phrases || []).some((p) => {
      const q = U.norm(p);
      return q && (n === q || (n.startsWith(q) && n.length <= q.length + 25) || (n.endsWith(q) && n.length <= q.length + 25));
    });
  }

  function fieldForLabel(label, template) {
    const n = U.norm(label);
    if (!n || !/[a-z]/.test(n)) return null;
    // 1. exact label from the Officer's template
    for (let i = 0; i < template.length; i++) {
      const t = U.norm(template[i].label);
      if (t && (n === t || t.startsWith(n) || n.startsWith(t))) return { index: i, key: template[i].key };
    }
    // 2. keyword match on the standard fields
    for (const [key, re] of KEY_PATTERNS) {
      if (re.test(n)) {
        const i = template.findIndex((f) => f.key === key);
        return { index: i, key };
      }
    }
    return null;
  }

  // Break pasted text into report blocks, each with its sender (if WhatsApp lines were copied).
  function splitReports(text, ctx) {
    const lines = U.cleanText(text).split('\n');
    const blocks = [];
    let sender = null, senderTime = null, cur = null;

    function close() { if (cur && (cur.lines.length || cur.noMissed)) blocks.push(cur); cur = null; }
    function open() { cur = { sender, senderTime, lines: [], numbers: [], labels: new Set(), noMissed: false, raw: [] }; }

    for (let rawLine of lines) {
      let line = rawLine;
      const sm = SENDER.exec(line);
      if (sm) {
        close();
        sender = sm[3].trim();
        senderTime = sm[1] + ' ' + sm[2];
        line = sm[4] || '';
      }
      if (!line.trim()) continue;

      if (isNoMissed(line.replace(NUMBERED, '$2'), ctx.noMissedPhrases) && !(cur && cur.lines.length && /:/.test(line))) {
        close();
        blocks.push({ sender, senderTime, lines: [], numbers: [], labels: new Set(), noMissed: true, raw: [line.trim()] });
        continue;
      }

      const nm = NUMBERED.exec(line);
      if (nm) {
        const num = +nm[1];
        const last = cur && cur.numbers.length ? cur.numbers[cur.numbers.length - 1] : 0;
        if (!cur || (num === 1 && cur.numbers.length) || (num < last && num <= 2)) { close(); open(); }
        cur.numbers.push(num);
        cur.lines.push({ num, text: nm[2] });
        cur.raw.push(line.trim());
        continue;
      }

      // unnumbered line
      const idx = line.indexOf(':');
      const f = idx > 0 ? fieldForLabel(line.slice(0, idx), ctx.template) : null;
      if (f) {
        if (!cur || cur.labels.has(f.key)) { close(); open(); }
        cur.labels.add(f.key);
        cur.lines.push({ num: null, text: line });
        cur.raw.push(line.trim());
      } else if (cur) {
        cur.lines.push({ num: null, text: line, extra: true });
        cur.raw.push(line.trim());
      }
      // stray chat before any report is ignored
    }
    close();
    return blocks;
  }

  function matchRep(item, ctx) {
    const reps = (ctx.reps || []).filter((r) => !r.archived);
    if (!reps.length) return { repId: null, confidence: 'none' };
    // by sender phone number
    const sd = U.digits(item.sender);
    if (sd.length >= 7) {
      const r = reps.find((x) => U.digits(x.phone).slice(-9) === sd.slice(-9) || (U.digits(x.assistantPhone).length >= 7 && U.digits(x.assistantPhone).slice(-9) === sd.slice(-9)));
      if (r) return { repId: r.id, confidence: 'high' };
    }
    // by sender name
    if (item.sender && sd.length < 7) {
      let best = null, bestScore = 0;
      reps.forEach((r) => {
        const s = Math.max(U.similarity(item.sender, r.name), U.similarity(item.sender, r.assistant || ''));
        if (s > bestScore) { bestScore = s; best = r; }
      });
      if (best && bestScore >= 0.5) return { repId: best.id, confidence: bestScore >= 0.8 ? 'high' : 'medium' };
    }
    // by class (level + department/programme)
    const f = item.fields || {};
    const deps = [f.programme, f.department].filter(Boolean).map(U.norm);
    let cands = reps.filter((r) => deps.length && deps.includes(U.norm(r.department)));
    if (f.level) {
      const byLevel = cands.filter((r) => U.norm(r.level) === U.norm(f.level));
      if (byLevel.length) cands = byLevel;
      else if (!cands.length) cands = reps.filter((r) => U.norm(r.level) === U.norm(f.level) && deps.includes(U.norm(r.department)));
    }
    if (cands.length === 1) return { repId: cands[0].id, confidence: f.level ? 'medium' : 'low' };
    return { repId: null, confidence: 'none' };
  }

  function buildItem(block, ctx) {
    const template = ctx.template;
    const fields = { custom: {} };
    const extras = [];
    block.lines.forEach((ln) => {
      let key = null, value = ln.text, idx = ln.text.indexOf(':');
      if (idx > 0) {
        const f = fieldForLabel(ln.text.slice(0, idx), template);
        if (f) { key = f.key; value = ln.text.slice(idx + 1); if (f.index >= 0 && template[f.index].key === 'custom') key = 'custom:' + template[f.index].label; }
      }
      if (!key && ln.num && template[ln.num - 1]) {
        key = template[ln.num - 1].key;
        if (key === 'custom') key = 'custom:' + template[ln.num - 1].label;
      }
      if (!key) { if (value.trim()) extras.push(value); return; }
      value = trimValue(value);
      if (key.startsWith('custom:')) fields.custom[key.slice(7)] = value;
      else if (fields[key]) fields[key] += '; ' + value;
      else fields[key] = value;
    });

    // extra lines such as "100lvl PUBLIC HEALTH"
    extras.forEach((x) => {
      let rest = trimValue(x);
      const lv = U.findLevel(rest);
      if (lv) { if (!fields.level) fields.level = lv.level; rest = lv.rest; }
      if (rest) {
        const dep = matchDepartment(rest, ctx);
        const looksLikeName = rest.split(' ').length <= 4 && !/\d/.test(rest) && /^[a-z .&'-]+$/i.test(rest);
        if (dep || (lv && looksLikeName)) {
          const name = dep || U.titleCase(rest);
          if (!fields.department) fields.department = name; else if (U.norm(name) !== U.norm(fields.department)) fields.programme = name;
        } else {
          fields.remarks = fields.remarks ? fields.remarks + '; ' + rest : rest;
        }
      }
    });

    // level written inside other fields ("COURSE: 200L Anatomy")
    if (!fields.level) {
      for (const k of ['course', 'department', 'remarks']) {
        const lv = fields[k] && U.findLevel(fields[k]);
        if (lv) { fields.level = lv.level; break; }
      }
    }

    if (fields.faculty) fields.faculty = resolveAlias(fields.faculty, ctx.aliases);
    if (fields.department) fields.department = matchDepartment(fields.department, ctx) || fields.department;
    if (fields.programme) fields.programme = matchDepartment(fields.programme, ctx) || fields.programme;
    if (fields.course) fields.course = resolveAlias(fields.course, ctx.aliases);

    const flags = [];
    const iso = fields.date ? U.parseDate(fields.date, { dateFormat: ctx.dateFormat, refYear: ctx.refYear, weekStartIso: ctx.weekStartIso }) : null;
    if (!iso) flags.push('date');
    const tr = fields.time ? U.parseTimeRange(fields.time, { dayStart: ctx.dayStart, dayEnd: ctx.dayEnd }) : null;
    if (!tr) flags.push('time');
    if (!fields.course) flags.push('course');
    else if (!/\d/.test(fields.course) || matchDepartment(fields.course, ctx)) flags.push('course-code');
    if (!fields.lecturer) flags.push('lecturer');
    if (!fields.department) flags.push('department');
    if (!fields.venue) flags.push('venue');

    const item = {
      type: 'missed', sender: block.sender, senderTime: block.senderTime, fields,
      date: iso, start: tr ? tr.start : null, end: tr ? tr.end : null,
      flags, raw: block.raw.join('\n')
    };
    const rep = matchRep(item, ctx);
    item.repId = rep.repId; item.repConfidence = rep.confidence;
    if (!rep.repId) item.flags.push('rep');
    // fill class details from the matched rep when the report left them out
    const r = rep.repId && (ctx.reps || []).find((x) => x.id === rep.repId);
    if (r) {
      if (!fields.level && r.level) { fields.level = r.level; }
      if (!fields.department && r.department) { fields.department = r.department; item.flags = item.flags.filter((f) => f !== 'department'); }
      if (!fields.faculty && r.faculty) fields.faculty = r.faculty;
    }
    if (item.date && ctx.weekStartIso) {
      const end = U.addDays(ctx.weekStartIso, 6);
      if (item.date < ctx.weekStartIso || item.date > end) item.flags.push('outside-week');
    }
    return item;
  }

  function parse(text, ctx) {
    ctx = Object.assign({ template: [], noMissedPhrases: [], aliases: [], departments: [], reps: [] }, ctx || {});
    const blocks = splitReports(text, ctx);
    const items = blocks.map((b) => {
      if (b.noMissed) {
        const item = { type: 'nomissed', sender: b.sender, senderTime: b.senderTime, fields: {}, flags: [], raw: b.raw.join('\n') };
        const rep = matchRep(item, ctx);
        item.repId = rep.repId; item.repConfidence = rep.confidence;
        if (!rep.repId) item.flags.push('rep');
        return item;
      }
      return buildItem(b, ctx);
    });
    // duplicates inside the same paste
    items.forEach((it, i) => {
      if (it.type !== 'missed') return;
      const dup = items.slice(0, i).find((o) => o.type === 'missed' && o.date && o.date === it.date && o.start === it.start && U.norm(o.fields.course) === U.norm(it.fields.course));
      if (dup) it.flags.push('duplicate');
    });
    return items;
  }

  root.AcadParser = { SENDER, NUMBERED, matchRep, parse, splitReports, resolveAlias, matchDepartment, isNoMissed, fieldForLabel };
})(typeof window !== 'undefined' ? window : globalThis);
