/* QualiDesk – ready-made inspection checklists and report formats, by sector.
 * They are general starting points in our own words, not official standards; every one can be edited.
 * Every question is worded so that "Yes" is the good answer. A line that starts with "# " is a heading. */
(function (root) {
  'use strict';

  function c(id, name, sectors, text) { return { id, name, sectors, text: text.trim().split('\n').map((x) => x.trim()).join('\n') }; }

  const CHECKLISTS = [
    c('lecture-hall', 'Lecture hall or classroom', ['university', 'school'], `
      # Room
      Is the room clean and free of litter?
      Are there enough seats in good condition for the class?
      Is the lighting enough to read and write?
      Is the room cool and well aired?
      # Equipment
      Does the board or screen work?
      Do the projector and sockets work?
      Can the lecturer be heard at the back?
      # Safety
      Are the exits clear and unlocked?
      Are wires covered and fittings in good order?
      Is a clean, working toilet close by?`),
    c('teaching-observation', 'Teaching observation', ['university', 'school'], `
      # Start
      Did the class start on time?
      Were the aims of the lesson stated?
      # Teaching
      Was the lesson well organised?
      Were explanations clear and at the right level?
      Were useful examples or teaching aids used?
      Were learners encouraged to ask and answer questions?
      Did the content match the course outline or scheme of work?
      # End
      Were the main points summed up?
      Did the class end on time?
      Was attendance taken?`),
    c('exam-hall', 'Examination hall', ['university', 'school'], `
      # Before the exam
      Is the hall clean, quiet and well lit?
      Are seats spaced well apart?
      Is the seating list displayed?
      Are there enough question papers and answer booklets?
      Are enough invigilators present?
      # During the exam
      Did the exam start on time?
      Were candidates identified before they sat down?
      Were phones, bags and notes kept away from candidates?
      Did invigilators move round and stay alert?
      # After the exam
      Were all scripts counted and signed for?
      Were incidents written down?`),
    c('lab-safety', 'Laboratory safety', ['university', 'school', 'science', 'health'], `
      # People
      Is everyone wearing the right protective clothing?
      Is the laboratory free of food and drink?
      Have users been shown the safety rules?
      # Chemicals and samples
      Are all containers labelled?
      Are chemicals stored safely and in date?
      Is waste separated and removed correctly?
      # Equipment
      Is equipment clean and in working order?
      Are calibration and maintenance records up to date?
      # Emergency
      Are the eyewash, first-aid box and spill kit ready to use?
      Is the fire extinguisher in date and easy to reach?`),
    c('ward-round', 'Ward or clinic round', ['health'], `
      # Environment
      Are floors, beds and surfaces clean?
      Are walkways clear?
      # Patients
      Can each patient be identified correctly?
      Are call bells or other ways to call for help within reach?
      Is patient privacy respected?
      Were patients seen within the expected time?
      # Records and medicines
      Are charts complete, dated and signed?
      Are medicines locked away and in date?
      # Readiness
      Is the emergency trolley complete and checked today?
      Is the unit staffed as planned?`),
    c('infection-control', 'Hand hygiene and infection control', ['health'], `
      Are soap, water or hand rub available where care is given?
      Do staff clean their hands before and after each patient?
      Are gloves changed between patients?
      Are masks, aprons and other protection available and used correctly?
      Are sharps put in a sharps box that is not overfull?
      Is waste separated into the correct bins?
      Are used instruments cleaned and sterilised before reuse?
      Are surfaces cleaned on schedule, with a signed record?
      Is dirty linen kept apart from clean linen?`),
    c('factory-housekeeping', 'Workshop or factory housekeeping (5S)', ['factory', 'trades', 'engineering'], `
      # Sort
      Is the area free of items that are not needed?
      Are faulty items marked and kept apart?
      # Set in order
      Does every tool have a marked place?
      Are walkways and storage areas marked and clear?
      # Shine
      Are floors and machines clean?
      Are leaks and spills dealt with straight away?
      # Standardise
      Are cleaning duties written down and displayed?
      # Sustain
      Were problems from the last check put right?`),
    c('production-line', 'Production line check', ['factory'], `
      # Start-up
      Is the right work instruction at the line?
      Is the line clear of material from the last job?
      Are materials approved and in date?
      Are machine settings correct and recorded?
      # Running
      Are quality checks done at the planned times?
      Are products within the limits set?
      Are rejects marked and kept apart?
      Are guards and emergency stops in place and working?
      # Finish
      Are labels, batch numbers and dates correct?
      Are records complete and signed?`),
    c('food-hygiene', 'Kitchen and food hygiene', ['hospitality', 'factory', 'agriculture', 'retail'], `
      # People
      Are food handlers in clean clothes with hair covered?
      Is there a hand basin with soap and running water?
      Are staff with an illness kept away from food?
      # Storage
      Are fridges and freezers cold enough, with readings recorded?
      Are raw and ready-to-eat foods kept apart?
      Is all food covered, labelled and in date?
      # Preparation
      Are separate boards and knives used for raw food?
      Is food cooked through and hot food kept hot?
      # Premises
      Are surfaces and equipment clean?
      Is the kitchen free of pests?
      Are bins covered and emptied often?`),
    c('guest-room', 'Guest room', ['hospitality'], `
      Is the room clean and free of bad smells?
      Is the bed made with clean linen?
      Is the bathroom clean, with towels and toiletries?
      Is there hot and cold running water?
      Do the lights, sockets, television and cooling work?
      Do the door lock and window locks work?
      Is the room free of stains, damage and loose fittings?
      Are the fire notice and exit route displayed?`),
    c('shop-opening', 'Shop or branch check', ['retail', 'personal'], `
      Did the shop open on time?
      Are the entrance, floor and shelves clean?
      Are shelves full and tidy?
      Do goods have the correct price?
      Is expired or damaged stock taken off sale?
      Are staff neat and wearing name badges?
      Are customers greeted and served promptly?
      Do the tills and card machines work?
      Are cash and stock kept secure?
      Are walkways and exits clear?`),
    c('branch-service', 'Office or branch service', ['finance', 'business', 'government', 'law', 'community'], `
      # Front desk
      Did the office open on time?
      Are visitors greeted and guided?
      Are waiting times reasonable?
      Are service steps, fees and opening hours displayed?
      # Records
      Are files complete, dated and easy to find?
      Are confidential papers locked away and screens locked?
      Were approvals given by the right person?
      # Complaints
      Is there a clear way to complain?
      Were earlier complaints answered on time?
      # Premises
      Is the office clean, safe and well lit?`),
    c('site-safety', 'Construction or work site safety', ['engineering', 'trades'], `
      # People
      Is everyone wearing a helmet, boots and other protection needed?
      Were workers briefed on today’s dangers?
      # Site
      Is the site fenced, with warning signs?
      Are walkways clear of rubbish and materials?
      Are holes and edges guarded?
      # Working at height
      Are scaffolds and ladders sound and secured?
      # Plant and electricity
      Is equipment in good order and used by trained people?
      Are cables and connections safe?
      # Emergency
      Are a first-aid box and fire extinguisher on site?
      Do workers know what to do in an emergency?`),
    c('vehicle-check', 'Vehicle check before a trip', ['transport', 'security'], `
      # Outside
      Are the tyres in good condition and correctly inflated?
      Do all lights and indicators work?
      Are the mirrors and windscreen clean and undamaged?
      Is the ground under the vehicle free of leaks?
      # Inside
      Do the brakes, horn and wipers work?
      Do all seat belts work?
      Are oil, water and fuel levels enough?
      # Papers and safety
      Are the vehicle papers and driver’s licence in date?
      Are the spare tyre, jack, warning triangle and fire extinguisher in the vehicle?
      Is the driver rested and fit to drive?`),
    c('farm-check', 'Farm or store check', ['agriculture'], `
      Are crops or animals in good health?
      Is clean water available?
      Are chemicals locked away and labelled?
      Are spraying dates and doses recorded?
      Do workers wear protection when spraying?
      Are tools and machines clean and in working order?
      Is the store dry, aired and free of pests?
      Are harvested goods graded and labelled?
      Are toilets and hand washing available to workers?`),
    c('security-post', 'Security post check', ['security'], `
      Was the post manned for the whole shift?
      Is the officer in full uniform and alert?
      Is the occurrence book complete and signed?
      Are visitors and vehicles logged?
      Do radios, torches and alarms work?
      Are gates, locks and fences sound?
      Do the cameras and outside lights work?
      Was the handover done properly?`),
    c('it-service', 'IT service and data check', ['tech'], `
      Were backups made on schedule and a restore tested?
      Are systems up to date?
      Do only the right people have access?
      Were accounts of people who left closed?
      Are changes recorded, tested and approved?
      Are open faults within their target times?
      Is there a tested plan for a major failure?
      Were customers told about past faults and their causes?`),
    c('media-production', 'Production or publication check', ['media'], `
      Were facts, names and figures checked?
      Is permission held for all pictures, music and quotes?
      Is the language correct and clear?
      Does the work follow the house style?
      Did the client or editor approve the final version?
      Is equipment safe and in working order?
      Are master files saved and backed up?`),
    c('venue-check', 'Sports ground or venue check', ['sports'], `
      Is the playing surface safe and in good condition?
      Is equipment sound and secured?
      Are changing rooms and toilets clean?
      Are exits clear and marked?
      Are first aid and a trained person available?
      Are crowd numbers within the limit?
      Are stewards or security in place?
      Is drinking water available?`),
    c('workplace-safety', 'General workplace safety', ['any'], `
      # Building
      Are floors dry, even and free of clutter?
      Are the lighting and air good enough?
      Are stairs and rails sound?
      # Fire
      Are exits marked, clear and unlocked?
      Are fire extinguishers in date and easy to reach?
      Was a fire drill held in the last 12 months?
      # Electricity and equipment
      Are cables, plugs and sockets undamaged?
      Is equipment serviced on schedule?
      # People
      Is there a stocked first-aid box?
      Are accidents written down and followed up?
      Are toilets and drinking water clean and available?`),
    c('iso-9001-audit', 'Internal quality audit (ISO 9001 topics)', ['any'], `
      # Organisation and leadership
      Are the needs of customers and other interested parties known?
      Is there a quality policy that staff understand?
      Are responsibilities clear?
      # Planning
      Are risks and opportunities identified and acted on?
      Are there quality objectives that are measured?
      # Support
      Are staff trained, with records to show it?
      Are documents current and controlled?
      Is measuring equipment calibrated?
      # Operation
      Are customer requirements reviewed before work is accepted?
      Are suppliers checked?
      Is work done to agreed instructions?
      Are faulty goods or services identified and controlled?
      # Checking
      Is customer satisfaction measured?
      Are internal audits carried out as planned?
      Do managers review the quality system regularly?
      # Improvement
      Are the causes of problems found and corrected?
      Is there evidence that corrective actions worked?`)
  ];

  /* ---------- report formats that people can send on WhatsApp ---------- */
  function f(label, role) { return { label, role: role || '' }; }
  const NOTHING = ['Nothing to report', 'Nil', 'None', 'No issues', 'No issue', 'No incident', 'All in order', 'Nothing to declare'];
  function fmt(id, name, sectors, corrective, fields) {
    return { id, name, sectors, types: [], action: 'ncr', nothing: NOTHING.slice(), corrective, message: 'Good day. Please send your report using the format below, or reply "Nothing to report".', fields: [f('DATE', 'date')].concat(fields, [f('ACTION TAKEN', 'action'), f('REMARKS')]) };
  }
  const FORMATS = [
    fmt('clinical-incident', 'Patient safety incident', ['health'], 'Incident to be reviewed and steps taken to prevent it', [f('WARD / UNIT', 'department'), f('WHAT HAPPENED', 'description'), f('HARM CAUSED (none, minor, serious)', 'severity'), f('PERSON OR UNIT RESPONSIBLE', 'responsible')]),
    fmt('product-defect', 'Product defect', ['factory', 'agriculture'], 'Batch to be held, cause found and corrected', [f('LINE / AREA', 'location'), f('PRODUCT AND BATCH'), f('DEFECT', 'description'), f('QUANTITY AFFECTED'), f('SEVERITY (low, medium, high)', 'severity'), f('PERSON OR UNIT RESPONSIBLE', 'responsible')]),
    fmt('customer-complaint', 'Customer or guest complaint', ['hospitality', 'retail', 'personal', 'finance', 'business', 'government', 'tech', 'law', 'media', 'sports'], 'Complaint to be resolved and the customer told', [f('BRANCH / AREA', 'location'), f('COMPLAINT', 'description'), f('SERVICE OR PRODUCT'), f('PERSON OR UNIT RESPONSIBLE', 'responsible')]),
    fmt('safety-incident', 'Accident or near miss', ['engineering', 'trades', 'factory', 'transport', 'science', 'security', 'community'], 'Cause to be found and the danger removed', [f('SITE / LOCATION', 'location'), f('WHAT HAPPENED', 'description'), f('INJURY OR DAMAGE'), f('SEVERITY (low, medium, high)', 'severity'), f('PERSON OR UNIT RESPONSIBLE', 'responsible')]),
    fmt('vehicle-fault', 'Vehicle fault', ['transport'], 'Vehicle to be repaired before its next trip', [f('VEHICLE NUMBER'), f('LOCATION', 'location'), f('FAULT', 'description'), f('SAFE TO DRIVE (yes, no)', 'severity'), f('PERSON OR UNIT RESPONSIBLE', 'responsible')])
  ];

  function forSector(list, sector) { return list.filter((x) => x.sectors.includes(sector)); }
  function cleanFormat(x) { const o = JSON.parse(JSON.stringify(x)); delete o.sectors; return o; }

  root.AcadChecklists = {
    CHECKLISTS,
    forSector: (sector) => forSector(CHECKLISTS, sector).concat(CHECKLISTS.filter((x) => x.sectors.includes('any'))),
    formatsFor: (sector) => { const own = forSector(FORMATS, sector); return (own.length ? own : FORMATS).map(cleanFormat); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
