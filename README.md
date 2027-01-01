# QualiDesk – web app (Phases 1 to 5)

Quality assurance desk for any organisation: reports from the people who report to you in your own formats (missed lectures, incidents, faults, inspections), non-conformance reports (NCRs) with escalation, and weekly, monthly, quarterly or annual QA reports in Excel. Schools and universities also get lecture timetables, exams and seating. Works offline; all data stays on the device.

Phase 5 (version 5.0.0) adds the premium features, all unlocked while `PREMIUM_ENFORCED` is false: workspaces (one database per faculty, quick switch from the header), your own Word NCR template ({{tokens}}) and your own Excel weekly report layout (title rows, headings, column order and widths, with column matching), the "Made with QualiDesk" footer on free-plan PDF/Word exports (Play Store build only), Trends and analytics, the end-of-term report pack (PDF with summary, charts and tables), and the optional class rep contact tools (reporting history and on-time rate, not-yet-reported list after a set time, broadcast, handover pack). Free-plan limits (class reps, departmental schedules, papers per session, halls, voice commands, workspaces, templates, trends, pack, calendar export, contact tools) are all wired to the flag.

Phase 4 (version 4.0.0) adds the makeup class tracker (every missed lecture gets a makeup record; scheduling checks the class's timetable and exams and suggests free slots; status keeps the NCR in step – scheduled → In Progress, held → Closed with verification filled in; overdue flags; completion rate by department and lecturer; calendar export), term roll-over, Home screen reminders (weekly report due, makeups, exams soon without seating, empty lecture slots this week), an app lock (PIN plus fingerprint/face where the phone supports it, auto-lock when unused) and accessibility settings (text size, high contrast, underlined links, reduced motion; screen-reader focus moves to each new screen).

Phase 3 (version 3.0.0) adds Exams: exam timetables in a session grid (like the sample) or a list with S/N, clash checks (papers outside their session, the same class twice at once, shared venues, hall capacity, invigilators in two places), dated versions with compare and restore, Word/Excel import, PDF/Word/Excel/calendar export and voice/typed commands; and exam seating: class list import (ID column found automatically), random allocation across halls (even or fill in order, classes mixed), lock, hall lists sorted by ID, student lookup, PDF (one page per hall) and Excel.

Phase 2 (version 2.0.0) adds the Timetable: postings with a faculty schedule (weekly pattern plus one-off changes), departmental schedules (topics and lecturers), holidays and breaks, checks (lecturer clashes, topics without a slot, empty slots, workload), import from Word/Excel, export to PDF/Word/Excel in the sample vertical layout, and voice/typed commands with undo. Missed-lecture reports are now checked against the live timetable.

Phase 1 includes: first-run set-up wizard, class rep register, editable report format, weekly checklist, bulk paste and WhatsApp share intake, parser and review screen, outstanding rep reminders, NCR forms (PDF and Word) with register and escalation, weekly QA Excel report (sample layout plus extra sheets), simple schedule import for matching, backup and restore, activity log.

`config.js` sets `PREMIUM_ENFORCED: false`, so there are no limits and no footer in Stage 1.

Version 5.5.1: a restore is one database transaction after a full check of the file (js/db.js), failed saves are announced, and index.html has a Content-Security-Policy, so scripts must be files (js/boot.js), never inline.

Version 5.5.0 adds inspections (js/inspect.js, js/checklists.js, IndexedDB version 5, store `inspections`): the officer answers a checklist Yes / No / N/A, gets a score and raises NCRs. `settings.workStyle` is `reports`, `inspections` or `both`; `settings.checklists` holds the owner's own checklists. The bottom menu has at most six buttons (Lectures and Exams share Teaching), and the More screen is grouped.

Version 5.4.0 prepares the web launch: get.html (public page), privacy.html, delete-data.html, sitemap.xml, robots.txt, search titles and a link image. The version now lives in `js/version.js`, so updates never replace `config.js`. Delete all my data clears every workspace, not only the open one.

Version 5.2.1 renames the app from AcadDesk to QualiDesk. Internal names (IndexedDB `acaddesk`, localStorage `acaddesk.*`, the service worker cache prefix) are unchanged so existing data is kept; backups made under the old name still restore.

Version 5.2.0 makes QualiDesk a general quality assurance tool:
- Report formats (js/qa.js): besides the built-in missed-lecture format (`settings.template`), `settings.formats` holds any number of numbered formats `{ id, name, action: 'ncr'|'log', fields: [{label, role}], nothing, message, corrective }`. Roles: date, location, department, description, responsible, severity, action. `settings.typeFormat` links each reporter type to a format. University starters include Lecturer, Invigilation incident, Facility fault and Course coverage formats; other sectors get one general Quality report format.
- Pasted text is split into WhatsApp messages; each is routed by its sender's type, or by the best match of item names. Missed-lecture messages go to parser.js; others become findings (IndexedDB version 4, store `findings`, indexes weekStart and formatId). Formats with action 'ncr' raise an NCR per finding (`kind: 'finding'`, `findingIds`).
- The QA report Excel has one sheet per format, plus Coverage and Summary. Without teaching tools there is no missed-lecture sheet.
- Sector: starters now carry `sector` (university, school, factory, health, other). `settings.modules.education` turns teaching tools (Lectures, Exams, halls, schedule import, missed-lecture format) on or off.

Version 5.1.0 adds two changes:
- Report period: the QA report can be weekly, monthly, quarterly or annual (`settings.report.period`), with one row per teaching day or per week (`settings.report.rowUnit`) and a year start month for quarters and years (`settings.report.yearStartMonth`). Reports for unfinished periods stop at today. Archived reports use ids `M:YYYY-MM`, `Q:YYYY-MM-DD`, `Y:YYYY-MM-DD` (weekly keeps the week start). Reminders: `settings.reminders.periodDueDays`.
- Reporter types: `settings.reporterTypes` (default: the starter's rep term) and `settings.terms.reporter` (group name). Each rep record has `type` and optional `course`. App wording that says "class rep" is swapped for the reporter word through `t()`.

## Files

```
index.html               app page, offline indicator, update banner
manifest.webmanifest     install details and WhatsApp share target
sw.js                    service worker (offline cache) – change VERSION on every release
js/version.js            version number shown in the app
config.js                release stage, free limits, starter templates, default settings
css/app.css              styles (system fonts, light/dark)
js/util.js               dates, times, text helpers
js/db.js                 IndexedDB storage (schema notes at the top)
js/parser.js             class rep report parser
js/reports.js            weekly QA report rows and Excel workbook
js/ncr.js                NCR records, PDF and Word forms
js/app.js                screens and workflow (Phase 1)
js/schedule.js           timetable model, checks, Word/Excel import, PDF/Word/Excel export
js/commands.js           voice and typed command parser
js/schedule-ui.js        timetable screens
js/exam.js               exam timetable and seating: model, checks, import, export
js/exam-ui.js            exam and seating screens
js/phase4.js             makeup tracker, reminders, term roll-over, app lock, accessibility
js/zip.js                small ZIP reader/writer used to fill your own Word templates
js/phase5.js             workspaces, own templates, trends, end-of-term pack, class rep contact tools, plan
js/lang/en.js            language file (add fr.js etc. later)
lib/                     export tools, loaded only when needed: SheetJS (xlsx-js-style 1.2.0),
                         jsPDF 4.2.1, jsPDF-AutoTable 5.0.9, docx 9.17.0
icons/                   app icons
```

Initial load (without lib/) is about 220 KB. The export tools (1.2 MB) are cached in the background after install, or on first export.

## Deploy to GitHub Pages

1. Sign in to GitHub with your apps account and create a new public repository, for example `acaddesk`.
2. On the repository page choose **Add file > Upload files**. Drag in everything inside this folder (index.html, sw.js, the css, js, lib and icons folders, and the rest), keeping the folder structure. Commit.
3. Go to **Settings > Pages**. Under Source choose **Deploy from a branch**, branch **main**, folder **/(root)**, then Save.
4. After a minute or two the site is live at `https://YOUR-USERNAME.github.io/acaddesk/`.
5. On your Android phone, open that link in **Chrome**, tap the ⋮ menu, then **Add to Home screen / Install app**.
6. Open QualiDesk once while online, so the export tools are saved for offline use.

### Publishing an update

Edit the files, change `VERSION` in `sw.js` (for example `acaddesk-v1.0.1`) and the version in `js/version.js`, then upload. Open copies of the app show "New version available – tap to refresh".

## Sharing reports from WhatsApp

Once the app is installed on Android, long-press a class rep message in WhatsApp, tap **Share**, and choose **QualiDesk**. The text lands in the paste box on the Weekly screen. On iPhone or a laptop, copy and paste instead.

## Data storage (IndexedDB, database `acaddesk`, version 3)

| Store | Holds |
|---|---|
| settings | one record (`main`): institution, terms, regional settings, lists, aliases, HOD directory, escalation ladder, template, NCR settings |
| reps | class reps (archived reps kept with handover links) |
| weeks | per-week status for each rep (`pending`, `nomissed`, `missed`, `notsubmitted`); id = week start date |
| lectures | confirmed missed lectures (indexed by `weekStart`, linked to `ncrId`) |
| ncrs | non-conformance reports with fields, history and share log |
| schedule | imported lecture schedule rows used for matching |
| reports | archive of exported weekly reports (rows only) |
| log | activity log |
| postings | (version 2) one record per posting: set-up, slots, parts, weekly pattern, one-off exceptions, holidays, breaks, teaching departments, departmental topics/lecturers, signatures |

| exams | (version 3) exam timetables: title, level, sessions, papers, day venues, signatory, versions |
| seating | (version 3) seating arrangements: class lists, halls, options, allocation, lock time |

Workspaces: the first workspace uses the database `acaddesk`; each new one uses `acaddesk-<id>`, listed in localStorage (`acaddesk.workspaces`, `acaddesk.current`). Backups are per workspace. Phase 5 adds `week.at` (when each rep's report was recorded, for on-time rates), `rep.email`, and `settings.templates`, `settings.modules`, `settings.contacts`, `settings.premium`.

Phase 4 needs no new store: makeup details are kept on each missed lecture (makeupStatus, makeupDate, makeupStart, makeupEnd, makeupVenue, makeupVerifiedBy, makeupVerifiedOn, makeupNotes), and lock, reminder, accessibility and term settings live in the settings record. The PIN is stored only as a salted PBKDF2 hash. The lock is a privacy screen: it does not encrypt the data on the phone, so keep backups password-protected.

Upgrading adds the new stores automatically; existing data is untouched.

Migrations: raise `DB_VERSION` in `js/db.js` and add an `if (old < N)` block in `upgrade()`. Never drop a store without copying its data first. New settings fields get their defaults automatically when the app starts.

Backup files (`QualiDesk backup YYYY-MM-DD.json`) hold every store. With a password they are encrypted with AES-GCM (key from PBKDF2-SHA-256, 150,000 rounds). A forgotten password cannot be recovered.

## How the main rules work

- **Week:** reports are recorded against the week chosen on the Weekly screen. A missed lecture dated in another week is filed under its own week.
- **Parser:** accepts labelled or unlabelled numbered lines, hidden characters, extra lines such as "100lvl PUBLIC HEALTH", times without am/pm (placed inside the teaching day), "no missed lecture" phrases, and WhatsApp sender lines. It matches reps by phone, name or class.
- **NCR target date:** the end-of-posting date set in Settings (Departments, levels…). If none is set or it has passed, the lecture date plus the number of days set in NCR form settings (default 14).
- **Weekly report:** one row per teaching day. Classes still pending or not submitted are named in Remarks as "No report received from …". No highlight; you can switch one on later in `settings.report.highlight`.

## Test checklist

- [ ] First visit: the wizard opens; finish it; no "New version" banner appears.
- [ ] Import class reps from Excel/CSV (columns: Name, Phone, Faculty, Department, Level).
- [ ] Fill in the HOD directory with phone numbers and emails.
- [ ] Weekly: paste the attached sample reports, tap Read reports, and check the review screen:
  - unlabelled report: fields read by line number, level 100L and programme Public Health picked up
  - times 3:00-4:45 read as 3:00pm–4:45pm
  - "No missed lectures" appears as its own item; choose its rep
- [ ] Confirm: NCRs are created, one per missed lecture, with numbers QA/NCR/2026/001 onwards.
- [ ] Open an NCR: Download PDF and Share Word; check the layout matches the sample form, with tick boxes and the posting-end target date.
- [ ] WhatsApp message opens a chat with the HOD and the summary text filled in.
- [ ] Tick "No missed lecture" for several reps at once; mark the rest Not submitted.
- [ ] Report: five day rows; sentences name the course, class and time; export Excel and check all four sheets.
- [ ] Mark a teaching day as a public holiday (Settings > Departments, levels… > holidays); its row reads "Public holiday".
- [ ] Backup with a password, then restore it: all data returns, and a wrong password is refused.
- [ ] Airplane mode: reopen the app; everything works, including exports once they have been used online at least once.
- [ ] Share a WhatsApp message to QualiDesk (installed app on Android): the text appears in the paste box.

## Performance check (done before packaging)

- First-load size about 220 KB; export tools load on demand.
- Tested in headless Chrome at a 390 × 844 phone screen: whole workflow run end to end, no console errors, reload works offline.
- Not yet tested on a physical 2 GB RAM phone; please try it on a low-end handset.

## Phase 2 test checklist

- [ ] Timetable > Import faculty timetable: choose the faculty Word file. Weeks, parts (MED400 … I and II), slots, Lunch Hour, Christmas break and departments are detected; check Set-up and save.
- [ ] Open a department (e.g. Chemical Pathology) > Import this department's schedule: topics and lecturers fill in; the 1st October public holiday appears.
- [ ] Type: "Thursday week 6, 9:30 slot, topic Test, lecturer Dr Test" > Confirm; then Undo last change.
- [ ] Week view: tap a slot, change it for that date only; tick Public holiday on a day.
- [ ] Weekly pattern: change a subject and save; departmental schedules follow, and Checks lists any topics that lost their slot.
- [ ] Export faculty, departmental and combined timetables as PDF, Word and Excel; compare with your originals.
- [ ] Paste a missed-lecture report with no course or lecturer: the review screen fills them from the timetable.
- [ ] Voice (online, Chrome on Android): tap the microphone and say a command.

## Phase 3 test checklist

- [ ] More > Exam halls and capacities: add 422 (80) and 103 (60).
- [ ] Exams > Import (Word/Excel): choose the exam timetable. Title, dates, sessions, venues and signatory are read; Monday's Anatomical Pathology is flagged as outside the morning session.
- [ ] Tap a flagged paper, set its session to Afternoon, Save. Add the number of students.
- [ ] Commands: "Move ChemPath paper to Thursday 3rd September afternoon", then Undo; "Change venue on Tuesday to 422 and 103".
- [ ] Switch between Session grid and List with S/N; export PDF, Word, Excel and calendar.
- [ ] Versions: Compare an older version; Restore it.
- [ ] Seating for this session: halls come from the day's venue; upload the class list; Arrange; Reshuffle; Find a student; Lock; export PDF (one page per hall) and Excel.

## Phase 4 test checklist

- [ ] Save a missed lecture; NCRs > Makeup classes shows it as To schedule.
- [ ] Open it: free slots for the class are suggested; a time that clashes with the timetable is warned about.
- [ ] Schedule it: its NCR changes to In Progress. Mark it Held with Confirmed by: the NCR closes and its Verification & Closure is filled in.
- [ ] Home: reminders show for the weekly report, makeups, exams in the next few days without seating, and empty lecture slots this week.
- [ ] More > App lock: set a PIN, Lock now, unlock (wrong PIN refused); reopen the app and it asks for the PIN. Add fingerprint if offered.
- [ ] More > Accessibility: Larger text and High contrast apply at once.
- [ ] More > Start a new term: after a backup, start a new term; the past term appears with its counts.

## Phase 5 test checklist

- [ ] More > Your own Word and Excel templates: download the sample NCR template, edit it in Word if you like, upload it; on an NCR, Share Word uses it with every {{token}} filled in.
- [ ] Upload your Excel weekly report; check the column matching; export the weekly report and compare.
- [ ] Report > Trends: figures and charts for this term; Report > End-of-term pack: PDF with summary, charts and tables.
- [ ] More > Optional modules: switch on Class rep contact tools; open it; try Remind, Send one by one, Handover pack.
- [ ] More > Workspaces: create a second workspace (copy settings), finish its wizard, switch back from the header – each keeps its own data.
- [ ] More > Plan shows "All features unlocked (web app)".

## Version 5.1 test checklist

- [ ] Report: switch between Weekly, Monthly, Quarterly and Annual; arrows move by one period; month and quarter labels are right; export each and check the file name.
- [ ] Monthly report with One row per Week: each row names the dates of missed lectures; Coverage shows weeks reported.
- [ ] Quarterly with Year starts in September: Q1 is Sep–Nov.
- [ ] More > Who sends you reports: add Course rep and Lecturer; the register becomes Reporter register, the checklist is grouped by type, and the report names a lecturer by name.
- [ ] Keep only Lecturer: screens say Lecturer register and Add lecturer.

## Version 5.2 test checklist

- [ ] More > Who sends you reports: add Invigilator and Facility officer; each gets its own format.
- [ ] Paste a missed-lecture report, an invigilation incident and a facility fault together; the review shows each with its format; saving raises NCRs for the incident and the fault.
- [ ] The NCR for a finding says "Corrective action completed on" instead of "Makeup class held on".
- [ ] QA report Excel has a sheet for each format.
- [ ] More > Report formats: add a format, add and reorder items, save.
- [ ] Set up a new workspace as Factory / manufacturing: no Lectures or Exams tabs; a Quality report pasted in Weekly raises an NCR and appears in the QA report.

## Next phase

Phase 6 (only when ready to publish): Play Store packaging (TWA), Google Play Billing, optional sign-in and licence record, PREMIUM_ENFORCED set to true in the Play Store build, store listing, and language files.
