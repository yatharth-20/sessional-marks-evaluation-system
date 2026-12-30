/**
 * Automated Verification Suite for Student Sessional Marks Evaluation System (Phase 3)
 * Validates:
 *  1. Calculation Accuracy & Dynamic Grade Thresholding (15+ scenarios)
 *  2. CSV Import/Export & Data Sanitization (sample_students.csv, students_datafinal.csv, messy CSV)
 *  3. Structured LocalStorage Hashing, Persistence, Tamper Detection, CRUD & Legacy Migration
 *  4. Role-Based Access Control (RBAC) & Signed Session Security
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const Storage = require(path.join(rootDir, 'js', 'storage.js'));
const Evaluator = require(path.join(rootDir, 'js', 'evaluator.js'));
const CSV = require(path.join(rootDir, 'js', 'csv.js'));
const Auth = require(path.join(rootDir, 'js', 'auth.js'));

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); }
  };
}

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err.message}`);
    process.exitCode = 1;
  }
}

console.log('\n=== 1. Calculation Accuracy & Dynamic Grade Thresholding (15 Scenarios) ===');

const scenarios = [
  { label: 'Exact 5-mark bonus upgrade to Grade 10 (230211178)', att: 70, asg: 5, cur: 65, expBase: '82.00', expBonus: '5.00', expFinal: '87.00', expPrev: 9, expNew: 10 },
  { label: 'Partial bonus upgrade to Grade 10 (S101)', att: 85, asg: 5, cur: 65, expBase: '83.50', expBonus: '3.50', expFinal: '87.00', expPrev: 9, expNew: 10 },
  { label: 'Already Grade 10 receives zero bonus (S102)', att: 95, asg: 5, cur: 72, expBase: '91.50', expBonus: '0.00', expFinal: '91.50', expPrev: 10, expNew: 10 },
  { label: 'Grade 9 gap > 5 receives zero bonus (S103)', att: 92, asg: 4, cur: 63, expBase: '80.20', expBonus: '0.00', expFinal: '80.20', expPrev: 9, expNew: 9 },
  { label: 'Grade 8 upgraded to Grade 9 (+3.40 bonus)', att: 76, asg: 4, cur: 56, expBase: '71.60', expBonus: '3.40', expFinal: '75.00', expPrev: 8, expNew: 9 },
  { label: 'Grade 8 gap > 5 stays Grade 8', att: 80, asg: 3, cur: 54, expBase: '68.00', expBonus: '0.00', expFinal: '68.00', expPrev: 8, expNew: 8 },
  { label: 'Grade 7 upgraded to Grade 8 (+4.00 bonus)', att: 70, asg: 3, cur: 48, expBase: '61.00', expBonus: '4.00', expFinal: '65.00', expPrev: 7, expNew: 8 },
  { label: 'Grade 7 gap > 5 stays Grade 7', att: 65, asg: 3, cur: 45, expBase: '57.50', expBonus: '0.00', expFinal: '57.50', expPrev: 7, expNew: 7 },
  { label: 'Grade 6 upgraded to Grade 7 (+3.00 bonus)', att: 60, asg: 2, cur: 42, expBase: '52.00', expBonus: '3.00', expFinal: '55.00', expPrev: 6, expNew: 7 },
  { label: 'Grade 6 gap > 5 stays Grade 6', att: 58, asg: 2, cur: 37, expBase: '46.80', expBonus: '0.00', expFinal: '46.80', expPrev: 6, expNew: 6 },
  { label: 'Grade 5 upgraded to Grade 6 (+3.50 bonus)', att: 55, asg: 2, cur: 32, expBase: '41.50', expBonus: '3.50', expFinal: '45.00', expPrev: 5, expNew: 6 },
  { label: 'Grade 5 gap > 5 stays Grade 5', att: 52, asg: 1, cur: 31, expBase: '38.20', expBonus: '0.00', expFinal: '38.20', expPrev: 5, expNew: 5 },
  { label: 'Grade F within 5 of 35 does NOT get upgrade bonus', att: 45, asg: 1, cur: 26, expBase: '32.50', expBonus: '0.00', expFinal: '32.50', expPrev: 'F', expNew: 'F' },
  { label: 'Zero inputs cleanly evaluate to 0.00 and F', att: 0, asg: 0, cur: 0, expBase: '0.00', expBonus: '0.00', expFinal: '0.00', expPrev: 'F', expNew: 'F' },
  { label: 'Maximum inputs evaluate to 95.00 and Grade 10', att: 100, asg: 5, cur: 75, expBase: '95.00', expBonus: '0.00', expFinal: '95.00', expPrev: 10, expNew: 10 },
  { label: 'Exact boundary gap = 5.01 rejected for bonus', att: 69.9, asg: 5, cur: 65, expBase: '81.99', expBonus: '0.00', expFinal: '81.99', expPrev: 9, expNew: 9 }
];

scenarios.forEach(sc => {
  test(sc.label, () => {
    const res = Evaluator.evaluateSessional(sc.att, sc.asg, sc.cur);
    assert.equal(res.baseTotal, sc.expBase);
    assert.equal(res.upgradeBonus, sc.expBonus);
    assert.equal(res.totalWithSessional, sc.expFinal);
    assert.equal(res.currentGrade, sc.expPrev);
    assert.equal(res.newGrade, sc.expNew);
    assert.ok(res.predictorMessage.length > 0);
  });
});

console.log('\n=== 2. CSV Import/Export & Data Sanitization ===');

test('Processes sample_students.csv (15 scenarios) cleanly', () => {
  const csvText = fs.readFileSync(path.join(rootDir, 'sample_students.csv'), 'utf8');
  const parsed = CSV.parseAndSanitizeCSV(csvText, Evaluator);
  assert.equal(parsed.records.length, 15);
  assert.equal(parsed.summary.skippedCount, 0);
  const yatharth = parsed.records.find(r => r.studentId === '230211178');
  assert.ok(yatharth);
  assert.equal(yatharth.evaluation.upgradeBonus, '5.00');
  assert.equal(yatharth.evaluation.newGrade, 10);

  const summary = Evaluator.summarizeBatch(parsed.records);
  assert.equal(summary.totalStudents, 15);
  assert.equal(summary.upgradedCount, 7);
  assert.equal(summary.failCount, 1);
});

test('Processes existing students_datafinal.csv (55 records) cleanly', () => {
  const csvText = fs.readFileSync(path.join(rootDir, 'students_datafinal.csv'), 'utf8');
  const parsed = CSV.parseAndSanitizeCSV(csvText, Evaluator);
  assert.equal(parsed.records.length, 55);
  assert.equal(parsed.summary.skippedCount, 0);
});

test('Data Sanitization Layer normalizes messy headers, BOM, %, clamping, quotes, duplicates, and skips blank IDs', () => {
  const messyCsv = [
    '\uFEFF"Roll No","Full Name","Email ID","Attendance (%)","Assignments","Marks (Out of 75)"',
    '"S901","<script>Test</script> Riya, K.","riya@geu.ac.in","115%","4/5","68"',
    '"S902","Bad Row","not-an-email","-10%","8","90"',
    '"","Missing ID","","80","3","50"',
    '"S901","Riya Updated","riya@geu.ac.in","85%","5","65"'
  ].join('\r\n');

  const parsed = CSV.parseAndSanitizeCSV(messyCsv, Evaluator);
  assert.equal(parsed.records.length, 2);
  assert.equal(parsed.summary.skippedCount, 1);
  assert.equal(parsed.summary.duplicateCount, 1);
  assert.ok(parsed.summary.sanitizedFieldsCount >= 4);

  const r901 = parsed.records.find(r => r.studentId === 'S901');
  assert.equal(r901.studentName, 'Riya Updated');
  assert.equal(r901.attendance, 85);
  assert.equal(r901.evaluation.newGrade, 10);

  const r902 = parsed.records.find(r => r.studentId === 'S902');
  assert.equal(r902.attendance, 0);
  assert.equal(r902.assignmentsSubmitted, 5);
  assert.equal(r902.currentMarksOutOf75, 75);
  assert.equal(r902.email, '');
});

test('CSV Export & Mail-Merge Export produce valid RFC-4180 CSV', () => {
  const csvText = fs.readFileSync(path.join(rootDir, 'sample_students.csv'), 'utf8');
  const parsed = CSV.parseAndSanitizeCSV(csvText, Evaluator);
  const exported = CSV.generateProcessedCSV(parsed.records);
  assert.ok(exported.startsWith('StudentID,StudentName,Email,Attendance'));
  assert.equal(exported.split('\r\n').length, 16);

  const mailCsv = CSV.generateMailMergeCSV(
    parsed.records,
    'Result for {{StudentID}}',
    'Hello {{StudentName}}, Final: {{FinalTotal}}, Grade: {{UpgradedGrade}}'
  );
  assert.ok(mailCsv.includes('Yatharth Verma'));
  assert.ok(mailCsv.includes('Result for 230211178'));
});

console.log('\n=== 3. Structured Hashing, Persistence, Tamper Detection & CRUD ===');

test('Structured LocalStorage hashing persists data across fresh store reload', () => {
  const mem = createMemoryStorage();
  const store1 = Storage.createStore(mem);

  const ev = Evaluator.evaluateSessional(85, 5, 65);
  store1.upsertStudent({
    studentId: 'S101',
    studentName: 'Aarav Sharma',
    attendance: 85,
    assignmentsSubmitted: 5,
    currentMarksOutOf75: 65,
    evaluation: ev
  }, 'admin');

  const status1 = store1.getIntegrityStatus();
  assert.equal(status1.valid, true);
  assert.equal(status1.recordCount, 1);

  // Simulate browser refresh by creating a fresh store instance over same storage backend
  const store2 = Storage.createStore(mem);
  const status2 = store2.getIntegrityStatus();
  assert.equal(status2.valid, true);
  assert.equal(status2.hash, status1.hash);
  assert.equal(store2.getStudent('s101').studentName, 'Aarav Sharma');
});

test('Detects LocalStorage tampering and supports integrity repair', () => {
  const mem = createMemoryStorage();
  const store = Storage.createStore(mem);
  store.upsertStudent({
    studentId: 'S500',
    attendance: 80,
    assignmentsSubmitted: 4,
    currentMarksOutOf75: 60,
    evaluation: Evaluator.evaluateSessional(80, 4, 60)
  }, 'teacher');

  const raw = JSON.parse(mem.getItem(Storage.STORE_KEY));
  raw.data.studentsById.S500.currentMarksOutOf75 = 75; // Tamper without updating hash
  mem.setItem(Storage.STORE_KEY, JSON.stringify(raw));

  assert.equal(store.getIntegrityStatus().valid, false);
  store.rehashAndRepair('admin');
  assert.equal(store.getIntegrityStatus().valid, true);
});

test('Full CRUD lifecycle & JSON backup restore verification', () => {
  const mem = createMemoryStorage();
  const store = Storage.createStore(mem);

  // Create
  store.upsertStudent({
    studentId: 'S777',
    studentName: 'Initial Name',
    attendance: 70,
    assignmentsSubmitted: 3,
    currentMarksOutOf75: 50,
    evaluation: Evaluator.evaluateSessional(70, 3, 50)
  }, 'admin');
  store.setSubjectMark('S777', 'DAA', 88, 'teacher');

  // Read
  assert.equal(store.getStudent('S777').studentName, 'Initial Name');
  assert.equal(store.getSubjectMarks('S777').DAA, 88);

  // Update
  store.upsertStudent({
    studentId: 'S777',
    studentName: 'Updated Name',
    attendance: 90,
    assignmentsSubmitted: 5,
    currentMarksOutOf75: 70,
    evaluation: Evaluator.evaluateSessional(90, 5, 70)
  }, 'admin');
  assert.equal(store.getStudent('S777').studentName, 'Updated Name');

  // Backup & Restore
  const backup = store.exportBackupJSON();
  assert.throws(() => store.importBackupJSON(backup.replace('Updated Name', 'Corrupted Name')), /integrity hash mismatch/i);

  // Delete
  assert.equal(store.deleteSubjectMark('S777', 'daa', 'teacher'), true);
  assert.equal(store.deleteStudent('S777', 'admin'), true);
  assert.equal(store.getStudent('S777'), null);

  // Restore from valid backup
  store.importBackupJSON(backup, 'admin');
  assert.equal(store.getStudent('S777').studentName, 'Updated Name');
});

test('Migrates legacy marksData seamlessly into structured hashed store', () => {
  const mem = createMemoryStorage();
  mem.setItem('marksData', JSON.stringify({
    S101: {
      DAA: 91,
      'Sessional Breakdown': { attendance: '8.50', assignments: '10.00', bonus: '3.50', sessional: '22.00', total: '87.00', grade: 10 }
    }
  }));

  const store = Storage.createStore(mem);
  assert.equal(store.getIntegrityStatus().valid, true);
  assert.equal(store.getStudent('S101').studentId, 'S101');
  assert.equal(store.getSubjectMarks('S101').DAA, 91);
});

console.log('\n=== 4. Role-Based Access Control (RBAC) ===');

test('Authenticates valid role credentials and enforces RBAC permissions', () => {
  const mem = createMemoryStorage();
  const auth = Auth.createAuth(mem);

  assert.equal(auth.authenticate('admin', 'admin', 'wrongpass').ok, false);
  const adminLogin = auth.authenticate('admin', 'admin', 'admin123');
  assert.equal(adminLogin.ok, true);
  assert.equal(auth.verifyAccess('admin').allowed, true);
  assert.equal(auth.verifyAccess('teacher').allowed, false);
  assert.equal(auth.hasPermission('csv:import'), true);
  assert.equal(auth.hasPermission('marks:delete_student'), true);

  const studentLogin = auth.authenticate('student', '230211178', 'student123');
  assert.equal(studentLogin.ok, true);
  assert.equal(studentLogin.session.studentId, '230211178');
  assert.equal(auth.hasPermission('marks:read_self'), true);
  assert.equal(auth.hasPermission('csv:import'), false);
  assert.equal(auth.hasPermission('marks:submit'), false);
  assert.equal(auth.verifyAccess('admin').reason, 'ROLE_MISMATCH');

  // Tampering with session role invalidates session signature
  const tampered = JSON.parse(mem.getItem(Auth.SESSION_KEY));
  tampered.role = 'admin';
  mem.setItem(Auth.SESSION_KEY, JSON.stringify(tampered));
  assert.equal(auth.getSession(), null);
  assert.equal(auth.verifyAccess('admin').reason, 'UNAUTHENTICATED');
});

console.log('\n=== 5. HTML/JS DOM Integrity & Glassmorphism CSS Verification ===');

test('All DOM IDs and Dashboard handlers wired between dashboard.html and js/dashboard.js exist', () => {
  const dashHtml = fs.readFileSync(path.join(rootDir, 'dashboard.html'), 'utf8');
  const dashJs = fs.readFileSync(path.join(rootDir, 'js', 'dashboard.js'), 'utf8');

  const htmlIds = new Set([...dashHtml.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  const jsIds = [...dashJs.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)].map(m => m[1]);
  const missingIds = [...new Set(jsIds.filter(id => !htmlIds.has(id)))];
  assert.deepEqual(missingIds, [], `Missing DOM IDs in dashboard.html: ${missingIds.join(', ')}`);

  // Verify every Dashboard.<method>() handler in dashboard.html exists on Dashboard object in js/dashboard.js
  const htmlCalls = [...dashHtml.matchAll(/Dashboard\.([a-zA-Z0-9_]+)\s*\(/g)].map(m => m[1]);
  const missingMethods = [...new Set(htmlCalls)].filter(m => !new RegExp(`\\b${m}\\s*\\(`).test(dashJs));
  assert.deepEqual(missingMethods, [], `Missing Dashboard methods in js/dashboard.js: ${missingMethods.join(', ')}`);
});

test('select-role.html and login.html DOM IDs match their inline scripts', () => {
  for (const file of ['select-role.html', 'login.html']) {
    const html = fs.readFileSync(path.join(rootDir, file), 'utf8');
    const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
    const scriptIds = [...html.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)].map(m => m[1]);
    const missing = [...new Set(scriptIds.filter(id => !htmlIds.has(id)))];
    assert.deepEqual(missing, [], `Missing DOM IDs in ${file}: ${missing.join(', ')}`);
  }
});

test('styles.css implements CSS Glassmorphism and tablet/mobile responsive media queries', () => {
  const css = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');
  assert.ok(css.includes('backdrop-filter: blur('), 'Expected backdrop-filter glassmorphism blur');
  assert.ok(css.includes('@media (max-width: 900px)'), 'Expected tablet responsive breakpoint');
  assert.ok(css.includes('@media (max-width: 600px)'), 'Expected mobile responsive breakpoint');
});

console.log(`\nVerification complete: ${passed} test(s) passed.\n`);
