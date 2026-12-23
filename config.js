/* QualiDesk configuration – edit this file to change limits, prices and the release stage. */
window.ACAD_CONFIG = {
  APP_VERSION: '5.3.0',

  // Stage 1 (web app): false = every feature unlocked, no limits, no footer.
  // Stage 2 (Play Store build): set to true to switch on billing, limits and the licence check.
  PREMIUM_ENFORCED: false,

  FREE_LIMITS: {
    reps: 20,
    facultySchedules: 1,
    departmentSchedules: 1,
    papersPerSession: 30,
    hallsPerPaper: 2,
    voiceCommandsPerMonth: 50
  },

  FOOTER_TEXT: 'Made with QualiDesk',

  // Prices are set per country in Google Play Console (Stage 2); listed here for reference only.
  PRICES: { monthlyUSD: 2.5, yearlyUSD: 18, trialDays: 14 }
};

/* Starter templates offered in the first-run wizard. Everything stays editable afterwards. */
window.ACAD_STARTERS = {
  medical: {
    category: 1,
    sector: 'university',
    name: 'Medical / nursing school',
    terms: { faculty: 'Faculty', college: 'College', department: 'Department', level: 'Level', studentId: 'Matric number', posting: 'Posting', rep: 'Class rep', hod: 'HOD' },
    levels: ['100L', '200L', '300L', '400L', '500L', '600L'],
    escalation: ['HOD', 'Dean', 'Director of Quality Assurance']
  },
  commonwealth: {
    category: 1,
    sector: 'university',
    name: 'UK / Commonwealth university',
    terms: { faculty: 'Faculty', college: 'College', department: 'Department', level: 'Level', studentId: 'Student ID', posting: 'Semester', rep: 'Course rep', hod: 'Head of Department' },
    levels: ['100L', '200L', '300L', '400L', '500L'],
    escalation: ['Head of Department', 'Dean', 'Director of Quality Assurance']
  },
  us: {
    category: 1,
    sector: 'university',
    name: 'US college',
    terms: { faculty: 'School', college: 'College', department: 'Department', level: 'Year', studentId: 'Student ID', posting: 'Semester', rep: 'Class representative', hod: 'Department Chair' },
    levels: ['Year 1', 'Year 2', 'Year 3', 'Year 4'],
    escalation: ['Department Chair', 'Dean', 'Provost Office']
  },
  poly: {
    category: 1,
    sector: 'university',
    name: 'Polytechnic / technical college',
    terms: { faculty: 'School', college: 'College', department: 'Department', level: 'Level', studentId: 'Registration number', posting: 'Semester', rep: 'Class rep', hod: 'HOD' },
    levels: ['ND1', 'ND2', 'HND1', 'HND2'],
    escalation: ['HOD', 'Dean', 'Director of Quality Assurance']
  },
  secondary: {
    category: 1,
    sector: 'school',
    name: 'Secondary school',
    terms: { faculty: 'Section', college: 'School', department: 'Department', level: 'Class', studentId: 'Admission number', posting: 'Term', rep: 'Class prefect', hod: 'Head of Department' },
    levels: ['JSS1', 'JSS2', 'JSS3', 'SS1', 'SS2', 'SS3'],
    escalation: ['Head of Department', 'Vice Principal (Academics)', 'Principal']
  },
  factory: {
    category: 7,
    sector: 'factory',
    name: 'Factory or manufacturing',
    terms: { faculty: 'Division', college: 'Site', department: 'Department', level: 'Line or shift', studentId: 'Staff number', posting: 'Period', rep: 'Supervisor', hod: 'Head of department' },
    levels: [],
    escalation: ['Head of department', 'Plant manager', 'Quality manager']
  },
  health: {
    category: 1,
    sector: 'health',
    name: 'Hospital, clinic or medical laboratory',
    terms: { faculty: 'Directorate', college: 'Hospital', department: 'Department', level: 'Unit', studentId: 'Staff number', posting: 'Period', rep: 'Unit head', hod: 'Head of department' },
    levels: [],
    escalation: ['Head of department', 'Director of clinical services', 'Quality manager']
  },
  other: {
    category: 8,
    sector: 'other',
    name: 'Any other organisation',
    terms: { faculty: 'Division', college: 'Organisation', department: 'Department', level: 'Unit', studentId: 'Staff number', posting: 'Period', rep: 'Reporter', hod: 'Head of department' },
    levels: [],
    escalation: ['Head of department', 'Manager', 'Quality manager']
  },
  blank: {
    category: 1,
    sector: 'university',
    name: 'Other school or college – I will set it up',
    terms: { faculty: 'Faculty', college: 'College', department: 'Department', level: 'Level', studentId: 'Student ID', posting: 'Term', rep: 'Class rep', hod: 'HOD' },
    levels: [],
    escalation: ['HOD', 'Dean', 'Director of Quality Assurance']
  }
};

/* More starters for organisations outside education, grouped by occupation category (see ACAD_CATEGORIES). */
(function () {
  function org(category, sector, name, college, level, rep, esc) {
    return { category, sector, name, terms: { faculty: 'Division', college, department: 'Department', level, studentId: 'Staff number', posting: 'Period', rep, hod: 'Head of department' }, levels: [], escalation: ['Head of department'].concat(esc) };
  }
  Object.assign(window.ACAD_STARTERS, {
    science: org(1, 'science', 'Research institute or science laboratory', 'Institute', 'Unit or laboratory', 'Unit head', ['Director of research', 'Quality manager']),
    engineering: org(2, 'engineering', 'Engineering or construction firm', 'Company', 'Site or project', 'Site engineer', ['Project manager', 'Quality manager']),
    tech: org(2, 'tech', 'IT, software or telecoms company', 'Company', 'Team or product', 'Team lead', ['Engineering manager', 'Quality manager']),
    business: org(3, 'business', 'Company or office', 'Company', 'Unit or branch', 'Unit head', ['Operations manager', 'Quality manager']),
    finance: org(3, 'finance', 'Bank, insurance or finance house', 'Institution', 'Branch or desk', 'Branch supervisor', ['Branch manager', 'Head of compliance']),
    government: org(4, 'government', 'Government ministry, department or agency', 'Ministry or agency', 'Unit or office', 'Desk officer', ['Director', 'Head of SERVICOM / quality']),
    law: org(4, 'law', 'Law firm, court or legal office', 'Chambers or court', 'Unit or registry', 'Registry head', ['Head of chambers or chief registrar', 'Quality manager']),
    security: org(4, 'security', 'Security, police or military unit', 'Command or organisation', 'Unit or post', 'Unit commander', ['Commanding officer', 'Inspectorate']),
    community: org(4, 'community', 'NGO, faith or community organisation', 'Organisation', 'Unit, branch or group', 'Group leader', ['Programme manager', 'Board or council']),
    media: org(5, 'media', 'Media, publishing or creative agency', 'Organisation', 'Team or production', 'Team lead', ['Head of production', 'Quality manager']),
    sports: org(5, 'sports', 'Sports club, gym or venue', 'Club or venue', 'Team or facility', 'Team manager', ['General manager', 'Board']),
    retail: org(6, 'retail', 'Shop, supermarket or sales team', 'Company', 'Outlet or branch', 'Shift supervisor', ['Branch manager', 'Quality manager']),
    hospitality: org(6, 'hospitality', 'Hotel, restaurant or catering', 'Business', 'Outlet or section', 'Section supervisor', ['General manager', 'Quality manager']),
    personal: org(6, 'personal', 'Salon, spa or other personal service', 'Business', 'Branch or station', 'Supervisor', ['Manager', 'Owner']),
    trades: org(7, 'trades', 'Workshop or skilled trade', 'Business', 'Workshop or crew', 'Foreman', ['Workshop manager', 'Owner']),
    transport: org(7, 'transport', 'Transport or logistics company', 'Company', 'Depot, route or fleet', 'Depot supervisor', ['Operations manager', 'Safety and quality manager']),
    agriculture: org(7, 'agriculture', 'Farm, agribusiness or food processing', 'Farm or company', 'Section or farm unit', 'Supervisor', ['Farm manager', 'Quality manager'])
  });
})();

// The eight occupation categories on the welcome screen. Starters with the same category number sit under it.
window.ACAD_CATEGORIES = [
  { id: 1, name: 'Health, Science and Education' },
  { id: 2, name: 'Engineering and Technology' },
  { id: 3, name: 'Business, Finance and Administration' },
  { id: 4, name: 'Government, Law, Security and Community' },
  { id: 5, name: 'Creative, Media and Sports' },
  { id: 6, name: 'Sales, Hospitality and Personal Services' },
  { id: 7, name: 'Skilled Trades, Transport, Manufacturing and Agriculture' },
  { id: 8, name: 'Others' }
];

window.ACAD_DEFAULT_SETTINGS = function (starterKey) {
  const st = window.ACAD_STARTERS[starterKey] || window.ACAD_STARTERS.medical;
  return {
    id: 'main',
    setupDone: false,
    starter: starterKey || 'medical',
    institution: { name: '', college: '', faculty: '', address: '', website: '', logo: '' },
    terms: Object.assign({ reporter: 'Reporter' }, st.terms),
    // who sends you reports (class reps, course reps, lecturers…); edit under More › Who sends you reports
    reporterTypes: [st.terms.rep],
    sector: st.sector || 'university',
    category: st.category || 1,
    // report formats other than the built-in missed-lecture format (see js/qa.js); typeFormat links each reporter type to a format
    formats: window.AcadQA ? window.AcadQA.startFormats(st.sector || 'university') : [],
    typeFormat: {},
    spelling: 'en-GB',
    lang: 'en',
    dateFormat: 'DD/MM/YYYY',
    time24: false,
    teachingDays: [1, 2, 3, 4, 5],
    dayStart: '08:00',
    dayEnd: '17:00',
    weekStart: 1,
    country: '',
    timeZone: (Intl.DateTimeFormat().resolvedOptions().timeZone) || '',
    session: '',
    postingEnd: '',
    holidays: [],
    sites: [],
    departments: [],
    levels: st.levels.slice(),
    aliases: [],
    hods: [],
    escalation: st.escalation.map((label, i) => ({ label, name: '', title: '', email: '', phone: '', useHodDirectory: i === 0 })),
    template: {
      fields: [
        { label: 'DATE', key: 'date' },
        { label: 'LECTURE TIME', key: 'time' },
        { label: 'VENUE (Block Name and Room Number)', key: 'venue' },
        { label: 'FACULTY', key: 'faculty' },
        { label: 'DEPARTMENT', key: 'department' },
        { label: "LECTURER'S NAME", key: 'lecturer' },
        { label: 'COURSE CODE AND TITLE', key: 'course' },
        { label: 'REMARKS', key: 'remarks' }
      ],
      noMissed: ['No missed lecture', 'No missed lectures', 'Nil', 'None', 'All lectures held', 'No missed class']
    },
    ncr: {
      title: 'Standard Non-Conformance Logging & Escalation Template',
      refFormat: 'QA/NCR/{YYYY}/{SEQ}',
      seq: 0,
      grouping: 'lecture',
      targetMode: ['university', 'school'].includes(st.sector || 'university') ? 'postingEnd' : 'days', // 'postingEnd' or 'days'
      fallbackDays: 14,
      correctiveActions: ['Missed lecture to be rescheduled', 'Lecturer to explain absence in writing', 'Makeup class to be arranged with the class rep'],
      labels: {
        facultyDept: 'Faculty/Department', dateIdentified: 'Date Identified', nonConformance: 'Non-Conformance',
        evidence: 'Evidence/Reference', responsible: 'Responsible Person/Unit', corrective: 'Corrective Action Required',
        target: 'Target Completion Date', escalation: 'Escalation Level', status: 'Status', verification: 'Verification & Closure'
      },
      statuses: ['Open', 'In Progress', 'Closed'],
      hidden: [],
      extra: []
    },
    officer: { name: '', title: 'Quality Assurance Officer' },
    report: { extraSheets: true, highlight: false, period: 'weekly', yearStartMonth: 1, rowUnit: 'auto' },
    halls: [],
    reminders: { reportDueDay: 1, periodDueDays: 1, examLeadDays: 3, makeupDays: 14 },
    accessibility: { textSize: 'normal', contrast: false, underline: false, reduceMotion: false },
    lock: { enabled: false, idleMinutes: 5 },
    currentTerm: '',
    termStart: '',
    termHistory: [],
    modules: { contacts: false, education: ['university', 'school'].includes(st.sector || 'university') },
    contacts: { deadlineDay: 5, remindDay: 5, remindTime: '12:00' },
    templates: {},
    premium: false,
    reminderMessage: 'Good day. Please send this week\'s missed-lecture report for your class using the format below, or reply "No missed lecture".',
    voiceLocale: 'en-GB',
    lastBackup: null,
    createdAt: new Date().toISOString()
  };
};
