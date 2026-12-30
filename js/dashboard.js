/**
 * Role-Based Dynamic Dashboard Controller.
 * Connects RBAC Auth, Structured Hashed LocalStorage, Dynamic Grade Thresholding
 * & Grade Predictor, CSV Data Sanitization, Full CRUD, Chart.js Visual Analytics,
 * and Client-Side Mail-Merge Notifications.
 */
(function (root) {
  'use strict';

  const SAMPLE_STUDENTS_CSV = [
    'StudentID,StudentName,Email,Attendance,AssignmentsSubmitted,CurrentMarksOutOf75',
    '230211178,Yatharth Verma,vermayath2023@gmail.com,70,5,65',
    'S101,Aarav Sharma,aarav.sharma@geu.ac.in,85,5,65',
    'S102,Diya Mehta,diya.mehta@geu.ac.in,95,5,72',
    'S103,Rohan Negi,rohan.negi@geu.ac.in,92,4,63',
    'S104,Ananya Bisht,ananya.bisht@geu.ac.in,76,4,56',
    'S105,Kabir Rawat,kabir.rawat@geu.ac.in,80,3,54',
    'S106,Priya Joshi,priya.joshi@geu.ac.in,70,3,48',
    'S107,Aditya Verma,aditya.verma@geu.ac.in,65,3,45',
    'S108,Sneha Chauhan,sneha.chauhan@geu.ac.in,60,2,42',
    'S109,Vikram Pant,vikram.pant@geu.ac.in,58,2,37',
    'S110,Meera Nair,meera.nair@geu.ac.in,55,2,32',
    'S111,Arjun Patel,arjun.patel@geu.ac.in,52,1,31',
    'S112,Nisha Kapoor,nisha.kapoor@geu.ac.in,45,1,26',
    'S113,Siddharth Rao,siddharth.rao@geu.ac.in,90,5,70',
    'S114,Kavya Bhatt,kavya.bhatt@geu.ac.in,82,4,54'
  ].join('\n');

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function gradeBadgeHtml(grade) {
    const g = String(grade ?? 'F');
    return `<span class="grade-badge grade-${escapeHtml(g)}">${escapeHtml(g)}</span>`;
  }

  const Dashboard = {
    store: null,
    auth: null,
    session: null,
    activeViewId: null,

    init() {
      this.store = root.SMES.Storage.createStore();
      this.auth = root.SMES.Auth.createAuth();

      const params = new URLSearchParams(window.location.search);
      const requestedRole = (params.get('role') || '').toLowerCase();
      const access = this.auth.verifyAccess(requestedRole || undefined);

      if (!access.allowed) {
        if (access.reason === 'UNAUTHENTICATED') {
          const targetRole = this.auth.isValidRole(requestedRole) ? requestedRole : '';
          if (targetRole) {
            window.location.replace(`login.html?role=${encodeURIComponent(targetRole)}&reason=auth_required`);
          } else {
            window.location.replace('select-role.html');
          }
          return;
        }

        if (access.reason === 'ROLE_MISMATCH' && access.session) {
          this.session = access.session;
          this.renderHeader();
          document.getElementById('buttonsContainer').classList.add('hidden');
          document.getElementById('accessDeniedView').classList.remove('hidden');
          document.getElementById('accessDeniedMsg').textContent =
            `You are signed in as ${access.session.role.toUpperCase()} (${access.session.displayName}), which does not have permission to open the ${access.requestedRole.toUpperCase()} dashboard.`;
          document.getElementById('returnAuthorizedBtn').onclick = () => {
            window.location.href = `dashboard.html?role=${encodeURIComponent(access.session.role)}`;
          };
          return;
        }

        window.location.replace('select-role.html');
        return;
      }

      this.session = access.session;
      this.renderHeader();
      this.renderRoleNavigation();
      this.bindListeners();
      this.updateIntegrityBadge();

      // Hide admin-only backup buttons when a teacher views shared analytics panel
      if (!this.auth.hasPermission('storage:backup', this.session)) {
        const expBtn = document.getElementById('exportBackupBtn');
        const impLbl = document.getElementById('importBackupLabel');
        if (expBtn) expBtn.classList.add('hidden');
        if (impLbl) impLbl.classList.add('hidden');
      }

      // Open the default primary view for the authenticated role
      const defaultView = {
        student: 'viewMarksView',
        teacher: 'marksCalculatorView',
        admin: 'manageStudentsView'
      }[this.session.role];

      this.showView(defaultView);

      // Auto-populate student lookup when logged in with a Student ID
      if (this.session.role === 'student' && this.session.studentId) {
        const input = document.getElementById('studentNameInput');
        if (input) {
          input.value = this.session.studentId;
          this.loadStudentMarks();
        }
      }
    },

    requirePermission(permission, feedbackEl) {
      if (!this.auth.hasPermission(permission, this.session)) {
        const msg = 'Action blocked by Role-Based Access Control (RBAC).';
        if (feedbackEl) this.showFeedback(feedbackEl, msg, 'error');
        else this.showFeedback('globalNotice', msg, 'error');
        return false;
      }
      return true;
    },

    renderHeader() {
      const role = this.session.role;
      const roleTitle = role.charAt(0).toUpperCase() + role.slice(1);
      document.getElementById('dashboardTitle').textContent = `${roleTitle} Dashboard`;
      document.title = `${roleTitle} Dashboard — Sessional Marks Evaluation System`;

      const userBadge = document.getElementById('activeUserBadge');
      userBadge.textContent = `${this.session.displayName} · ${roleTitle}`;
      userBadge.className = `pill pill-${role}`;
    },

    renderRoleNavigation() {
      const roleTabs = {
        student: [
          { viewId: 'viewMarksView', label: 'My Sessional Marks' }
        ],
        teacher: [
          { viewId: 'marksCalculatorView', label: 'Marks Calculator & Predictor' },
          { viewId: 'submitMarksView', label: 'Submit Marks' },
          { viewId: 'deleteMarksView', label: 'Delete Marks' },
          { viewId: 'processGradesView', label: 'Search & Export Grades' },
          { viewId: 'analyticsReportView', label: 'Visual Analytics' }
        ],
        admin: [
          { viewId: 'manageStudentsView', label: 'Manage Students (CSV & CRUD)' },
          { viewId: 'analyticsReportView', label: 'Performance Report & Analytics' },
          { viewId: 'notificationsView', label: 'Result Notifications (Mail-Merge)' }
        ]
      };

      const container = document.getElementById('buttonsContainer');
      container.innerHTML = '';
      (roleTabs[this.session.role] || []).forEach(tab => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'nav-tab';
        btn.dataset.view = tab.viewId;
        btn.textContent = tab.label;
        btn.addEventListener('click', () => this.showView(tab.viewId));
        container.appendChild(btn);
      });
    },

    bindListeners() {
      // Live Grade Predictor preview in Teacher Sessional Calculator
      ['attendance', 'assignments', 'currentMarks', 'studentId'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('input', () => this.previewCalculator());
      });

      // Teacher search & filters
      const searchInput = document.getElementById('searchStudentId');
      if (searchInput) searchInput.addEventListener('input', () => this.searchStudents());
      const gradeFilter = document.getElementById('gradeFilterSelect');
      if (gradeFilter) gradeFilter.addEventListener('change', () => this.searchStudents());
      const bonusFilter = document.getElementById('bonusFilterSelect');
      if (bonusFilter) bonusFilter.addEventListener('change', () => this.searchStudents());

      // Admin CRUD directory filter & delegated Edit/Delete actions
      const adminSearch = document.getElementById('adminSearchInput');
      if (adminSearch) adminSearch.addEventListener('input', () => this.renderAdminDirectory());

      const adminTable = document.getElementById('adminRecordsTable');
      if (adminTable) {
        adminTable.addEventListener('click', e => {
          const btn = e.target.closest('button[data-action][data-student-id]');
          if (!btn) return;
          const sid = btn.getAttribute('data-student-id');
          if (btn.getAttribute('data-action') === 'edit') {
            this.editAdminStudent(sid);
          } else if (btn.getAttribute('data-action') === 'delete') {
            this.deleteAdminStudent(sid);
          }
        });
      }

      // Student Enter-key search
      const studentInput = document.getElementById('studentNameInput');
      if (studentInput) {
        studentInput.addEventListener('keydown', e => {
          if (e.key === 'Enter') this.loadStudentMarks();
        });
      }

      // Mail-merge live preview updates
      ['mailStudentSelect', 'mailSubjectTemplate', 'mailBodyTemplate'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener('input', () => this.renderMailPreview());
          el.addEventListener('change', () => this.renderMailPreview());
        }
      });
    },

    showView(viewId) {
      const allowedByRole = {
        student: ['viewMarksView'],
        teacher: ['marksCalculatorView', 'submitMarksView', 'deleteMarksView', 'processGradesView', 'analyticsReportView'],
        admin: ['manageStudentsView', 'analyticsReportView', 'notificationsView']
      };

      if (!(allowedByRole[this.session.role] || []).includes(viewId)) {
        this.showFeedback('globalNotice', 'Access denied for this section.', 'error');
        return;
      }

      this.activeViewId = viewId;
      document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
      const target = document.getElementById(viewId);
      if (target) target.classList.remove('hidden');

      document.querySelectorAll('#buttonsContainer .nav-tab').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.view === viewId);
      });

      // Hydrate view-specific live data
      if (viewId === 'submitMarksView') this.renderSubjectMarksTable();
      if (viewId === 'processGradesView') this.searchStudents();
      if (viewId === 'manageStudentsView') {
        this.renderTopStudents();
        this.renderAdminDirectory();
      }
      if (viewId === 'analyticsReportView') this.generateReport();
      if (viewId === 'notificationsView') this.populateMailMergeStudents();
    },

    showFeedback(elementId, message, type = 'success', autoHideMs = 4500) {
      const el = document.getElementById(elementId);
      if (!el) return;
      el.innerHTML = `<div class="${escapeHtml(type)}">${escapeHtml(message)}</div>`;
      if (autoHideMs > 0) {
        clearTimeout(el._feedbackTimer);
        el._feedbackTimer = setTimeout(() => {
          el.innerHTML = '';
        }, autoHideMs);
      }
    },

    updateIntegrityBadge() {
      const badge = document.getElementById('integrityBadge');
      if (!badge || !this.store) return;
      const status = this.store.getIntegrityStatus();
      if (status.valid) {
        badge.className = 'pill pill-integrity-ok';
        badge.textContent = `Hash OK · #${status.shortHash} (${status.recordCount})`;
      } else {
        badge.className = 'pill pill-integrity-warn';
        badge.textContent = `Hash Mismatch · Click to Repair`;
      }
    },

    showIntegrityDetails() {
      const status = this.store.getIntegrityStatus();
      const notice = document.getElementById('globalNotice');
      if (!notice) return;

      if (!status.valid) {
        this.store.rehashAndRepair(this.session.username);
        this.updateIntegrityBadge();
        this.showFeedback('globalNotice', 'LocalStorage integrity checksum mismatch was detected and repaired.', 'info-banner', 6000);
        return;
      }

      const updated = status.updatedAt ? new Date(status.updatedAt).toLocaleString() : 'N/A';
      notice.innerHTML = `
        <div class="info-banner" style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px;">
          <span>
            <strong>Structured LocalStorage Integrity Verified:</strong>
            Schema v${status.version} · Digest <code class="mono">${escapeHtml(status.hash)}</code> ·
            ${status.recordCount} student record(s) · Last updated ${escapeHtml(updated)}
          </span>
          <button type="button" class="btn-sm btn-secondary" onclick="document.getElementById('globalNotice').innerHTML=''">Dismiss</button>
        </div>
      `;
    },

    logout() {
      this.auth.logout();
      window.location.href = 'select-role.html';
    },

    /* =======================================================================
       Reusable Sessional Breakdown Card Renderer
    ======================================================================== */
    renderBreakdownCard(ev, headerTitle, subtitle) {
      const attPct = Math.min(100, (Number(ev.attendanceMarks) / 10) * 100);
      const asgPct = Math.min(100, (Number(ev.assignmentMarks) / 10) * 100);
      const bonusPct = Math.min(100, (Number(ev.upgradeBonus) / 5) * 100);
      const sessPct = Math.min(100, (Number(ev.totalSessional) / 25) * 100);
      const totalPct = Math.min(100, Number(ev.totalWithSessional));

      const upgraded = Boolean(ev.wasUpgraded || Number(ev.upgradeBonus) > 0);
      return `
        <div class="glass-subcard" style="margin-top: 14px;">
          <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px; margin-bottom:14px;">
            <div>
              <h3 style="margin:0;">${escapeHtml(headerTitle)}</h3>
              ${subtitle ? `<p class="text-muted" style="margin:2px 0 0;">${escapeHtml(subtitle)}</p>` : ''}
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
              <span class="text-muted">Grade:</span>
              ${gradeBadgeHtml(ev.currentGrade)}
              ${upgraded ? `<span class="text-muted">→</span> ${gradeBadgeHtml(ev.newGrade)} <span class="bonus-tag">+${escapeHtml(ev.upgradeBonus)} Bonus</span>` : ''}
            </div>
          </div>

          <div class="meter-row">
            <div class="meter-head"><span>Attendance Marks</span><strong>${escapeHtml(ev.attendanceMarks)} / 10</strong></div>
            <div class="meter-track"><div class="meter-fill" style="width:${attPct}%"></div></div>
          </div>

          <div class="meter-row">
            <div class="meter-head"><span>Assignment Marks</span><strong>${escapeHtml(ev.assignmentMarks)} / 10</strong></div>
            <div class="meter-track"><div class="meter-fill" style="width:${asgPct}%"></div></div>
          </div>

          <div class="meter-row">
            <div class="meter-head"><span>Grade Upgrade Bonus</span><strong>${escapeHtml(ev.upgradeBonus)} / 5</strong></div>
            <div class="meter-track"><div class="meter-fill emerald" style="width:${bonusPct}%"></div></div>
          </div>

          <div class="meter-row">
            <div class="meter-head"><span>Total Sessional Marks</span><strong>${escapeHtml(ev.totalSessional)} / 25</strong></div>
            <div class="meter-track"><div class="meter-fill amber" style="width:${sessPct}%"></div></div>
          </div>

          <div class="meter-row" style="margin-bottom: 4px;">
            <div class="meter-head"><span>Final Total (Subject + Sessional)</span><strong>${escapeHtml(ev.totalWithSessional)} / 100</strong></div>
            <div class="meter-track"><div class="meter-fill emerald" style="width:${totalPct}%"></div></div>
          </div>

          <div class="predictor-box ${upgraded ? 'upgraded' : ''}">
            <div><strong>Dynamic Thresholding:</strong> ${escapeHtml(ev.upgradeReason || (upgraded ? 'Upgrade bonus applied.' : 'Standard threshold applied.'))}</div>
            <div style="margin-top: 6px;"><strong>Grade Predictor:</strong> ${escapeHtml(ev.predictorMessage || '')}</div>
          </div>
        </div>
      `;
    },

    /* =======================================================================
       STUDENT: View Marks
    ======================================================================== */
    loadStudentMarks() {
      const query = document.getElementById('studentNameInput').value.trim();
      const breakdownPanel = document.getElementById('studentBreakdownPanel');
      const list = document.getElementById('marksList');
      breakdownPanel.innerHTML = '';
      list.innerHTML = '';

      if (!query) {
        breakdownPanel.innerHTML = '<div class="error">Please enter a Student ID or Name.</div>';
        return;
      }

      const student = this.store.getStudent(query);
      const subjectMarks = this.store.getSubjectMarks(query);
      const subjectEntries = Object.entries(subjectMarks);

      if (!student && subjectEntries.length === 0) {
        breakdownPanel.innerHTML = `
          <div class="error">
            No marks found for "${escapeHtml(query)}". Ask your Teacher or Admin to evaluate your marks or upload the class CSV dataset.
          </div>
        `;
        return;
      }

      if (student) {
        const ev = root.SMES.Evaluator.evaluateSessional(
          student.attendance,
          student.assignmentsSubmitted,
          student.currentMarksOutOf75
        );
        const title = student.studentName
          ? `${student.studentName} (${student.studentId})`
          : `Student ${student.studentId}`;
        const subtitle = `Attendance: ${student.attendance}% · Assignments: ${student.assignmentsSubmitted}/5 · Current Marks: ${student.currentMarksOutOf75}/75`;
        breakdownPanel.innerHTML = this.renderBreakdownCard(ev, title, subtitle);
      }

      if (subjectEntries.length > 0) {
        subjectEntries.forEach(([subject, marks]) => {
          const li = document.createElement('li');
          const g = root.SMES.Evaluator.getGrade(marks);
          li.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <strong>${escapeHtml(subject)}</strong>
              ${gradeBadgeHtml(g)}
            </div>
            <div class="kpi-value" style="font-size:1.35rem; margin-top:8px;">${escapeHtml(marks)} <span class="text-muted">/ 100</span></div>
          `;
          list.appendChild(li);
        });
      }
    },

    /* =======================================================================
       TEACHER: Sessional Marks Calculator & Live Grade Predictor
    ======================================================================== */
    previewCalculator() {
      const attRaw = document.getElementById('attendance').value;
      const asgRaw = document.getElementById('assignments').value;
      const curRaw = document.getElementById('currentMarks').value;
      const resultEl = document.getElementById('result');

      if (attRaw === '' || asgRaw === '' || curRaw === '') {
        return;
      }

      const att = parseFloat(attRaw);
      const asg = parseFloat(asgRaw);
      const cur = parseFloat(curRaw);

      if (isNaN(att) || att < 0 || att > 100 || isNaN(asg) || asg < 0 || asg > 5 || isNaN(cur) || cur < 0 || cur > 75) {
        resultEl.innerHTML = '<div class="error">Check input bounds: Attendance 0–100%, Assignments 0–5, Current Marks 0–75.</div>';
        return;
      }

      const ev = root.SMES.Evaluator.evaluateSessional(att, asg, cur);
      const studentId = document.getElementById('studentId').value.trim() || 'Live Preview';
      resultEl.innerHTML = this.renderBreakdownCard(
        ev,
        `Predicted Result — ${studentId}`,
        `Base Total before bonus: ${ev.baseTotal} / 100`
      );
    },

    calculate() {
      if (!this.requirePermission('calculator:use', 'calcFeedback')) return;

      const studentId = document.getElementById('studentId').value.trim();
      const studentName = document.getElementById('calcStudentName').value.trim();
      const attendance = parseFloat(document.getElementById('attendance').value);
      const assignments = parseFloat(document.getElementById('assignments').value);
      const currentMarks = parseFloat(document.getElementById('currentMarks').value);

      if (!studentId) {
        this.showFeedback('calcFeedback', 'Please enter a valid Student ID.', 'error');
        return;
      }
      if (isNaN(attendance) || attendance < 0 || attendance > 100) {
        this.showFeedback('calcFeedback', 'Attendance percentage must be between 0 and 100.', 'error');
        return;
      }
      if (isNaN(assignments) || assignments < 0 || assignments > 5) {
        this.showFeedback('calcFeedback', 'Assignments submitted must be between 0 and 5.', 'error');
        return;
      }
      if (isNaN(currentMarks) || currentMarks < 0 || currentMarks > 75) {
        this.showFeedback('calcFeedback', 'Current marks must be between 0 and 75.', 'error');
        return;
      }

      const ev = root.SMES.Evaluator.evaluateSessional(attendance, assignments, currentMarks);
      this.store.upsertStudent({
        studentId,
        studentName,
        attendance,
        assignmentsSubmitted: assignments,
        currentMarksOutOf75: currentMarks,
        evaluation: ev
      }, this.session.username);

      this.updateIntegrityBadge();
      document.getElementById('result').innerHTML = this.renderBreakdownCard(
        ev,
        studentName ? `${studentName} (${studentId})` : `Student ${studentId}`,
        `Saved to hashed LocalStorage · Base Total: ${ev.baseTotal} / 100`
      );
      this.showFeedback('calcFeedback', `Calculated & saved sessional evaluation for ${studentId}.`);
    },

    resetCalculator() {
      ['studentId', 'calcStudentName', 'attendance', 'assignments', 'currentMarks'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      document.getElementById('result').innerHTML =
        '<p class="text-muted">Enter Attendance, Assignments, and Current Marks to preview real-time sessional marks, bonus eligibility, and next-grade gap prediction.</p>';
      document.getElementById('calcFeedback').innerHTML = '';
    },

    /* =======================================================================
       TEACHER: Submit & Delete Subject Marks
    ======================================================================== */
    submitMarks() {
      if (!this.requirePermission('marks:submit', 'submitMarksFeedback')) return;

      const name = document.getElementById('studentName').value.trim();
      const subject = document.getElementById('subject').value.trim();
      const marks = parseFloat(document.getElementById('marks').value);

      if (!name || !subject || isNaN(marks) || marks < 0 || marks > 100) {
        this.showFeedback('submitMarksFeedback', 'Please fill in student ID/name, subject, and marks (0–100).', 'error');
        return;
      }

      this.store.setSubjectMark(name, subject, marks, this.session.username);
      this.updateIntegrityBadge();
      this.renderSubjectMarksTable();
      this.showFeedback('submitMarksFeedback', `Subject marks submitted for ${name} in ${subject} (${marks}/100).`);
      ['studentName', 'subject', 'marks'].forEach(id => (document.getElementById(id).value = ''));
    },

    renderSubjectMarksTable() {
      const container = document.getElementById('subjectMarksTableContainer');
      if (!container) return;

      const all = this.store.getAllSubjectMarks();
      const rows = [];
      Object.values(all).forEach(entry => {
        Object.entries(entry.subjects || {}).forEach(([subject, marks]) => {
          rows.push({ student: entry.displayName, subject, marks });
        });
      });

      if (rows.length === 0) {
        container.innerHTML = '<p class="text-muted">No individual subject marks recorded yet.</p>';
        return;
      }

      container.innerHTML = `
        <div class="table-wrap">
          <table class="glass-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Subject</th>
                <th>Marks</th>
                <th>Grade</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map(r => `
                <tr>
                  <td><strong>${escapeHtml(r.student)}</strong></td>
                  <td>${escapeHtml(r.subject)}</td>
                  <td>${escapeHtml(r.marks)} / 100</td>
                  <td>${gradeBadgeHtml(root.SMES.Evaluator.getGrade(r.marks))}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    },

    deleteMarks() {
      if (!this.requirePermission('marks:delete_subject', 'deleteMarksFeedback')) return;

      const name = document.getElementById('delStudentName').value.trim();
      const subject = document.getElementById('delSubject').value.trim();

      if (!name || !subject) {
        this.showFeedback('deleteMarksFeedback', 'Please fill in both student ID/name and subject.', 'error');
        return;
      }

      const deleted = this.store.deleteSubjectMark(name, subject, this.session.username);
      if (deleted) {
        this.updateIntegrityBadge();
        this.showFeedback('deleteMarksFeedback', `Deleted ${subject} marks for ${name}.`);
      } else {
        this.showFeedback('deleteMarksFeedback', `No subject marks found for "${name}" in "${subject}".`, 'error');
      }
      ['delStudentName', 'delSubject'].forEach(id => (document.getElementById(id).value = ''));
    },

    /* =======================================================================
       TEACHER: Search, Filter & Export Processed Grades
    ======================================================================== */
    searchStudents() {
      const resultsDiv = document.getElementById('searchResults');
      if (!resultsDiv) return;

      const students = this.store.getAllStudents();
      if (students.length === 0) {
        resultsDiv.innerHTML = '<div class="info-banner">No evaluated student records available yet. Use the Calculator or ask Admin to import a CSV file.</div>';
        return;
      }

      const query = (document.getElementById('searchStudentId')?.value || '').trim().toLowerCase();
      const gradeFilter = document.getElementById('gradeFilterSelect')?.value || 'ALL';
      const bonusFilter = document.getElementById('bonusFilterSelect')?.value || 'ALL';

      const filtered = students.filter(s => {
        const ev = s.evaluation || root.SMES.Evaluator.evaluateSessional(s.attendance, s.assignmentsSubmitted, s.currentMarksOutOf75);
        const matchesQuery = !query ||
          s.studentId.toLowerCase().includes(query) ||
          (s.studentName && s.studentName.toLowerCase().includes(query));
        const matchesGrade = gradeFilter === 'ALL' || String(ev.newGrade) === gradeFilter;
        const upgraded = Number(ev.upgradeBonus) > 0;
        const matchesBonus = bonusFilter === 'ALL' ||
          (bonusFilter === 'UPGRADED' && upgraded) ||
          (bonusFilter === 'NOT_UPGRADED' && !upgraded);
        return matchesQuery && matchesGrade && matchesBonus;
      });

      if (filtered.length === 0) {
        resultsDiv.innerHTML = '<div class="error">No students match the current search and filter criteria.</div>';
        return;
      }

      resultsDiv.innerHTML = `
        <p class="text-muted" style="margin-bottom:6px;">Showing ${filtered.length} of ${students.length} evaluated student records</p>
        <div class="table-wrap">
          <table class="glass-table">
            <thead>
              <tr>
                <th>Student ID</th>
                <th>Name</th>
                <th>Attendance</th>
                <th>Assignments</th>
                <th>Current (/75)</th>
                <th>Bonus (/5)</th>
                <th>Sessional (/25)</th>
                <th>Final (/100)</th>
                <th>Grade</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map(s => {
                const ev = s.evaluation || root.SMES.Evaluator.evaluateSessional(s.attendance, s.assignmentsSubmitted, s.currentMarksOutOf75);
                const upgraded = Number(ev.upgradeBonus) > 0;
                return `
                  <tr>
                    <td><strong>${escapeHtml(s.studentId)}</strong></td>
                    <td>${escapeHtml(s.studentName || '—')}</td>
                    <td>${escapeHtml(s.attendance)}%</td>
                    <td>${escapeHtml(s.assignmentsSubmitted)} / 5</td>
                    <td>${escapeHtml(s.currentMarksOutOf75)}</td>
                    <td>${upgraded ? `<span class="bonus-tag">+${escapeHtml(ev.upgradeBonus)}</span>` : '0.00'}</td>
                    <td>${escapeHtml(ev.totalSessional)}</td>
                    <td><strong>${escapeHtml(ev.totalWithSessional)}</strong></td>
                    <td>${upgraded ? `${gradeBadgeHtml(ev.currentGrade)} → ` : ''}${gradeBadgeHtml(ev.newGrade)}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
    },

    exportProcessedGrades() {
      if (!this.requirePermission('grades:export', 'exportResults')) return;
      const students = this.store.getAllStudents();
      const targetFeedback = this.activeViewId === 'manageStudentsView' ? 'processingResults' : 'exportResults';

      if (students.length === 0) {
        this.showFeedback(targetFeedback, 'No evaluated student records available to export.', 'error');
        return;
      }

      const csv = root.SMES.CSV.generateProcessedCSV(students);
      root.SMES.CSV.triggerDownload(csv, 'student_grades_processed.csv');
      this.showFeedback(targetFeedback, `Exported ${students.length} evaluated student records to student_grades_processed.csv.`);
    },

    /* =======================================================================
       ADMIN: Bulk CSV Upload + Data Sanitization + Full CRUD
    ======================================================================== */
    processStudentData() {
      if (!this.requirePermission('csv:import', 'processingResults')) return;

      const fileInput = document.getElementById('csvFileInput');
      const file = fileInput.files[0];
      if (!file) {
        this.showFeedback('processingResults', 'Please select a CSV file to process.', 'error');
        return;
      }
      if (!file.name.toLowerCase().endsWith('.csv')) {
        this.showFeedback('processingResults', 'Please upload a valid .csv file.', 'error');
        return;
      }

      const reader = new FileReader();
      reader.onload = e => this.ingestCSVText(e.target.result, file.name);
      reader.onerror = () => this.showFeedback('processingResults', 'Error reading the selected CSV file.', 'error');
      reader.readAsText(file);
    },

    loadSampleDataset() {
      if (!this.requirePermission('csv:import', 'processingResults')) return;
      this.ingestCSVText(SAMPLE_STUDENTS_CSV, 'sample_students.csv');
    },

    ingestCSVText(csvText, sourceName) {
      try {
        const replace = document.getElementById('csvImportMode')?.value === 'replace';
        const parsed = root.SMES.CSV.parseAndSanitizeCSV(csvText, root.SMES.Evaluator);

        this.store.bulkUpsertStudents(parsed.records, {
          replace,
          actor: this.session.username
        });

        this.updateIntegrityBadge();
        this.renderTopStudents();
        this.renderAdminDirectory();

        const s = parsed.summary;
        this.showFeedback(
          'processingResults',
          `Processed ${sourceName}: ${s.validRecords} valid student records imported (${s.sanitizedFieldsCount} field(s) sanitized, ${s.skippedCount} skipped, ${s.duplicateCount} duplicates merged).`,
          'success',
          0
        );

        this.renderSanitizationReport(s, parsed.records.slice(0, 2));
      } catch (err) {
        this.showFeedback('processingResults', `CSV Processing Error: ${err.message}`, 'error', 0);
      }
    },

    renderSanitizationReport(summary, sampleRecords) {
      const box = document.getElementById('sanitizationReport');
      if (!box) return;
      box.classList.remove('hidden');

      const mappedCols = summary.mappedColumns
        .map(m => `<span class="threshold-chip">${escapeHtml(m.raw)} → <strong>${escapeHtml(m.canonical)}</strong></span>`)
        .join('');

      const warningsHtml = summary.warnings.length > 0
        ? `<h4 style="margin-top:12px;">Data Sanitization Log (${summary.warnings.length})</h4>
           <ul class="sanitization-list">${summary.warnings.map(w => `<li>${escapeHtml(w)}</li>`).join('')}</ul>`
        : '<p class="text-muted" style="margin-top:10px;">All fields passed schema validation with zero anomalies.</p>';

      box.innerHTML = `
        <div class="info-banner" style="margin-top:0;">
          <strong>Standardized Schema Mapping (${summary.mappedColumns.length} columns):</strong>
          <div class="threshold-chips">${mappedCols}</div>
          ${warningsHtml}
          <details style="margin-top: 10px;">
            <summary style="cursor:pointer; font-weight:600;">Inspect Standardized JSON Schema Sample</summary>
            <div class="code-preview">${escapeHtml(JSON.stringify(sampleRecords, null, 2))}</div>
          </details>
        </div>
      `;
    },

    saveAdminStudent() {
      if (!this.requirePermission('marks:update', 'crudFeedback')) return;

      const studentId = document.getElementById('crudStudentId').value.trim();
      const studentName = document.getElementById('crudStudentName').value.trim();
      const email = document.getElementById('crudEmail').value.trim();
      const attendance = parseFloat(document.getElementById('crudAttendance').value);
      const assignments = parseFloat(document.getElementById('crudAssignments').value);
      const currentMarks = parseFloat(document.getElementById('crudCurrentMarks').value);

      if (!studentId) {
        this.showFeedback('crudFeedback', 'Student ID is required.', 'error');
        return;
      }
      if (isNaN(attendance) || attendance < 0 || attendance > 100) {
        this.showFeedback('crudFeedback', 'Attendance must be between 0 and 100.', 'error');
        return;
      }
      if (isNaN(assignments) || assignments < 0 || assignments > 5) {
        this.showFeedback('crudFeedback', 'Assignments submitted must be between 0 and 5.', 'error');
        return;
      }
      if (isNaN(currentMarks) || currentMarks < 0 || currentMarks > 75) {
        this.showFeedback('crudFeedback', 'Current marks must be between 0 and 75.', 'error');
        return;
      }

      const ev = root.SMES.Evaluator.evaluateSessional(attendance, assignments, currentMarks);
      this.store.upsertStudent({
        studentId,
        studentName,
        email,
        attendance,
        assignmentsSubmitted: assignments,
        currentMarksOutOf75: currentMarks,
        evaluation: ev
      }, this.session.username);

      this.updateIntegrityBadge();
      this.renderTopStudents();
      this.renderAdminDirectory();
      this.showFeedback('crudFeedback', `Saved student ${studentId} (Final: ${ev.totalWithSessional}/100, Grade ${ev.newGrade}).`);
      this.resetCrudForm();
    },

    editAdminStudent(studentId) {
      const student = this.store.getStudent(studentId);
      if (!student) return;
      document.getElementById('crudFormHeading').textContent = `2. Editing Student Record: ${student.studentId}`;
      document.getElementById('crudStudentId').value = student.studentId;
      document.getElementById('crudStudentName').value = student.studentName || '';
      document.getElementById('crudEmail').value = student.email || '';
      document.getElementById('crudAttendance').value = student.attendance;
      document.getElementById('crudAssignments').value = student.assignmentsSubmitted;
      document.getElementById('crudCurrentMarks').value = student.currentMarksOutOf75;
      document.getElementById('crudStudentId').focus();
    },

    deleteAdminStudent(studentId) {
      if (!this.requirePermission('marks:delete_student', 'crudFeedback')) return;
      if (!confirm(`Delete all stored records for student "${studentId}"?`)) return;

      this.store.deleteStudent(studentId, this.session.username);
      this.updateIntegrityBadge();
      this.renderTopStudents();
      this.renderAdminDirectory();
      this.showFeedback('crudFeedback', `Deleted student record ${studentId}.`);
    },

    clearAllRecords() {
      if (!this.requirePermission('marks:delete_student', 'crudFeedback')) return;
      if (!confirm('Clear ALL student records and subject marks from LocalStorage?')) return;

      this.store.clearAll(this.session.username);
      this.updateIntegrityBadge();
      this.renderTopStudents();
      this.renderAdminDirectory();
      document.getElementById('sanitizationReport').classList.add('hidden');
      this.showFeedback('processingResults', 'All stored records cleared and LocalStorage re-hashed.', 'info-banner');
    },

    resetCrudForm() {
      document.getElementById('crudFormHeading').textContent = '2. Add / Edit Student Record (CRUD)';
      ['crudStudentId', 'crudStudentName', 'crudEmail', 'crudAttendance', 'crudAssignments', 'crudCurrentMarks'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
    },

    updateMarks() {
      if (!this.requirePermission('marks:update', 'updateMarksFeedback')) return;

      const studentId = document.getElementById('updateStudentId').value.trim();
      const subject = document.getElementById('updateSubject').value.trim();
      const marks = parseFloat(document.getElementById('updateMarks').value);

      if (!studentId || !subject || isNaN(marks) || marks < 0 || marks > 100) {
        this.showFeedback('updateMarksFeedback', 'Please fill in Student ID, Subject, and Marks (0–100).', 'error');
        return;
      }

      this.store.setSubjectMark(studentId, subject, marks, this.session.username);
      this.updateIntegrityBadge();
      this.showFeedback('updateMarksFeedback', `Updated ${subject} marks to ${marks}/100 for ${studentId}.`);
      ['updateStudentId', 'updateSubject', 'updateMarks'].forEach(id => (document.getElementById(id).value = ''));
    },

    renderTopStudents() {
      const container = document.getElementById('topStudentsList');
      if (!container) return;

      const students = this.store.getAllStudents().slice(0, 5);
      if (students.length === 0) {
        container.innerHTML = '<p class="text-muted">Upload a CSV or add students to view the Top 5 leaderboard.</p>';
        return;
      }

      container.innerHTML = `
        <div class="leaderboard-grid">
          ${students.map((s, idx) => {
            const ev = s.evaluation || root.SMES.Evaluator.evaluateSessional(s.attendance, s.assignmentsSubmitted, s.currentMarksOutOf75);
            return `
              <div class="leader-card">
                <span class="leader-rank">Rank #${idx + 1}</span>
                <strong>${escapeHtml(s.studentId)}${s.studentName ? ` · ${escapeHtml(s.studentName)}` : ''}</strong>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px;">
                  <span>${escapeHtml(ev.totalWithSessional)} / 100</span>
                  ${gradeBadgeHtml(ev.newGrade)}
                </div>
                <span class="text-muted">Sessional: ${escapeHtml(ev.totalSessional)}/25 (Bonus +${escapeHtml(ev.upgradeBonus)})</span>
              </div>
            `;
          }).join('')}
        </div>
      `;
    },

    renderAdminDirectory() {
      const container = document.getElementById('adminRecordsTable');
      if (!container) return;

      const query = (document.getElementById('adminSearchInput')?.value || '').trim().toLowerCase();
      const students = this.store.getAllStudents().filter(s =>
        !query ||
        s.studentId.toLowerCase().includes(query) ||
        (s.studentName && s.studentName.toLowerCase().includes(query))
      );

      if (students.length === 0) {
        container.innerHTML = '<p class="text-muted" style="margin-top:12px;">No student records stored yet. Click "Load sample_students.csv" above or add a student manually.</p>';
        return;
      }

      container.innerHTML = `
        <div class="table-wrap">
          <table class="glass-table">
            <thead>
              <tr>
                <th>Student ID</th>
                <th>Name</th>
                <th>Attendance</th>
                <th>Assignments</th>
                <th>Current (/75)</th>
                <th>Bonus</th>
                <th>Final (/100)</th>
                <th>Grade</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${students.map(s => {
                const ev = s.evaluation || root.SMES.Evaluator.evaluateSessional(s.attendance, s.assignmentsSubmitted, s.currentMarksOutOf75);
                const upgraded = Number(ev.upgradeBonus) > 0;
                return `
                  <tr>
                    <td><strong>${escapeHtml(s.studentId)}</strong></td>
                    <td>${escapeHtml(s.studentName || '—')}</td>
                    <td>${escapeHtml(s.attendance)}%</td>
                    <td>${escapeHtml(s.assignmentsSubmitted)} / 5</td>
                    <td>${escapeHtml(s.currentMarksOutOf75)}</td>
                    <td>${upgraded ? `<span class="bonus-tag">+${escapeHtml(ev.upgradeBonus)}</span>` : '0.00'}</td>
                    <td><strong>${escapeHtml(ev.totalWithSessional)}</strong></td>
                    <td>${gradeBadgeHtml(ev.newGrade)}</td>
                    <td style="white-space:nowrap;">
                      <button type="button" class="btn-sm btn-secondary" data-action="edit" data-student-id="${escapeHtml(s.studentId)}">Edit</button>
                      <button type="button" class="btn-sm btn-danger" data-action="delete" data-student-id="${escapeHtml(s.studentId)}">Delete</button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
    },

    /* =======================================================================
       ADMIN & TEACHER: Institutional Performance Report & Chart.js Analytics
    ======================================================================== */
    generateReport() {
      if (!this.requirePermission('analytics:view', 'reportFeedback')) return;

      const students = this.store.getAllStudents();
      const kpiContainer = document.getElementById('kpiContainer');
      const reportDiv = document.getElementById('reportResults');
      const chartsGrid = document.getElementById('chartsGrid');

      if (students.length === 0) {
        kpiContainer.innerHTML = '';
        chartsGrid.classList.add('hidden');
        reportDiv.innerHTML = '<div class="info-banner">No student data available yet. Import a CSV or evaluate students to generate visual analytics and performance reports.</div>';
        return;
      }

      chartsGrid.classList.remove('hidden');
      const summary = root.SMES.Evaluator.summarizeBatch(students);

      kpiContainer.innerHTML = `
        <div class="kpi-card">
          <div class="kpi-label">Total Students</div>
          <div class="kpi-value">${summary.totalStudents}</div>
          <div class="kpi-sub">Evaluated records</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Class Average</div>
          <div class="kpi-value">${summary.averageMarks}</div>
          <div class="kpi-sub">Range: ${summary.lowestScore} – ${summary.highestScore}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Pass Rate</div>
          <div class="kpi-value">${summary.passRate}%</div>
          <div class="kpi-sub">${summary.passCount} passed · ${summary.failCount} failed</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Bonus Upgrades</div>
          <div class="kpi-value">${summary.upgradedCount}</div>
          <div class="kpi-sub">+${summary.totalBonusAwarded} total bonus pts</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Avg Attendance</div>
          <div class="kpi-value">${summary.averageAttendance}%</div>
          <div class="kpi-sub">Weighted 10% of score</div>
        </div>
      `;

      const grades = [10, 9, 8, 7, 6, 5, 'F'];
      reportDiv.innerHTML = `
        <div class="glass-subcard">
          <h3>Institutional Grade Distribution Summary</h3>
          <div class="table-wrap">
            <table class="glass-table">
              <thead>
                <tr>
                  <th>Grade</th>
                  <th>Threshold</th>
                  <th>Before Bonus</th>
                  <th>After Bonus (Final)</th>
                  <th>Net Shift</th>
                  <th>Share (%)</th>
                </tr>
              </thead>
              <tbody>
                ${grades.map(g => {
                  const before = summary.preBonusDistribution[g] || 0;
                  const after = summary.gradeDistribution[g] || 0;
                  const shift = after - before;
                  const share = ((after / summary.totalStudents) * 100).toFixed(1);
                  const thresholdObj = root.SMES.Evaluator.DEFAULT_THRESHOLDS.find(t => String(t.grade) === String(g));
                  const threshText = g === 'F' ? '< 35' : `≥ ${thresholdObj?.minMarks}`;
                  const shiftStr = shift > 0 ? `+${shift}` : String(shift);
                  return `
                    <tr>
                      <td>${gradeBadgeHtml(g)}</td>
                      <td>${threshText}</td>
                      <td>${before}</td>
                      <td><strong>${after}</strong></td>
                      <td>${shiftStr}</td>
                      <td>${share}%</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;

      // Render Chart.js visualizations (with native Canvas fallback if offline)
      root.SMES.Analytics.renderAnalytics(students, summary, {
        distribution: 'gradeDistributionChart',
        bonusImpact: 'bonusImpactChart',
        trend: 'attendanceTrendChart'
      });
    },

    exportReportCSV() {
      const students = this.store.getAllStudents();
      if (students.length === 0) {
        this.showFeedback('reportFeedback', 'No data available to export report.', 'error');
        return;
      }
      const summary = root.SMES.Evaluator.summarizeBatch(students);
      const csv = root.SMES.CSV.generateReportCSV(summary);
      root.SMES.CSV.triggerDownload(csv, 'institutional_performance_report.csv');
      this.showFeedback('reportFeedback', 'Exported institutional_performance_report.csv.');
    },

    exportBackupJSON() {
      if (!this.requirePermission('storage:backup', 'reportFeedback')) return;
      const json = this.store.exportBackupJSON();
      root.SMES.CSV.triggerDownload(json, 'smes_hashed_backup.json', 'application/json;charset=utf-8;');
      this.showFeedback('reportFeedback', 'Exported integrity-hashed JSON backup (smes_hashed_backup.json).');
    },

    importBackupJSON(event) {
      if (!this.requirePermission('storage:backup', 'reportFeedback')) return;
      const file = event.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = e => {
        try {
          this.store.importBackupJSON(e.target.result, this.session.username);
          this.updateIntegrityBadge();
          this.generateReport();
          this.showFeedback('reportFeedback', 'Backup verified and restored successfully.');
        } catch (err) {
          this.showFeedback('reportFeedback', `Restore failed: ${err.message}`, 'error', 6000);
        }
        event.target.value = '';
      };
      reader.readAsText(file);
    },

    /* =======================================================================
       ADMIN: Result Notifications (Client-Side Mail-Merge)
    ======================================================================== */
    populateMailMergeStudents() {
      const select = document.getElementById('mailStudentSelect');
      if (!select) return;

      const students = this.store.getAllStudents();
      select.innerHTML = '';

      if (students.length === 0) {
        select.innerHTML = '<option value="">-- No evaluated students --</option>';
        document.getElementById('mailPreviewHeader').textContent = 'Import or add student records to generate personalized notifications.';
        document.getElementById('mailPreviewBody').textContent = '';
        return;
      }

      students.forEach(s => {
        const opt = document.createElement('option');
        opt.value = s.studentId;
        opt.textContent = `${s.studentId}${s.studentName ? ` — ${s.studentName}` : ''} (Grade ${s.evaluation?.newGrade ?? 'F'})`;
        select.appendChild(opt);
      });

      this.renderMailPreview();
    },

    renderMailPreview() {
      const studentId = document.getElementById('mailStudentSelect')?.value;
      const headerEl = document.getElementById('mailPreviewHeader');
      const bodyEl = document.getElementById('mailPreviewBody');
      if (!studentId || !headerEl || !bodyEl) return;

      const student = this.store.getStudent(studentId);
      if (!student) return;

      const subjectTpl = document.getElementById('mailSubjectTemplate').value;
      const bodyTpl = document.getElementById('mailBodyTemplate').value;
      const rendered = root.SMES.CSV.renderNotification(student, subjectTpl, bodyTpl);

      headerEl.innerHTML = `<strong>To:</strong> ${escapeHtml(student.email || '(no email on record)')} &nbsp;|&nbsp; <strong>Subject:</strong> ${escapeHtml(rendered.subject)}`;
      bodyEl.textContent = rendered.body;
    },

    openMailtoDraft() {
      const studentId = document.getElementById('mailStudentSelect')?.value;
      const student = studentId ? this.store.getStudent(studentId) : null;
      if (!student) {
        this.showFeedback('mailFeedback', 'Select a student first.', 'error');
        return;
      }
      const subjectTpl = document.getElementById('mailSubjectTemplate').value;
      const bodyTpl = document.getElementById('mailBodyTemplate').value;
      const rendered = root.SMES.CSV.renderNotification(student, subjectTpl, bodyTpl);
      const to = encodeURIComponent(student.email || '');
      const mailto = `mailto:${to}?subject=${encodeURIComponent(rendered.subject)}&body=${encodeURIComponent(rendered.body)}`;
      window.location.href = mailto;
    },

    copyMailPreview() {
      const text = document.getElementById('mailPreviewBody')?.textContent || '';
      if (!text) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => {
          this.showFeedback('mailFeedback', 'Copied personalized notification to clipboard.');
        });
      }
    },

    exportMailMergeCSV() {
      if (!this.requirePermission('notifications:mailmerge', 'mailFeedback')) return;
      const students = this.store.getAllStudents();
      if (students.length === 0) {
        this.showFeedback('mailFeedback', 'No student records available to export mail-merge data.', 'error');
        return;
      }
      const subjectTpl = document.getElementById('mailSubjectTemplate').value;
      const bodyTpl = document.getElementById('mailBodyTemplate').value;
      const csv = root.SMES.CSV.generateMailMergeCSV(students, subjectTpl, bodyTpl);
      root.SMES.CSV.triggerDownload(csv, 'result_notifications_mailmerge.csv');
      this.showFeedback('mailFeedback', `Exported ${students.length} personalized notices to result_notifications_mailmerge.csv.`);
    }
  };

  root.Dashboard = Dashboard;
  document.addEventListener('DOMContentLoaded', () => Dashboard.init());
})(window);
