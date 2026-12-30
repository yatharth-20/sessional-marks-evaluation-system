/**
 * Role-Based Access Control (RBAC) and client-side hashed session authentication.
 */
(function (root) {
  'use strict';

  const SESSION_KEY = 'smes_auth_session_v2';
  const AUTH_SALT = 'SMES::GEU::DAA-IV-T224::v2';

  function hashCredential(text) {
    if (root.SMES && root.SMES.Storage && root.SMES.Storage.computeHash) {
      return root.SMES.Storage.computeHash(`${AUTH_SALT}::${text}`);
    }
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    const str = `${AUTH_SALT}::${text}`;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= (ch + (i & 0xff));
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    h1 ^= h1 >>> 16;
    h2 ^= h2 >>> 13;
    return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
  }

  const ROLE_PERMISSIONS = {
    student: [
      'marks:read_self',
      'predictor:view'
    ],
    teacher: [
      'marks:read_all',
      'marks:submit',
      'marks:delete_subject',
      'calculator:use',
      'grades:search',
      'grades:export',
      'analytics:view'
    ],
    admin: [
      'marks:read_all',
      'marks:submit',
      'marks:update',
      'marks:delete_student',
      'marks:delete_subject',
      'csv:import',
      'grades:search',
      'grades:export',
      'reports:generate',
      'analytics:view',
      'notifications:mailmerge',
      'storage:backup'
    ]
  };

  // Pre-hashed demo credentials for zero-backend serverless authentication
  const DEMO_ACCOUNTS = {
    admin: [
      { username: 'admin', displayName: 'System Administrator', passHash: hashCredential('admin123') }
    ],
    teacher: [
      { username: 'teacher', displayName: 'Faculty Evaluator', passHash: hashCredential('teacher123') },
      { username: 'faculty', displayName: 'Dr. Faculty Member', passHash: hashCredential('faculty123') }
    ],
    student: [
      { username: 'student', displayName: 'Yatharth Verma', studentId: 'S101', passHash: hashCredential('student123') },
      { username: '230211178', displayName: 'Yatharth Verma', studentId: '230211178', passHash: hashCredential('student123') }
    ]
  };

  const DEFAULT_STUDENT_PASSHASH = hashCredential('student123');

  function getSessionBackend(customStorage) {
    if (customStorage) return customStorage;
    const isFileProtocol = typeof window !== 'undefined' &&
      window.location &&
      window.location.protocol === 'file:';

    if (isFileProtocol && typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('__smes_probe__', '1');
        localStorage.removeItem('__smes_probe__');
        return localStorage;
      } catch (_err) {
        // Fall through to sessionStorage
      }
    }
    if (typeof sessionStorage !== 'undefined') {
      try {
        sessionStorage.setItem('__smes_probe__', '1');
        sessionStorage.removeItem('__smes_probe__');
        return sessionStorage;
      } catch (_err) {
        // Fall through to localStorage
      }
    }
    if (typeof localStorage !== 'undefined') return localStorage;
    throw new Error('No session storage backend available.');
  }

  function signSession(sessionData) {
    const core = `${sessionData.role}|${sessionData.username}|${sessionData.studentId || ''}|${sessionData.issuedAt}`;
    return hashCredential(core);
  }

  function createAuth(customStorage) {
    const backend = getSessionBackend(customStorage);

    return {
      ROLE_PERMISSIONS,

      isValidRole(role) {
        return ['student', 'teacher', 'admin'].includes(String(role || '').toLowerCase());
      },

      getDemoHint(role) {
        const r = String(role || '').toLowerCase();
        if (r === 'admin') return { username: 'admin', password: 'admin123' };
        if (r === 'teacher') return { username: 'teacher', password: 'teacher123' };
        return { username: 'S101', password: 'student123', note: 'Or any Student ID (e.g., S101, S001, 230211178)' };
      },

      authenticate(role, username, password) {
        const normRole = String(role || '').trim().toLowerCase();
        const cleanUser = String(username || '').trim();
        const cleanPass = String(password || '');

        if (!this.isValidRole(normRole)) {
          return { ok: false, error: 'Invalid role selected.' };
        }
        if (!cleanUser || !cleanPass) {
          return { ok: false, error: 'Please enter both username and password.' };
        }

        const passHash = hashCredential(cleanPass);
        const accounts = DEMO_ACCOUNTS[normRole] || [];
        const matched = accounts.find(
          acc => acc.username.toLowerCase() === cleanUser.toLowerCase() && acc.passHash === passHash
        );

        let sessionPayload = null;

        if (matched) {
          sessionPayload = {
            role: normRole,
            username: matched.username,
            displayName: matched.displayName,
            studentId: matched.studentId || null,
            issuedAt: new Date().toISOString()
          };
        } else if (normRole === 'student' && passHash === DEFAULT_STUDENT_PASSHASH && /^[A-Za-z0-9 _.-]{2,40}$/.test(cleanUser)) {
          // Allow students to authenticate with their Student ID or Name using student password
          sessionPayload = {
            role: 'student',
            username: cleanUser,
            displayName: cleanUser,
            studentId: cleanUser,
            issuedAt: new Date().toISOString()
          };
        }

        if (!sessionPayload) {
          return {
            ok: false,
            error: `Invalid ${normRole} credentials. Use the demo credentials shown below to sign in.`
          };
        }

        sessionPayload.signature = signSession(sessionPayload);
        backend.setItem(SESSION_KEY, JSON.stringify(sessionPayload));
        return { ok: true, session: sessionPayload };
      },

      getSession() {
        const raw = backend.getItem(SESSION_KEY);
        if (!raw) return null;
        try {
          const parsed = JSON.parse(raw);
          if (!parsed || !this.isValidRole(parsed.role) || !parsed.username || !parsed.issuedAt) {
            return null;
          }
          if (parsed.signature !== signSession(parsed)) {
            backend.removeItem(SESSION_KEY);
            return null;
          }
          return parsed;
        } catch (_err) {
          return null;
        }
      },

      hasPermission(permission, sessionOverride) {
        const session = sessionOverride || this.getSession();
        if (!session) return false;
        const perms = ROLE_PERMISSIONS[session.role] || [];
        return perms.includes(permission);
      },

      verifyAccess(requestedRole) {
        const session = this.getSession();
        if (!session) {
          return { allowed: false, reason: 'UNAUTHENTICATED', session: null };
        }
        const normRequested = String(requestedRole || session.role).toLowerCase();
        if (!this.isValidRole(normRequested)) {
          return { allowed: false, reason: 'INVALID_ROLE', session };
        }
        if (session.role !== normRequested) {
          return { allowed: false, reason: 'ROLE_MISMATCH', session, requestedRole: normRequested };
        }
        return { allowed: true, session };
      },

      logout() {
        backend.removeItem(SESSION_KEY);
      }
    };
  }

  const AuthModule = {
    SESSION_KEY,
    ROLE_PERMISSIONS,
    hashCredential,
    createAuth
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AuthModule;
  } else {
    root.SMES = root.SMES || {};
    root.SMES.Auth = AuthModule;
  }
})(typeof window !== 'undefined' ? window : globalThis);
