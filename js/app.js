/* QualiDesk – application (Phase 1: set-up, class rep register, weekly QA workflow, NCRs, weekly report, backup). */
(function () {
  'use strict';
  const U = window.AcadUtil, DB = window.AcadDB, P = window.AcadParser, R = window.AcadReports, N = window.AcadNCR, Q = window.AcadQA, CFG = window.ACAD_CONFIG;
  const esc = U.escapeHtml;
  let S = null; // settings
  const state = { week: null, review: null, sharedText: '', setupStep: 0, reportRows: {}, ncrFilter: 'open', selectedReps: new Set(), selectedNcrs: new Set(), regEdit: null };

  /* ---------- basics ---------- */
  function t(s) { const L = (window.ACAD_LANG || {})[(S && S.lang) || 'en'] || {}; return reporterText(L[s] || s); }
  function term(k) { return String((k === 'rep' && S ? R.reporterWord(S) : S && S.terms && S.terms[k]) || k).replace(/[<>"]/g, ''); }
  // The app's wording says "class rep"; swap in whoever sends this officer reports (course rep, lecturer, or "Reporter" for a mix).
  function reporterText(str) {
    if (!S || typeof str !== 'string' || !/class rep/i.test(str)) return str;
    const w = term('rep');
    if (/^class rep$/i.test(w)) return str;
    const lowerWord = w.split(' ').map((x) => (x.length > 1 && x === x.toUpperCase() ? x : x.toLowerCase())).join(' ');
    return str.replace(/\b(class rep)(s?)\b/gi, (m, a, pl) => {
      const plural = pl ? (/s$/i.test(w) ? '' : 's') : '';
      if (a === a.toUpperCase()) return (w + plural).toUpperCase();
      if (a[0] === 'C') return lowerWord.charAt(0).toUpperCase() + lowerWord.slice(1) + plural;
      return lowerWord + plural;
    });
  }
  function repTypes() { return R.reporterTypes(S); }
  function edu() { return Q.education(S); }
  function fmtOfRep(r) { return Q.getFormat(Q.formatOfRep(r, S), S) || Q.formats(S)[0]; }
  function stLabel(k, r) { return t(Q.statusLabel(k, r ? fmtOfRep(r) : null) || STATUS[k].label); }
  function remindText(r) { const f = fmtOfRep(r); return f && f.kind !== 'lecture' ? Q.messageFor(f) : S.reminderMessage + '\n\n' + templateMessage(); }
  function repType(r) { return R.typeOf(r, S); }
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  const main = () => $('#main');

  function toast(msg, ms) {
    const el = $('#toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('show'), ms || 2800);
  }

  let warnedAt = 0;
  window.addEventListener('qualidesk-save-failed', (e) => {
    if (Date.now() - warnedAt < 1500) return; // one message for one action
    warnedAt = Date.now();
    const full = e.detail && e.detail.name === 'QuotaExceededError';
    setTimeout(() => toast(t(full ? 'NOT SAVED. This phone’s storage is full. Free some space, then try again.' : 'NOT SAVED. Something went wrong. Please try again.'), 9000), 50);
  });

  async function saveSettings() { await DB.put('settings', S); }

  function fmt(iso) { return iso ? U.formatDate(iso, S.dateFormat) : ''; }
  function lines(text) { return String(text || '').split('\n').map((x) => x.trim()).filter(Boolean); }

  const libs = {};
  function loadScript(src) {
    if (libs[src]) return libs[src];
    libs[src] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.onload = resolve;
      s.onerror = () => { delete libs[src]; reject(new Error(t('Could not load the export tool. Connect to the internet once so it can be saved for offline use.'))); };
      document.head.appendChild(s);
    });
    return libs[src];
  }
  const need = {
    xlsx: () => loadScript('lib/xlsx.min.js'),
    pdf: async () => { await loadScript('lib/jspdf.umd.min.js'); await loadScript('lib/jspdf.plugin.autotable.min.js'); },
    docx: () => loadScript('lib/docx.min.js')
  };

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  // Share a file through the phone's share menu (WhatsApp, Gmail, Drive…); fall back to download.
  async function shareFile(blob, name, text) {
    try {
      const file = new File([blob], name, { type: blob.type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: name, text: text || '' });
        return 'shared';
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled';
    }
    download(blob, name);
    toast(t('Saved to your downloads'));
    return 'downloaded';
  }

  function waLink(phone, text) {
    let d = U.digits(phone);
    if (d && d.startsWith('0') && S.callingCode) d = U.digits(S.callingCode) + d.slice(1);
    return 'https://wa.me/' + d + '?text=' + encodeURIComponent(text);
  }

  function mailLink(to, subject, body) {
    return 'mailto:' + encodeURIComponent(to || '') + '?subject=' + encodeURIComponent(subject || '') + '&body=' + encodeURIComponent(body || '');
  }

  function templateMessage() {
    return S.template.fields.map((f, i) => (i + 1) + '. ' + f.label + ':').join('\n');
  }

  function parserCtx(weekStart, reps) {
    return {
      template: S.template.fields, noMissedPhrases: S.template.noMissed, aliases: S.aliases, departments: S.departments,
      reps, dateFormat: S.dateFormat, refYear: U.fromISO(weekStart).getFullYear(), weekStartIso: weekStart, dayStart: S.dayStart, dayEnd: S.dayEnd
    };
  }

  // lectures from the live schedules (Timetable) plus any simple schedule import
  async function scheduleRows(fromIso, toIso) {
    const imported = (await DB.all('schedule')).filter((x) => x.date >= fromIso && x.date <= toIso);
    let live = [];
    try { live = window.AcadSchedule ? window.AcadSchedule.lectureRows(await DB.all('postings'), fromIso, toIso, S) : []; } catch (e) { console.warn(e); }
    return imported.concat(live);
  }
  function sameLevel(a, b) {
    const da = U.digits(a), db = U.digits(b);
    return da && db ? da === db : U.norm(a) === U.norm(b);
  }

  async function activeReps() { return (await DB.all('reps')).filter((r) => !r.archived).sort(repSort); }
  function repSort(a, b) { return U.levelSortKey(a.level) - U.levelSortKey(b.level) || String(a.department || '').localeCompare(String(b.department || '')); }
  function repClass(r) { return [r.level, r.department, r.course].filter(Boolean).join(' ') || r.name || ''; }
  function repSortTyped(a, b) { const ty = repTypes(); return (ty.indexOf(repType(a)) - ty.indexOf(repType(b))) || repSort(a, b); }

  async function getWeek(id) { return (await DB.get('weeks', id)) || { id, statuses: {}, createdAt: new Date().toISOString() }; }
  function currentWeek() { return state.week || U.weekStartOf(U.todayISO(), S.weekStart); }

  const STATUS = {
    pending: { label: 'Pending', cls: 'chip-grey' },
    nomissed: { label: 'No missed lecture', cls: 'chip-green' },
    missed: { label: 'Missed lectures reported', cls: 'chip-amber' },
    notsubmitted: { label: 'Not submitted', cls: 'chip-red' }
  };

  /* ---------- layout & routing ---------- */
  const NAV = [
    ['#/', 'Home', '⌂'], ['collect', '', '✓'], ['#/ncrs', 'NCRs', '!'], ['#/report', 'Report', '▦'], ['#/timetable', 'Teaching', '▤'], ['#/settings', 'More', '≡']
  ];
  // How the officer works: 'reports' (people send them), 'inspections' (the officer does them) or 'both'
  const STYLES = [['reports', 'People send me reports', 'They send them on WhatsApp and I paste them in.'], ['inspections', 'I inspect places myself', 'I answer a checklist and get a score.'], ['both', 'Both', '']];
  function doesReports() { return S.workStyle !== 'inspections'; }
  function doesInspections() { return S.workStyle === 'inspections' || S.workStyle === 'both'; }
  function styleRadios(name) { return STYLES.map(([k, l, d]) => '<label class="radio card"><input type="radio" name="' + name + '" value="' + k + '"' + ((S.workStyle || 'reports') === k ? ' checked' : '') + '> <span>' + t(l) + (d ? '<br><span class="small muted">' + t(d) + '</span>' : '') + '</span></label>').join(''); }
  // Tabs that join two screens under one button of the bottom menu
  function tabs(group, active) {
    if (group === 'collect' && !(doesReports() && doesInspections())) return '';
    const list = group === 'collect' ? [['#/weekly', 'Reports'], ['#/inspections', 'Inspections']] : [['#/timetable', 'Lectures'], ['#/exams', 'Exams']];
    return '<div class="tabs">' + list.map(([h, l]) => '<a class="tab' + (h === active ? ' active' : '') + '" href="' + h + '"' + (h === active ? ' aria-current="page"' : '') + '>' + t(l) + '</a>').join('') + '</div>';
  }

  function renderNav(active) {
    const collect = doesReports() ? '#/weekly' : '#/inspections';
    if (active === '#/exams') active = '#/timetable';
    if (active === '#/weekly' || active === '#/inspections') active = collect;
    $('#nav').innerHTML = NAV.filter(([href]) => edu() || href !== '#/timetable').map((x) => (x[0] === 'collect' ? [collect, !doesInspections() ? 'Weekly' : doesReports() ? 'Checks' : 'Inspect', x[2]] : x)).map(([href, label, ico]) => '<a href="' + href + '" class="' + (active === href ? 'active' : '') + '"' + (active === href ? ' aria-current="page"' : '') + '><span class="ico" aria-hidden="true">' + ico + '</span><span>' + t(label) + '</span></a>').join('');
    $('#nav').hidden = !S.setupDone;
    const bh = window.AcadApp && window.AcadApp.hooks && window.AcadApp.hooks.brand;
    $('#brand').textContent = bh ? bh(S) : (S.institution.name ? 'QualiDesk · ' + S.institution.name : 'QualiDesk');
  }

  const routes = {
    '': dashboard, weekly, review, ncrs, ncr: ncrDetail, report, register, settings, setup, format: formatEditor
  };
  const navOf = { ncr: 'ncrs', review: 'weekly', register: 'settings', format: 'settings' };

  async function route() {
    if (!S.setupDone && !location.hash.startsWith('#/setup')) { location.hash = '#/setup'; return; }
    const parts = location.hash.replace(/^#\/?/, '').split('/');
    const name = parts[0] || '';
    const fn = routes[name] || dashboard;
    const navKey = '#/' + (navOf[name] || name);
    renderNav(navKey === '#/' ? '#/' : navKey);
    try {
      await fn(parts.slice(1));
    } catch (e) {
      console.error(e);
      main().innerHTML = '<div class="card error"><h2>' + t('Something went wrong') + '</h2><p>' + esc(e.message || e) + '</p><a class="btn" href="#/">' + t('Back to Home') + '</a></div>';
    }
    window.scrollTo(0, 0);
    // move screen-reader focus to the new screen (but not while typing)
    if (!document.activeElement || !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { try { main().focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }

  function weekPicker(id, weekStart) {
    const end = U.addDays(weekStart, 6);
    return '<div class="weekbar"><button class="btn small ghost" data-week="-7" aria-label="' + t('Previous week') + '">‹</button>' +
      '<label class="weeklabel"><span>' + esc(U.rangeLabel(weekStart, end)) + '</span><input type="date" id="' + id + '" value="' + weekStart + '" aria-label="' + t('Pick a date in the week') + '"></label>' +
      '<button class="btn small ghost" data-week="7" aria-label="' + t('Next week') + '">›</button></div>';
  }
  function bindWeekPicker(id, rerender) {
    $$('[data-week]').forEach((b) => b.onclick = () => { state.week = U.addDays(currentWeek(), +b.dataset.week); rerender(); });
    const inp = $('#' + id);
    if (inp) inp.onchange = () => { if (inp.value) { state.week = U.weekStartOf(inp.value, S.weekStart); rerender(); } };
  }

  /* ---------- dashboard ---------- */
  async function dashboard() {
    const wk = currentWeek();
    const reps = await activeReps();
    const week = await getWeek(wk);
    const counts = { pending: 0, nomissed: 0, missed: 0, notsubmitted: 0 };
    reps.forEach((r) => { counts[week.statuses[r.id] || 'pending']++; });
    const accounted = counts.nomissed + counts.missed + counts.notsubmitted;
    const ncrList = await DB.all('ncrs');
    const open = ncrList.filter((n) => n.status !== 'Closed');
    const overdue = open.filter(N.isOverdue);
    const notShared = open.filter((n) => !n.sharedAt);
    const backupDue = !S.lastBackup || (Date.now() - new Date(S.lastBackup).getTime()) > 7 * 864e5;
    const pct = reps.length ? Math.round(accounted / reps.length * 100) : 0;
    const reminders = [];
    if (doesReports() && counts.pending) reminders.push('<a href="#/weekly">' + counts.pending + ' ' + t(counts.pending === 1 ? 'class rep outstanding' : 'class reps outstanding') + '</a>');
    if (notShared.length) reminders.push('<a href="#/ncrs">' + notShared.length + ' ' + t(notShared.length === 1 ? 'NCR not yet shared with the HOD' : 'NCRs not yet shared with the HOD') + '</a>');
    if (overdue.length) reminders.push('<a href="#/ncrs">' + overdue.length + ' ' + t(overdue.length === 1 ? 'NCR overdue' : 'NCRs overdue') + '</a>');
    if (backupDue) reminders.push('<a href="#/settings/backup">' + t('Backup due – save a backup file') + '</a>');
    if (doesReports() && !reps.length) reminders.push('<a href="#/register">' + t('Add your class reps to start') + '</a>');
    const hooks = (window.AcadApp && window.AcadApp.hooks) || {};
    if (hooks.reminders) { try { reminders.push(...await hooks.reminders()); } catch (e) { console.warn(e); } }
    const extraCard = hooks.homeCard ? await hooks.homeCard() : '';

    const insCard = doesInspections() ? await window.AcadInspect.homeCard() : '';
    // shown once to people who used QualiDesk before inspections were added
    const offer = !S.workStyle ? '<div class="card"><h2>' + t('New: do your own inspections') + '</h2><p>' + t('Answer a ready-made checklist, get a score and raise NCRs for the problems.') + '</p><div class="grid2 tight"><button class="btn" id="ws-yes">' + t('Turn on') + '</button><button class="btn ghost" id="ws-no">' + t('No, thanks') + '</button></div><p class="small muted">' + t('You can change this later under More, How you work.') + '</p></div>' : '';

    main().innerHTML =
      '<h1>' + t(doesReports() ? 'This week' : 'Home') + '</h1>' + offer +
      (!doesReports() ? insCard : '<div class="card"><div class="muted">' + esc(U.rangeLabel(wk, U.addDays(wk, 6))) + '</div>' +
      '<div class="big">' + accounted + ' ' + t('of') + ' ' + reps.length + ' <span class="muted small">' + t('class reps accounted for') + '</span></div>' +
      '<div class="bar" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"><span style="width:' + pct + '%"></span></div>' +
      '<div class="chips"><span class="chip chip-green">' + counts.nomissed + ' ' + t('no missed') + '</span><span class="chip chip-amber">' + counts.missed + ' ' + t('missed') + '</span><span class="chip chip-red">' + counts.notsubmitted + ' ' + t('not submitted') + '</span><span class="chip chip-grey">' + counts.pending + ' ' + t('pending') + '</span></div>' +
      '<a class="btn block" href="#/weekly">' + t('Open weekly checklist') + '</a></div>' + insCard) +
      (reminders.length ? '<div class="card"><h2>' + t('Due') + '</h2><ul class="due">' + reminders.map((x) => '<li>' + x + '</li>').join('') + '</ul></div>' : '<div class="card"><p class="muted">' + t('Nothing due right now.') + '</p></div>') +
      '<div class="card"><h2>' + t('Non-conformance reports') + '</h2><div class="chips"><span class="chip chip-amber">' + open.length + ' ' + t('open') + '</span><span class="chip chip-red">' + overdue.length + ' ' + t('overdue') + '</span></div><a class="btn ghost block" href="#/ncrs">' + t('View NCRs') + '</a></div>' +
      extraCard +
      '';
    const chooseStyle = async (k) => { S.workStyle = k; await saveSettings(); await DB.log('How you work', k); renderNav('#/'); dashboard(); };
    if (offer) { $('#ws-yes').onclick = () => chooseStyle('both'); $('#ws-no').onclick = () => chooseStyle('reports'); }
    $$('.rem-report').forEach((a) => a.onclick = () => { if (a.dataset.week) state.week = a.dataset.week; if (a.dataset.anchor) state.rpAnchor = a.dataset.anchor; });
  }

  /* ---------- weekly checklist ---------- */
  async function weekly() {
    const wk = currentWeek();
    const reps = await activeReps();
    const week = await getWeek(wk);
    const lectures = (await DB.byIndex('lectures', 'weekStart', wk)).sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
    const findings = (await DB.byIndex('findings', 'weekStart', wk)).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const ncrMap = {}; (await DB.all('ncrs')).forEach((n) => { ncrMap[n.id] = n; });
    const usedFormats = Q.formats(S).filter((f) => repTypes().some((ty) => Q.formatOfType(ty, S) === f.id));
    const counts = { pending: 0, nomissed: 0, missed: 0, notsubmitted: 0 };
    reps.forEach((r) => counts[week.statuses[r.id] || 'pending']++);
    const accounted = reps.length - counts.pending;

    const multiType = repTypes().length > 1;
    let lastType = null;
    const repRows = reps.slice().sort(repSortTyped).map((r) => {
      const st = week.statuses[r.id] || 'pending';
      const head = multiType && repType(r) !== lastType ? '<li class="grouphead small strong">' + esc(repType(r)) + 's</li>' : '';
      lastType = repType(r);
      const n = lectures.filter((l) => l.repId === r.id).length;
      return head + '<li class="reprow">' +
        '<label class="check"><input type="checkbox" data-sel="' + r.id + '"' + (state.selectedReps.has(r.id) ? ' checked' : '') + ' aria-label="' + t('Select') + ' ' + esc(repClass(r)) + '"></label>' +
        '<div class="grow"><div class="strong">' + esc(repClass(r)) + '</div><div class="muted small">' + esc(r.name || '') + '</div>' +
        '<span class="chip ' + STATUS[st].cls + '">' + stLabel(st, r) + (st === 'missed' && n ? ' (' + n + ')' : '') + '</span></div>' +
        '<div class="rowactions"><select data-status="' + r.id + '" aria-label="' + t('Status') + '">' +
        Object.keys(STATUS).map((k) => '<option value="' + k + '"' + (k === st ? ' selected' : '') + '>' + stLabel(k, r) + '</option>').join('') + '</select>' +
        (st === 'pending' && r.phone ? '<a class="btn small ghost" target="_blank" rel="noopener" href="' + esc(waLink(r.phone, remindText(r))) + '">' + t('Remind') + '</a>' : '') +
        '</div></li>';
    }).join('');

    const lecRows = lectures.map((l) => {
      const r = reps.find((x) => x.id === l.repId);
      return '<li class="lecrow"><div class="grow"><div class="strong">' + esc(l.course || t('Course not stated')) + '</div>' +
        '<div class="muted small">' + esc(fmt(l.date)) + ' · ' + esc(U.displayRange(l.start, l.end, S.time24) || l.timeText || '') + ' · ' + esc(R.classLabel(l)) + ' · ' + esc(l.lecturer || '') + '</div>' +
        '<div class="muted small">' + t('Reported by') + ' ' + esc(r ? r.name || repClass(r) : '-') + '</div></div>' +
        '<button class="btn small ghost danger" data-dellec="' + l.id + '">' + t('Remove') + '</button></li>';
    }).join('');

    main().innerHTML =
      tabs('collect', '#/weekly') + '<h1>' + t('Weekly reports') + '</h1>' + weekPicker('wkdate', wk) +
      '<div class="card"><div class="big">' + accounted + ' ' + t('of') + ' ' + reps.length + ' <span class="muted small">' + t('class reps accounted for') + '</span></div>' +
      '<div class="bar"><span style="width:' + (reps.length ? Math.round(accounted / reps.length * 100) : 0) + '%"></span></div></div>' +

      '<div class="card"><h2>' + t('Paste class rep reports') + '</h2>' +
      '<p class="muted small">' + t('Copy one or many reports from WhatsApp and paste them here. Sender lines copied from WhatsApp help match each report to its class rep.') + (usedFormats.length > 1 ? ' ' + t('Reports in different formats can be pasted together; each is read with its own format.') : '') + '</p>' +
      '<textarea id="paste" rows="7" placeholder="1. DATE: …">' + esc(state.sharedText || '') + '</textarea>' +
      '<div class="grid2"><button class="btn" id="parse">' + t('Read reports') + '</button><button class="btn ghost" id="pasteclip">' + t('Paste from clipboard') + '</button></div></div>' +

      '<div class="card"><div class="cardhead"><h2>' + term('rep') + ' ' + t('checklist') + '</h2><a class="small" href="#/register">' + t('Edit register') + '</a></div>' +
      (reps.length ? '<div class="toolbar"><button class="btn small ghost" id="selall">' + t('Select all pending') + '</button><button class="btn small" id="ticknm">' + t('Tick selected: No missed lecture') + '</button></div>' +
        '<ul class="list">' + repRows + '</ul>' +
        '<button class="btn ghost block" id="marknot">' + t('Mark all still pending as Not submitted') + '</button>'
        : '<p>' + t('No class reps yet.') + ' <a href="#/register">' + t('Add class reps') + '</a></p>') + '</div>' +

      (edu() && (lectures.length || usedFormats.some((f) => f.kind === 'lecture')) ? '<div class="card"><h2>' + t('Missed lectures this week') + ' (' + lectures.length + ')</h2>' +
      (lectures.length ? '<ul class="list">' + lecRows + '</ul>' : '<p class="muted">' + t('None recorded yet.') + '</p>') + '</div>' : '') +
      (findings.length || usedFormats.some((f) => f.kind !== 'lecture') ? '<div class="card"><h2>' + t(edu() ? 'Other reports this week' : 'Reports this week') + ' (' + findings.length + ')</h2>' +
        (findings.length ? '<ul class="list">' + findings.map((fd) => {
          const fm = Q.getFormat(fd.formatId, S) || { name: fd.formatName || '', fields: [] }, r = reps.find((x) => x.id === fd.repId), n = fd.ncrId && ncrMap[fd.ncrId];
          return '<li class="lecrow"><div class="grow"><div class="strong">' + esc(Q.summary(fd, fm) || t('Report')) + '</div><div class="muted small">' + esc(fm.name) + ' · ' + esc(fmt(fd.date)) + ' · ' + t('Reported by') + ' ' + esc(r ? r.name || repClass(r) : '-') + '</div>' +
            (n ? '<a class="chip chip-amber small" href="#/ncr/' + n.id + '">' + esc(n.ref) + '</a>' : '<span class="chip chip-grey small">' + t('Logged') + '</span>') + '</div><button class="btn small ghost danger" data-delfd="' + fd.id + '">' + t('Remove') + '</button></li>';
        }).join('') + '</ul>' : '<p class="muted">' + t('None recorded yet.') + '</p>') + '</div>' : '') +
      '<a class="btn ghost block" href="#/report">' + t('Go to QA report') + '</a>' +

      (usedFormats.length ? usedFormats : Q.formats(S).slice(0, 1)).map((f) => '<details class="card"><summary>' + t('Report format to send') + ': ' + esc(f.name) + '</summary><pre class="pre">' + esc(f.kind === 'lecture' ? templateMessage() : Q.templateText(f)) + '</pre>' +
        '<div class="grid2"><button class="btn ghost" data-copytpl="' + f.id + '">' + t('Copy format') + '</button><button class="btn ghost" data-sharetpl="' + f.id + '">' + t('Share format') + '</button></div></details>').join('');

    bindWeekPicker('wkdate', weekly);
    $('#paste').oninput = (e) => { state.sharedText = e.target.value; };
    $('#pasteclip').onclick = async () => {
      try { const txt = await navigator.clipboard.readText(); $('#paste').value = ($('#paste').value ? $('#paste').value + '\n' : '') + txt; state.sharedText = $('#paste').value; }
      catch (e) { toast(t('Long-press the box and choose Paste instead.')); }
    };
    $('#parse').onclick = async () => {
      const text = $('#paste').value.trim();
      if (!text) { toast(t('Paste at least one report first.')); return; }
      await startReview(text, wk);
    };
    $$('[data-sel]').forEach((c) => c.onchange = () => { c.checked ? state.selectedReps.add(c.dataset.sel) : state.selectedReps.delete(c.dataset.sel); });
    $$('[data-status]').forEach((s) => s.onchange = async () => {
      week.statuses[s.dataset.status] = s.value; week.updatedAt = new Date().toISOString();
      (week.at = week.at || {})[s.dataset.status] = week.updatedAt;
      await DB.put('weeks', week); await DB.log('Status changed', s.value);
      weekly();
    });
    const selall = $('#selall');
    if (selall) selall.onclick = () => { reps.filter((r) => (week.statuses[r.id] || 'pending') === 'pending').forEach((r) => state.selectedReps.add(r.id)); weekly(); };
    const tick = $('#ticknm');
    if (tick) tick.onclick = async () => {
      if (!state.selectedReps.size) { toast(t('Select class reps first.')); return; }
      let n = 0;
      state.selectedReps.forEach((id) => { if (week.statuses[id] !== 'missed') { week.statuses[id] = 'nomissed'; (week.at = week.at || {})[id] = new Date().toISOString(); n++; } });
      state.selectedReps.clear();
      await DB.put('weeks', week); await DB.log('Ticked No missed lecture', n + ' reps');
      toast(n + ' ' + t('marked No missed lecture')); weekly();
    };
    const mk = $('#marknot');
    if (mk) mk.onclick = async () => {
      const pend = reps.filter((r) => (week.statuses[r.id] || 'pending') === 'pending');
      if (!pend.length) { toast(t('No class reps are pending.')); return; }
      if (!confirm(t('Mark') + ' ' + pend.length + ' ' + t('pending class reps as Not submitted?'))) return;
      pend.forEach((r) => { week.statuses[r.id] = 'notsubmitted'; });
      await DB.put('weeks', week); await DB.log('Marked Not submitted', pend.length + ' reps'); weekly();
    };
    $$('[data-dellec]').forEach((b) => b.onclick = async () => {
      if (!confirm(t('Remove this missed lecture? Its NCR is kept and can be deleted separately.'))) return;
      const lec = lectures.find((l) => l.id === b.dataset.dellec);
      await DB.del('lectures', lec.id);
      if (lec.repId && !lectures.some((l) => l.id !== lec.id && l.repId === lec.repId)) { week.statuses[lec.repId] = 'pending'; await DB.put('weeks', week); }
      if (lec.ncrId) toast(t('Its NCR is kept under NCRs.'));
      await DB.log('Missed lecture removed', lec.course || ''); weekly();
    });
    const fmtMsg = (id) => { const f = Q.getFormat(id, S); return f.kind === 'lecture' ? S.reminderMessage + '\n\n' + templateMessage() : Q.messageFor(f); };
    $$('[data-copytpl]').forEach((b) => b.onclick = async () => { const f = Q.getFormat(b.dataset.copytpl, S); try { await navigator.clipboard.writeText(f.kind === 'lecture' ? templateMessage() : Q.templateText(f)); toast(t('Copied')); } catch (e) { toast(t('Copy not available on this device')); } });
    $$('[data-delfd]').forEach((b) => b.onclick = async () => {
      if (!confirm(t('Remove this report? Its NCR, if any, is kept and can be deleted separately.'))) return;
      const fd = findings.find((x) => x.id === b.dataset.delfd);
      await DB.del('findings', fd.id);
      if (fd.repId && !findings.some((x) => x.id !== fd.id && x.repId === fd.repId) && !lectures.some((l) => l.repId === fd.repId)) { week.statuses[fd.repId] = 'pending'; await DB.put('weeks', week); }
      await DB.log('Report removed', fd.formatId); weekly();
    });
    $$('[data-sharetpl]').forEach((b) => b.onclick = async () => {
      const msg = fmtMsg(b.dataset.sharetpl);
      if (navigator.share) { try { await navigator.share({ text: msg }); } catch (e) { /* cancelled */ } }
      else window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank');
    });
  }

  /* ---------- review ---------- */
  async function startReview(text, wk) {
    const reps = await activeReps();
    const pctx = parserCtx(wk, reps);
    const routed = Q.route(text, { settings: S, reps, dateFormat: S.dateFormat, refYear: pctx.refYear, weekStartIso: wk });
    const items = (routed.lectureText ? P.parse(routed.lectureText, pctx) : []);
    const savedFd = await DB.byIndex('findings', 'weekStart', wk);
    routed.items.forEach((it) => {
      if (it.type === 'finding' && savedFd.some((x) => x.formatId === it.formatId && x.date === it.date && U.norm(JSON.stringify(x.fields)) === U.norm(JSON.stringify(it.fields)))) { it.flags.push('already-saved'); it.include = false; }
      items.push(it);
    });
    if (!items.length) { toast(t('No reports found. Check the text follows the numbered format.')); return; }
    const itemDates = items.map((x) => x.date).filter(Boolean).sort();
    const schedule = await scheduleRows(itemDates[0] || wk, itemDates[itemDates.length - 1] || U.addDays(wk, 6));
    const saved = await DB.byIndex('lectures', 'weekStart', wk);
    items.forEach((it) => {
      it.include = true;
      if (it.type !== 'missed') return;
      // fill gaps from the imported schedule
      if (schedule.length && it.date) {
        const sameDay = schedule.filter((x) => x.date === it.date);
        const f = it.fields;
        const match = sameDay.find((x) => (!it.start || U.overlaps(it.start, it.end, x.start, x.end)) &&
          ((f.department && U.norm(x.department) === U.norm(f.department)) || (f.programme && U.norm(x.department) === U.norm(f.programme)) || (f.level && sameLevel(x.level, f.level)) || (f.course && U.similarity(x.course, f.course) >= 0.5)));
        if (match) {
          if (!f.course || it.flags.includes('course-code')) { if (match.course) { f.course = match.course; it.flags = it.flags.filter((x) => x !== 'course' && x !== 'course-code'); it.filled = (it.filled || []).concat('course'); } }
          if (!f.lecturer && match.lecturer) { f.lecturer = match.lecturer; it.flags = it.flags.filter((x) => x !== 'lecturer'); it.filled = (it.filled || []).concat('lecturer'); }
          if (!f.venue && match.venue) { f.venue = match.venue; it.flags = it.flags.filter((x) => x !== 'venue'); it.filled = (it.filled || []).concat('venue'); }
          if (!it.start && match.start) { it.start = match.start; it.end = match.end; it.flags = it.flags.filter((x) => x !== 'time'); it.filled = (it.filled || []).concat('time'); }
        } else if (sameDay.length) it.flags.push('not-in-schedule');
      }
      const dup = saved.find((l) => l.date === it.date && (l.start === it.start || !it.start) && (U.norm(l.course) === U.norm(it.fields.course) || (l.repId && l.repId === it.repId)));
      if (dup) { it.flags.push('already-saved'); it.include = false; }
      if (it.flags.includes('duplicate')) it.include = false;
    });
    state.review = { week: wk, items, text };
    location.hash = '#/review';
  }

  const FLAG_TEXT = {
    description: 'Main detail missing',
    date: 'Date not understood', time: 'Time not understood', course: 'Course missing', 'course-code': 'Course code/title incomplete',
    lecturer: 'Lecturer missing', department: 'Department missing', venue: 'Venue missing', rep: 'Class rep not identified',
    'outside-week': 'Date is outside the selected week – it will be filed under its own week', duplicate: 'Repeated in this paste', 'already-saved': 'Already saved this week',
    'not-in-schedule': 'No matching lecture in the imported schedule'
  };

  async function review() {
    if (!state.review) { location.hash = '#/weekly'; return; }
    const reps = await activeReps();
    const { items, week } = state.review;
    const repOptions = (sel) => '<option value="">' + t('— choose class rep —') + '</option>' + reps.map((r) => '<option value="' + r.id + '"' + (r.id === sel ? ' selected' : '') + '>' + esc(repClass(r) + (r.name ? ' – ' + r.name : '')) + '</option>').join('');
    const fieldInput = (i, key, label, value, flagged) => '<label class="fld' + (flagged ? ' flagged' : '') + '"><span>' + esc(label) + '</span><input data-i="' + i + '" data-k="' + key + '" value="' + esc(value || '') + '"></label>';

    const cards = items.map((it, i) => {
      const flags = it.flags.map((f) => '<span class="chip chip-red small">' + t(FLAG_TEXT[f] || f) + '</span>').join('');
      const gf = it.formatId && Q.getFormat(it.formatId, S);
      const headText = gf ? esc(gf.name) + ' – ' + (it.type === 'nothing' ? t('Nothing to report') : gf.action === 'ncr' ? t('NCR will be raised') : t('Logged only')) : (it.type === 'nomissed' ? t('No missed lecture') : t('Missed lecture'));
      const head = '<div class="cardhead"><label class="check"><input type="checkbox" data-inc="' + i + '"' + (it.include ? ' checked' : '') + '> <strong>' + headText + '</strong></label>' +
        (it.sender ? '<span class="muted small">' + esc(it.sender) + '</span>' : '') + '</div>';
      const repSel = '<label class="fld' + (it.repId ? '' : ' flagged') + '"><span>' + term('rep') + '</span><select data-i="' + i + '" data-k="repId">' + repOptions(it.repId) + '</select></label>';
      if (it.type === 'nomissed' || it.type === 'nothing') return '<div class="card review">' + head + repSel + '<div class="chips">' + flags + '</div><pre class="pre small">' + esc(it.raw) + '</pre></div>';
      if (it.type === 'finding') {
        const di = Q.roleIndex(gf, 'date');
        return '<div class="card review">' + head + '<div class="chips">' + flags + '</div>' + repSel +
          '<label class="fld' + (it.flags.includes('date') || it.flags.includes('outside-week') ? ' flagged' : '') + '"><span>' + t('Date') + '</span><input type="date" data-i="' + i + '" data-k="date" value="' + esc(it.date || '') + '"></label>' +
          gf.fields.map((fl, j) => j === di ? '' : '<label class="fld' + (fl.role === 'description' && it.flags.includes('description') ? ' flagged' : '') + '"><span>' + esc(fl.label) + '</span><textarea rows="2" data-i="' + i + '" data-k="g.' + j + '">' + esc(it.fields[fl.label] || '') + '</textarea></label>').join('') +
          (gf.action !== 'ncr' ? '<label class="check small"><input type="checkbox" data-ncr="' + i + '"' + (it.forceNcr ? ' checked' : '') + '> ' + t('Raise an NCR for this one') + '</label>' : '') +
          '<details><summary class="small">' + t('Original text') + '</summary><pre class="pre small">' + esc(it.raw) + '</pre></details></div>';
      }
      const f = it.fields, has = (k) => it.flags.includes(k);
      return '<div class="card review">' + head + '<div class="chips">' + flags + (it.filled ? '<span class="chip chip-green small">' + t('Filled from schedule') + ': ' + esc(it.filled.join(', ')) + '</span>' : '') + '</div>' + repSel +
        '<div class="grid2">' +
        '<label class="fld' + (has('date') || has('outside-week') ? ' flagged' : '') + '"><span>' + t('Date') + '</span><input type="date" data-i="' + i + '" data-k="date" value="' + esc(it.date || '') + '"></label>' +
        '<div class="grid2 tight"><label class="fld' + (has('time') ? ' flagged' : '') + '"><span>' + t('Start') + '</span><input type="time" data-i="' + i + '" data-k="start" value="' + esc(it.start || '') + '"></label>' +
        '<label class="fld"><span>' + t('End') + '</span><input type="time" data-i="' + i + '" data-k="end" value="' + esc(it.end || '') + '"></label></div>' +
        fieldInput(i, 'f.course', t('Course code and title'), f.course, has('course') || has('course-code')) +
        fieldInput(i, 'f.lecturer', t('Lecturer'), f.lecturer, has('lecturer')) +
        fieldInput(i, 'f.venue', t('Venue'), f.venue, has('venue')) +
        fieldInput(i, 'f.faculty', term('faculty') + '/' + term('college'), f.faculty, false) +
        fieldInput(i, 'f.department', term('department'), f.department, has('department')) +
        fieldInput(i, 'f.level', term('level'), f.level, false) +
        fieldInput(i, 'f.programme', t('Programme (if different)'), f.programme, false) +
        fieldInput(i, 'f.remarks', t('Remarks'), f.remarks, false) +
        '</div>' +
        Object.keys(f.custom || {}).map((k) => fieldInput(i, 'c.' + k, k, f.custom[k], false)).join('') +
        '<details><summary class="small">' + t('Original text') + '</summary><pre class="pre small">' + esc(it.raw) + '</pre></details></div>';
    }).join('');

    const nMiss = items.filter((x) => x.type === 'missed').length, nNo = items.filter((x) => x.type === 'nomissed').length;
    const nFd = items.filter((x) => x.type === 'finding').length, nNothing = items.filter((x) => x.type === 'nothing').length;
    const counts = [nMiss ? nMiss + ' ' + t('missed lecture(s)') : '', nNo ? nNo + ' ' + t('"no missed lecture" reply(ies)') : '', nFd ? nFd + ' ' + t('other report(s)') : '', nNothing ? nNothing + ' ' + t('"nothing to report" reply(ies)') : ''].filter(Boolean).join(', ');
    main().innerHTML = '<h1>' + t('Check before saving') + '</h1><p class="muted">' + esc(U.rangeLabel(week, U.addDays(week, 6))) + ' · ' + counts + '</p>' +
      '<p class="small muted">' + t('Fields outlined in red need checking. Untick anything you do not want to save.') + '</p>' + cards +
      '<div class="sticky"><button class="btn ghost" id="cancelrev">' + t('Back') + '</button><button class="btn" id="saverev">' + t('Confirm and save') + '</button></div>';

    $$('[data-inc]').forEach((c) => c.onchange = () => { items[+c.dataset.inc].include = c.checked; });
    $$('[data-ncr]').forEach((c) => c.onchange = () => { items[+c.dataset.ncr].forceNcr = c.checked; });
    $$('[data-i]').forEach((el) => el.onchange = () => {
      const it = items[+el.dataset.i], k = el.dataset.k, v = el.value.trim();
      if (k.startsWith('g.')) { const gf = Q.getFormat(it.formatId, S); it.fields[gf.fields[+k.slice(2)].label] = v; return; }
      if (k.startsWith('f.')) it.fields[k.slice(2)] = v;
      else if (k.startsWith('c.')) it.fields.custom[k.slice(2)] = v;
      else it[k] = v || null;
      if (k === 'repId' && v) {
        const r = reps.find((x) => x.id === v);
        if (r && it.type === 'missed') { if (!it.fields.level) it.fields.level = r.level; if (!it.fields.department) it.fields.department = r.department; if (!it.fields.faculty) it.fields.faculty = r.faculty; }
      }
    });
    $('#cancelrev').onclick = () => { location.hash = '#/weekly'; };
    $('#saverev').onclick = () => confirmReview(reps);
  }

  async function confirmReview(reps) {
    const { items, week: wk } = state.review;
    const chosen = items.filter((x) => x.include);
    const missing = chosen.filter((x) => !x.repId);
    if (missing.length && !confirm(missing.length + ' ' + t('item(s) have no class rep chosen. Save them anyway? (They will not count towards class coverage.)'))) return;
    const noDate = chosen.filter((x) => x.type === 'missed' && !x.date);
    if (noDate.length) { toast(t('Enter the date for every missed lecture.')); return; }
    if (chosen.some((x) => x.type === 'finding' && !x.date)) { toast(t('Enter the date for every report.')); return; }
    const week = await getWeek(wk);
    const otherWeeks = {};
    const now = new Date().toISOString();
    const newLecs = [], newFds = [], ncrsFd = [];
    for (const it of chosen) {
      if (it.type === 'nomissed' || it.type === 'nothing') { if (it.repId && week.statuses[it.repId] !== 'missed') { week.statuses[it.repId] = 'nomissed'; (week.at = week.at || {})[it.repId] = now; } continue; }
      if (it.type === 'finding') {
        const gf = Q.getFormat(it.formatId, S);
        const lw = U.weekStartOf(it.date, S.weekStart);
        const fd = { id: U.uid(), formatId: it.formatId, formatName: gf.name, weekStart: lw, repId: it.repId || null, date: it.date, fields: Object.assign({}, it.fields), sender: it.sender || '', raw: it.raw, receivedAt: now, ncrId: null, term: S.currentTerm || S.session || '' };
        if (gf.action === 'ncr' || it.forceNcr) { const n = Q.ncrFor(fd, gf, reps, S); n.term = fd.term; fd.ncrId = n.id; ncrsFd.push(n); }
        newFds.push(fd);
        if (it.repId) {
          const target = lw === wk ? week : (otherWeeks[lw] || (otherWeeks[lw] = await getWeek(lw)));
          target.statuses[it.repId] = 'missed'; (target.at = target.at || {})[it.repId] = now;
        }
        continue;
      }
      const f = it.fields;
      const lw = U.weekStartOf(it.date, S.weekStart);
      newLecs.push({
        id: U.uid(), weekStart: lw, repId: it.repId || null, date: it.date, start: it.start || null, end: it.end || null, timeText: f.time || '',
        venue: f.venue || '', faculty: f.faculty || '', department: f.department || '', level: f.level || '', programme: f.programme || '',
        lecturer: f.lecturer || '', course: f.course || '', remarks: f.remarks || '', custom: f.custom || {}, sender: it.sender || '', raw: it.raw,
        receivedAt: now, ncrId: null, makeupDate: null, makeupStatus: 'pending', term: S.currentTerm || S.session || ''
      });
      if (it.repId) {
        if (lw === wk) { week.statuses[it.repId] = 'missed'; (week.at = week.at || {})[it.repId] = now; }
        else { const ow = otherWeeks[lw] || (otherWeeks[lw] = await getWeek(lw)); ow.statuses[it.repId] = 'missed'; (ow.at = ow.at || {})[it.repId] = now; }
      }
    }
    for (const ow of Object.values(otherWeeks)) { ow.updatedAt = now; await DB.put('weeks', ow); }
    // one NCR per missed lecture, or one per department for the week
    const ncrsNew = [];
    if (S.ncr.grouping === 'department') {
      const groups = {};
      newLecs.forEach((l) => { const k = U.norm(l.department) || 'none'; (groups[k] = groups[k] || []).push(l); });
      Object.values(groups).forEach((g) => { const n = N.create(g, reps, S); g.forEach((l) => { l.ncrId = n.id; }); ncrsNew.push(n); });
    } else {
      newLecs.forEach((l) => { const n = N.create([l], reps, S); l.ncrId = n.id; ncrsNew.push(n); });
    }
    week.updatedAt = now;
    ncrsNew.forEach((n) => { n.term = S.currentTerm || S.session || ''; });
    ncrsNew.push(...ncrsFd);
    if (newLecs.length) await DB.putMany('lectures', newLecs);
    if (newFds.length) await DB.putMany('findings', newFds);
    if (ncrsNew.length) await DB.putMany('ncrs', ncrsNew);
    await DB.put('weeks', week);
    await saveSettings();
    await DB.log('Reports saved', newLecs.length + ' missed lecture(s), ' + newFds.length + ' other report(s), ' + ncrsNew.length + ' NCR(s)');
    state.review = null; state.sharedText = '';
    toast([newLecs.length ? newLecs.length + ' ' + t('missed lecture(s) saved') : '', newFds.length ? newFds.length + ' ' + t('other report(s) saved') : '', ncrsNew.length ? ncrsNew.length + ' ' + t('NCR(s) created') : ''].filter(Boolean).join(', ') || t('Saved'));
    location.hash = ncrsNew.length ? '#/ncrs' : '#/weekly';
  }

  /* ---------- NCR list ---------- */
  async function ncrs() {
    const all = (await DB.all('ncrs')).sort((a, b) => (b.createdAt.slice(0, 16) + b.ref).localeCompare(a.createdAt.slice(0, 16) + a.ref));
    const f = state.ncrFilter;
    const list = all.filter((n) => f === 'all' || (f === 'open' && n.status !== 'Closed') || (f === 'overdue' && N.isOverdue(n)) || (f === 'notshared' && !n.sharedAt && n.status !== 'Closed') || (f === 'closed' && n.status === 'Closed'));
    const filters = [['open', 'Open & in progress'], ['notshared', 'Not shared'], ['overdue', 'Overdue'], ['closed', 'Closed'], ['all', 'All']];
    main().innerHTML = (edu() && doesReports() ? '<div class="tabs"><a class="tab active" href="#/ncrs">' + t('NCRs') + '</a><a class="tab" href="#/makeups">' + t('Makeup classes') + '</a></div>' : '') +
      '<h1>' + t('Non-conformance reports') + '</h1>' +
      '<div class="tabs">' + filters.map(([k, l]) => '<button class="tab' + (k === f ? ' active' : '') + '" data-f="' + k + '">' + t(l) + '</button>').join('') + '</div>' +
      (list.length ? '<div class="toolbar"><button class="btn small ghost" id="selallncr">' + t('Select all shown') + '</button><button class="btn small" id="pdfsel">' + t('PDF of selected') + '</button></div><ul class="list">' + list.map((n) => {
        const od = N.isOverdue(n);
        return '<li class="ncrrow"><label class="check"><input type="checkbox" data-ns="' + n.id + '"' + (state.selectedNcrs.has(n.id) ? ' checked' : '') + '></label>' +
          '<a class="grow" href="#/ncr/' + n.id + '"><div class="strong">' + esc(n.ref) + ' · ' + esc(n.fields.facultyDept) + '</div>' +
          '<div class="small">' + esc(n.fields.nonConformance.split('\n')[0]) + '</div>' +
          '<div class="chips"><span class="chip ' + (n.status === 'Closed' ? 'chip-green' : n.status === 'Open' ? 'chip-amber' : 'chip-blue') + '">' + esc(n.status) + '</span>' +
          '<span class="chip chip-grey">' + esc((S.escalation[n.fields.escalation] || {}).label || '') + '</span>' +
          (od ? '<span class="chip chip-red">' + t('Overdue') + '</span>' : '') +
          (n.sharedAt ? '<span class="chip chip-grey">' + t('Shared') + ' ' + esc(fmt(n.sharedAt.slice(0, 10))) + '</span>' : '<span class="chip chip-red">' + t('Not shared') + '</span>') +
          '</div></a></li>';
      }).join('') + '</ul>' : '<div class="card"><p class="muted">' + t('No NCRs in this list.') + '</p></div>');
    $$('[data-f]').forEach((b) => b.onclick = () => { state.ncrFilter = b.dataset.f; ncrs(); });
    $$('[data-ns]').forEach((c) => c.onchange = () => { c.checked ? state.selectedNcrs.add(c.dataset.ns) : state.selectedNcrs.delete(c.dataset.ns); });
    const sa = $('#selallncr'); if (sa) sa.onclick = () => { list.forEach((n) => state.selectedNcrs.add(n.id)); ncrs(); };
    const ps = $('#pdfsel'); if (ps) ps.onclick = async () => {
      const sel = all.filter((n) => state.selectedNcrs.has(n.id));
      if (!sel.length) { toast(t('Select NCRs first.')); return; }
      await exportNcr(sel, 'pdf', 'share');
    };
  }

  async function markShared(list, how) {
    const now = new Date().toISOString();
    for (const n of list) {
      n.sharedAt = n.sharedAt || now;
      n.shares = (n.shares || []).concat({ ts: now, how, level: (S.escalation[n.fields.escalation] || {}).label });
      n.history.push({ ts: now, action: 'Shared', detail: how });
      await DB.put('ncrs', n);
    }
    await DB.log('NCR shared', list.map((n) => n.ref).join(', ') + ' – ' + how);
  }

  async function exportNcr(list, kind, mode) {
    try {
      toast(t('Preparing file…'));
      let blob, name;
      if (kind === 'pdf') { await need.pdf(); blob = await N.pdfBlob(list, S); name = N.fileBase(list) + '.pdf'; }
      else {
        await need.docx();
        const custom = window.AcadApp.hooks.ncrDocx ? window.AcadApp.hooks.ncrDocx(list, S) : null;
        blob = custom ? await custom : await N.docxBlob(list, S); name = N.fileBase(list) + '.docx';
      }
      if (mode === 'download') { download(blob, name); return; }
      if (mode === 'print') { const url = URL.createObjectURL(blob); window.open(url, '_blank'); return; }
      const res = await shareFile(blob, name, list.length === 1 ? N.summaryText(list[0], S) : '');
      if (res === 'shared' || (res === 'downloaded' && confirm(t('Mark as shared with the HOD?')))) await markShared(list, kind.toUpperCase() + ' file');
    } catch (e) { console.error(e); toast(e.message || String(e), 5000); }
  }

  /* ---------- NCR detail ---------- */
  async function ncrDetail(params) {
    const n = await DB.get('ncrs', params[0]);
    if (!n) { location.hash = '#/ncrs'; return; }
    const L = S.ncr.labels, f = n.fields, v = f.verification || {};
    const contact = N.contactFor(n, S);
    const lecs = (await Promise.all((n.lectureIds || []).map((id) => DB.get('lectures', id)))).filter(Boolean);
    const ta = (k, label, val, rows) => '<label class="fld"><span>' + esc(label) + '</span><textarea data-nf="' + k + '" rows="' + (rows || 2) + '">' + esc(val || '') + '</textarea></label>';
    main().innerHTML = '<h1>' + esc(n.ref) + '</h1>' +
      '<div class="chips">' + (N.isOverdue(n) ? '<span class="chip chip-red">' + t('Overdue') + '</span>' : '') + (n.sharedAt ? '<span class="chip chip-grey">' + t('Shared') + ' ' + esc(fmt(n.sharedAt.slice(0, 10))) + '</span>' : '<span class="chip chip-red">' + t('Not shared yet') + '</span>') + '</div>' +
      '<div class="card">' +
      ta('facultyDept', L.facultyDept, f.facultyDept, 1) + ta('dateIdentified', L.dateIdentified, f.dateIdentified, 1) +
      ta('nonConformance', L.nonConformance, f.nonConformance, 3) + ta('evidence', L.evidence, f.evidence, 2) +
      ta('responsible', L.responsible, f.responsible, 1) +
      '<label class="fld"><span>' + esc(L.corrective) + '</span><input list="corr" data-nf="corrective" value="' + esc(f.corrective) + '"><datalist id="corr">' + S.ncr.correctiveActions.map((c) => '<option value="' + esc(c) + '">').join('') + '</datalist></label>' +
      '<label class="fld"><span>' + esc(L.target) + '</span><input type="date" data-nf="target" value="' + esc(f.target || '') + '"></label>' +
      '<label class="fld"><span>' + esc(L.escalation) + '</span><select data-nf="escalation">' + S.escalation.map((e, i) => '<option value="' + i + '"' + (i === f.escalation ? ' selected' : '') + '>' + esc(e.label) + '</option>').join('') + '</select></label>' +
      '<label class="fld"><span>' + esc(L.status) + '</span><select data-nf="status">' + S.ncr.statuses.map((s) => '<option' + (s === f.status ? ' selected' : '') + '>' + esc(s) + '</option>').join('') + '</select></label>' +
      Object.keys(n.extra || {}).map((k) => '<label class="fld"><span>' + esc(k) + '</span><input data-nx="' + esc(k) + '" value="' + esc(n.extra[k]) + '"></label>').join('') +
      '<fieldset><legend>' + esc(L.verification) + '</legend><div class="grid2">' +
      '<label class="fld"><span>' + t(n.kind === 'finding' ? 'Corrective action completed on' : 'Makeup class held on') + '</span><input type="date" data-nv="heldOn" value="' + esc(v.heldOn || '') + '"></label>' +
      '<label class="fld"><span>' + t('Verified by') + '</span><input data-nv="verifiedBy" value="' + esc(v.verifiedBy || '') + '"></label>' +
      '<label class="fld"><span>' + t('Date verified') + '</span><input type="date" data-nv="date" value="' + esc(v.date || '') + '"></label>' +
      '<label class="fld"><span>' + t('Notes') + '</span><input data-nv="notes" value="' + esc(v.notes || '') + '"></label></div></fieldset>' +
      '<button class="btn block" id="savencr">' + t('Save changes') + '</button></div>' +

      '<div class="card"><h2>' + t('Send') + '</h2><p class="small muted">' + t('Goes to') + ': ' + esc([contact.title, contact.name].filter(Boolean).join(' ') || t('no contact set')) + (contact.phone ? ' · ' + esc(contact.phone) : '') + (contact.email ? ' · ' + esc(contact.email) : '') +
      ' (<a href="#/settings/hods">' + t('edit contacts') + '</a>)</p>' +
      '<div class="grid2"><button class="btn" id="sharepdf">' + t('Share PDF') + '</button>' +
      '<a class="btn ghost" id="wamsg" target="_blank" rel="noopener" href="' + esc(waLink(contact.phone || '', N.summaryText(n, S))) + '">' + t('WhatsApp message') + '</a></div>' +
      '<details><summary class="small">' + t('More ways to send') + '</summary><div class="grid2"><button class="btn ghost" id="sharedocx">' + t('Share Word') + '</button>' +
      '<a class="btn ghost" id="mailmsg" href="' + esc(mailLink(contact.email, n.ref + ' – ' + S.ncr.title, N.summaryText(n, S))) + '">' + t('Email message') + '</a>' +
      '<button class="btn ghost" id="dlpdf">' + t('Download PDF') + '</button><button class="btn ghost" id="printpdf">' + t('Print') + '</button></div>' +
      '<p class="small muted">' + t('Tip: send the WhatsApp or email message, then share the PDF into the same chat or email.') + '</p>' +
      (!n.sharedAt ? '<button class="btn small ghost" id="markshared">' + t('Mark as shared') + '</button>' : '') + '</details></div>' +

      (N.isOverdue(n) && f.escalation < S.escalation.length - 1 ? '<div class="card warn"><p>' + t('This NCR passed its target date without closure.') + '</p><button class="btn" id="escalate">' + t('Escalate to') + ' ' + esc(S.escalation[f.escalation + 1].label) + '</button></div>' : '') +

      (lecs.length ? '<div class="card"><h2>' + t('Missed lecture(s)') + '</h2><ul class="list">' + lecs.map((l) => '<li><div class="strong">' + esc(l.course) + '</div><div class="small muted">' + esc(fmt(l.date)) + ' · ' + esc(U.displayRange(l.start, l.end, S.time24)) + ' · ' + esc(R.classLabel(l)) + ' · ' + esc(l.lecturer) + '</div><div class="small">' + t('Makeup') + ': ' + esc(t({ pending: 'To schedule', scheduled: 'Scheduled', held: 'Held', notheld: 'Not held', waived: 'Waived' }[l.makeupStatus || 'pending'])) + (l.makeupDate ? ' ' + esc(fmt(l.makeupDate)) : '') + '</div></li>').join('') + '</ul><a class="btn small ghost" href="#/makeups">' + t('Open makeup tracker') + '</a></div>' : '') +
      '<details class="card"><summary>' + t('History') + '</summary><ul class="list small">' + n.history.slice().reverse().map((h) => '<li>' + esc(new Date(h.ts).toLocaleString()) + ' – ' + esc(h.action) + (h.detail ? ': ' + esc(h.detail) : '') + '</li>').join('') + '</ul></details>' +
      '<button class="btn ghost danger block" id="delncr">' + t('Delete this NCR') + '</button>';

    async function collect() {
      const before = JSON.stringify([f.status, f.escalation]);
      $$('[data-nf]').forEach((el) => { f[el.dataset.nf] = el.dataset.nf === 'escalation' ? +el.value : el.value; });
      $$('[data-nx]').forEach((el) => { n.extra[el.dataset.nx] = el.value; });
      f.verification = f.verification || {};
      $$('[data-nv]').forEach((el) => { f.verification[el.dataset.nv] = el.value; });
      if (f.status === 'Closed' && !f.verification.date) f.verification.date = U.todayISO();
      n.status = f.status;
      if (JSON.stringify([f.status, f.escalation]) !== before) n.history.push({ ts: new Date().toISOString(), action: 'Updated', detail: 'Status ' + f.status + ', escalation ' + (S.escalation[f.escalation] || {}).label });
      // keep the linked lectures' makeup info in step
      for (const l of lecs) {
        if (f.verification.heldOn) { l.makeupDate = f.verification.heldOn; l.makeupStatus = f.status === 'Closed' ? 'held' : 'scheduled'; await DB.put('lectures', l); }
      }
      await DB.put('ncrs', n);
    }
    $('#savencr').onclick = async () => { await collect(); await DB.log('NCR updated', n.ref); toast(t('Saved')); ncrDetail(params); };
    $('#sharepdf').onclick = async () => { await collect(); exportNcr([n], 'pdf', 'share'); };
    $('#sharedocx').onclick = async () => { await collect(); exportNcr([n], 'docx', 'share'); };
    $('#dlpdf').onclick = async () => { await collect(); exportNcr([n], 'pdf', 'download'); };
    $('#printpdf').onclick = async () => { await collect(); exportNcr([n], 'pdf', 'print'); };
    $('#wamsg').onclick = () => { setTimeout(() => markShared([n], 'WhatsApp message'), 300); };
    $('#mailmsg').onclick = () => { setTimeout(() => markShared([n], 'Email message'), 300); };
    const ms = $('#markshared'); if (ms) ms.onclick = async () => { await markShared([n], 'Marked by hand'); ncrDetail(params); };
    const es = $('#escalate'); if (es) es.onclick = async () => {
      f.escalation += 1; n.sharedAt = null;
      n.history.push({ ts: new Date().toISOString(), action: 'Escalated', detail: S.escalation[f.escalation].label });
      await DB.put('ncrs', n); await DB.log('NCR escalated', n.ref + ' → ' + S.escalation[f.escalation].label);
      toast(t('Escalated. Share the updated form with') + ' ' + S.escalation[f.escalation].label); ncrDetail(params);
    };
    $('#delncr').onclick = async () => {
      if (!confirm(t('Delete this NCR permanently?'))) return;
      for (const l of lecs) { l.ncrId = null; await DB.put('lectures', l); }
      for (const id of n.findingIds || []) { const fd = await DB.get('findings', id); if (fd) { fd.ncrId = null; await DB.put('findings', fd); } }
      await DB.del('ncrs', n.id); await DB.log('NCR deleted', n.ref); location.hash = '#/ncrs';
    };
  }

  /* ---------- QA report: weekly, monthly, quarterly or annual ---------- */
  function currentPeriod() {
    const period = R.periodOf(S);
    if (period === 'weekly') return R.periodRange('weekly', currentWeek(), S);
    return R.periodRange(period, state.rpAnchor || U.todayISO(), S);
  }

  async function report() {
    const myHash = location.hash;
    const period = R.periodOf(S);
    const pr = currentPeriod();
    const today = U.todayISO();
    // longer reports stop at today so future days are not reported as "took place"
    const until = period !== 'weekly' && pr.to > today ? (today >= pr.from ? today : pr.from) : pr.to;
    const unit = R.rowUnit(S, period);
    const reps = await DB.all('reps');
    const weekIds = R.weeksIn(pr.from, until, S);
    const weeks = {};
    for (const w of weekIds) weeks[w] = await getWeek(w);
    const lectures = (await DB.all('lectures')).filter((l) => l.date >= pr.from && l.date <= until);
    const findings = (await DB.all('findings')).filter((x) => x.date >= pr.from && x.date <= until).sort((a, b) => a.date.localeCompare(b.date));
    const ncrList = await DB.all('ncrs');
    const inspections = window.AcadInspect.between(await DB.all('inspections'), pr.from, until);
    const schedule = edu() ? await scheduleRows(pr.from, until) : [];
    const formats = Q.formats(S);
    const lectureReps = reps.filter((r) => Q.formatOfRep(r, S) === 'lecture');
    const lectureMode = edu() && (lectures.length > 0 || lectureReps.some((r) => !r.archived));
    const ctx = { settings: S, period, from: pr.from, to: pr.to, until, label: pr.label, id: pr.id, unit, lectures, reps: lectureReps, allReps: reps, weeks, ncrs: ncrList, schedule, findings, formats, lectureMode, inspections,
      weekStart: weekIds[0] || pr.from, statuses: (weeks[weekIds[0]] || {}).statuses || {} };
    const key = pr.id + '|' + unit;
    if (!state.reportRows[key] || !state.reportRows[key].edited) state.reportRows[key] = lectureMode ? R.buildRows(ctx) : [];
    const rows = state.reportRows[key];
    const active = reps.filter((r) => !r.archived);
    const pendingIn = (w) => active.filter((r) => (weeks[w].statuses[r.id] || 'pending') === 'pending');
    const pending = period === 'weekly' ? pendingIn(pr.id) : [];
    const pendingWeeks = period === 'weekly' ? [] : weekIds.filter((w) => w <= today && pendingIn(w).length);
    const archive = (await DB.all('reports')).sort((x, y) => (y.generatedAt || '').localeCompare(x.generatedAt || '')).slice(0, 12);
    if (location.hash !== myHash) return; // the user moved on while a long period was loading
    const title = R.PERIOD_TITLE[period] + ' QA report';
    const months = U.MONTHS.map((m, i) => [i + 1, U.titleCase(m)]);
    const opt = (list, val) => list.map(([v, l]) => '<option value="' + v + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(t(l)) + '</option>').join('');

    const picker = period === 'weekly' ? weekPicker('rpdate', pr.from)
      : '<div class="weekbar"><button class="btn small ghost" data-per="-1" aria-label="' + t('Previous') + '">‹</button>' +
        '<label class="weeklabel"><span>' + esc(pr.label) + '</span><input type="date" id="rpdate" value="' + pr.from + '" aria-label="' + t('Pick a date in the period') + '"></label>' +
        '<button class="btn small ghost" data-per="1" aria-label="' + t('Next') + '">›</button></div>';

    main().innerHTML = '<h1>' + t(title) + '</h1>' +
      '<div class="card"><div class="grid2"><label class="fld"><span>' + t('Report to send') + '</span><select id="rp-period">' + opt(R.PERIODS.map((x) => [x, R.PERIOD_TITLE[x]]), period) + '</select></label>' +
      (period !== 'weekly' ? '<label class="fld"><span>' + t('One row per') + '</span><select id="rp-unit">' + opt([['day', 'Teaching day'], ['week', 'Week']], unit) + '</select></label>' : '') +
      (period === 'quarterly' || period === 'annual' ? '<label class="fld"><span>' + t('Year starts in') + '</span><select id="rp-ysm">' + opt(months, R.yearStartMonth(S)) + '</select></label>' : '') +
      '</div></div>' +
      picker +
      (until < pr.to ? '<p class="small muted">' + t('Covers up to today') + ' (' + esc(fmt(until)) + '). ' + t('Rebuild later to add the remaining days.') + '</p>' : '') +
      (pending.length ? '<div class="card warn"><p><strong>' + pending.length + ' ' + t('class rep(s) still pending') + ':</strong> ' + esc(pending.map(repClass).join(', ')) + '</p><p class="small">' + t('Mark them as Not submitted or follow up before you send the report.') + '</p><a class="btn small" href="#/weekly">' + t('Open checklist') + '</a></div>' : '') +
      (pendingWeeks.length ? '<div class="card warn"><p><strong>' + pendingWeeks.length + ' ' + t(pendingWeeks.length === 1 ? 'week still has pending class reps' : 'weeks still have pending class reps') + ':</strong></p><div class="toolbar">' + pendingWeeks.map((w) => '<a class="btn small ghost" href="#/weekly" data-gowk="' + w + '">' + esc(U.rangeLabel(w, U.addDays(w, 4))) + '</a>').join('') + '</div></div>' : '') +
      (lectureMode ? '<h2>' + t('Missed lectures') + '</h2><p class="small muted">' + t(unit === 'week' ? 'One row per week. Edit any sentence before exporting.' : 'One row per teaching day. Edit any sentence before exporting.') + '</p>' : '') +
      rows.map((r, i) => '<div class="card rprow' + (r.hasMissed ? ' missed' : '') + '"><div class="cardhead"><strong>' + r.sn + '. ' + esc(r.dateText || (U.dayName(r.date) + ' ' + fmt(r.date))) + '</strong><span class="muted small">' + esc(r.time) + '</span></div>' +
        '<div class="small muted">' + esc(r.level) + ' · ' + esc(r.department) + '</div>' +
        '<label class="fld"><span>' + t('Course code & name') + '</span><textarea data-rr="' + i + '" data-rk="course" rows="4">' + esc(r.course) + '</textarea></label>' +
        '<label class="fld"><span>' + t('Remarks') + '</span><textarea data-rr="' + i + '" data-rk="remarks" rows="4">' + esc(r.remarks) + '</textarea></label></div>').join('') +
      (lectureMode && !rows.length ? '<div class="card"><p class="muted">' + t('No teaching days in this period yet.') + '</p></div>' : '') +
      formats.filter((f) => f.kind !== 'lecture' && (findings.some((x) => x.formatId === f.id) || reps.some((r) => !r.archived && Q.formatOfRep(r, S) === f.id))).map((f) => {
        const list = findings.filter((x) => x.formatId === f.id);
        return '<div class="card"><h2>' + esc(f.name) + ' (' + list.length + ')</h2>' + (list.length ? '<ul class="list small">' + list.map((x) => {
          const n = x.ncrId && ncrList.find((y) => y.id === x.ncrId), r = reps.find((y) => y.id === x.repId);
          return '<li>' + esc(fmt(x.date)) + ' – ' + esc(Q.summary(x, f)) + (r ? ' <span class="muted">(' + esc(r.name || repClass(r)) + ')</span>' : '') + (n ? ' <a class="chip chip-amber" href="#/ncr/' + n.id + '">' + esc(n.ref) + ' · ' + esc(n.status) + '</a>' : '') + '</li>';
        }).join('') + '</ul>' : '<p class="muted small">' + t('Nothing reported in this period.') + '</p>') + '<p class="small muted">' + t('Listed on its own sheet in the Excel file.') + '</p></div>';
      }).join('') +
      (doesInspections() || inspections.length ? '<div class="card"><h2>' + t('Inspections') + ' (' + inspections.length + ')</h2>' + (inspections.length ? '<ul class="list small">' + inspections.map((x) => '<li><a class="lecrow plain" href="#/inspect/' + x.id + '"><span class="grow">' + esc(fmt(x.date)) + ' – ' + esc(x.name) + ' <span class="muted">(' + esc(x.place) + ')</span></span>' + window.AcadInspect.pctChip(x.score) + '</a></li>').join('') + '</ul>' : '<p class="muted small">' + t('None in this period.') + '</p>') + '</div>' : '') +
      '<div class="grid2"><button class="btn" id="xlshare">' + t('Export and share Excel') + '</button><button class="btn ghost" id="xldl">' + t('Download Excel') + '</button></div>' +
      (lectureMode ? '<button class="btn ghost block" id="rebuild">' + t('Rebuild sentences from saved data') + '</button>' : '') +
      '<div class="grid2"><a class="btn ghost" href="#/trends">' + t('Trends') + '</a><a class="btn ghost" href="#/pack">' + t('End-of-term pack') + '</a></div>' +
      (!doesReports() ? '' : '<label class="check small"><input type="checkbox" id="xsheets"' + (S.report.extraSheets !== false ? ' checked' : '') + '> ' + t('Include extra sheets (missed lectures, coverage, summary)') + '</label>') +
      (archive.length ? '<div class="card"><h2>' + t('Past reports') + '</h2><ul class="list">' + archive.map((x) => '<li class="lecrow"><div class="grow">' + esc(x.fileName) + '<div class="small muted">' + t('Generated') + ' ' + esc(new Date(x.generatedAt).toLocaleString()) + '</div></div><button class="btn small ghost" data-arch="' + esc(x.id) + '">' + t('Open') + '</button></li>').join('') + '</ul></div>' : '');

    if (period === 'weekly') bindWeekPicker('rpdate', report);
    else {
      $$('[data-per]').forEach((b) => b.onclick = () => { state.rpAnchor = R.shiftPeriod(period, pr.from, +b.dataset.per, S).from; report(); });
      $('#rpdate').onchange = (e) => { if (e.target.value) { state.rpAnchor = e.target.value; report(); } };
    }
    $('#rp-period').onchange = async (e) => {
      // keep roughly the same place in time when switching
      state.rpAnchor = period === 'weekly' ? pr.from : (until || pr.from);
      if (e.target.value === 'weekly') state.week = U.weekStartOf(state.rpAnchor, S.weekStart);
      S.report.period = e.target.value; await saveSettings(); await DB.log('Settings saved', 'report period ' + e.target.value); report();
    };
    const un = $('#rp-unit'); if (un) un.onchange = async (e) => { S.report.rowUnit = e.target.value; await saveSettings(); report(); };
    const ys = $('#rp-ysm'); if (ys) ys.onchange = async (e) => { S.report.yearStartMonth = +e.target.value; await saveSettings(); report(); };
    $$('[data-gowk]').forEach((a) => a.onclick = () => { state.week = a.dataset.gowk; });
    $$('[data-rr]').forEach((el) => el.oninput = () => { rows[+el.dataset.rr][el.dataset.rk] = el.value; rows.edited = true; });
    if ($('#rebuild')) $('#rebuild').onclick = () => { delete state.reportRows[key]; report(); };
    if ($('#xsheets')) $('#xsheets').onchange = async (e) => { S.report.extraSheets = e.target.checked; await saveSettings(); };
    const exportIt = async (mode) => {
      if (pending.length && !confirm(pending.length + ' ' + t('class rep(s) are still pending and will show as "No report received". Export anyway?'))) return;
      if (pendingWeeks.length && !confirm(pendingWeeks.length + ' ' + t('week(s) still have pending class reps. They will show as "No report received". Export anyway?'))) return;
      try {
        toast(t('Preparing file…'));
        await need.xlsx();
        const custom = window.AcadApp.hooks.reportBlob ? window.AcadApp.hooks.reportBlob(rows, ctx) : null;
        const blob = custom ? await custom : await R.workbookBlob(rows, ctx);
        const name = R.fileName(pr, S);
        await DB.put('reports', { id: pr.id, period, from: pr.from, unit, fileName: name, generatedAt: new Date().toISOString(), rows });
        await DB.log(title + ' exported', name);
        if (mode === 'share') await shareFile(blob, name, title + ' – ' + pr.label); else download(blob, name);
      } catch (e) { console.error(e); toast(e.message || String(e), 5000); }
    };
    $('#xlshare').onclick = () => exportIt('share');
    $('#xldl').onclick = () => exportIt('download');
    $$('[data-arch]').forEach((b) => b.onclick = async () => {
      const x = await DB.get('reports', b.dataset.arch);
      const per = x.period || 'weekly';
      if (per === 'weekly') state.week = x.from || x.id; else state.rpAnchor = x.from;
      if (S.report.period !== per) { S.report.period = per; await saveSettings(); }
      if (x.unit && per !== 'weekly') { S.report.rowUnit = x.unit; await saveSettings(); }
      const k = (per === 'weekly' ? (x.from || x.id) : x.id) + '|' + (per === 'weekly' ? 'day' : x.unit || R.rowUnit(S, per));
      state.reportRows[k] = x.rows; x.rows.edited = true; report();
    });
  }

  /* ---------- class rep register ---------- */
  async function register() {
    const all = (await DB.all('reps')).sort(repSort);
    const active = all.filter((r) => !r.archived), archived = all.filter((r) => r.archived);
    const limit = CFG.PREMIUM_ENFORCED ? CFG.FREE_LIMITS.reps : null;
    const e = state.regEdit;
    const types = repTypes();
    const form = e ? '<div class="card" id="repform"><h2>' + (e.id ? t('Edit class rep') : t('Add class rep')) + '</h2><div class="grid2">' +
      '<label class="fld"><span>' + t('Type') + '</span><select id="rp-type">' + types.concat(e.type && !types.includes(e.type) ? [e.type] : []).map((x) => '<option' + (x === (e.type || types[0]) ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></label>' +
      '<label class="fld"><span>' + t('Name') + '</span><input id="rp-name" value="' + esc(e.name || '') + '"></label>' +
      '<label class="fld"><span>' + t('Phone / WhatsApp') + '</span><input id="rp-phone" inputmode="tel" value="' + esc(e.phone || '') + '"></label>' +
      '<label class="fld"><span>' + t('Email (optional)') + '</span><input id="rp-email" type="email" value="' + esc(e.email || '') + '"></label>' +
      '<label class="fld"><span>' + term('faculty') + '/' + term('college') + '</span><input id="rp-faculty" list="dl-fac" value="' + esc(e.faculty || '') + '"></label>' +
      '<label class="fld"><span>' + term('department') + ' / ' + t('programme') + '</span><input id="rp-dept" list="dl-dept" value="' + esc(e.department || '') + '"></label>' +
      '<label class="fld"><span>' + term('level') + '</span><input id="rp-level" list="dl-level" value="' + esc(e.level || '') + '"></label>' +
      '<label class="fld"><span>' + t('Course or unit (optional)') + '</span><input id="rp-course" value="' + esc(e.course || '') + '" placeholder="' + t('e.g. CHP 401, or leave blank') + '"></label>' +
      '<label class="fld"><span>' + t('Assistant rep (optional)') + '</span><input id="rp-asst" value="' + esc(e.assistant || '') + '"></label>' +
      '<label class="fld"><span>' + t('Assistant phone') + '</span><input id="rp-asstphone" inputmode="tel" value="' + esc(e.assistantPhone || '') + '"></label>' +
      '<label class="fld"><span>' + t('Active from') + '</span><input type="date" id="rp-from" value="' + esc(e.activeFrom || '') + '"></label></div>' +
      '<datalist id="dl-dept">' + S.departments.map((d) => '<option value="' + esc(d) + '">').join('') + '</datalist>' +
      '<datalist id="dl-level">' + S.levels.map((d) => '<option value="' + esc(d) + '">').join('') + '</datalist>' +
      '<datalist id="dl-fac">' + [S.institution.college, S.institution.faculty].filter(Boolean).map((d) => '<option value="' + esc(d) + '">').join('') + '</datalist>' +
      (e.id ? '<label class="check small"><input type="checkbox" id="rp-handover"> ' + t('This is a new rep taking over the same class (keeps the old rep in history)') + '</label>' : '') +
      '<div class="grid2"><button class="btn ghost" id="rp-cancel">' + t('Cancel') + '</button><button class="btn" id="rp-save">' + t('Save') + '</button></div></div>' : '';

    main().innerHTML = '<h1>' + term('rep') + ' ' + t('register') + '</h1>' +
      '<p class="muted small">' + active.length + ' ' + t('active') + (limit ? ' · ' + t('free limit') + ' ' + limit : '') + '. ' + t('Everyone listed here is expected to report each week, so weekly coverage is complete.') + ' <a href="#/settings/reporters">' + t('Change who sends you reports') + '</a></p>' + form +
      (!e ? '<div class="grid2"><button class="btn" id="addrep">' + t('Add class rep') + '</button><label class="btn ghost filebtn">' + t('Import Excel/CSV') + '<input type="file" id="repimport" accept=".xlsx,.xls,.csv" hidden></label></div>' +
        '<p class="small muted">' + t('Import columns (any order): Type, Name, Phone, Email, Faculty, Department, Level, Course, Assistant, Assistant phone.') + '</p>' : '') +
      '<ul class="list">' + active.slice().sort(repSortTyped).map((r) => '<li class="lecrow"><div class="grow"><div class="strong">' + esc(repClass(r)) + (types.length > 1 ? ' <span class="chip chip-grey">' + esc(repType(r)) + '</span>' : '') + '</div><div class="small muted">' + esc(r.name || '') + (r.phone ? ' · ' + esc(r.phone) : '') + (r.assistant ? ' · ' + t('Asst') + ': ' + esc(r.assistant) : '') + '</div></div>' +
        '<button class="btn small ghost" data-edit="' + r.id + '">' + t('Edit') + '</button><button class="btn small ghost danger" data-arc="' + r.id + '">' + t('Archive') + '</button></li>').join('') + '</ul>' +
      (archived.length ? '<details class="card"><summary>' + t('Archived reps') + ' (' + archived.length + ')</summary><ul class="list">' + archived.map((r) => '<li class="lecrow"><div class="grow">' + esc(repClass(r)) + ' – ' + esc(r.name || '') + '<div class="small muted">' + t('Archived') + ' ' + esc(fmt((r.activeTo || '').slice(0, 10))) + '</div></div><button class="btn small ghost" data-unarc="' + r.id + '">' + t('Restore') + '</button></li>').join('') + '</ul></details>' : '');

    const add = $('#addrep');
    if (add) add.onclick = () => {
      if (limit && active.length >= limit) { toast(t('The free plan allows') + ' ' + limit + ' ' + t('class reps.')); return; }
      state.regEdit = {}; register();
    };
    $$('[data-edit]').forEach((b) => b.onclick = () => { state.regEdit = Object.assign({}, all.find((r) => r.id === b.dataset.edit)); register(); });
    $$('[data-arc]').forEach((b) => b.onclick = async () => {
      const r = all.find((x) => x.id === b.dataset.arc);
      if (!confirm(t('Archive') + ' ' + repClass(r) + '?')) return;
      r.archived = true; r.activeTo = U.todayISO(); await DB.put('reps', r); await DB.log('Rep archived', r.name); register();
    });
    $$('[data-unarc]').forEach((b) => b.onclick = async () => { const r = all.find((x) => x.id === b.dataset.unarc); r.archived = false; r.activeTo = ''; await DB.put('reps', r); register(); });
    const cancel = $('#rp-cancel'); if (cancel) cancel.onclick = () => { state.regEdit = null; register(); };
    const save = $('#rp-save');
    if (save) save.onclick = async () => {
      const val = (id) => $('#' + id).value.trim();
      const rec = { type: $('#rp-type').value, name: val('rp-name'), phone: val('rp-phone'), email: val('rp-email'), faculty: val('rp-faculty'), department: val('rp-dept'), level: val('rp-level'), course: val('rp-course'), assistant: val('rp-asst'), assistantPhone: val('rp-asstphone'), activeFrom: val('rp-from') };
      if (!rec.name && !rec.department && !rec.level && !rec.course) { toast(t('Enter a name, or the department, level or course.')); return; }
      const handover = $('#rp-handover') && $('#rp-handover').checked;
      if (e.id && handover) {
        const old = all.find((r) => r.id === e.id);
        old.archived = true; old.activeTo = U.todayISO(); old.replacedBy = null;
        const nu = Object.assign({ id: U.uid(), archived: false, previousRepId: old.id, activeFrom: rec.activeFrom || U.todayISO() }, rec);
        old.replacedBy = nu.id;
        await DB.put('reps', old); await DB.put('reps', nu);
        // the new rep takes over this week's status for the class
        const wk = await getWeek(currentWeek());
        if (wk.statuses[old.id]) { wk.statuses[nu.id] = wk.statuses[old.id]; await DB.put('weeks', wk); }
        await DB.log('Rep handover', old.name + ' → ' + nu.name);
      } else {
        await DB.put('reps', Object.assign({ id: e.id || U.uid(), archived: false }, e, rec));
        await DB.log(e.id ? 'Rep edited' : 'Rep added', rec.name);
      }
      state.regEdit = null; register();
    };
    const imp = $('#repimport');
    if (imp) imp.onchange = async () => {
      const file = imp.files[0]; if (!file) return;
      try {
        const rows = await readSheet(file);
        const added = importReps(rows);
        if (!added.length) { toast(t('No rows found. Check the column headings.')); return; }
        if (limit && active.length + added.length > limit) { toast(t('The free plan allows') + ' ' + limit + ' ' + t('class reps.')); return; }
        await DB.putMany('reps', added); await DB.log('Reps imported', added.length + ''); toast(added.length + ' ' + t('class reps imported')); register();
      } catch (err) { toast(err.message || String(err), 5000); }
    };
  }

  async function readSheet(file) {
    await need.xlsx();
    const buf = await file.arrayBuffer();
    const wb = window.XLSX.read(buf, { type: 'array', cellDates: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return window.XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false });
  }

  function headerIndex(head, patterns) {
    const h = head.map((x) => U.norm(x));
    for (const p of patterns) { const i = h.findIndex((x) => p.test(x)); if (i >= 0) return i; }
    return -1;
  }

  function importReps(rows) {
    if (!rows.length) return [];
    const head = rows[0];
    const idx = {
      asstphone: headerIndex(head, [/assist.*(phone|whatsapp|number|tel)/]),
      asst: headerIndex(head, [/^assist/, /deputy/]),
      phone: headerIndex(head, [/^(phone|whatsapp|mobile|tel|number|contact)/, /phone|whatsapp|mobile/]),
      name: headerIndex(head, [/^(rep )?name$/, /class rep|course rep|rep name|^name/]),
      email: headerIndex(head, [/e ?mail/]),
      faculty: headerIndex(head, [/faculty|college|school/]),
      dept: headerIndex(head, [/department|dept|programme|program/]),
      level: headerIndex(head, [/^level|^class$|^year|level/]),
      type: headerIndex(head, [/^(type|role|category|reporter type|position)$/]),
      course: headerIndex(head, [/^(course|unit|subject|course code)/])
    };
    if (idx.asst === idx.asstphone) idx.asst = headerIndex(head, [/^assistant( rep)?( name)?$/]);
    return rows.slice(1).filter((r) => r.some((c) => String(c).trim())).map((r) => {
      const g = (k) => (idx[k] >= 0 ? U.cleanText(r[idx[k]]).trim() : '');
      const typeIn = g('type'), known = repTypes().find((x) => U.norm(x) === U.norm(typeIn));
      return { id: U.uid(), archived: false, type: known || typeIn || repTypes()[0], course: g('course'), name: g('name'), phone: g('phone'), email: g('email'), faculty: g('faculty'), department: g('dept'), level: g('level'), assistant: g('asst'), assistantPhone: g('asstphone'), activeFrom: '' };
    }).filter((r) => r.name || r.department || r.level);
  }

  /* ---------- restore a backup file (Backup page and the set-up screen) ---------- */
  async function restoreBackup(f, password) {
    if (!f) return false;
    try {
      const payload = JSON.parse(await f.text());
      if (!['QualiDesk', 'AcadDesk'].includes(payload.app)) throw new Error(t('This is not a QualiDesk backup file.')); // AcadDesk = the earlier name
      let data = payload.data;
      if (payload.encrypted) {
        if (!password) password = prompt(t('This backup is protected with a password. Enter it to restore:')) || '';
        if (!password) return false;
        data = JSON.parse(await decrypt(payload, password));
      }
      if (!confirm(t('Replace all data in the app with this backup from') + ' ' + new Date(payload.createdAt).toLocaleString() + '?')) return false;
      await DB.importAll(data);
      S = await DB.get('settings', 'main');
      await DB.log('Backup restored', payload.createdAt);
      toast(t('Backup restored'));
      // reload so the restored settings are brought up to date and every screen starts fresh
      location.hash = '#/'; setTimeout(() => location.reload(), 600);
      return true;
    } catch (err) { toast(err.name === 'OperationError' ? t('Wrong password.') : (err.message || String(err)), 5000); return false; }
  }

  /* ---------- report format editor ---------- */
  async function formatEditor(params) {
    const f = (S.formats || []).find((x) => x.id === params[0]);
    if (!f) { location.hash = '#/settings/formats'; return; }
    const roleSel = (j, val) => '<select data-fr="' + j + '" aria-label="' + t('What this item holds') + '">' + Q.ROLES.map(([k, l]) => '<option value="' + k + '"' + (k === (val || '') ? ' selected' : '') + '>' + esc(t(l)) + '</option>').join('') + '</select>';
    const users = repTypes().filter((ty) => Q.formatOfType(ty, S) === f.id);
    main().innerHTML = '<a class="back" href="#/settings/formats">‹ ' + t('Report formats') + '</a><h1>' + esc(f.name) + '</h1>' +
      '<div class="card"><label class="fld"><span>' + t('Name of the report') + '</span><input id="fe-name" value="' + esc(f.name) + '"></label>' +
      '<p class="small muted">' + t('Used by') + ': ' + esc(users.join(', ') || t('no type yet – choose it under Who sends you reports')) + '</p>' +
      '<label class="fld"><span>' + t('When a report shows a problem') + '</span><select id="fe-action"><option value="ncr"' + (f.action === 'ncr' ? ' selected' : '') + '>' + t('Raise an NCR (with escalation)') + '</option><option value="log"' + (f.action !== 'ncr' ? ' selected' : '') + '>' + t('Only log it in the QA report') + '</option></select></label>' +
      '<label class="fld"><span>' + t('Corrective action written on the NCR') + '</span><input id="fe-corr" value="' + esc(f.corrective || '') + '"></label></div>' +
      '<div class="card"><h2>' + t('Items in the format') + '</h2><p class="small muted">' + t('One item per row, in the order reporters should write them. Say what each item holds so the app can fill the NCR: mark one item as the Date and one as What happened.') + '</p>' +
      '<ol class="tpl" id="fe-fields">' + f.fields.map((x, j) => '<li><div class="grid2 tight"><input data-fl="' + j + '" value="' + esc(x.label) + '" aria-label="' + t('Item') + ' ' + (j + 1) + '">' + roleSel(j, x.role) + '</div>' +
        '<div class="toolbar"><button class="btn small ghost" data-fup="' + j + '"' + (j ? '' : ' disabled') + '>↑</button><button class="btn small ghost" data-fdn="' + j + '"' + (j < f.fields.length - 1 ? '' : ' disabled') + '>↓</button><button class="btn small ghost danger" data-fdel="' + j + '">' + t('Remove') + '</button></div></li>').join('') + '</ol>' +
      '<button class="btn ghost block" id="fe-addf">' + t('Add an item') + '</button></div>' +
      '<div class="card"><label class="fld"><span>' + t('Replies that mean "nothing to report" (one per line)') + '</span><textarea id="fe-nothing" rows="4">' + esc((f.nothing || []).join('\n')) + '</textarea></label>' +
      '<label class="fld"><span>' + t('Message sent with the format') + '</span><textarea id="fe-msg" rows="3">' + esc(f.message || '') + '</textarea></label>' +
      '<details><summary class="small">' + t('Preview') + '</summary><pre class="pre">' + esc(Q.messageFor(f)) + '</pre></details></div>' +
      '<div class="grid2"><button class="btn ghost danger" id="fe-del">' + t('Delete format') + '</button><button class="btn" id="fe-save">' + t('Save') + '</button></div>';
    const collect = () => {
      f.name = v('fe-name') || f.name; f.action = $('#fe-action').value; f.corrective = v('fe-corr');
      f.fields = $$('[data-fl]').map((inp) => ({ label: inp.value.trim(), role: $('[data-fr="' + inp.dataset.fl + '"]').value })).filter((x) => x.label);
      f.nothing = lines(v('fe-nothing')); f.message = $('#fe-msg').value.trim();
    };
    const move = (j, d) => { collect(); const a = f.fields; [a[j], a[j + d]] = [a[j + d], a[j]]; formatEditor(params); };
    $$('[data-fup]').forEach((b) => b.onclick = () => move(+b.dataset.fup, -1));
    $$('[data-fdn]').forEach((b) => b.onclick = () => move(+b.dataset.fdn, 1));
    $$('[data-fdel]').forEach((b) => b.onclick = () => { collect(); f.fields.splice(+b.dataset.fdel, 1); formatEditor(params); });
    $('#fe-addf').onclick = () => { collect(); f.fields.push({ label: 'NEW ITEM', role: '' }); formatEditor(params); };
    $('#fe-save').onclick = async () => {
      collect();
      if (!f.fields.length) { toast(t('Add at least one item.')); return; }
      if (f.fields.filter((x) => x.role === 'date').length > 1) { toast(t('Only one item can be the Date.')); return; }
      await saveSettings(); await DB.log('Report format saved', f.name); toast(t('Saved')); formatEditor(params);
    };
    $('#fe-del').onclick = async () => {
      const n = (await DB.byIndex('findings', 'formatId', f.id)).length;
      if (!confirm(t('Delete this format?') + (n ? ' ' + n + ' ' + t('saved report(s) in it stay in the app and in past reports.') : '') + (users.length ? ' ' + t('Types using it will move to another format:') + ' ' + users.join(', ') : ''))) return;
      S.formats = S.formats.filter((x) => x.id !== f.id);
      Object.keys(S.typeFormat || {}).forEach((k) => { if (S.typeFormat[k] === f.id) delete S.typeFormat[k]; });
      await saveSettings(); await DB.log('Report format deleted', f.name); location.hash = '#/settings/formats';
    };
  }

  /* ---------- settings ---------- */
  const SETTINGS_SECTIONS = [
    ['institution', 'Institution and officer'], ['reporters', 'Who sends you reports'], ['terms', 'Terminology'], ['regional', 'Regional settings and teaching hours'],
    ['lists', 'Departments, levels, teaching sites, holidays'], ['aliases', 'Name aliases'], ['hods', 'HOD directory'],
    ['escalation', 'Escalation ladder'], ['halls', 'Exam halls and capacities'], ['formats', 'Report formats'], ['template', 'Missed lecture report format'], ['ncr', 'NCR form'],
    ['schedule', 'Simple schedule import (for matching)'], ['backup', 'Backup and restore'], ['log', 'Activity log'], ['about', 'Privacy, data and about']
  ];

  const EDU_ONLY = ['halls', 'schedule', 'template'];
  // The More screen: everyday items first, the rest folded into groups
  const MORE_TOP = ['hods', 'backup', 'modules'];
  const MORE_GROUPS = [
    ['Your organisation', ['institution', 'workspaces', 'terms', 'regional', 'lists', 'halls', 'rollover', 'schedule']],
    ['Reports and NCRs', ['reporters', 'formats', 'template', 'ncr', 'escalation', 'aliases', 'templates2', 'reminders']],
    ['App and privacy', ['lock', 'accessibility', 'plan', 'about']]
  ];
  async function settings(params) {
    const sec = params[0];
    if (!sec) {
      const label = {}; SETTINGS_SECTIONS.forEach(([k, l]) => { label[k] = l; });
      const skip = new Set(['analytics', 'log']); // analytics is on the Report screen; the log is under Privacy, data and about
      if (!edu()) EDU_ONLY.forEach((k) => skip.add(k));
      if (!CFG.PREMIUM_ENFORCED) skip.add('plan');
      if (!doesReports()) ['reporters', 'formats', 'template', 'aliases'].forEach((k) => skip.add(k));
      if (!(await DB.all('schedule')).length) skip.add('schedule'); // replaced by the Teaching timetable
      const li = (href, l) => '<li><a href="' + href + '">' + t(l) + '<span aria-hidden="true">›</span></a></li>';
      const items = (keys) => keys.filter((k) => label[k] && !skip.has(k)).map((k) => li('#/settings/' + k, label[k])).join('');
      const placed = new Set(MORE_TOP.concat(...MORE_GROUPS.map((g) => g[1])));
      const rest = SETTINGS_SECTIONS.map(([k]) => k).filter((k) => !placed.has(k));
      main().innerHTML = '<h1>' + t('More') + '</h1><div class="card"><ul class="list menu">' +
        (doesReports() ? li('#/register', term('rep') + ' ' + t('register')) : '') + (doesInspections() ? li('#/inspect-new', 'Checklists') : '') + items(MORE_TOP) + '</ul></div>' +
        MORE_GROUPS.map(([title, keys], i) => { const h = items(i === MORE_GROUPS.length - 1 ? keys.concat(rest) : keys); return h ? '<details class="card"><summary>' + t(title) + '</summary><ul class="list menu">' + h + '</ul></details>' : ''; }).join('') +
        '<p class="small muted center">QualiDesk ' + esc(CFG.APP_VERSION) + '</p>';
      return;
    }
    const fn = SETTINGS_FORMS[sec];
    if (!fn) { location.hash = '#/settings'; return; }
    const title = (SETTINGS_SECTIONS.find((x) => x[0] === sec) || [, ''])[1];
    main().innerHTML = '<a class="back" href="#/settings">‹ ' + t('More') + '</a><h1>' + t(title) + '</h1><div id="sform"></div>';
    await fn($('#sform'));
  }

  function inp(id, label, value, attrs) { return '<label class="fld"><span>' + esc(label) + '</span><input id="' + id + '" value="' + esc(value == null ? '' : value) + '" ' + (attrs || '') + '></label>'; }
  function area(id, label, value, rows, hint) { return '<label class="fld"><span>' + esc(label) + '</span><textarea id="' + id + '" rows="' + (rows || 4) + '">' + esc(value || '') + '</textarea>' + (hint ? '<small class="muted">' + esc(hint) + '</small>' : '') + '</label>'; }
  function saveBtn() { return '<button class="btn block" id="ssave">' + t('Save') + '</button>'; }
  function v(id) { const el = $('#' + id); return el ? el.value.trim() : ''; }
  async function done(msg) { await saveSettings(); await DB.log('Settings saved', msg || ''); toast(t('Saved')); renderNav(); }

  function resizeImage(file, max) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => {
        const img = new Image();
        img.onload = () => {
          const sc = Math.min(1, max / Math.max(img.width, img.height));
          const c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/png'));
        };
        img.onerror = reject; img.src = fr.result;
      };
      fr.onerror = reject; fr.readAsDataURL(file);
    });
  }

  const SETTINGS_FORMS = {
    async institution(el) {
      const i = S.institution;
      el.innerHTML = '<div class="card">' + inp('in-name', t('Institution name'), i.name) + inp('in-college', term('college') + ' ' + t('(optional)'), i.college) + inp('in-faculty', term('faculty') + ' ' + t('(optional)'), i.faculty) +
        inp('in-address', t('Address'), i.address) + inp('in-web', t('Website'), i.website) +
        '<div class="fld"><span>' + t('Logo') + '</span>' + (i.logo ? '<img class="logo" src="' + esc(i.logo) + '" alt="' + t('Logo') + '">' : '<p class="muted small">' + t('No logo yet') + '</p>') +
        '<div class="grid2"><label class="btn ghost filebtn">' + t('Choose logo') + '<input type="file" id="in-logo" accept="image/*" hidden></label>' + (i.logo ? '<button class="btn ghost" id="in-nologo">' + t('Remove logo') + '</button>' : '') + '</div></div>' +
        inp('of-name', t('Your name (shown on forms)'), (S.officer || {}).name) + inp('of-title', t('Your title'), (S.officer || {}).title) + saveBtn() + '</div>';
      $('#in-logo').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; i.logo = await resizeImage(f, 400); await done('logo'); SETTINGS_FORMS.institution(el); };
      const nl = $('#in-nologo'); if (nl) nl.onclick = async () => { i.logo = ''; await done('logo removed'); SETTINGS_FORMS.institution(el); };
      $('#ssave').onclick = async () => { Object.assign(i, { name: v('in-name'), college: v('in-college'), faculty: v('in-faculty'), address: v('in-address'), website: v('in-web') }); S.officer = { name: v('of-name'), title: v('of-title') }; await done('institution'); };
    },
    async reporters(el) {
      const SUGGEST = edu() ? ['Class rep', 'Course rep', 'Lecturer', 'Course coordinator', 'HOD', 'Chief invigilator', 'Invigilator', 'Facility officer', 'Clinical coordinator', 'Student union officer', 'Lab scientist', 'Faculty officer'] : ['Supervisor', 'Line manager', 'Unit head', 'Inspector', 'Safety officer', 'Maintenance officer', 'Store keeper', 'Auditor'];
      const cur = repTypes();
      const reps = await DB.all('reps');
      const used = {}; reps.filter((r) => !r.archived).forEach((r) => { const k = repType(r); used[k] = (used[k] || 0) + 1; });
      el.innerHTML = '<div class="card"><p class="small muted">' + t('List everyone who sends you weekly reports, one type per line, for example class reps, course reps or lecturers. The first type is the default for new people. When you list more than one type, the app calls them all by the group name below.') + '</p>' +
        '<label class="fld"><span>' + t('Types of people who report to you (one per line)') + '</span><textarea id="rt-list" rows="6">' + esc(cur.join('\n')) + '</textarea></label>' +
        '<p class="small muted">' + t('Tap to add') + ':</p><div class="toolbar">' + SUGGEST.map((x) => '<button class="btn small ghost" data-addtype="' + esc(x) + '">+ ' + esc(x) + '</button>').join('') + '</div>' +
        '<label class="fld"><span>' + t('Group name when there is more than one type') + '</span><input id="rt-word" value="' + esc(S.terms.reporter || 'Reporter') + '" placeholder="Reporter"></label>' +
        (Object.keys(used).length ? '<p class="small">' + t('In your register now') + ': ' + esc(Object.entries(used).map(([k, n]) => n + ' ' + k.toLowerCase() + (n === 1 ? '' : 's')).join(', ')) + '</p>' : '') +
        '<h2>' + t('Report format for each type') + '</h2><p class="small muted">' + t('Each type sends reports in its own format. Change or add formats under More › Report formats.') + '</p>' +
        cur.map((ty) => '<label class="fld"><span>' + esc(ty) + '</span><select data-tf="' + esc(ty) + '">' + Q.formats(S).map((f) => '<option value="' + f.id + '"' + (Q.formatOfType(ty, S) === f.id ? ' selected' : '') + '>' + esc(f.name) + '</option>').join('') + '</select></label>').join('') +
        '<p class="small muted">' + t('New types get a format when you save; check it here afterwards.') + '</p>' +
        '<label class="fld"><span>' + t('Rename a type (changes everyone already listed under it)') + '</span><div class="grid2"><select id="rt-from">' + cur.map((x) => '<option>' + esc(x) + '</option>').join('') + '</select><input id="rt-to" placeholder="' + t('New name') + '"></div></label>' +
        saveBtn() + '</div>';
      $$('[data-addtype]').forEach((b) => b.onclick = () => { const ta = $('#rt-list'); const have = lines(ta.value); if (!have.some((x) => U.norm(x) === U.norm(b.dataset.addtype))) ta.value = have.concat(b.dataset.addtype).join('\n'); });
      $('#ssave').onclick = async () => {
        let list = lines(v('rt-list')).filter((x, i, a) => a.findIndex((y) => U.norm(y) === U.norm(x)) === i);
        const from = v('rt-from'), to = v('rt-to');
        if (to && from) {
          list = list.map((x) => (x === from ? to : x));
          for (const r of reps) if (repType(r) === from) { r.type = to; await DB.put('reps', r); }
        }
        if (!list.length) { toast(t('Keep at least one type.')); return; }
        // people whose type was removed move to the first type
        for (const r of reps) if (r.type && !list.includes(r.type)) { r.type = list[0]; await DB.put('reps', r); }
        for (const r of reps) if (!r.type) { r.type = cur[0] && list.includes(cur[0]) ? cur[0] : list[0]; await DB.put('reps', r); }
        S.typeFormat = S.typeFormat || {};
        $$('[data-tf]').forEach((sel) => { const ty = sel.dataset.tf === from && to ? to : sel.dataset.tf; if (list.includes(ty)) S.typeFormat[ty] = sel.value; });
        Object.keys(S.typeFormat).forEach((k) => { if (!list.includes(k)) delete S.typeFormat[k]; });
        list.forEach((ty) => { if (!S.typeFormat[ty]) S.typeFormat[ty] = Q.formatOfType(ty, S); });
        S.reporterTypes = list;
        S.terms.reporter = v('rt-word') || 'Reporter';
        if (list.length === 1) S.terms.rep = list[0];
        await done('reporters'); SETTINGS_FORMS.reporters(el);
      };
    },
    async formats(el) {
      const list = Q.formats(S);
      const users = (f) => repTypes().filter((ty) => Q.formatOfType(ty, S) === f.id);
      el.innerHTML = '<div class="card"><p class="small muted">' + t('Each report format is a numbered list of items. Reporters copy it, fill it in and send it on WhatsApp; you paste it in Weekly. For each format you decide whether a reported problem raises an NCR or is only logged.') + '</p>' +
        '<ul class="list">' + list.map((f) => '<li class="lecrow"><div class="grow"><div class="strong">' + esc(f.name) + '</div><div class="small muted">' + f.fields.length + ' ' + t('items') + ' · ' + t(f.action === 'ncr' ? 'Problems raise an NCR' : 'Logged only') + (users(f).length ? ' · ' + t('Used by') + ' ' + esc(users(f).join(', ')) : ' · ' + t('Not used by any type yet')) + '</div></div>' +
          '<a class="btn small ghost" href="' + (f.kind === 'lecture' ? '#/settings/template' : '#/format/' + f.id) + '">' + t('Edit') + '</a></li>').join('') + '</ul>' +
        '<div class="grid2"><button class="btn" id="fm-add">' + t('Add a format') + '</button>' + (S.sector === 'university' || edu() ? '<button class="btn ghost" id="fm-uni">' + t('Add the university starter formats') + '</button>' : '<button class="btn ghost" id="fm-gen">' + t('Add the ready-made formats') + '</button>') + '</div></div>';
      $('#fm-add').onclick = async () => { const f = Q.newFormat(); S.formats = (S.formats || []).concat(f); await saveSettings(); location.hash = '#/format/' + f.id; };
      const addSet = async (set) => {
        const have = new Set((S.formats || []).map((x) => x.id));
        const add = set.filter((x) => !have.has(x.id));
        if (!add.length) { toast(t('Those formats are already in your list.')); return; }
        S.formats = (S.formats || []).concat(add); await done('formats added'); SETTINGS_FORMS.formats(el);
      };
      const u = $('#fm-uni'); if (u) u.onclick = () => addSet(Q.universityFormats());
      const g = $('#fm-gen'); if (g) g.onclick = () => addSet([Q.generalFormat()].concat(window.AcadChecklists.formatsFor(S.sector)));
    },
    async terms(el) {
      const keys = [['college', 'College'], ['faculty', 'Faculty'], ['department', 'Department'], ['level', 'Level'], ['studentId', 'Student ID'], ['posting', 'Posting'], ['hod', 'HOD']];
      el.innerHTML = '<div class="card"><p class="small muted">' + t('Change the words the app uses so they match your institution.') + '</p>' + keys.map(([k, l]) => inp('tm-' + k, t(l), S.terms[k])).join('') + saveBtn() + '</div>';
      $('#ssave').onclick = async () => { keys.forEach(([k]) => { S.terms[k] = v('tm-' + k) || S.terms[k]; }); await done('terms'); };
    },
    async regional(el) {
      const days = U.DAYS.map((d) => U.titleCase(d));
      el.innerHTML = '<div class="card">' +
        '<label class="fld"><span>' + t('Date format') + '</span><select id="rg-df">' + ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD', 'DD.MM.YYYY'].map((x) => '<option' + (x === S.dateFormat ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></label>' +
        '<label class="fld"><span>' + t('Time format') + '</span><select id="rg-tf"><option value="12"' + (!S.time24 ? ' selected' : '') + '>12-hour (3:00pm)</option><option value="24"' + (S.time24 ? ' selected' : '') + '>24-hour (15:00)</option></select></label>' +
        '<label class="fld"><span>' + t('Spelling') + '</span><select id="rg-sp"><option value="en-GB"' + (S.spelling === 'en-GB' ? ' selected' : '') + '>British English</option><option value="en-US"' + (S.spelling === 'en-US' ? ' selected' : '') + '>American English</option></select></label>' +
        '<fieldset><legend>' + t('Teaching days') + '</legend><div class="chips">' + days.map((d, i) => '<label class="check"><input type="checkbox" data-td="' + i + '"' + (S.teachingDays.includes(i) ? ' checked' : '') + '> ' + d.slice(0, 3) + '</label>').join('') + '</div></fieldset>' +
        '<div class="grid2">' + inp('rg-ds', t('Teaching day starts'), S.dayStart, 'type="time"') + inp('rg-de', t('Teaching day ends'), S.dayEnd, 'type="time"') + '</div>' +
        '<label class="fld"><span>' + t('Week starts on') + '</span><select id="rg-ws">' + days.map((d, i) => '<option value="' + i + '"' + (i === S.weekStart ? ' selected' : '') + '>' + d + '</option>').join('') + '</select></label>' +
        inp('rg-cc', t('Country calling code (for WhatsApp links, e.g. 234)'), S.callingCode || '', 'inputmode="numeric"') +
        '<label class="fld"><span>' + t('Voice command language') + '</span><select id="rg-voice">' + [['en-GB', 'English (UK)'], ['en-NG', 'English (Nigeria)'], ['en-US', 'English (US)'], ['en-IN', 'English (India)'], ['en-ZA', 'English (South Africa)'], ['en-GH', 'English (Ghana)'], ['en-KE', 'English (Kenya)'], ['en-AU', 'English (Australia)'], ['fr-FR', 'Français'], ['pt-PT', 'Português'], ['es-ES', 'Español'], ['ar-SA', 'العربية']].map(([v, l]) => '<option value="' + v + '"' + (v === S.voiceLocale ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>' +
        inp('rg-tz', t('Time zone'), S.timeZone) + inp('rg-country', t('Country'), S.country) + saveBtn() + '</div>';
      $('#ssave').onclick = async () => {
        S.dateFormat = v('rg-df'); S.time24 = v('rg-tf') === '24'; S.spelling = v('rg-sp');
        S.teachingDays = $$('[data-td]').filter((c) => c.checked).map((c) => +c.dataset.td);
        S.dayStart = v('rg-ds') || '08:00'; S.dayEnd = v('rg-de') || '17:00'; S.weekStart = +v('rg-ws');
        S.callingCode = U.digits(v('rg-cc')); S.voiceLocale = v('rg-voice') || 'en-GB'; S.timeZone = v('rg-tz'); S.country = v('rg-country');
        state.reportRows = {}; await done('regional');
      };
    },
    async lists(el) {
      el.innerHTML = '<div class="card">' + area('ls-dept', term('department') + 's / ' + t('programmes (one per line)'), S.departments.join('\n'), 6) +
        area('ls-level', term('level') + 's ' + t('(one per line)'), S.levels.join('\n'), 4) +
        area('ls-sites', t('Teaching sites (one per line) – listed in the weekly report Venue column'), S.sites.join('\n'), 4) +
        inp('ls-session', t('Session / academic year (e.g. 2026-2027)'), S.session) +
        inp('ls-pend', t('Current posting / term end date (default NCR target date)'), S.postingEnd, 'type="date"') +
        area('ls-hol', t('Public holidays – one per line: YYYY-MM-DD Name'), S.holidays.map((h) => h.date + ' ' + (h.name || '')).join('\n'), 4, t('Example: 2026-12-25 Christmas Day')) + saveBtn() + '</div>';
      $('#ssave').onclick = async () => {
        S.departments = lines(v('ls-dept')); S.levels = lines(v('ls-level')); S.sites = lines(v('ls-sites')); S.session = v('ls-session'); S.postingEnd = v('ls-pend');
        S.holidays = lines(v('ls-hol')).map((l) => { const m = /^(\d{4}-\d{2}-\d{2})\s*(.*)$/.exec(l); return m ? { date: m[1], name: m[2] || 'Public holiday' } : null; }).filter(Boolean);
        state.reportRows = {}; await done('lists');
      };
    },
    async aliases(el) {
      el.innerHTML = '<div class="card"><p class="small muted">' + t('One line per name: the full name, then "=", then other spellings separated by commas. Used to read class rep reports.') + '</p>' +
        area('al', t('Aliases'), S.aliases.map((a) => a.canonical + ' = ' + a.variants.join(', ')).join('\n'), 8, 'College of Health Sciences = CHS, Health Sciences') + saveBtn() + '</div>';
      $('#ssave').onclick = async () => {
        S.aliases = lines(v('al')).map((l) => { const [c, rest] = l.split('='); return c && rest ? { canonical: c.trim(), variants: rest.split(',').map((x) => x.trim()).filter(Boolean) } : null; }).filter(Boolean);
        await done('aliases');
      };
    },
    async hods(el, openIndex) {
      const known = Array.from(new Set(S.departments.concat((await activeReps()).map((r) => r.department)).filter(Boolean)));
      const missing = known.filter((d) => !S.hods.some((h) => U.norm(h.department) === U.norm(d)));
      const fld = (f, label, val, type) => '<label class="fld"><span>' + label + '</span><input data-hf="' + f + '"' + (type ? ' type="' + type + '"' : '') + (f === 'department' ? ' list="dl-hdept"' : '') + (f === 'phone' || f === 'actingPhone' ? ' inputmode="tel"' : '') + ' value="' + esc(val || '') + '"></label>';
      const card = (h, i) => '<details class="card" data-hod="' + i + '"' + (i === openIndex || !h.name ? ' open' : '') + '>' +
        '<summary><strong>' + esc(h.department || t('New entry')) + '</strong> ' + (h.name ? '– ' + esc(h.name) : '<span class="muted small">' + t('name not set') + '</span>') + '</summary>' +
        '<div class="grid2">' + fld('department', term('department'), h.department) + fld('name', t('Name'), h.name) + fld('title', t('Title'), h.title) +
        fld('email', t('Email'), h.email, 'email') + fld('phone', t('WhatsApp / phone'), h.phone) + '</div>' +
        '<details><summary class="small">' + t('Acting HOD (optional)') + '</summary><div class="grid2">' +
        fld('actingName', t('Acting HOD name'), h.actingName) + fld('actingPhone', t('Acting HOD phone'), h.actingPhone) + fld('actingEmail', t('Acting HOD email'), h.actingEmail, 'email') +
        fld('actingFrom', t('Acting from'), h.actingFrom, 'date') + fld('actingTo', t('Acting to'), h.actingTo, 'date') + '</div></details>' +
        '<button class="btn small ghost danger" data-hoddel="' + i + '">' + t('Delete this HOD') + '</button></details>';
      el.innerHTML = '<p class="small muted">' + t('Edit any entry, delete HODs you no longer need, or add new ones. Remember to tap Save.') + '</p>' +
        (S.hods.length ? S.hods.map(card).join('') : '<p class="muted">' + t('No HODs added yet.') + '</p>') +
        '<datalist id="dl-hdept">' + known.map((d) => '<option value="' + esc(d) + '">').join('') + '</datalist>' +
        '<button class="btn ghost block" id="hodadd">' + t('Add HOD') + '</button>' +
        (missing.length ? '<div class="card"><p class="small">' + t('Departments without an HOD') + ': ' + esc(missing.join(', ')) + '</p><button class="btn small ghost" id="hodmissing">' + t('Add entries for these') + '</button></div>' : '') +
        saveBtn();
      const collect = () => {
        S.hods = $$('[data-hod]').map((g) => { const o = {}; $$('[data-hf]', g).forEach((i) => { o[i.dataset.hf] = i.value.trim(); }); return o; });
      };
      const keep = () => S.hods.filter((h) => h.department || h.name || h.email || h.phone);
      $('#hodadd').onclick = () => { collect(); S.hods.push({}); SETTINGS_FORMS.hods(el, S.hods.length - 1); };
      const hm = $('#hodmissing'); if (hm) hm.onclick = () => { collect(); missing.forEach((d) => S.hods.push({ department: d })); SETTINGS_FORMS.hods(el); };
      $$('[data-hoddel]').forEach((b) => b.onclick = async (e) => {
        e.preventDefault();
        collect();
        const i = +b.dataset.hoddel, h = S.hods[i];
        if (!confirm(t('Delete') + ' ' + ([h.name, h.department].filter(Boolean).join(', ') || t('this entry')) + '?')) return;
        S.hods.splice(i, 1); S.hods = keep();
        await done('HOD deleted'); SETTINGS_FORMS.hods(el);
      });
      $('#ssave').onclick = async () => {
        collect(); S.hods = keep();
        if (S.hods.some((h) => !h.department)) { toast(t('Enter the department for every HOD.')); return; }
        const seen = {}, dup = S.hods.map((h) => U.norm(h.department)).find((d) => (seen[d] = (seen[d] || 0) + 1) > 1);
        if (dup) { toast(t('Two entries have the same department. Delete one of them.'), 4000); return; }
        await done('hods'); SETTINGS_FORMS.hods(el);
      };
    },
    async escalation(el) {
      el.innerHTML = '<p class="small muted">' + t('Levels in order. The first level uses the HOD directory for each department.') + '</p>' +
        S.escalation.map((e, i) => '<div class="card" data-esc="' + i + '"><div class="cardhead"><strong>' + t('Level') + ' ' + (i + 1) + '</strong>' + (i ? '<button class="btn small ghost danger" data-escdel="' + i + '">' + t('Remove') + '</button>' : '') + '</div><div class="grid2">' +
          ['label:' + t('Label (as on the form)')].concat(i ? ['name:' + t('Name'), 'title:' + t('Title'), 'email:' + t('Email'), 'phone:' + t('WhatsApp / phone')] : []).map((p) => { const [f, l] = p.split(':'); return '<label class="fld"><span>' + l + '</span><input data-ef="' + f + '" value="' + esc(e[f] || '') + '"></label>'; }).join('') + '</div></div>').join('') +
        '<button class="btn ghost block" id="escadd">' + t('Add level') + '</button>' + saveBtn();
      const collect = () => { S.escalation = $$('[data-esc]').map((c, i) => { const o = { useHodDirectory: i === 0 }; $$('[data-ef]', c).forEach((x) => { o[x.dataset.ef] = x.value.trim(); }); return o; }).filter((e) => e.label); };
      $('#escadd').onclick = () => { collect(); S.escalation.push({ label: t('New level') }); SETTINGS_FORMS.escalation(el); };
      $$('[data-escdel]').forEach((b) => b.onclick = () => { collect(); S.escalation.splice(+b.dataset.escdel, 1); SETTINGS_FORMS.escalation(el); });
      $('#ssave').onclick = async () => { collect(); await done('escalation'); };
    },
    async halls(el) {
      S.halls = S.halls || [];
      el.innerHTML = '<div class="card"><p class="small muted">' + t('Halls used for exam seating. Capacities are also used to check the exam timetable.') + '</p>' +
        S.halls.map((h, i) => '<div class="grid3" data-hl="' + i + '"><input data-hk="name" value="' + esc(h.name) + '" placeholder="' + t('Hall name') + '"><input type="number" min="0" data-hk="capacity" value="' + esc(h.capacity) + '" placeholder="' + t('Capacity') + '"><span></span><button class="btn small ghost danger" data-hldel="' + i + '">✕</button></div>').join('') +
        '<button class="btn ghost small" id="hladd">' + t('Add hall') + '</button>' + saveBtn() + '</div>';
      const collect = () => { S.halls = $$('[data-hl]').map((g) => ({ name: $('[data-hk=name]', g).value.trim(), capacity: $('[data-hk=capacity]', g).value.trim() })).filter((h) => h.name); };
      $('#hladd').onclick = () => { collect(); S.halls.push({ name: '', capacity: '' }); SETTINGS_FORMS.halls(el); };
      $$('[data-hldel]').forEach((b) => b.onclick = () => { collect(); S.halls.splice(+b.dataset.hldel, 1); SETTINGS_FORMS.halls(el); });
      $('#ssave').onclick = async () => { collect(); await done('halls'); SETTINGS_FORMS.halls(el); };
    },
    async template(el) {
      const keys = [['date', 'Date'], ['time', 'Time'], ['venue', 'Venue'], ['faculty', 'Faculty'], ['department', 'Department'], ['level', 'Level'], ['lecturer', 'Lecturer'], ['course', 'Course'], ['remarks', 'Remarks'], ['custom', 'Other (custom)']];
      const flds = S.template.fields;
      el.innerHTML = '<div class="card"><p class="small muted">' + t('The numbered format class reps use. Each line is linked to the kind of information it holds.') + '</p><ol class="tpl">' +
        flds.map((f, i) => '<li data-tf="' + i + '"><input data-tl value="' + esc(f.label) + '" aria-label="' + t('Field label') + '"><select data-tk aria-label="' + t('Field type') + '">' + keys.map(([k, l]) => '<option value="' + k + '"' + (k === f.key ? ' selected' : '') + '>' + t(l) + '</option>').join('') + '</select>' +
          '<button class="btn small ghost" data-up="' + i + '" aria-label="' + t('Move up') + '">↑</button><button class="btn small ghost danger" data-rm="' + i + '" aria-label="' + t('Remove') + '">✕</button></li>').join('') + '</ol>' +
        '<button class="btn ghost block" id="tpadd">' + t('Add field') + '</button>' +
        area('tp-nm', t('"No missed lecture" phrases (one per line)'), S.template.noMissed.join('\n'), 5) +
        area('tp-msg', t('Reminder message sent with the format'), S.reminderMessage, 3) + saveBtn() + '</div>' +
        '<div class="card"><h2>' + t('Preview') + '</h2><pre class="pre">' + esc(templateMessage()) + '</pre></div>';
      const collect = () => { S.template.fields = $$('[data-tf]').map((li) => ({ label: $('[data-tl]', li).value.trim(), key: $('[data-tk]', li).value })).filter((f) => f.label); };
      $('#tpadd').onclick = () => { collect(); S.template.fields.push({ label: 'NEW FIELD', key: 'custom' }); SETTINGS_FORMS.template(el); };
      $$('[data-up]').forEach((b) => b.onclick = () => { collect(); const i = +b.dataset.up; if (i > 0) { const x = S.template.fields.splice(i, 1)[0]; S.template.fields.splice(i - 1, 0, x); } SETTINGS_FORMS.template(el); });
      $$('[data-rm]').forEach((b) => b.onclick = () => { collect(); S.template.fields.splice(+b.dataset.rm, 1); SETTINGS_FORMS.template(el); });
      $('#ssave').onclick = async () => { collect(); S.template.noMissed = lines(v('tp-nm')); S.reminderMessage = v('tp-msg'); await done('template'); SETTINGS_FORMS.template(el); };
    },
    async ncr(el) {
      const n = S.ncr, L = n.labels;
      const labelKeys = [['facultyDept', 'Faculty/Department'], ['dateIdentified', 'Date Identified'], ['nonConformance', 'Non-Conformance'], ['evidence', 'Evidence/Reference'], ['responsible', 'Responsible Person/Unit'], ['corrective', 'Corrective Action Required'], ['target', 'Target Completion Date'], ['escalation', 'Escalation Level'], ['status', 'Status'], ['verification', 'Verification & Closure']];
      el.innerHTML = '<div class="card">' + inp('nc-title', t('Form title'), n.title) + inp('nc-ref', t('Reference number format ({YYYY} year, {MM} month, {SEQ} number)'), n.refFormat) +
        inp('nc-seq', t('Last number used'), n.seq, 'type="number" min="0"') +
        '<label class="fld"><span>' + t('One form per') + '</span><select id="nc-group"><option value="lecture"' + (n.grouping === 'lecture' ? ' selected' : '') + '>' + t('missed lecture') + '</option><option value="department"' + (n.grouping === 'department' ? ' selected' : '') + '>' + t('department per week') + '</option></select></label>' +
        '<label class="fld"><span>' + t('Default target completion date') + '</span><select id="nc-tm"><option value="postingEnd"' + (n.targetMode === 'postingEnd' ? ' selected' : '') + '>' + t('End of the posting/term (set under Departments, levels…)') + '</option><option value="days"' + (n.targetMode === 'days' ? ' selected' : '') + '>' + t('A number of days after the lecture') + '</option></select></label>' +
        inp('nc-days', t('Days after the lecture (also used when no posting end date is set)'), n.fallbackDays, 'type="number" min="1"') +
        area('nc-ca', t('Corrective actions to pick from (one per line)'), n.correctiveActions.join('\n'), 3) +
        area('nc-st', t('Status options (one per line; last one means closed)'), n.statuses.join('\n'), 3) +
        area('nc-extra', t('Extra fields to add to the form (one per line)'), (n.extra || []).join('\n'), 2) +
        '<fieldset><legend>' + t('Field labels') + '</legend>' + labelKeys.map(([k, d]) => '<div class="tplrow">' + inp('nl-' + k, d, L[k]) + '<label class="check small"><input type="checkbox" data-hide="' + k + '"' + ((n.hidden || []).includes(k) ? ' checked' : '') + '> ' + t('Hide') + '</label></div>').join('') + '</fieldset>' + saveBtn() + '</div>';
      $('#ssave').onclick = async () => {
        n.title = v('nc-title'); n.refFormat = v('nc-ref') || n.refFormat; n.seq = Math.max(0, parseInt(v('nc-seq'), 10) || 0); n.grouping = v('nc-group'); n.targetMode = v('nc-tm');
        n.fallbackDays = Math.max(1, parseInt(v('nc-days'), 10) || 14); n.correctiveActions = lines(v('nc-ca'));
        const st = lines(v('nc-st')); if (st.length >= 2) { n.statuses = st; }
        n.extra = lines(v('nc-extra'));
        labelKeys.forEach(([k]) => { L[k] = v('nl-' + k) || L[k]; });
        n.hidden = $$('[data-hide]').filter((c) => c.checked).map((c) => c.dataset.hide);
        await done('ncr');
      };
    },
    async schedule(el) {
      const rows = (await DB.all('schedule')).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
      el.innerHTML = '<div class="card"><p class="small">' + t('Import your current lecture schedule so missed-lecture reports can be checked against it and missing details filled in. The full timetable builder comes in the next phase.') + '</p>' +
        '<p class="small muted">' + t('Excel/CSV columns (any order): Date, Time (e.g. 08.00-09.30) or Start and End, Department, Level, Course/Topic, Lecturer, Venue.') + '</p>' +
        '<label class="btn filebtn block">' + t('Import schedule') + '<input type="file" id="schimp" accept=".xlsx,.xls,.csv" hidden></label>' +
        '<p>' + rows.length + ' ' + t('lectures imported') + (rows.length ? ' (' + esc(fmt(rows[0].date)) + ' – ' + esc(fmt(rows[rows.length - 1].date)) + ')' : '') + '</p>' +
        (rows.length ? '<button class="btn ghost danger block" id="schclear">' + t('Clear imported schedule') + '</button>' : '') + '</div>' +
        (rows.length ? '<details class="card"><summary>' + t('First 30 rows') + '</summary><ul class="list small">' + rows.slice(0, 30).map((r) => '<li>' + esc(fmt(r.date)) + ' ' + esc(U.displayRange(r.start, r.end, S.time24)) + ' · ' + esc(r.department) + ' · ' + esc(r.level) + ' · ' + esc(r.course) + ' · ' + esc(r.lecturer) + '</li>').join('') + '</ul></details>' : '');
      $('#schimp').onchange = async (e) => {
        const f = e.target.files[0]; if (!f) return;
        try {
          const data = await readSheet(f);
          const head = data[0] || [];
          const ix = {
            date: headerIndex(head, [/^date/, /day/]), time: headerIndex(head, [/^(time|hour|period)/]), start: headerIndex(head, [/^start/, /^from/]), end: headerIndex(head, [/^end/, /^to$/]),
            dept: headerIndex(head, [/department|dept|subject|programme/]), level: headerIndex(head, [/level|class|year/]), course: headerIndex(head, [/course|topic|title|content/]),
            lecturer: headerIndex(head, [/lecturer|staff|tutor/]), venue: headerIndex(head, [/venue|room|hall/])
          };
          if (ix.date < 0) { toast(t('A Date column is needed.')); return; }
          const out = [];
          data.slice(1).forEach((r) => {
            const g = (k) => (ix[k] >= 0 ? U.cleanText(r[ix[k]]).trim() : '');
            const date = U.parseDate(g('date'), { dateFormat: S.dateFormat });
            if (!date) return;
            let tr = g('time') ? U.parseTimeRange(normaliseCompactTimes(g('time')), { dayStart: S.dayStart, dayEnd: S.dayEnd }) : null;
            if (!tr && g('start')) tr = { start: (U.parseTimeRange(normaliseCompactTimes(g('start')), { dayStart: S.dayStart, dayEnd: S.dayEnd }) || {}).start, end: (U.parseTimeRange(normaliseCompactTimes(g('end')), { dayStart: S.dayStart, dayEnd: S.dayEnd }) || {}).start };
            const course = g('course');
            if (/lunch|break|public holiday/i.test(course)) return;
            out.push({ id: U.uid(), date, start: tr ? tr.start : null, end: tr ? tr.end : null, department: P.matchDepartment(g('dept'), { aliases: S.aliases, departments: S.departments }) || g('dept'), level: g('level'), course, lecturer: g('lecturer'), venue: g('venue') });
          });
          await DB.putMany('schedule', out); await DB.log('Schedule imported', out.length + ' rows'); toast(out.length + ' ' + t('lectures imported')); SETTINGS_FORMS.schedule(el);
        } catch (err) { toast(err.message || String(err), 5000); }
      };
      const cl = $('#schclear'); if (cl) cl.onclick = async () => { if (confirm(t('Clear the imported schedule?'))) { await DB.clear('schedule'); SETTINGS_FORMS.schedule(el); } };
    },
    async backup(el) {
      el.innerHTML = '<div class="card"><h2>' + t('Save a backup') + '</h2><p class="small muted">' + t('All your data is kept only on this device. Save a backup file regularly and keep it somewhere safe (your Google Drive, email or WhatsApp to yourself).') + '</p>' +
        '<p class="small">' + t('Last backup') + ': ' + (S.lastBackup ? esc(new Date(S.lastBackup).toLocaleString()) : t('never')) + '</p>' +
        inp('bk-pass', t('Password to protect the file (recommended)'), '', 'type="password" autocomplete="new-password"') +
        '<div class="grid2"><button class="btn" id="bk-share">' + t('Save and share backup') + '</button><button class="btn ghost" id="bk-dl">' + t('Download backup') + '</button></div></div>' +
        '<div class="card"><h2>' + t('Restore') + '</h2><p class="small warntext">' + t('Restoring replaces everything currently in the app.') + '</p>' +
        inp('rs-pass', t('Password (if the file has one)'), '', 'type="password" autocomplete="off"') +
        '<label class="btn ghost filebtn block">' + t('Choose backup file') + '<input type="file" id="rs-file" accept=".json,application/json" hidden></label></div>';
      const make = async (mode) => {
        try {
          const now = new Date().toISOString(), data = await DB.exportAll();
          data.settings.forEach((x) => { x.lastBackup = now; });
          const payload = { app: 'QualiDesk', format: 1, version: CFG.APP_VERSION, createdAt: new Date().toISOString() };
          const pass = v('bk-pass');
          if (pass) Object.assign(payload, { encrypted: true }, await encrypt(JSON.stringify(data), pass)); else Object.assign(payload, { encrypted: false, data });
          const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
          const ws = (S.institution.faculty || '').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
          const name = 'QualiDesk backup ' + (DB.WORKSPACE !== 'default' && ws ? ws + ' ' : '') + U.todayISO() + '.json';
          if (mode === 'share') { if (await shareFile(blob, name, 'QualiDesk backup') === 'cancelled') { toast(t('Backup not saved. You closed the share screen.'), 5000); return; } } else download(blob, name);
          S.lastBackup = now; await saveSettings(); await DB.log('Backup saved', pass ? 'password protected' : 'no password');
          SETTINGS_FORMS.backup(el);
        } catch (e) { toast(e.message || String(e), 5000); }
      };
      $('#bk-share').onclick = () => make('share');
      $('#bk-dl').onclick = () => make('download');
      $('#rs-file').onchange = (e) => restoreBackup(e.target.files[0], v('rs-pass'));
    },
    async log(el) {
      const entries = (await DB.all('log')).sort((a, b) => b.id - a.id).slice(0, 300);
      el.innerHTML = '<ul class="list small">' + entries.map((e) => '<li><span class="muted">' + esc(new Date(e.ts).toLocaleString()) + '</span> – ' + esc(e.action) + (e.detail ? ': ' + esc(e.detail) : '') + '</li>').join('') + '</ul>';
    },
    async about(el) {
      const names = window.AcadPhase5 ? window.AcadPhase5.wsList().map((w) => w.name) : [];
      el.innerHTML = '<div class="card"><h2>' + t('Privacy') + '</h2><p>' + t('QualiDesk keeps all your data on this device only. Your records are not sent to the developer or any server. Files leave the device only when you share or download them. If you use voice commands, your browser’s speech service (Google’s in Chrome) turns the speech into text.') + '</p>' +
        '<p>' + t('Store only the personal details you need: class rep names and phone numbers, HOD contacts and lecturer names on reports.') + '</p>' +
        '<p class="small"><a href="get.html">' + t('About QualiDesk') + '</a> · <a href="privacy.html">' + t('Privacy policy') + '</a> · <a href="mailto:handyapps.mid26@gmail.com?subject=QualiDesk">' + t('Email for help') + '</a></p></div>' +
        '<div class="card"><h2>' + t('Delete all my data') + '</h2><p class="small">' + t('This removes everything from this device, in every workspace. Save a backup first if you may need it.') + '</p>' + (names.length > 1 ? '<p class="small strong">' + t('Workspaces that will be deleted') + ': ' + names.map(esc).join(', ') + '</p>' : '') + inp('del-conf', t('Type DELETE to confirm'), '') + '<button class="btn danger block" id="delall">' + t('Delete all data') + '</button></div>' +
        '<div class="card"><p class="small muted">QualiDesk ' + esc(CFG.APP_VERSION) + (CFG.PREMIUM_ENFORCED ? '' : ' · ' + t('all features free')) + ' · <a href="#/settings/log">' + t('Activity log') + '</a></p>' +
        '<button class="btn ghost block" id="rewiz">' + t('Run the set-up wizard again') + '</button></div>';
      $('#delall').onclick = async () => { if (v('del-conf') !== 'DELETE') { toast(t('Type DELETE to confirm.')); return; } try { await DB.destroyAll(); } catch (e) { toast(e.message || String(e), 5000); return; } location.hash = '#/setup'; location.reload(); };
      $('#rewiz').onclick = () => { state.setupStep = 1; location.hash = '#/setup'; };
    }
  };

  // "08.00-930" → "08.00-9:30", "1300 -1400" → "13:00-14:00"
  function normaliseCompactTimes(s) { return String(s || '').replace(/\b(\d{1,2})(\d{2})\b/g, (m, h, mm) => (+h <= 23 && +mm <= 59 ? h + ':' + mm : m)); }

  /* ---------- backup encryption (AES-GCM, key from password with PBKDF2) ---------- */
  const b64 = (buf) => btoa(String.fromCharCode.apply(null, new Uint8Array(buf)));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function keyFrom(pass, salt) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encrypt(text, pass) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await keyFrom(pass, salt);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
    // chunked base64 so large backups do not overflow the call stack
    const bytes = new Uint8Array(ct); let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return { salt: b64(salt), iv: b64(iv), cipher: btoa(bin) };
  }
  async function decrypt(p, pass) {
    if (!pass) throw new Error(t('This backup is password protected. Enter the password first.'));
    const key = await keyFrom(pass, unb64(p.salt));
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(p.iv) }, key, unb64(p.cipher));
    return new TextDecoder().decode(pt);
  }

  /* ---------- first-run set-up wizard ---------- */
  // Welcome screen: occupation category, then the closest type of organisation (a starter) inside it
  function wzCategory() { return state.wzCategory || ((S.setupDone || S.fromWorkspace) ? ((window.ACAD_STARTERS[S.starter] || {}).category) : null) || null; }
  function wzStartersIn(cat) {
    const edu = (k) => ['university', 'school'].includes(window.ACAD_STARTERS[k].sector);
    return Object.keys(window.ACAD_STARTERS).filter((k) => window.ACAD_STARTERS[k].category === cat)
      .sort((a, b) => (edu(b) - edu(a)) || ((a === 'blank') - (b === 'blank')));
  }
  function wzRenderTypes() {
    const box = $('#wz-types'); if (!box) return;
    const cat = wzCategory();
    if (!cat) { box.innerHTML = ''; return; }
    const list = wzStartersIn(cat);
    const chosen = (state.wzStarter && list.includes(state.wzStarter)) ? state.wzStarter : ((S.setupDone || S.fromWorkspace) && list.includes(S.starter)) ? S.starter : (list.length === 1 ? list[0] : null);
    box.innerHTML = '<h2>' + t(list.length === 1 ? 'Your organisation' : 'Closest type of organisation') + '</h2><div class="list">' +
      list.map((k) => '<label class="radio card"><input type="radio" name="starter" value="' + k + '"' + (k === chosen ? ' checked' : '') + '> ' + esc(t(window.ACAD_STARTERS[k].name)) +
        (['university', 'school'].includes(window.ACAD_STARTERS[k].sector) ? ' <span class="chip chip-grey small">' + t('timetables and exams included') + '</span>' : '') + '</label>').join('') + '</div>';
  }

  async function setup() {
    $('#nav').hidden = true;
    const step = state.setupStep || 0;
    const steps = ['Welcome', 'Organisation', 'Regional settings', 'Departments and units', 'Quality assurance'];
    const dots = '<div class="steps">' + steps.map((s, i) => '<span class="' + (i === step ? 'on' : i < step ? 'done' : '') + '"></span>').join('') + '</div>';
    let body = '';
    if (step === 0) {
      body = '<h1>' + t('Welcome to QualiDesk') + '</h1><p>' + t('Collect reports or do your own inspections, raise NCRs and produce the QA report. Everything stays on this device.') + '</p>' +
        '<div class="card"><p class="small"><strong>' + t('Used QualiDesk (or AcadDesk) before?') + '</strong> ' + t('Restore your backup file to bring back all your data. You can skip the set-up.') + '</p>' +
        '<label class="btn filebtn block">' + t('Restore from a backup file') + '<input type="file" class="wz-restore" accept=".json,application/json" hidden></label></div>' +
        '<h2>' + t('What kind of work do you do?') + '</h2><p class="small muted">' + t('This sets the words the app uses. You can change everything later.') + '</p>' +
        '<div class="list" id="wz-cats">' + window.ACAD_CATEGORIES.map((c) => '<label class="radio card"><input type="radio" name="category" value="' + c.id + '"' + (wzCategory() === c.id ? ' checked' : '') + '> ' + esc(t(c.name)) + '</label>').join('') + '</div>' +
        '<div id="wz-types"></div>';
    } else if (step === 1) {
      const i = S.institution;
      const E = edu();
      body = '<h1>' + t(E ? 'Your institution' : 'Your organisation') + '</h1>' + inp('wz-name', t(E ? 'Institution name' : 'Organisation name'), i.name, 'placeholder="' + t(E ? 'e.g. Example University' : 'e.g. Example Foods Ltd') + '"') + inp('wz-college', term('college') + ' ' + t('(optional)'), i.college, 'placeholder="' + t(E ? 'e.g. College of Health Sciences' : 'e.g. Head office or main site') + '"') +
        inp('wz-faculty', term('faculty') + ' ' + t('(optional)'), i.faculty, 'placeholder="' + t(E ? 'e.g. Faculty of Basic Clinical Sciences' : 'e.g. Operations division') + '"') +
        inp('wz-oname', t('Your name (shown on forms)'), (S.officer || {}).name) + inp('wz-otitle', t('Your title'), (S.officer || {}).title) +
        '<label class="btn ghost filebtn block">' + (i.logo ? t('Change logo') : t('Add logo (optional)')) + '<input type="file" id="wz-logo" accept="image/*" hidden></label>' + (i.logo ? '<img class="logo" src="' + esc(i.logo) + '" alt="">' : '');
    } else if (step === 2) {
      body = '<h1>' + t('Regional settings') + '</h1>' +
        '<label class="fld"><span>' + t('Date format') + '</span><select id="wz-df">' + ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD', 'DD.MM.YYYY'].map((x) => '<option' + (x === S.dateFormat ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></label>' +
        '<label class="fld"><span>' + t('Time format') + '</span><select id="wz-tf"><option value="12">12-hour (3:00pm)</option><option value="24"' + (S.time24 ? ' selected' : '') + '>24-hour (15:00)</option></select></label>' +
        '<div class="grid2">' + inp('wz-ds', t('Teaching day starts'), S.dayStart, 'type="time"') + inp('wz-de', t('Teaching day ends'), S.dayEnd, 'type="time"') + '</div>' +
        '<fieldset><legend>' + t('Teaching days') + '</legend><div class="chips">' + U.DAYS.map((d, i) => '<label class="check"><input type="checkbox" data-wtd="' + i + '"' + (S.teachingDays.includes(i) ? ' checked' : '') + '> ' + U.titleCase(d).slice(0, 3) + '</label>').join('') + '</div></fieldset>' +
        inp('wz-cc', t('Country calling code for WhatsApp links (e.g. 234, 44, 1)'), S.callingCode || '', 'inputmode="numeric"');
    } else if (step === 3) {
      const E3 = edu();
      body = '<h1>' + t(E3 ? 'Departments and classes' : 'Departments and units') + '</h1>' +
        area('wz-dept', term('department') + 's' + (E3 ? ' / ' + t('programmes') : '') + ' ' + t('(one per line)'), S.departments.join('\n'), 5, t(E3 ? 'e.g. MBBS, Anatomy, Physiology, Public Health' : 'e.g. Production, Maintenance, Stores, Sales')) +
        area('wz-level', term('level') + 's ' + t('(one per line, optional)'), S.levels.join('\n'), 4) +
        area('wz-sites', t(E3 ? 'Teaching sites (one per line, optional)' : 'Sites or locations (one per line, optional)'), S.sites.join('\n'), 3) +
        inp('wz-pend', t('Current posting / term end date (optional)'), S.postingEnd, 'type="date"');
    } else {
      body = '<h1>' + t('How will you use QualiDesk?') + '</h1><div class="list">' + styleRadios('wz-style') + '</div>' +
        area('wz-esc', t('Escalation ladder (one level per line, lowest first)'), S.escalation.map((e) => e.label).join('\n'), 3) +
        area('wz-alias', t('Name aliases (optional) – Full name = short forms'), S.aliases.map((a) => a.canonical + ' = ' + a.variants.join(', ')).join('\n'), 3, 'College of Health Sciences = CHS, Health Sciences') +
        '';
    }
    main().innerHTML = '<div class="wizard">' + dots + body + '<div class="sticky">' + (step ? '<button class="btn ghost" id="wz-back">' + t('Back') + '</button>' : '<span></span>') + '<button class="btn" id="wz-next">' + (step === steps.length - 1 ? t('Finish') : t('Next')) + '</button></div></div>';

    const logo = $('#wz-logo'); if (logo) logo.onchange = async (e) => { const f = e.target.files[0]; if (f) { collectStep(1); S.institution.logo = await resizeImage(f, 400); await saveSettings(); setup(); } };
    $$('.wz-restore').forEach((rs) => rs.onchange = (e) => { restoreBackup(e.target.files[0]); e.target.value = ''; });
    const back = $('#wz-back'); if (back) back.onclick = () => { collectStep(step); state.setupStep = step - 1; setup(); };
    if (step === 0) {
      wzRenderTypes();
      $$('input[name=category]').forEach((r) => r.onchange = () => { state.wzCategory = +r.value; wzRenderTypes(); const tb = $('#wz-types'); if (tb && tb.scrollIntoView) tb.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    }
    $('#wz-next').onclick = async () => {
      if (step === 0) {
        if (!$('input[name=category]:checked')) { toast(t('Choose the kind of work you do.')); return; }
        const picked = $('input[name=starter]:checked');
        if (!picked) { toast(t('Choose the closest type of organisation.')); return; }
        const k = picked.value; state.wzStarter = k;
        if (k !== S.starter && !S.setupDone) { const fresh = window.ACAD_DEFAULT_SETTINGS(k); fresh.institution = S.institution; S = fresh; }
        S.starter = k;
      } else collectStep(step);
      if (step === steps.length - 1) {
        S.setupDone = true; await saveSettings(); await DB.log('Set-up completed', S.starter);
        if (doesReports()) { toast(t('All set. Add your class reps next.')); location.hash = '#/register'; } else { toast(t('All set. Choose a checklist to start.')); location.hash = '#/inspect-new'; } return;
      }
      await saveSettings(); state.setupStep = step + 1; setup();
    };
  }

  function collectStep(step) {
    if (step === 1) { Object.assign(S.institution, { name: v('wz-name'), college: v('wz-college'), faculty: v('wz-faculty') }); S.officer = { name: v('wz-oname'), title: v('wz-otitle') }; }
    if (step === 2) { S.dateFormat = v('wz-df'); S.time24 = v('wz-tf') === '24'; S.dayStart = v('wz-ds') || '08:00'; S.dayEnd = v('wz-de') || '17:00'; S.teachingDays = $$('[data-wtd]').filter((c) => c.checked).map((c) => +c.dataset.wtd); S.callingCode = U.digits(v('wz-cc')); }
    if (step === 3) { S.departments = lines(v('wz-dept')); S.levels = lines(v('wz-level')); S.sites = lines(v('wz-sites')); S.postingEnd = v('wz-pend'); }
    if (step === 4) {
      const ws = $('input[name=wz-style]:checked'); S.workStyle = ws ? ws.value : 'reports';
      const labels = lines(v('wz-esc'));
      if (labels.length) S.escalation = labels.map((label, i) => Object.assign({ name: '', title: '', email: '', phone: '' }, S.escalation[i] || {}, { label, useHodDirectory: i === 0 }));
      S.aliases = lines(v('wz-alias')).map((l) => { const [c, rest] = l.split('='); return c && rest ? { canonical: c.trim(), variants: rest.split(',').map((x) => x.trim()).filter(Boolean) } : null; }).filter(Boolean);
    }
  }

  /* ---------- start ---------- */
  async function start() {
    try {
      S = await DB.get('settings', 'main');
      if (!S) {
        S = window.ACAD_DEFAULT_SETTINGS('medical');
        // a new workspace may start with settings copied from another one
        const seed = window.AcadApp.hooks.seed ? window.AcadApp.hooks.seed() : null;
        if (seed) { Object.assign(S, seed); S.setupDone = false; }
        await saveSettings();
      }
      // fill in any settings added in later versions
      const defs = window.ACAD_DEFAULT_SETTINGS(S.starter);
      Object.keys(defs).forEach((k) => { if (S[k] === undefined) S[k] = defs[k]; });
      Object.keys(defs.ncr).forEach((k) => { if (S.ncr[k] === undefined) S.ncr[k] = defs.ncr[k]; });
      Object.keys(defs.report).forEach((k) => { if (S.report[k] === undefined) S.report[k] = defs.report[k]; });
      if (!Array.isArray(S.reporterTypes) || !S.reporterTypes.length) S.reporterTypes = [S.terms.rep || 'Class rep'];
      if (!S.terms.reporter) S.terms.reporter = 'Reporter';
      if (S.modules.education === undefined) S.modules.education = ['university', 'school'].includes(S.sector || 'university');
      if (!S.typeFormat) S.typeFormat = {};
      document.documentElement.lang = S.spelling || 'en-GB';
      // text shared from WhatsApp (Web Share Target)
      const q = new URLSearchParams(location.search);
      const shared = [q.get('title'), q.get('text'), q.get('url')].filter(Boolean).join('\n');
      if (shared) {
        state.sharedText = shared;
        history.replaceState(null, '', location.pathname + '#/weekly');
        setTimeout(() => toast(t('Shared text added. Tap "Read reports".')), 400);
      }
      window.addEventListener('hashchange', route);
      const hooks = (window.AcadApp && window.AcadApp.hooks) || {};
      if (hooks.beforeStart && S.setupDone) await hooks.beforeStart();
      route();
      // ask the browser not to clear the records by itself when the phone runs low on space
      if (S.setupDone && navigator.storage && navigator.storage.persist) navigator.storage.persisted().then((y) => y || navigator.storage.persist()).catch(() => {});
    } catch (e) {
      console.error(e);
      main().innerHTML = '<div class="card error"><h2>' + t('QualiDesk could not open its storage') + '</h2><p>' + esc(e.message || e) + '</p><p class="small">' + t('Private/incognito browsing can block storage. Open QualiDesk in a normal browser window.') + '</p></div>';
    }
  }

  window.AcadApp = {
    start, _state: state, _settings: () => S,
    // shared helpers for the other screens (timetable)
    ui: { t, term, $, $$, esc, toast, need, download, shareFile, tabs, styleRadios, fmt, lines, saveSettings, settings: () => S, readSheet, waLink, mailLink, route: () => route() },
    addRoute(name, fn, nav) { routes[name] = fn; if (nav) navOf[name] = nav; },
    addSettings(key, label, fn, beforeKey) {
      SETTINGS_FORMS[key] = fn;
      const i = SETTINGS_SECTIONS.findIndex((x) => x[0] === beforeKey);
      SETTINGS_SECTIONS.splice(i >= 0 ? i : SETTINGS_SECTIONS.length, 0, [key, label]);
    },
    hooks: {}
  };
  document.addEventListener('DOMContentLoaded', start);
})();
