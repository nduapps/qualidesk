/* QualiDesk – shared helpers (dates, times, text). Works in the browser and in Node for tests. */
(function (root) {
  'use strict';

  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const MONTH_SHORT = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const DAY_SHORT = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

  /* ---------- text ---------- */

  // Remove invisible characters and normalise quotes, spaces and line breaks.
  function cleanText(s) {
    if (s == null) return '';
    return String(s)
      .replace(/[⁠​‌‍﻿­‪-‮⁦-⁩]/g, '')
      .replace(/[   \t]/g, ' ')
      .replace(/[‘’‛\u0092′]/g, "'")
      .replace(/[“”‟\u0093\u0094]/g, '"')
      .replace(/[–—−]/g, '-')
      .replace(/\r\n?/g, '\n');
  }

  // Lower-case, "&" to "and", punctuation removed, single spaces – for comparing names.
  function norm(s) {
    return cleanText(s).toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/'s\b/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function titleCase(s) {
    return String(s || '').toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function digits(s) { return String(s || '').replace(/\D/g, ''); }

  // Simple similarity (0–1) based on shared words, used for name matching.
  function similarity(a, b) {
    const A = norm(a).split(' ').filter((w) => w.length > 1);
    const B = norm(b).split(' ').filter((w) => w.length > 1);
    if (!A.length || !B.length) return 0;
    let hit = 0;
    A.forEach((w) => { if (B.some((x) => x === w || (w.length > 3 && (x.startsWith(w) || w.startsWith(x))))) hit++; });
    return hit / Math.max(A.length, B.length);
  }

  function uid() {
    if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  /* ---------- dates ---------- */

  function pad(n) { return String(n).padStart(2, '0'); }

  function toISO(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  function fromISO(iso) {
    if (!iso) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], 12, 0, 0);
  }

  function addDays(iso, n) { const d = fromISO(iso); d.setDate(d.getDate() + n); return toISO(d); }

  function todayISO() { return toISO(new Date()); }

  // Start of the week containing `iso`; weekStart: 0 = Sunday, 1 = Monday …
  function weekStartOf(iso, weekStart) {
    const d = fromISO(iso);
    const diff = (d.getDay() - (weekStart == null ? 1 : weekStart) + 7) % 7;
    d.setDate(d.getDate() - diff);
    return toISO(d);
  }

  function ordinal(n) {
    const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  // Format an ISO date with a pattern from Settings.
  function formatDate(iso, fmt) {
    const d = fromISO(iso);
    if (!d) return '';
    const dd = pad(d.getDate()), mm = pad(d.getMonth() + 1), yyyy = d.getFullYear();
    switch (fmt) {
      case 'MM/DD/YYYY': return mm + '/' + dd + '/' + yyyy;
      case 'YYYY-MM-DD': return yyyy + '-' + mm + '-' + dd;
      case 'DD.MM.YYYY': return dd + '.' + mm + '.' + yyyy;
      default: return dd + '/' + mm + '/' + yyyy;
    }
  }

  function longDate(iso) {
    const d = fromISO(iso);
    if (!d) return '';
    return ordinal(d.getDate()) + ' ' + titleCase(MONTHS[d.getMonth()]) + ' ' + d.getFullYear();
  }

  function dayName(iso) { const d = fromISO(iso); return d ? titleCase(DAYS[d.getDay()]) : ''; }

  // "7th - 11th December 2026" or "30th November - 4th December 2026"
  function rangeLabel(fromIso, toIso) {
    const a = fromISO(fromIso), b = fromISO(toIso);
    if (!a || !b) return '';
    const mA = titleCase(MONTHS[a.getMonth()]), mB = titleCase(MONTHS[b.getMonth()]);
    if (a.getFullYear() !== b.getFullYear()) return longDate(fromIso) + ' - ' + longDate(toIso);
    if (a.getMonth() !== b.getMonth()) return ordinal(a.getDate()) + ' ' + mA + ' - ' + ordinal(b.getDate()) + ' ' + mB + ' ' + b.getFullYear();
    return ordinal(a.getDate()) + ' - ' + ordinal(b.getDate()) + ' ' + mB + ' ' + b.getFullYear();
  }

  function monthIndex(word) {
    const w = String(word || '').toLowerCase().replace(/\./g, '');
    if (w.length < 3) return -1;
    for (let i = 0; i < 12; i++) if (MONTHS[i].startsWith(w) || w.startsWith(MONTH_SHORT[i])) return i;
    return -1;
  }

  function dayIndex(word) {
    const w = String(word || '').toLowerCase().replace(/\./g, '');
    if (w.length < 3) return -1;
    for (let i = 0; i < 7; i++) if (DAYS[i].startsWith(w) || w.startsWith(DAY_SHORT[i])) return i;
    return -1;
  }

  function validDate(y, m, d) {
    const dt = new Date(y, m, d, 12);
    return dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d ? toISO(dt) : null;
  }

  function fullYear(y) { y = +y; return y < 100 ? 2000 + y : y; }

  /*
   * Parse free-text dates: "1st Dec, 2026.", "wed 09 dec 2026", "Monday, 7th December, 2026",
   * "12/01/26", "2026-12-07", or a bare weekday ("Monday") resolved inside the given week.
   * opts: { dateFormat, refYear, weekStartIso }
   */
  function parseDate(text, opts) {
    opts = opts || {};
    let s = cleanText(text).toLowerCase().trim();
    if (!s) return null;
    s = s.replace(/(\d+)\s*(st|nd|rd|th)\b/g, '$1').replace(/[,]/g, ' ').replace(/\.(\s|$)/g, ' ').trim();

    let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    if (m) return validDate(+m[1], +m[2] - 1, +m[3]);

    m = /(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/.exec(s);
    if (m) {
      const a = +m[1], b = +m[2], y = fullYear(m[3]);
      if (opts.dateFormat === 'MM/DD/YYYY') return validDate(y, a - 1, b) || validDate(y, b - 1, a);
      return validDate(y, b - 1, a) || validDate(y, a - 1, b);
    }

    const words = s.split(/[\s\-\/]+/).filter(Boolean);
    let day = null, month = -1, year = null, weekday = -1;
    words.forEach((w) => {
      if (/^\d{4}$/.test(w)) year = +w;
      else if (/^\d{1,2}$/.test(w)) { if (day == null) day = +w; else if (year == null) year = fullYear(w); }
      else if (month < 0 && monthIndex(w) >= 0) month = monthIndex(w);
      else if (dayIndex(w) >= 0) weekday = dayIndex(w);
    });
    if (month >= 0 && day != null) {
      const y = year || opts.refYear || new Date().getFullYear();
      return validDate(y, month, day);
    }
    if (weekday >= 0 && opts.weekStartIso) {
      for (let i = 0; i < 7; i++) {
        const iso = addDays(opts.weekStartIso, i);
        if (fromISO(iso).getDay() === weekday) return iso;
      }
    }
    return null;
  }

  /* ---------- times ---------- */

  function hm(h, m) { return pad(h) + ':' + pad(m); }

  function toMinutes(t) { if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + m; }

  function displayTime(t, use24) {
    if (!t) return '';
    let [h, m] = t.split(':').map(Number);
    if (use24) return hm(h, m);
    const ap = h >= 12 ? 'pm' : 'am';
    h = h % 12 || 12;
    return h + ':' + pad(m) + ap;
  }

  function displayRange(start, end, use24) {
    if (!start) return '';
    return displayTime(start, use24) + (end ? ' - ' + displayTime(end, use24) : '');
  }

  /*
   * Parse "2:30pm to 3:30pm", "10:30-11:30", "3:00-4:45", "8am - 10am", "15:00".
   * Times with no am/pm are placed inside the teaching day (so 3:00 becomes 15:00).
   * opts: { dayStart: 'HH:MM', dayEnd: 'HH:MM' }
   */
  function parseTimeRange(text, opts) {
    opts = opts || {};
    const s = cleanText(text).toLowerCase();
    const re = /(\d{1,2})(?:\s*[:.]\s*(\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?/g;
    const found = [];
    let m;
    while ((m = re.exec(s)) && found.length < 2) {
      const h = +m[1], min = m[2] ? +m[2] : 0;
      if (h > 23 || min > 59) continue;
      if (!m[2] && !m[3]) {
        // a bare number counts only when it sits next to a range separator ("8-10")
        const around = s.slice(Math.max(0, m.index - 3), m.index + m[0].length + 4);
        if (!/[-–]|to/.test(around)) continue;
      }
      found.push({ h, min, ap: m[3] ? (m[3][0] === 'p' ? 'pm' : 'am') : null });
    }
    if (!found.length) return null;
    const startH = Math.floor((toMinutes(opts.dayStart || '08:00')) / 60);
    const endH = Math.ceil((toMinutes(opts.dayEnd || '17:00')) / 60);
    if (found[1] && found[1].ap && !found[0].ap) {
      // "2:30 - 3:30pm": first takes the second's suffix when that keeps the order
      const a = found[0], b = found[1];
      const a24 = conv(a.h, b.ap), b24 = conv(b.h, b.ap);
      if (a24 <= b24) a.ap = b.ap;
    }
    function conv(h, ap) { if (ap === 'pm') return h % 12 + 12; if (ap === 'am') return h % 12; return h; }
    const out = found.map((t) => {
      let h = t.h;
      if (t.ap) h = conv(h, t.ap);
      else if (h < startH && h + 12 <= Math.max(endH, 12) + 6) h += 12; // 3:00 -> 15:00
      return hm(h, t.min);
    });
    if (out[1] && toMinutes(out[1]) < toMinutes(out[0]) && !found[1].ap && toMinutes(out[1]) + 720 < 24 * 60) {
      const [h, mm] = out[1].split(':').map(Number);
      out[1] = hm(h + 12, mm);
    }
    return { start: out[0], end: out[1] || null };
  }

  function overlaps(aStart, aEnd, bStart, bEnd) {
    const a1 = toMinutes(aStart), a2 = toMinutes(aEnd || aStart) || a1 + 60;
    const b1 = toMinutes(bStart), b2 = toMinutes(bEnd || bStart) || b1 + 60;
    if (a1 == null || b1 == null) return false;
    return a1 < Math.max(b2, b1 + 1) && b1 < Math.max(a2, a1 + 1);
  }

  /* ---------- level ---------- */

  // "100lvl", "100L", "100 level", "Year 1" -> "100L" / "Year 1"
  function findLevel(text) {
    const s = cleanText(text);
    let m = /\b(\d{3})\s*(?:l|lvl|lv|level)\b/i.exec(s) || /\b(\d{3})l\b/i.exec(s);
    if (m) return { level: m[1] + 'L', rest: (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim() };
    m = /\b(year|yr|form|grade|class)\s*(\d{1,2})\b/i.exec(s);
    if (m) return { level: titleCase(m[1] === 'yr' ? 'year' : m[1]) + ' ' + m[2], rest: (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim() };
    return null;
  }

  // Sort helper for levels like 100L, 200L, Year 1 …
  function levelSortKey(l) { const n = parseInt(String(l).replace(/\D/g, ''), 10); return isNaN(n) ? 9999 : n; }

  // The built-in PDF fonts cover Western European letters only: map others to the nearest plain letter.
  const WINANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
  const PDF_MAP = { 'ı': 'i', 'İ': 'I', 'ş': 's', 'Ş': 'S', 'ğ': 'g', 'Ğ': 'G', 'ł': 'l', 'Ł': 'L', 'ő': 'o', 'ű': 'u', 'ć': 'c', 'ę': 'e', 'ą': 'a', 'ń': 'n', 'ś': 's', 'ź': 'z', 'ż': 'z', '≥': '>=', '≤': '<=', '→': '->', '✓': 'v' };
  function pdfSafe(s) {
    return String(s == null ? '' : s).replace(/[^\u0000-\u00FF]/g, (ch) => {
      if (WINANSI_EXTRA.includes(ch)) return ch;
      if (PDF_MAP[ch]) return PDF_MAP[ch];
      const base = ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
      return /^[\u0000-\u00FF]+$/.test(base) ? base : '?';
    });
  }

  function showFooter(s) { const c = root.ACAD_CONFIG; return !!(c && c.PREMIUM_ENFORCED && !(s && s.premium)); }
  // "Made with QualiDesk" footer on free-plan exports (Play Store build only).
  function pdfFooter(doc, s) {
    if (!showFooter(s)) return;
    const n = doc.getNumberOfPages(), w = doc.internal.pageSize.getWidth(), h = doc.internal.pageSize.getHeight();
    for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(130); doc.text(root.ACAD_CONFIG.FOOTER_TEXT, w - 10, h - 5, { align: 'right' }); doc.setTextColor(0); }
  }
  function docxFooters(D, s) {
    if (!showFooter(s)) return undefined;
    return { default: new D.Footer({ children: [new D.Paragraph({ alignment: D.AlignmentType.RIGHT, children: [new D.TextRun({ text: root.ACAD_CONFIG.FOOTER_TEXT, size: 14, color: '888888' })] })] }) };
  }

  root.AcadUtil = {
    pdfSafe, showFooter, pdfFooter, docxFooters,
    cleanText, norm, titleCase, escapeHtml, digits, similarity, uid,
    pad, toISO, fromISO, addDays, todayISO, weekStartOf, formatDate, longDate, dayName, rangeLabel, ordinal,
    parseDate, parseTimeRange, displayTime, displayRange, toMinutes, overlaps, findLevel, levelSortKey,
    MONTHS, DAYS
  };
})(typeof window !== 'undefined' ? window : globalThis);
