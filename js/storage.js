/**
 * Structured LocalStorage persistence engine with deterministic integrity hashing
 * and O(1) hash-indexed student records.
 * Works both in browser (window.SMES.Storage) and Node.js (CommonJS/ESM test harness).
 */
(function (root) {
  'use strict';

  const STORE_KEY = 'smes_structured_store_v2';
  const LEGACY_KEY = 'marksData';
  const SCHEMA_VERSION = 2;

  /**
   * Deterministic dual-lane FNV-1a 64-bit hex hash (pure JS, synchronous, offline-safe).
   */
  function computeHash(input) {
    const str = typeof input === 'string' ? input : canonicalStringify(input);
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= (ch + (i & 0xff));
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    h1 ^= h1 >>> 16;
    h2 ^= h2 >>> 13;
    const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
    const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
    return `${part1}${part2}`;
  }

  /**
   * Deterministic JSON serialization with sorted object keys so hashes remain stable.
   */
  function canonicalStringify(value) {
    if (value === null || typeof value !== 'object') {
      return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
      return '[' + value.map(canonicalStringify).join(',') + ']';
    }
    const keys = Object.keys(value).sort();
    return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalStringify(value[k])).join(',') + '}';
  }

  /**
   * Normalize a student identifier to use as a consistent hash-map key.
   */
  function normalizeKey(id) {
    return String(id || '').trim().toUpperCase();
  }

  function createEmptyPayload() {
    return {
      studentsById: {},
      subjectMarks: {},
      auditLog: []
    };
  }

  function getBackend(customStorage) {
    if (customStorage) return customStorage;
    if (typeof localStorage !== 'undefined') return localStorage;
    throw new Error('No Web Storage backend available.');
  }

  function createStore(customStorage) {
    const backend = getBackend(customStorage);

    function wrapAndSave(payload) {
      const integrityHash = computeHash(payload);
      const envelope = {
        version: SCHEMA_VERSION,
        schema: 'SMES-HashedStore',
        updatedAt: new Date().toISOString(),
        recordCount: Object.keys(payload.studentsById).length,
        integrityHash,
        data: payload
      };
      backend.setItem(STORE_KEY, JSON.stringify(envelope));
      return envelope;
    }

    function migrateLegacyIfPresent() {
      const legacyRaw = backend.getItem(LEGACY_KEY);
      if (!legacyRaw) return null;
      try {
        const legacy = JSON.parse(legacyRaw);
        if (!legacy || typeof legacy !== 'object') return null;

        const payload = createEmptyPayload();

        if (Array.isArray(legacy.processedStudents)) {
          legacy.processedStudents.forEach(item => {
            if (!item || !item.StudentID) return;
            const key = normalizeKey(item.StudentID);
            payload.studentsById[key] = {
              studentId: String(item.StudentID).trim(),
              studentName: String(item.StudentName || item.Name || '').trim(),
              email: String(item.Email || '').trim(),
              attendance: Number(item.Attendance) || 0,
              assignmentsSubmitted: Number(item.AssignmentsSubmitted) || 0,
              currentMarksOutOf75: Number(item.CurrentMarksOutOf75) || 0,
              evaluation: {
                attendanceMarks: Number(item.AttendanceMarks) || 0,
                assignmentMarks: Number(item.AssignmentMarks) || 0,
                upgradeBonus: Number(item.UpgradeBonus) || 0,
                totalSessional: Number(item.TotalSessional) || 0,
                totalWithSessional: Number(item.FinalTotal) || 0,
                currentGrade: item.PreviousGrade ?? 'F',
                newGrade: item.UpgradedGrade ?? 'F'
              },
              updatedAt: new Date().toISOString()
            };
          });
        }

        Object.keys(legacy).forEach(studentKey => {
          if (studentKey === 'processedStudents') return;
          const record = legacy[studentKey];
          if (!record || typeof record !== 'object') return;
          const normKey = normalizeKey(studentKey);

          Object.entries(record).forEach(([subject, value]) => {
            if (subject === 'Sessional Breakdown' && value && typeof value === 'object') {
              if (!payload.studentsById[normKey]) {
                payload.studentsById[normKey] = {
                  studentId: studentKey,
                  studentName: '',
                  email: '',
                  attendance: Math.min(100, Math.round((Number(value.attendance) || 0) * 10)),
                  assignmentsSubmitted: Math.min(5, Math.round(((Number(value.assignments) || 0) / 10) * 5)),
                  currentMarksOutOf75: Math.max(0, Number(((Number(value.total) || 0) - (Number(value.sessional) || 0)).toFixed(2))),
                  evaluation: {
                    attendanceMarks: Number(value.attendance) || 0,
                    assignmentMarks: Number(value.assignments) || 0,
                    upgradeBonus: Number(value.bonus) || 0,
                    totalSessional: Number(value.sessional) || 0,
                    totalWithSessional: Number(value.total) || 0,
                    currentGrade: value.grade ?? 'F',
                    newGrade: value.grade ?? 'F'
                  },
                  updatedAt: new Date().toISOString()
                };
              }
            } else if (typeof value === 'number' || !isNaN(Number(value))) {
              if (!payload.subjectMarks[normKey]) {
                payload.subjectMarks[normKey] = {
                  displayName: studentKey,
                  subjects: {}
                };
              }
              payload.subjectMarks[normKey].subjects[subject] = Number(value);
            }
          });
        });

        payload.auditLog.push({
          timestamp: new Date().toISOString(),
          action: 'LEGACY_MIGRATION',
          detail: `Migrated ${Object.keys(payload.studentsById).length} student records from legacy marksData`
        });

        return wrapAndSave(payload);
      } catch (_err) {
        return null;
      }
    }

    function loadEnvelope() {
      const raw = backend.getItem(STORE_KEY);
      if (!raw) {
        const migrated = migrateLegacyIfPresent();
        if (migrated) {
          return { envelope: migrated, integrityValid: true, migrated: true };
        }
        const fresh = wrapAndSave(createEmptyPayload());
        return { envelope: fresh, integrityValid: true, migrated: false };
      }

      try {
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.data || typeof parsed.data !== 'object') {
          throw new Error('Malformed storage envelope');
        }
        const data = {
          studentsById: parsed.data.studentsById || {},
          subjectMarks: parsed.data.subjectMarks || {},
          auditLog: Array.isArray(parsed.data.auditLog) ? parsed.data.auditLog : []
        };
        const expectedHash = computeHash(data);
        const integrityValid = parsed.integrityHash === expectedHash;
        return {
          envelope: { ...parsed, data },
          integrityValid,
          expectedHash,
          storedHash: parsed.integrityHash,
          migrated: false
        };
      } catch (_err) {
        const recovered = wrapAndSave(createEmptyPayload());
        return { envelope: recovered, integrityValid: false, recovered: true, migrated: false };
      }
    }

    function appendAudit(payload, action, detail, actor) {
      payload.auditLog.unshift({
        timestamp: new Date().toISOString(),
        action,
        detail,
        actor: actor || 'system'
      });
      if (payload.auditLog.length > 50) {
        payload.auditLog.length = 50;
      }
    }

    return {
      STORE_KEY,

      getIntegrityStatus() {
        const state = loadEnvelope();
        return {
          valid: state.integrityValid,
          hash: state.envelope.integrityHash,
          shortHash: String(state.envelope.integrityHash || '').slice(0, 8).toUpperCase(),
          recordCount: Object.keys(state.envelope.data.studentsById).length,
          subjectStudentCount: Object.keys(state.envelope.data.subjectMarks).length,
          updatedAt: state.envelope.updatedAt,
          version: state.envelope.version,
          recovered: Boolean(state.recovered)
        };
      },

      rehashAndRepair(actor) {
        const { envelope } = loadEnvelope();
        appendAudit(envelope.data, 'INTEGRITY_REPAIR', 'Recomputed integrity hash after verification', actor);
        return wrapAndSave(envelope.data);
      },

      getAllStudents() {
        const { envelope } = loadEnvelope();
        return Object.values(envelope.data.studentsById).sort((a, b) => {
          const totalA = Number(a.evaluation?.totalWithSessional ?? 0);
          const totalB = Number(b.evaluation?.totalWithSessional ?? 0);
          return totalB - totalA;
        });
      },

      getStudent(query) {
        const { envelope } = loadEnvelope();
        const norm = normalizeKey(query);
        if (!norm) return null;

        // O(1) direct hash-key lookup by StudentID
        if (envelope.data.studentsById[norm]) {
          return envelope.data.studentsById[norm];
        }

        // Fallback search by StudentName (case-insensitive)
        const lower = String(query).trim().toLowerCase();
        return Object.values(envelope.data.studentsById).find(
          s => s.studentName && s.studentName.toLowerCase() === lower
        ) || null;
      },

      upsertStudent(studentRecord, actor) {
        const { envelope } = loadEnvelope();
        const key = normalizeKey(studentRecord.studentId);
        if (!key) throw new Error('studentId is required');

        const existing = envelope.data.studentsById[key] || {};
        envelope.data.studentsById[key] = {
          ...existing,
          ...studentRecord,
          studentId: String(studentRecord.studentId).trim(),
          updatedAt: new Date().toISOString()
        };
        appendAudit(envelope.data, 'UPSERT_STUDENT', `Saved record for ${studentRecord.studentId}`, actor);
        return wrapAndSave(envelope.data);
      },

      bulkUpsertStudents(records, { replace = false, actor = 'admin' } = {}) {
        const { envelope } = loadEnvelope();
        if (replace) {
          envelope.data.studentsById = {};
        }
        const now = new Date().toISOString();
        records.forEach(rec => {
          const key = normalizeKey(rec.studentId);
          if (!key) return;
          const existing = envelope.data.studentsById[key] || {};
          envelope.data.studentsById[key] = {
            ...existing,
            ...rec,
            studentId: String(rec.studentId).trim(),
            updatedAt: now
          };
        });
        appendAudit(
          envelope.data,
          'BULK_IMPORT',
          `Imported ${records.length} student records (${replace ? 'replaced' : 'merged'})`,
          actor
        );
        return wrapAndSave(envelope.data);
      },

      deleteStudent(studentId, actor) {
        const { envelope } = loadEnvelope();
        const key = normalizeKey(studentId);
        let deleted = false;
        if (envelope.data.studentsById[key]) {
          delete envelope.data.studentsById[key];
          deleted = true;
        }
        if (envelope.data.subjectMarks[key]) {
          delete envelope.data.subjectMarks[key];
          deleted = true;
        }
        if (deleted) {
          appendAudit(envelope.data, 'DELETE_STUDENT', `Deleted student record ${studentId}`, actor);
          wrapAndSave(envelope.data);
        }
        return deleted;
      },

      setSubjectMark(studentKey, subject, marks, actor) {
        const { envelope } = loadEnvelope();
        const norm = normalizeKey(studentKey);
        const cleanSubject = String(subject || '').trim();
        if (!norm || !cleanSubject) throw new Error('Student and subject are required');

        if (!envelope.data.subjectMarks[norm]) {
          envelope.data.subjectMarks[norm] = {
            displayName: String(studentKey).trim(),
            subjects: {}
          };
        }
        envelope.data.subjectMarks[norm].subjects[cleanSubject] = Number(marks);
        appendAudit(envelope.data, 'SET_SUBJECT_MARK', `Set ${cleanSubject}=${marks} for ${studentKey}`, actor);
        return wrapAndSave(envelope.data);
      },

      deleteSubjectMark(studentKey, subject, actor) {
        const { envelope } = loadEnvelope();
        const norm = normalizeKey(studentKey);
        const cleanSubject = String(subject || '').trim();
        const entry = envelope.data.subjectMarks[norm];
        if (!entry) return false;

        // Case-insensitive subject match
        const matchedSubject = Object.keys(entry.subjects).find(
          s => s.toLowerCase() === cleanSubject.toLowerCase()
        );
        if (!matchedSubject) return false;

        delete entry.subjects[matchedSubject];
        if (Object.keys(entry.subjects).length === 0) {
          delete envelope.data.subjectMarks[norm];
        }
        appendAudit(envelope.data, 'DELETE_SUBJECT_MARK', `Deleted ${matchedSubject} for ${studentKey}`, actor);
        wrapAndSave(envelope.data);
        return true;
      },

      getSubjectMarks(query) {
        const { envelope } = loadEnvelope();
        const norm = normalizeKey(query);
        if (envelope.data.subjectMarks[norm]) {
          return { ...envelope.data.subjectMarks[norm].subjects };
        }
        const student = this.getStudent(query);
        if (student) {
          const byId = envelope.data.subjectMarks[normalizeKey(student.studentId)];
          const byName = student.studentName ? envelope.data.subjectMarks[normalizeKey(student.studentName)] : null;
          return {
            ...(byName ? byName.subjects : {}),
            ...(byId ? byId.subjects : {})
          };
        }
        return {};
      },

      getAllSubjectMarks() {
        const { envelope } = loadEnvelope();
        return envelope.data.subjectMarks;
      },

      getAuditLog() {
        const { envelope } = loadEnvelope();
        return envelope.data.auditLog.slice();
      },

      exportBackupJSON() {
        const { envelope } = loadEnvelope();
        return JSON.stringify(envelope, null, 2);
      },

      importBackupJSON(jsonString, actor) {
        const parsed = JSON.parse(jsonString);
        if (!parsed || !parsed.data || typeof parsed.data !== 'object') {
          throw new Error('Invalid backup structure');
        }
        const data = {
          studentsById: parsed.data.studentsById || {},
          subjectMarks: parsed.data.subjectMarks || {},
          auditLog: Array.isArray(parsed.data.auditLog) ? parsed.data.auditLog : []
        };
        if (parsed.integrityHash && parsed.integrityHash !== computeHash(data)) {
          throw new Error('Backup integrity hash mismatch: file may be corrupted or modified.');
        }
        appendAudit(data, 'RESTORE_BACKUP', 'Restored store from verified JSON backup', actor);
        return wrapAndSave(data);
      },

      clearAll(actor) {
        const empty = createEmptyPayload();
        appendAudit(empty, 'CLEAR_ALL', 'Cleared all stored student records', actor);
        return wrapAndSave(empty);
      }
    };
  }

  const StorageModule = {
    STORE_KEY,
    SCHEMA_VERSION,
    computeHash,
    canonicalStringify,
    normalizeKey,
    createStore
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = StorageModule;
  } else {
    root.SMES = root.SMES || {};
    root.SMES.Storage = StorageModule;
  }
})(typeof window !== 'undefined' ? window : globalThis);
