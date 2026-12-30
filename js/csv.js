/**
 * Robust CSV Parser, Data Sanitization Layer, Schema Mapper, and Export Engine.
 * Handles inconsistent header naming, messy formatting (%, whitespace, BOM, CRLF, quotes),
 * clamping/validation, and mapping into the standardized SMES JSON schema.
 */
(function (root) {
  'use strict';

  const HEADER_ALIASES = {
    studentId: [
      'studentid', 'student_id', 'id', 'rollno', 'rollnumber', 'roll', 'sid', 'regno', 'registrationno'
    ],
    studentName: [
      'studentname', 'student_name', 'name', 'fullname', 'full_name', 'student'
    ],
    email: [
      'email', 'emailid', 'emailaddress', 'mail', 'studentemail'
    ],
    attendance: [
      'attendance', 'attendancepct', 'attendancepercent', 'attendancepercentage', 'att', 'attend'
    ],
    assignmentsSubmitted: [
      'assignmentssubmitted', 'assignments', 'assignment', 'assignmentcount', 'asg', 'assignmentsoutof5'
    ],
    currentMarksOutOf75: [
      'currentmarksoutof75', 'currentmarks', 'marks', 'subjectmarks', 'internalmarks', 'exammarks', 'marksoutof75', 'score'
    ],
    subject: [
      'subject', 'course', 'subjectname', 'coursename'
    ]
  };

  function normalizeHeaderToken(header) {
    return String(header || '')
      .replace(/^\uFEFF/, '')
      .toLowerCase()
      .replace(/\(.*?\)/g, '')
      .replace(/[^a-z0-9]/g, '');
  }

  function resolveHeaderMapping(rawHeaders) {
    const mapping = {};
    const mappedInfo = [];

    rawHeaders.forEach((raw, index) => {
      const token = normalizeHeaderToken(raw);
      let canonical = null;

      // Exact match first (also check with parentheses preserved without punctuation for CurrentMarksOutOf75)
      const fullToken = String(raw || '').replace(/^\uFEFF/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
      for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
        if (aliases.includes(fullToken) || aliases.includes(token)) {
          canonical = field;
          break;
        }
      }

      if (canonical && mapping[canonical] === undefined) {
        mapping[canonical] = index;
        mappedInfo.push({ raw: raw.trim(), canonical });
      }
    });

    return { mapping, mappedInfo };
  }

  /**
   * RFC-4180 compliant CSV line parser supporting quoted commas and escaped double quotes.
   */
  function parseCSVLine(line) {
    const values = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        values.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    values.push(current.trim());
    return values;
  }

  function sanitizeText(val, maxLen = 80) {
    return String(val ?? '')
      .replace(/[\x00-\x1F\x7F]/g, '')
      .replace(/[<>]/g, '')
      .trim()
      .slice(0, maxLen);
  }

  function sanitizeNumeric(rawValue, min, max, fieldLabel, rowNum, warnings) {
    const cleaned = String(rawValue ?? '')
      .replace(/%/g, '')
      .replace(/\/.*$/, '') // handles values like "4/5" or "65/75"
      .replace(/,/g, '')
      .trim();

    if (cleaned === '') {
      warnings.push(`Row ${rowNum}: Missing ${fieldLabel}, defaulted to ${min}.`);
      return { value: min, sanitized: true };
    }

    const parsed = parseFloat(cleaned);
    if (isNaN(parsed)) {
      warnings.push(`Row ${rowNum}: Non-numeric ${fieldLabel} ("${rawValue}"), defaulted to ${min}.`);
      return { value: min, sanitized: true };
    }

    if (parsed < min) {
      warnings.push(`Row ${rowNum}: ${fieldLabel} (${parsed}) below ${min}, clamped to ${min}.`);
      return { value: min, sanitized: true };
    }
    if (parsed > max) {
      warnings.push(`Row ${rowNum}: ${fieldLabel} (${parsed}) above ${max}, clamped to ${max}.`);
      return { value: max, sanitized: true };
    }

    const wasFormatted = cleaned !== String(rawValue ?? '').trim();
    if (wasFormatted) {
      warnings.push(`Row ${rowNum}: Sanitized ${fieldLabel} format ("${rawValue}" -> ${parsed}).`);
    }
    return { value: parsed, sanitized: wasFormatted };
  }

  /**
   * Parse, sanitize, validate, deduplicate, and evaluate a CSV text payload.
   */
  function parseAndSanitizeCSV(csvText, evaluator) {
    const evalEngine = evaluator || (root.SMES && root.SMES.Evaluator);
    if (!evalEngine) {
      throw new Error('Evaluator module is required to process CSV records.');
    }

    const cleanText = String(csvText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = cleanText.split('\n').filter(l => l.trim().length > 0);

    if (lines.length < 2) {
      throw new Error('CSV file must include a header row and at least one student record.');
    }

    const rawHeaders = parseCSVLine(lines[0]);
    const { mapping, mappedInfo } = resolveHeaderMapping(rawHeaders);

    const requiredCanonical = ['studentId', 'attendance', 'assignmentsSubmitted', 'currentMarksOutOf75'];
    const missing = requiredCanonical.filter(f => mapping[f] === undefined);

    if (missing.length > 0) {
      throw new Error(`Missing required CSV columns: ${missing.join(', ')}. Detected headers: ${rawHeaders.join(', ')}`);
    }

    const warnings = [];
    const skippedRows = [];
    const recordsById = new Map();
    let sanitizedFieldsCount = 0;
    let duplicateCount = 0;

    for (let i = 1; i < lines.length; i++) {
      const rowNum = i + 1;
      const cells = parseCSVLine(lines[i]);

      const rawId = sanitizeText(cells[mapping.studentId], 40);
      if (!rawId) {
        skippedRows.push({ row: rowNum, reason: 'Missing StudentID' });
        continue;
      }

      const studentName = mapping.studentName !== undefined ? sanitizeText(cells[mapping.studentName], 80) : '';
      const rawEmail = mapping.email !== undefined ? sanitizeText(cells[mapping.email], 120) : '';
      const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : '';
      if (rawEmail && !email) {
        warnings.push(`Row ${rowNum} (${rawId}): Invalid email "${rawEmail}" ignored.`);
        sanitizedFieldsCount++;
      }

      const attRes = sanitizeNumeric(cells[mapping.attendance], 0, 100, 'Attendance', rowNum, warnings);
      const asgRes = sanitizeNumeric(cells[mapping.assignmentsSubmitted], 0, 5, 'AssignmentsSubmitted', rowNum, warnings);
      const curRes = sanitizeNumeric(cells[mapping.currentMarksOutOf75], 0, 75, 'CurrentMarksOutOf75', rowNum, warnings);

      if (attRes.sanitized) sanitizedFieldsCount++;
      if (asgRes.sanitized) sanitizedFieldsCount++;
      if (curRes.sanitized) sanitizedFieldsCount++;

      const subject = mapping.subject !== undefined ? sanitizeText(cells[mapping.subject], 60) : '';
      const evaluation = evalEngine.evaluateSessional(attRes.value, asgRes.value, curRes.value);

      const normalizedId = rawId.toUpperCase();
      if (recordsById.has(normalizedId)) {
        duplicateCount++;
        warnings.push(`Row ${rowNum}: Duplicate StudentID "${rawId}" merged with latest entry.`);
      }

      recordsById.set(normalizedId, {
        studentId: rawId,
        studentName,
        email,
        subject,
        attendance: attRes.value,
        assignmentsSubmitted: asgRes.value,
        currentMarksOutOf75: curRes.value,
        evaluation
      });
    }

    const records = Array.from(recordsById.values()).sort(
      (a, b) => Number(b.evaluation.totalWithSessional) - Number(a.evaluation.totalWithSessional)
    );

    if (records.length === 0) {
      throw new Error('No valid student rows remained after sanitization.');
    }

    return {
      records,
      summary: {
        totalRowsRead: lines.length - 1,
        validRecords: records.length,
        skippedCount: skippedRows.length,
        duplicateCount,
        sanitizedFieldsCount,
        mappedColumns: mappedInfo,
        warnings,
        skippedRows
      }
    };
  }

  function escapeCSVCell(val) {
    const str = String(val ?? '');
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function generateProcessedCSV(records) {
    const headers = [
      'StudentID',
      'StudentName',
      'Email',
      'Attendance',
      'AssignmentsSubmitted',
      'CurrentMarksOutOf75',
      'AttendanceMarks',
      'AssignmentMarks',
      'UpgradeBonus',
      'TotalSessional',
      'FinalTotal',
      'PreviousGrade',
      'UpgradedGrade',
      'GapToNextGrade'
    ];
    const rows = [headers.join(',')];
    records.forEach(r => {
      const ev = r.evaluation || {};
      rows.push([
        r.studentId,
        r.studentName || '',
        r.email || '',
        r.attendance,
        r.assignmentsSubmitted,
        r.currentMarksOutOf75,
        ev.attendanceMarks ?? '',
        ev.assignmentMarks ?? '',
        ev.upgradeBonus ?? '',
        ev.totalSessional ?? '',
        ev.totalWithSessional ?? '',
        ev.currentGrade ?? '',
        ev.newGrade ?? '',
        ev.gapToNextGrade ?? ''
      ].map(escapeCSVCell).join(','));
    });
    return rows.join('\r\n');
  }

  function generateReportCSV(summary) {
    const rows = [
      ['Metric', 'Value'],
      ['Total Students', summary.totalStudents],
      ['Average Final Marks', summary.averageMarks],
      ['Average Attendance (%)', summary.averageAttendance],
      ['Pass Rate (%)', summary.passRate],
      ['Students Passed', summary.passCount],
      ['Students Failed (F)', summary.failCount],
      ['Grade Upgrades Applied', summary.upgradedCount],
      ['Total Bonus Points Awarded', summary.totalBonusAwarded],
      ['Highest Final Score', summary.highestScore],
      ['Lowest Final Score', summary.lowestScore],
      ['Grade 10', summary.gradeDistribution[10]],
      ['Grade 9', summary.gradeDistribution[9]],
      ['Grade 8', summary.gradeDistribution[8]],
      ['Grade 7', summary.gradeDistribution[7]],
      ['Grade 6', summary.gradeDistribution[6]],
      ['Grade 5', summary.gradeDistribution[5]],
      ['Grade F', summary.gradeDistribution.F]
    ];
    return rows.map(r => r.map(escapeCSVCell).join(',')).join('\r\n');
  }

  function generateMailMergeCSV(records, subjectTemplate, bodyTemplate) {
    const headers = ['StudentID', 'StudentName', 'Email', 'Subject', 'MessageBody', 'FinalTotal', 'UpgradedGrade'];
    const rows = [headers.join(',')];
    records.forEach(r => {
      const rendered = renderNotification(r, subjectTemplate, bodyTemplate);
      rows.push([
        r.studentId,
        r.studentName || r.studentId,
        r.email || '',
        rendered.subject,
        rendered.body,
        r.evaluation?.totalWithSessional ?? '',
        r.evaluation?.newGrade ?? ''
      ].map(escapeCSVCell).join(','));
    });
    return rows.join('\r\n');
  }

  function renderNotification(student, subjectTemplate, bodyTemplate) {
    const ev = student.evaluation || {};
    const tokens = {
      '{{StudentID}}': student.studentId || '',
      '{{StudentName}}': student.studentName || student.studentId || 'Student',
      '{{Attendance}}': `${student.attendance ?? 0}%`,
      '{{Assignments}}': `${student.assignmentsSubmitted ?? 0}/5`,
      '{{CurrentMarks}}': `${student.currentMarksOutOf75 ?? 0}/75`,
      '{{AttendanceMarks}}': ev.attendanceMarks ?? '0.00',
      '{{AssignmentMarks}}': ev.assignmentMarks ?? '0.00',
      '{{UpgradeBonus}}': ev.upgradeBonus ?? '0.00',
      '{{TotalSessional}}': ev.totalSessional ?? '0.00',
      '{{FinalTotal}}': ev.totalWithSessional ?? '0.00',
      '{{PreviousGrade}}': String(ev.currentGrade ?? 'F'),
      '{{UpgradedGrade}}': String(ev.newGrade ?? 'F'),
      '{{PredictorNote}}': ev.predictorMessage || ''
    };
    const apply = tpl => Object.entries(tokens).reduce((acc, [k, v]) => acc.split(k).join(v), String(tpl || ''));
    return {
      subject: apply(subjectTemplate),
      body: apply(bodyTemplate)
    };
  }

  function triggerDownload(content, filename, mimeType = 'text/csv;charset=utf-8;') {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const CSVModule = {
    HEADER_ALIASES,
    parseCSVLine,
    resolveHeaderMapping,
    parseAndSanitizeCSV,
    generateProcessedCSV,
    generateReportCSV,
    generateMailMergeCSV,
    renderNotification,
    triggerDownload
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CSVModule;
  } else {
    root.SMES = root.SMES || {};
    root.SMES.CSV = CSVModule;
  }
})(typeof window !== 'undefined' ? window : globalThis);
