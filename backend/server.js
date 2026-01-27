const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const rateLimit = require('express-rate-limit');
const { body, param, query, validationResult } = require('express-validator');
const Redis = require('ioredis');
const { authenticator } = require('otplib');
const QRCode = require('qrcode');

const app = express();

// Trust proxy - required when behind WAF/nginx reverse proxy
app.set('trust proxy', 1);

app.use(express.json());
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:3000',
  credentials: true
}));

// Rate limiting configurations
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 failed attempts per window
  message: { error: 'Too many login attempts, please try again after 15 minutes' },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true // Only count failed attempts
});

const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 500, // 500 requests per window (increased for API-heavy SPAs)
  message: { error: 'Too many requests, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    // Skip rate limiting for auth endpoints to avoid double limiting
    return req.path.startsWith('/api/auth/');
  }
});

const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 20, // 20 uploads per hour
  message: { error: 'Upload limit exceeded, please try again later' },
  standardHeaders: true,
  legacyHeaders: false
});

// Apply general rate limiting to all routes
app.use('/api/', generalLimiter);

// Redis cache configuration (optional - gracefully degrades if Redis unavailable)
let redis = null;
const CACHE_TTL = 300; // 5 minutes default TTL

try {
  redis = new Redis({
    host: process.env.REDIS_HOST || 'localhost',
    port: process.env.REDIS_PORT || 6379,
    password: process.env.REDIS_PASSWORD || undefined,
    retryStrategy: (times) => {
      if (times > 3) return null; // Stop retrying after 3 attempts
      return Math.min(times * 100, 3000);
    },
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false
  });
  redis.on('error', (err) => {
    console.warn('Redis connection error (cache disabled):', err.message);
    redis = null;
  });
  redis.on('connect', () => console.log('Redis cache connected'));
} catch (err) {
  console.warn('Redis initialization failed (cache disabled):', err.message);
}

// Cache helper functions
const cacheGet = async (key) => {
  if (!redis) return null;
  try {
    const data = await redis.get(key);
    return data ? JSON.parse(data) : null;
  } catch (err) {
    return null;
  }
};

const cacheSet = async (key, data, ttl = CACHE_TTL) => {
  if (!redis) return;
  try {
    await redis.setex(key, ttl, JSON.stringify(data));
  } catch (err) {
    // Silently fail - cache is optional
  }
};

const cacheInvalidate = async (pattern) => {
  if (!redis) return;
  try {
    const keys = await redis.keys(pattern);
    if (keys.length > 0) await redis.del(...keys);
  } catch (err) {
    // Silently fail
  }
};

// Validation error handler middleware
const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ error: 'Validation failed', details: errors.array() });
  }
  next();
};

// Configure multer for file uploads with security
const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // xlsx
  'application/vnd.ms-excel', // xls
  'text/csv'
];
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

const upload = multer({
  dest: 'uploads/',
  limits: {
    fileSize: MAX_FILE_SIZE
  },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Allowed: JPEG, PNG, GIF, PDF, Excel, CSV'), false);
    }
  }
});

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'gpo_dashboard',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres'
});

const JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'access-secret';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'refresh-secret';

const authenticateToken = async (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Token required' });
  try {
    const decoded = jwt.verify(token, JWT_ACCESS_SECRET);
    const result = await pool.query('SELECT * FROM users WHERE id = $1 AND is_active = true', [decoded.userId]);
    if (result.rows.length === 0) return res.status(401).json({ error: 'User not found' });

    // Enforce Row-Level Security by setting the current user context
    // Note: SET doesn't support parameterized queries, so we sanitize the UUID
    const sanitizedUserId = decoded.userId.replace(/[^a-f0-9-]/gi, '');
    await pool.query(`SET app.current_user_id = '${sanitizedUserId}'`);

    req.user = result.rows[0];
    next();
  } catch (err) {
    return res.status(403).json({ error: 'Invalid token' });
  }
};

const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'Forbidden' });
  next();
};

// Audit logging helper function
const logAudit = async (userId, action, entityType, entityId, oldValues = null, newValues = null, req = null) => {
  try {
    const ipAddress = req?.ip || req?.connection?.remoteAddress || null;
    const userAgent = req?.get('user-agent') || null;

    await pool.query(
      `INSERT INTO audit_log (user_id, action, entity_type, entity_id, old_values, new_values, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [userId, action, entityType, entityId, oldValues ? JSON.stringify(oldValues) : null, newValues ? JSON.stringify(newValues) : null, ipAddress, userAgent]
    );
  } catch (err) {
    console.error('Audit log error:', err);
    // Don't fail the request if audit logging fails
  }
};

// Helper function to log login attempts
const logLoginAttempt = async (userId, status, failureReason, req) => {
  try {
    const ipAddress = req?.ip || req?.connection?.remoteAddress || null;
    const userAgent = req?.get('user-agent') || null;
    await pool.query(
      'INSERT INTO login_history (user_id, ip_address, user_agent, status, failure_reason) VALUES ($1, $2, $3, $4, $5)',
      [userId, ipAddress, userAgent, status, failureReason]
    );
  } catch (err) {
    console.error('Login history log error:', err);
  }
};

app.post('/api/auth/login',
  loginLimiter,
  [
    body('username').trim().notEmpty().withMessage('Username is required').isLength({ max: 50 }),
    body('password').notEmpty().withMessage('Password is required'),
    body('mfaCode').optional().isLength({ min: 6, max: 6 }).withMessage('MFA code must be 6 digits')
  ],
  handleValidationErrors,
  async (req, res) => {
    try {
      const { username, password, mfaCode } = req.body;
      const result = await pool.query('SELECT * FROM users WHERE username = $1 AND is_active = true', [username]);
      if (result.rows.length === 0) {
        await logLoginAttempt(null, 'failed', 'User not found', req);
        return res.status(401).json({ error: 'Invalid credentials' });
      }
      const user = result.rows[0];
      const valid = await bcrypt.compare(password, user.password_hash);
      if (!valid) {
        await logLoginAttempt(user.id, 'failed', 'Invalid password', req);
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      // Check if MFA is enabled
      if (user.mfa_enabled && user.mfa_secret) {
        if (!mfaCode) {
          // MFA required but not provided - return partial auth
          await logLoginAttempt(user.id, 'mfa_required', null, req);
          return res.json({
            mfaRequired: true,
            userId: user.id,
            message: 'MFA verification required'
          });
        }

        // Verify MFA code
        const isValidMfa = authenticator.verify({ token: mfaCode, secret: user.mfa_secret });
        if (!isValidMfa) {
          // Check backup codes
          let usedBackupCode = false;
          if (user.mfa_backup_codes && user.mfa_backup_codes.length > 0) {
            const codeIndex = user.mfa_backup_codes.indexOf(mfaCode);
            if (codeIndex !== -1) {
              // Remove used backup code
              const newBackupCodes = [...user.mfa_backup_codes];
              newBackupCodes.splice(codeIndex, 1);
              await pool.query('UPDATE users SET mfa_backup_codes = $1 WHERE id = $2', [newBackupCodes, user.id]);
              usedBackupCode = true;
            }
          }
          if (!usedBackupCode) {
            await logLoginAttempt(user.id, 'mfa_failed', 'Invalid MFA code', req);
            return res.status(401).json({ error: 'Invalid MFA code' });
          }
        }
      }

      // Successful login
      const accessToken = jwt.sign({ userId: user.id, username: user.username, role: user.role }, JWT_ACCESS_SECRET, { expiresIn: '15m' });
      const refreshToken = crypto.randomBytes(64).toString('hex');
      const hash = crypto.createHash('sha256').update(refreshToken).digest('hex');
      await pool.query('INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL \'7 days\')', [user.id, hash]);
      await pool.query('UPDATE users SET last_login = NOW() WHERE id = $1', [user.id]);
      await logLoginAttempt(user.id, 'success', null, req);
      res.json({
        accessToken,
        refreshToken,
        expiresIn: 900,
        user: { id: user.id, username: user.username, role: user.role, fullName: user.full_name, mfaEnabled: user.mfa_enabled, mustChangePassword: user.must_change_password || false }
      });
    } catch (err) { console.error(err); res.status(500).json({ error: 'Login failed' }); }
  }
);

app.post('/api/auth/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(401).json({ error: 'Token required' });
    const hash = crypto.createHash('sha256').update(refreshToken).digest('hex');
    const result = await pool.query('SELECT rt.*, u.* FROM refresh_tokens rt JOIN users u ON rt.user_id = u.id WHERE rt.token_hash = $1 AND rt.expires_at > NOW() AND rt.is_revoked = false AND u.is_active = true', [hash]);
    if (result.rows.length === 0) return res.status(401).json({ error: 'Invalid token' });
    const user = result.rows[0];
    await pool.query('UPDATE refresh_tokens SET is_revoked = true WHERE token_hash = $1', [hash]);
    const accessToken = jwt.sign({ userId: user.user_id, username: user.username, role: user.role }, JWT_ACCESS_SECRET, { expiresIn: '15m' });
    const newRefresh = crypto.randomBytes(64).toString('hex');
    const newHash = crypto.createHash('sha256').update(newRefresh).digest('hex');
    await pool.query('INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL \'7 days\')', [user.user_id, newHash]);
    res.json({ accessToken, refreshToken: newRefresh, expiresIn: 900 });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Refresh failed' }); }
});

app.post('/api/auth/logout', authenticateToken, async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (refreshToken) {
      const hash = crypto.createHash('sha256').update(refreshToken).digest('hex');
      await pool.query('UPDATE refresh_tokens SET is_revoked = true WHERE token_hash = $1', [hash]);
    }
    res.json({ message: 'Logged out' });
  } catch (err) { res.status(500).json({ error: 'Logout failed' }); }
});

app.get('/api/auth/me', authenticateToken, async (req, res) => {
  try {
    const assignments = await pool.query('SELECT pa.*, i.name as item_name, i.code as item_code FROM pic_assignments pa JOIN items i ON pa.item_id = i.id WHERE pa.user_id = $1 AND pa.is_active = true', [req.user.id]);
    res.json({ user: { id: req.user.id, username: req.user.username, email: req.user.email, fullName: req.user.full_name, role: req.user.role, mfaEnabled: req.user.mfa_enabled || false, mustChangePassword: req.user.must_change_password || false }, assignments: assignments.rows });
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

// ============================================
// USER PROFILE ENDPOINTS
// ============================================

// Get detailed user profile with login history
app.get('/api/profile', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;

    // Get user details
    const userResult = await pool.query(
      `SELECT id, username, email, full_name, role, is_active, last_login, created_at, updated_at,
              mfa_enabled, mfa_verified_at,
              CASE WHEN mfa_backup_codes IS NOT NULL THEN array_length(mfa_backup_codes, 1) ELSE 0 END as backup_codes_remaining
       FROM users WHERE id = $1`,
      [userId]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const user = userResult.rows[0];

    // Get recent login history (last 10)
    const loginHistoryResult = await pool.query(
      `SELECT login_at, ip_address, user_agent, status, failure_reason
       FROM login_history WHERE user_id = $1 ORDER BY login_at DESC LIMIT 10`,
      [userId]
    );

    // Get active sessions count
    const sessionsResult = await pool.query(
      `SELECT COUNT(*) as active_sessions FROM refresh_tokens
       WHERE user_id = $1 AND is_revoked = false AND expires_at > NOW()`,
      [userId]
    );

    res.json({
      profile: {
        id: user.id,
        username: user.username,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        isActive: user.is_active,
        lastLogin: user.last_login,
        createdAt: user.created_at,
        updatedAt: user.updated_at,
        mfaEnabled: user.mfa_enabled || false,
        mfaVerifiedAt: user.mfa_verified_at,
        backupCodesRemaining: user.backup_codes_remaining || 0
      },
      loginHistory: loginHistoryResult.rows,
      activeSessions: parseInt(sessionsResult.rows[0].active_sessions)
    });
  } catch (err) {
    console.error('Profile error:', err);
    res.status(500).json({ error: 'Failed to load profile' });
  }
});

// Change password
app.put('/api/profile/password',
  authenticateToken,
  [
    body('currentPassword').notEmpty().withMessage('Current password is required'),
    body('newPassword').isLength({ min: 8 }).withMessage('New password must be at least 8 characters'),
    body('confirmPassword').custom((value, { req }) => value === req.body.newPassword).withMessage('Passwords do not match')
  ],
  handleValidationErrors,
  async (req, res) => {
    try {
      const { currentPassword, newPassword } = req.body;
      const userId = req.user.id;

      // Get current password hash
      const userResult = await pool.query('SELECT password_hash FROM users WHERE id = $1', [userId]);
      if (userResult.rows.length === 0) {
        return res.status(404).json({ error: 'User not found' });
      }

      // Verify current password
      const valid = await bcrypt.compare(currentPassword, userResult.rows[0].password_hash);
      if (!valid) {
        return res.status(401).json({ error: 'Current password is incorrect' });
      }

      // Hash and update new password, also clear must_change_password flag
      const newHash = await bcrypt.hash(newPassword, 12);
      await pool.query('UPDATE users SET password_hash = $1, must_change_password = false, updated_at = NOW() WHERE id = $2', [newHash, userId]);

      // Revoke all refresh tokens (force re-login on all devices)
      await pool.query('UPDATE refresh_tokens SET is_revoked = true WHERE user_id = $1', [userId]);

      await logAudit(userId, 'password_change', 'user', userId, null, null, req);
      res.json({ message: 'Password changed successfully. Please log in again.' });
    } catch (err) {
      console.error('Password change error:', err);
      res.status(500).json({ error: 'Failed to change password' });
    }
  }
);

// Force password change (for first login or after admin reset - no currentPassword required)
app.put('/api/auth/force-change-password',
  authenticateToken,
  [
    body('newPassword').isLength({ min: 8 }).withMessage('New password must be at least 8 characters'),
    body('confirmPassword').custom((value, { req }) => value === req.body.newPassword).withMessage('Passwords do not match')
  ],
  handleValidationErrors,
  async (req, res) => {
    try {
      const { newPassword } = req.body;
      const userId = req.user.id;

      // Verify user must change password
      const userResult = await pool.query('SELECT must_change_password FROM users WHERE id = $1', [userId]);
      if (userResult.rows.length === 0) {
        return res.status(404).json({ error: 'User not found' });
      }

      if (!userResult.rows[0].must_change_password) {
        return res.status(400).json({ error: 'Password change not required' });
      }

      // Hash and update new password, clear the flag
      const newHash = await bcrypt.hash(newPassword, 12);
      await pool.query(
        'UPDATE users SET password_hash = $1, must_change_password = false, updated_at = NOW() WHERE id = $2',
        [newHash, userId]
      );

      // Revoke all refresh tokens (force re-login on all devices)
      await pool.query('UPDATE refresh_tokens SET is_revoked = true WHERE user_id = $1', [userId]);

      await logAudit(userId, 'force_password_change', 'user', userId, null, null, req);
      res.json({ message: 'Password changed successfully. Please log in again.' });
    } catch (err) {
      console.error('Force password change error:', err);
      res.status(500).json({ error: 'Failed to change password' });
    }
  }
);

// Change email
app.put('/api/profile/email',
  authenticateToken,
  [
    body('newEmail').isEmail().withMessage('Valid email is required'),
    body('password').notEmpty().withMessage('Password is required to change email')
  ],
  handleValidationErrors,
  async (req, res) => {
    try {
      const { newEmail, password } = req.body;
      const userId = req.user.id;

      // Verify password
      const userResult = await pool.query('SELECT password_hash, email FROM users WHERE id = $1', [userId]);
      if (userResult.rows.length === 0) {
        return res.status(404).json({ error: 'User not found' });
      }

      const valid = await bcrypt.compare(password, userResult.rows[0].password_hash);
      if (!valid) {
        return res.status(401).json({ error: 'Password is incorrect' });
      }

      // Check if email already exists
      const existingEmail = await pool.query('SELECT id FROM users WHERE email = $1 AND id != $2', [newEmail, userId]);
      if (existingEmail.rows.length > 0) {
        return res.status(400).json({ error: 'Email already in use' });
      }

      const oldEmail = userResult.rows[0].email;
      await pool.query('UPDATE users SET email = $1, updated_at = NOW() WHERE id = $2', [newEmail, userId]);

      await logAudit(userId, 'email_change', 'user', userId, { email: oldEmail }, { email: newEmail }, req);
      res.json({ message: 'Email updated successfully', email: newEmail });
    } catch (err) {
      console.error('Email change error:', err);
      res.status(500).json({ error: 'Failed to change email' });
    }
  }
);

// ============================================
// MFA ENDPOINTS
// ============================================

// Setup MFA - generate secret and QR code
app.post('/api/profile/mfa/setup', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;

    // Check if MFA is already enabled
    const userResult = await pool.query('SELECT mfa_enabled, username, email FROM users WHERE id = $1', [userId]);
    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (userResult.rows[0].mfa_enabled) {
      return res.status(400).json({ error: 'MFA is already enabled. Disable it first to set up again.' });
    }

    // Generate new secret
    const secret = authenticator.generateSecret();
    const user = userResult.rows[0];
    const otpauth = authenticator.keyuri(user.email || user.username, 'GPO Dashboard', secret);

    // Generate QR code
    const qrCodeDataUrl = await QRCode.toDataURL(otpauth);

    // Store secret temporarily (not enabled yet until verified)
    await pool.query('UPDATE users SET mfa_secret = $1 WHERE id = $2', [secret, userId]);

    res.json({
      secret,
      qrCode: qrCodeDataUrl,
      otpauth,
      message: 'Scan the QR code with your authenticator app, then verify with a code'
    });
  } catch (err) {
    console.error('MFA setup error:', err);
    res.status(500).json({ error: 'Failed to setup MFA' });
  }
});

// Verify and enable MFA
app.post('/api/profile/mfa/verify',
  authenticateToken,
  [
    body('code').isLength({ min: 6, max: 6 }).withMessage('Code must be 6 digits')
  ],
  handleValidationErrors,
  async (req, res) => {
    try {
      const { code } = req.body;
      const userId = req.user.id;

      // Get user's pending MFA secret
      const userResult = await pool.query('SELECT mfa_secret, mfa_enabled FROM users WHERE id = $1', [userId]);
      if (userResult.rows.length === 0) {
        return res.status(404).json({ error: 'User not found' });
      }

      const { mfa_secret, mfa_enabled } = userResult.rows[0];

      if (!mfa_secret) {
        return res.status(400).json({ error: 'MFA setup not initiated. Call /api/profile/mfa/setup first.' });
      }

      if (mfa_enabled) {
        return res.status(400).json({ error: 'MFA is already enabled' });
      }

      // Verify the code
      const isValid = authenticator.verify({ token: code, secret: mfa_secret });
      if (!isValid) {
        return res.status(401).json({ error: 'Invalid verification code' });
      }

      // Generate backup codes
      const backupCodes = [];
      for (let i = 0; i < 10; i++) {
        backupCodes.push(crypto.randomBytes(4).toString('hex').toUpperCase());
      }

      // Enable MFA
      await pool.query(
        'UPDATE users SET mfa_enabled = true, mfa_verified_at = NOW(), mfa_backup_codes = $1 WHERE id = $2',
        [backupCodes, userId]
      );

      await logAudit(userId, 'mfa_enabled', 'user', userId, null, null, req);

      res.json({
        message: 'MFA enabled successfully',
        backupCodes,
        warning: 'Save these backup codes securely. They can only be viewed once!'
      });
    } catch (err) {
      console.error('MFA verify error:', err);
      res.status(500).json({ error: 'Failed to verify MFA' });
    }
  }
);

// Disable MFA
app.delete('/api/profile/mfa',
  authenticateToken,
  [
    body('password').notEmpty().withMessage('Password is required to disable MFA'),
    body('code').optional().isLength({ min: 6, max: 6 }).withMessage('Code must be 6 digits')
  ],
  handleValidationErrors,
  async (req, res) => {
    try {
      const { password, code } = req.body;
      const userId = req.user.id;

      // Get user
      const userResult = await pool.query('SELECT password_hash, mfa_enabled, mfa_secret FROM users WHERE id = $1', [userId]);
      if (userResult.rows.length === 0) {
        return res.status(404).json({ error: 'User not found' });
      }

      const user = userResult.rows[0];

      // Verify password
      const valid = await bcrypt.compare(password, user.password_hash);
      if (!valid) {
        return res.status(401).json({ error: 'Password is incorrect' });
      }

      // If MFA is enabled, require MFA code or backup code
      if (user.mfa_enabled && user.mfa_secret) {
        if (!code) {
          return res.status(400).json({ error: 'MFA code required to disable MFA' });
        }
        const isValid = authenticator.verify({ token: code, secret: user.mfa_secret });
        if (!isValid) {
          return res.status(401).json({ error: 'Invalid MFA code' });
        }
      }

      // Disable MFA
      await pool.query(
        'UPDATE users SET mfa_enabled = false, mfa_secret = NULL, mfa_backup_codes = NULL, mfa_verified_at = NULL WHERE id = $1',
        [userId]
      );

      await logAudit(userId, 'mfa_disabled', 'user', userId, null, null, req);

      res.json({ message: 'MFA disabled successfully' });
    } catch (err) {
      console.error('MFA disable error:', err);
      res.status(500).json({ error: 'Failed to disable MFA' });
    }
  }
);

// Regenerate backup codes
app.post('/api/profile/mfa/backup-codes',
  authenticateToken,
  [
    body('password').notEmpty().withMessage('Password is required'),
    body('code').isLength({ min: 6, max: 6 }).withMessage('MFA code is required')
  ],
  handleValidationErrors,
  async (req, res) => {
    try {
      const { password, code } = req.body;
      const userId = req.user.id;

      // Verify password and MFA
      const userResult = await pool.query('SELECT password_hash, mfa_enabled, mfa_secret FROM users WHERE id = $1', [userId]);
      if (userResult.rows.length === 0) {
        return res.status(404).json({ error: 'User not found' });
      }

      const user = userResult.rows[0];

      if (!user.mfa_enabled) {
        return res.status(400).json({ error: 'MFA is not enabled' });
      }

      const validPassword = await bcrypt.compare(password, user.password_hash);
      if (!validPassword) {
        return res.status(401).json({ error: 'Password is incorrect' });
      }

      const validMfa = authenticator.verify({ token: code, secret: user.mfa_secret });
      if (!validMfa) {
        return res.status(401).json({ error: 'Invalid MFA code' });
      }

      // Generate new backup codes
      const backupCodes = [];
      for (let i = 0; i < 10; i++) {
        backupCodes.push(crypto.randomBytes(4).toString('hex').toUpperCase());
      }

      await pool.query('UPDATE users SET mfa_backup_codes = $1 WHERE id = $2', [backupCodes, userId]);

      await logAudit(userId, 'mfa_backup_codes_regenerated', 'user', userId, null, null, req);

      res.json({
        message: 'Backup codes regenerated',
        backupCodes,
        warning: 'Save these backup codes securely. They can only be viewed once!'
      });
    } catch (err) {
      console.error('Backup codes error:', err);
      res.status(500).json({ error: 'Failed to regenerate backup codes' });
    }
  }
);

// Logout all sessions
app.post('/api/profile/logout-all', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;

    await pool.query('UPDATE refresh_tokens SET is_revoked = true WHERE user_id = $1', [userId]);
    await logAudit(userId, 'logout_all_sessions', 'user', userId, null, null, req);

    res.json({ message: 'All sessions have been logged out' });
  } catch (err) {
    console.error('Logout all error:', err);
    res.status(500).json({ error: 'Failed to logout all sessions' });
  }
});

app.get('/api/users', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const result = await pool.query('SELECT u.id, u.username, u.email, u.full_name, u.role, u.is_active, u.last_login, u.created_at FROM users u ORDER BY u.created_at DESC');
    const users = result.rows;

    // Get assignments for each user
    for (const user of users) {
      const assignmentsResult = await pool.query(
        `SELECT pa.item_id, i.name as item_name, i.code as item_code, c.name as category_name
         FROM pic_assignments pa
         JOIN items i ON pa.item_id = i.id
         JOIN categories c ON i.category_id = c.id
         WHERE pa.user_id = $1 AND pa.is_active = true`,
        [user.id]
      );
      user.assignments = assignmentsResult.rows;
    }

    res.json(users);
  } catch (err) {
    console.error('Users error:', err);
    res.status(500).json({ error: 'Failed' });
  }
});

app.post('/api/users', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const { username, email, password, fullName, role, assignments } = req.body;
    if (!['super_admin', 'admin', 'pic', 'viewer'].includes(role)) return res.status(400).json({ error: 'Invalid role' });
    const hash = await bcrypt.hash(password, 12);
    const result = await pool.query('INSERT INTO users (username, email, password_hash, full_name, role, must_change_password) VALUES ($1, $2, $3, $4, $5, true) RETURNING *', [username, email, hash, fullName, role]);
    const newUser = result.rows[0];
    if (role === 'pic' && assignments && assignments.length > 0) {
      for (const itemId of assignments) {
        await pool.query('INSERT INTO pic_assignments (user_id, item_id, assigned_by) VALUES ($1, $2, $3)', [newUser.id, itemId, req.user.id]);
      }
    }
    res.status(201).json({ message: 'User created', user: newUser });
  } catch (err) { 
    if (err.code === '23505') return res.status(400).json({ error: 'Username or email exists' });
    res.status(500).json({ error: 'Failed' }); 
  }
});

app.put('/api/users/:id', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const { username, email, fullName, role, isActive } = req.body;
    const userId = req.params.id;

    // Get current user data for audit log
    const oldData = await pool.query('SELECT username, email, full_name, role, is_active FROM users WHERE id = $1', [userId]);
    if (oldData.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Check if username is being changed and if new username already exists
    if (username && username !== oldData.rows[0].username) {
      const usernameCheck = await pool.query('SELECT id FROM users WHERE username = $1 AND id != $2', [username, userId]);
      if (usernameCheck.rows.length > 0) {
        return res.status(400).json({ error: 'Username already exists' });
      }
    }

    // Check if email is being changed and if new email already exists
    if (email && email !== oldData.rows[0].email) {
      const emailCheck = await pool.query('SELECT id FROM users WHERE email = $1 AND id != $2', [email, userId]);
      if (emailCheck.rows.length > 0) {
        return res.status(400).json({ error: 'Email already exists' });
      }
    }

    // Validate role if provided
    if (role && !['super_admin', 'admin', 'pic', 'viewer'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role' });
    }

    // Update user
    await pool.query(
      'UPDATE users SET username = COALESCE($1, username), email = COALESCE($2, email), full_name = COALESCE($3, full_name), role = COALESCE($4, role), is_active = COALESCE($5, is_active) WHERE id = $6',
      [username, email, fullName, role, isActive, userId]
    );

    // Log the update
    await logAudit(req.user.id, 'update', 'user', userId, oldData.rows[0], { username, email, fullName, role, isActive }, req);

    res.json({ message: 'User updated successfully' });
  } catch (err) {
    console.error('Update user error:', err);
    if (err.code === '23505') {
      return res.status(400).json({ error: 'Username or email already exists' });
    }
    res.status(500).json({ error: 'Failed to update user' });
  }
});

app.post('/api/users/:id/reset-password', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const hash = await bcrypt.hash(req.body.newPassword, 12);
    await pool.query('UPDATE users SET password_hash = $1, must_change_password = true WHERE id = $2', [hash, req.params.id]);
    await logAudit(req.user.id, 'reset_password', 'user', req.params.id, null, null, req);
    res.json({ message: 'Password reset' });
  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Failed to reset password' });
  }
});

app.delete('/api/users/:id', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const userId = req.params.id;

    // Prevent deleting yourself
    if (userId === req.user.id) {
      return res.status(400).json({ error: 'Cannot delete your own account' });
    }

    // Get user data before deletion for audit log
    const userData = await pool.query('SELECT username, email, full_name, role FROM users WHERE id = $1', [userId]);
    if (userData.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Delete user (cascade will handle related records based on DB schema)
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);

    // Log the deletion
    await logAudit(req.user.id, 'delete', 'user', userId, userData.rows[0], null, req);

    res.json({ message: 'User deleted successfully' });
  } catch (err) {
    console.error('Delete user error:', err);
    res.status(500).json({ error: 'Failed to delete user' });
  }
});

app.post('/api/users/:userId/assignments', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    await pool.query('INSERT INTO pic_assignments (user_id, item_id, assigned_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [req.params.userId, req.body.itemId, req.user.id]);

    // Notify PIC of new assignment
    const itemInfo = await pool.query('SELECT i.name, c.name as category_name FROM items i JOIN categories c ON i.category_id = c.id WHERE i.id = $1', [req.body.itemId]);
    const userInfo = await pool.query('SELECT username, full_name FROM users WHERE id = $1', [req.params.userId]);

    if (itemInfo.rows.length > 0) {
      const item = itemInfo.rows[0];
      await pool.query(
        `INSERT INTO alerts (user_id, alert_type, title, message) VALUES ($1, $2, $3, $4)`,
        [req.params.userId, 'assignment', 'New Assignment', `You have been assigned to ${item.category_name} - ${item.name}`]
      );

      // Audit log the assignment
      await logAudit(
        req.user.id,
        'assign',
        'pic_assignment',
        req.params.userId,
        null,
        {
          pic: userInfo.rows[0]?.full_name,
          item: item.name,
          category: item.category_name
        },
        req
      );
    }

    res.json({ message: 'Added' });
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.delete('/api/users/:userId/assignments/:itemId', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    // Get info before deletion for audit log
    const itemInfo = await pool.query('SELECT i.name, c.name as category_name FROM items i JOIN categories c ON i.category_id = c.id WHERE i.id = $1', [req.params.itemId]);
    const userInfo = await pool.query('SELECT full_name FROM users WHERE id = $1', [req.params.userId]);

    await pool.query('DELETE FROM pic_assignments WHERE user_id = $1 AND item_id = $2', [req.params.userId, req.params.itemId]);

    // Audit log the removal
    if (itemInfo.rows.length > 0) {
      await logAudit(
        req.user.id,
        'unassign',
        'pic_assignment',
        req.params.userId,
        {
          pic: userInfo.rows[0]?.full_name,
          item: itemInfo.rows[0]?.name,
          category: itemInfo.rows[0]?.category_name
        },
        null,
        req
      );
    }

    res.json({ message: 'Removed' });
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.get('/api/quarters', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM quarters ORDER BY year DESC, quarter DESC');
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.get('/api/weekly-periods', async (req, res) => {
  try {
    const { quarterId } = req.query;
    let query = 'SELECT * FROM weekly_periods';
    let params = [];
    if (quarterId) { query += ' WHERE quarter_id = $1'; params.push(quarterId); }
    query += ' ORDER BY week_number';
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.get('/api/categories', async (req, res) => {
  try {
    // Check cache first
    const cacheKey = 'categories:all';
    const cached = await cacheGet(cacheKey);
    if (cached) {
      return res.json(cached);
    }

    // Fetch all data in 3 optimized queries instead of N+1
    const [categoriesResult, itemsWithObjectsResult, picsResult] = await Promise.all([
      // Query 1: All categories
      pool.query('SELECT * FROM categories WHERE is_active = true ORDER BY sort_order'),
      // Query 2: All items with their objects (single JOIN)
      pool.query(`
        SELECT
          i.id as item_id, i.category_id, i.name as item_name, i.code as item_code,
          i.description as item_description, i.weight as item_weight, i.sort_order as item_sort_order,
          i.is_calculated,
          o.id as object_id, o.name as object_name, o.code as object_code,
          o.description as object_description, o.weight as object_weight,
          o.target_score, o.sort_order as object_sort_order
        FROM items i
        LEFT JOIN objects o ON o.item_id = i.id AND o.is_active = true
        WHERE i.is_active = true
        ORDER BY i.sort_order, o.sort_order
      `),
      // Query 3: All PIC assignments
      pool.query(`
        SELECT DISTINCT pa.item_id, u.id as user_id, u.full_name, u.email
        FROM pic_assignments pa
        JOIN users u ON pa.user_id = u.id
        WHERE pa.is_active = true AND u.is_active = true
      `)
    ]);

    // Build maps for efficient lookup
    const itemsMap = new Map();
    const objectsByItem = new Map();
    const picsByItem = new Map();

    // Process items and objects
    for (const row of itemsWithObjectsResult.rows) {
      if (!itemsMap.has(row.item_id)) {
        itemsMap.set(row.item_id, {
          id: row.item_id,
          category_id: row.category_id,
          name: row.item_name,
          code: row.item_code,
          description: row.item_description,
          weight: row.item_weight,
          sort_order: row.item_sort_order,
          is_calculated: row.is_calculated,
          objects: [],
          pics: []
        });
        objectsByItem.set(row.item_id, []);
      }
      if (row.object_id) {
        objectsByItem.get(row.item_id).push({
          id: row.object_id,
          item_id: row.item_id,
          name: row.object_name,
          code: row.object_code,
          description: row.object_description,
          weight: row.object_weight,
          target_score: row.target_score,
          sort_order: row.object_sort_order
        });
      }
    }

    // Process PICs
    for (const row of picsResult.rows) {
      if (!picsByItem.has(row.item_id)) {
        picsByItem.set(row.item_id, []);
      }
      picsByItem.get(row.item_id).push({
        id: row.user_id,
        full_name: row.full_name,
        email: row.email
      });
    }

    // Build final structure
    const categories = categoriesResult.rows.map(category => ({
      ...category,
      items: Array.from(itemsMap.values())
        .filter(item => item.category_id === category.id)
        .map(item => ({
          ...item,
          objects: objectsByItem.get(item.id) || [],
          pics: picsByItem.get(item.id) || []
        }))
    }));

    // Cache the result
    await cacheSet(cacheKey, categories);

    res.json(categories);
  } catch (err) {
    console.error('Categories error:', err);
    res.status(500).json({ error: 'Failed' });
  }
});

app.get('/api/items', async (req, res) => {
  try {
    const { categoryId } = req.query;
    let query = 'SELECT i.*, c.name as category_name, c.code as category_code FROM items i JOIN categories c ON i.category_id = c.id WHERE i.is_active = true';
    let params = [];
    if (categoryId) { query += ' AND i.category_id = $1'; params.push(categoryId); }
    query += ' ORDER BY c.sort_order, i.sort_order';
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.get('/api/objects', async (req, res) => {
  try {
    const { itemId } = req.query;
    let query = 'SELECT * FROM objects WHERE is_active = true';
    let params = [];
    if (itemId) { query += ' AND item_id = $1'; params.push(itemId); }
    query += ' ORDER BY sort_order';
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.get('/api/segments', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM segments WHERE is_active = true ORDER BY name');
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.get('/api/pic/my-assignments', authenticateToken, requireRole('pic'), async (req, res) => {
  try {
    // Get items assigned to this PIC
    const assignmentsResult = await pool.query(
      `SELECT DISTINCT pa.item_id, i.name as item_name, i.code as item_code,
              c.name as category_name, c.id as category_id,
              c.sort_order as category_sort_order, i.sort_order as item_sort_order
       FROM pic_assignments pa
       JOIN items i ON pa.item_id = i.id
       JOIN categories c ON i.category_id = c.id
       WHERE pa.user_id = $1 AND pa.is_active = true AND i.is_active = true
       ORDER BY c.sort_order, i.sort_order`,
      [req.user.id]
    );

    const assignments = assignmentsResult.rows;

    // For each assigned item, get its objects
    for (const assignment of assignments) {
      const objectsResult = await pool.query(
        `SELECT id, name, code, description, target_score, weight, sort_order
         FROM objects
         WHERE item_id = $1 AND is_active = true
         ORDER BY sort_order`,
        [assignment.item_id]
      );
      assignment.objects = objectsResult.rows;
    }

    res.json(assignments);
  } catch (err) {
    console.error('PIC assignments error:', err);
    res.status(500).json({ error: 'Failed to load assignments' });
  }
});

app.get('/api/objects/:objectId/assets', authenticateToken, async (req, res) => {
  try {
    const { objectId } = req.params;
    const { weekId } = req.query;

    // Get all assets (assuming all assets should be shown for the object)
    const assetsResult = await pool.query(
      `SELECT a.id, a.hostname, a.ip_address, a.os, a.is_critical,
              s.name as segment_name, s.id as segment_id
       FROM assets a
       LEFT JOIN segments s ON a.segment_id = s.id
       WHERE a.is_active = true
       ORDER BY a.hostname`
    );

    const assets = assetsResult.rows;

    // If weekId is provided, get security status for each asset
    if (weekId) {
      for (const asset of assets) {
        const statusResult = await pool.query(
          `SELECT status, coverage_percentage, notes
           FROM asset_security_status
           WHERE asset_id = $1 AND object_id = $2 AND weekly_period_id = $3`,
          [asset.id, objectId, weekId]
        );

        if (statusResult.rows.length > 0) {
          const status = statusResult.rows[0];
          asset.status = status.status;
          asset.coverage_percentage = status.coverage_percentage;
          asset.notes = status.notes;
        } else {
          asset.status = 'not_started';
          asset.coverage_percentage = 0;
          asset.notes = '';
        }
      }
    }

    res.json({ assets });
  } catch (err) {
    console.error('Object assets error:', err);
    res.status(500).json({ error: 'Failed to load assets' });
  }
});

app.put('/api/assets/:assetId/security-status', authenticateToken, requireRole('pic'), async (req, res) => {
  try {
    const { assetId } = req.params;
    const { objectId, weeklyPeriodId, status, coveragePercentage, notes } = req.body;

    // Get previous status
    const prevStatusResult = await pool.query(
      'SELECT status FROM asset_security_status WHERE asset_id = $1 AND object_id = $2 AND weekly_period_id = $3',
      [assetId, objectId, weeklyPeriodId]
    );
    const prevStatus = prevStatusResult.rows[0]?.status;

    // Insert or update asset security status
    await pool.query(
      `INSERT INTO asset_security_status (asset_id, object_id, weekly_period_id, status, coverage_percentage, notes, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (asset_id, object_id, weekly_period_id)
       DO UPDATE SET
         status = EXCLUDED.status,
         coverage_percentage = EXCLUDED.coverage_percentage,
         notes = EXCLUDED.notes,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()`,
      [assetId, objectId, weeklyPeriodId, status, coveragePercentage || 0, notes || '', req.user.id]
    );

    // Audit log the status update
    const assetInfo = await pool.query('SELECT hostname FROM assets WHERE id = $1', [assetId]);
    const objectInfo = await pool.query('SELECT name FROM objects WHERE id = $1', [objectId]);
    const weekInfo = await pool.query('SELECT week_number FROM weekly_periods WHERE id = $1', [weeklyPeriodId]);

    await logAudit(
      req.user.id,
      status === 'done' ? 'submit' : 'update',
      'asset_security_status',
      assetId,
      { status: prevStatus || 'not_started' },
      {
        status,
        asset: assetInfo.rows[0]?.hostname,
        object: objectInfo.rows[0]?.name,
        week: weekInfo.rows[0]?.week_number
      },
      req
    );

    // Notify admins when PIC marks task as done
    if (status === 'done' && prevStatus !== 'done') {
      const itemInfoResult = await pool.query('SELECT name FROM items WHERE id = (SELECT item_id FROM objects WHERE id = $1)', [objectId]);

      const admins = await pool.query("SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND is_active = true");
      for (const admin of admins.rows) {
        await pool.query(
          `INSERT INTO alerts (user_id, alert_type, title, message) VALUES ($1, $2, $3, $4)`,
          [admin.id, 'submission', 'Task Completed', `${req.user.full_name} marked ${assetInfo.rows[0]?.hostname} as done for ${itemInfoResult.rows[0]?.name} - ${objectInfo.rows[0]?.name}`]
        );
      }
    }

    res.json({ message: 'Status updated successfully' });
  } catch (err) {
    console.error('Update asset status error:', err);
    res.status(500).json({ error: 'Failed to update status' });
  }
});

// Bulk update asset security status
app.put('/api/assets/bulk-status', authenticateToken, requireRole('pic'), async (req, res) => {
  try {
    const { assetIds, objectId, weeklyPeriodId, status } = req.body;

    if (!assetIds || !Array.isArray(assetIds) || assetIds.length === 0) {
      return res.status(400).json({ error: 'No assets selected' });
    }

    if (!objectId || !weeklyPeriodId || !status) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const coveragePercentage = status === 'done' ? 100 : 0;
    let updatedCount = 0;
    const updatedAssets = [];

    for (const assetId of assetIds) {
      // Get previous status for audit
      const prevStatusResult = await pool.query(
        'SELECT status FROM asset_security_status WHERE asset_id = $1 AND object_id = $2 AND weekly_period_id = $3',
        [assetId, objectId, weeklyPeriodId]
      );
      const prevStatus = prevStatusResult.rows[0]?.status;

      // Insert or update asset security status
      await pool.query(
        `INSERT INTO asset_security_status (asset_id, object_id, weekly_period_id, status, coverage_percentage, notes, updated_by)
         VALUES ($1, $2, $3, $4, $5, '', $6)
         ON CONFLICT (asset_id, object_id, weekly_period_id)
         DO UPDATE SET
           status = EXCLUDED.status,
           coverage_percentage = EXCLUDED.coverage_percentage,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()`,
        [assetId, objectId, weeklyPeriodId, status, coveragePercentage, req.user.id]
      );

      // Get asset info for audit
      const assetInfo = await pool.query('SELECT hostname FROM assets WHERE id = $1', [assetId]);
      updatedAssets.push(assetInfo.rows[0]?.hostname);
      updatedCount++;
    }

    // Audit log bulk update
    const objectInfo = await pool.query('SELECT name FROM objects WHERE id = $1', [objectId]);
    const weekInfo = await pool.query('SELECT week_number FROM weekly_periods WHERE id = $1', [weeklyPeriodId]);

    await logAudit(
      req.user.id,
      'bulk_update',
      'asset_security_status',
      null,
      { count: assetIds.length },
      {
        status,
        assets: updatedAssets,
        object: objectInfo.rows[0]?.name,
        week: weekInfo.rows[0]?.week_number,
        count: updatedCount
      },
      req
    );

    // Notify admins when PICs bulk update to done
    if (status === 'done') {
      const itemInfoResult = await pool.query('SELECT name FROM items WHERE id = (SELECT item_id FROM objects WHERE id = $1)', [objectId]);

      const admins = await pool.query("SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND is_active = true");
      for (const admin of admins.rows) {
        await pool.query(
          `INSERT INTO alerts (user_id, alert_type, title, message) VALUES ($1, $2, $3, $4)`,
          [admin.id, 'submission', 'Bulk Task Completion', `${req.user.full_name} marked ${updatedCount} assets as done for ${itemInfoResult.rows[0]?.name} - ${objectInfo.rows[0]?.name}`]
        );
      }
    }

    res.json({ message: `Successfully updated ${updatedCount} assets`, count: updatedCount });
  } catch (err) {
    console.error('Bulk update asset status error:', err);
    res.status(500).json({ error: 'Failed to bulk update status' });
  }
});

// Single asset dismantle request
app.post('/api/assets/dismantle-request', authenticateToken, requireRole('pic'), async (req, res) => {
  try {
    const { assetId, reason } = req.body;

    if (!assetId || !reason) {
      return res.status(400).json({ error: 'Asset ID and reason are required' });
    }

    // Get asset info
    const assetInfo = await pool.query('SELECT hostname, ip_address FROM assets WHERE id = $1', [assetId]);
    if (assetInfo.rows.length === 0) {
      return res.status(404).json({ error: 'Asset not found' });
    }

    // Create dismantle request using asset_submissions table
    const result = await pool.query(
      `INSERT INTO asset_submissions (submitted_by, submission_type, submission_data, status)
       VALUES ($1, 'dismantle', $2, 'pending') RETURNING *`,
      [req.user.id, JSON.stringify({
        assetId,
        hostname: assetInfo.rows[0].hostname,
        ip_address: assetInfo.rows[0].ip_address,
        reason
      })]
    );

    // Notify admins
    const admins = await pool.query("SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND is_active = true");
    for (const admin of admins.rows) {
      await pool.query(
        `INSERT INTO alerts (user_id, alert_type, title, message) VALUES ($1, $2, $3, $4)`,
        [admin.id, 'request', 'Asset Dismantle Request', `${req.user.full_name} requested to dismantle ${assetInfo.rows[0].hostname}: ${reason.substring(0, 100)}`]
      );
    }

    // Audit log
    await logAudit(req.user.id, 'create', 'dismantle_request', result.rows[0].id, null, {
      asset: assetInfo.rows[0].hostname,
      reason
    }, req);

    res.status(201).json({ message: 'Dismantle request submitted', request: result.rows[0] });
  } catch (err) {
    console.error('Dismantle request error:', err);
    res.status(500).json({ error: 'Failed to submit dismantle request' });
  }
});

// Bulk asset dismantle request
app.post('/api/assets/bulk-dismantle-request', authenticateToken, requireRole('pic'), async (req, res) => {
  try {
    const { assetIds, reason } = req.body;

    if (!assetIds || !Array.isArray(assetIds) || assetIds.length === 0) {
      return res.status(400).json({ error: 'No assets selected' });
    }

    if (!reason || !reason.trim()) {
      return res.status(400).json({ error: 'Reason is required' });
    }

    // Get asset info for all selected assets
    const assetsInfo = await pool.query(
      'SELECT id, hostname, ip_address FROM assets WHERE id = ANY($1)',
      [assetIds]
    );

    if (assetsInfo.rows.length === 0) {
      return res.status(404).json({ error: 'No valid assets found' });
    }

    // Create bulk dismantle request
    const result = await pool.query(
      `INSERT INTO asset_submissions (submitted_by, submission_type, submission_data, status)
       VALUES ($1, 'bulk_dismantle', $2, 'pending') RETURNING *`,
      [req.user.id, JSON.stringify({
        assets: assetsInfo.rows.map(a => ({
          id: a.id,
          hostname: a.hostname,
          ip_address: a.ip_address
        })),
        reason
      })]
    );

    // Notify admins
    const hostnames = assetsInfo.rows.map(a => a.hostname).join(', ');
    const admins = await pool.query("SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND is_active = true");
    for (const admin of admins.rows) {
      await pool.query(
        `INSERT INTO alerts (user_id, alert_type, title, message) VALUES ($1, $2, $3, $4)`,
        [admin.id, 'request', 'Bulk Dismantle Request', `${req.user.full_name} requested to dismantle ${assetsInfo.rows.length} assets: ${hostnames.substring(0, 100)}${hostnames.length > 100 ? '...' : ''}`]
      );
    }

    // Audit log
    await logAudit(req.user.id, 'create', 'bulk_dismantle_request', result.rows[0].id, null, {
      asset_count: assetsInfo.rows.length,
      assets: assetsInfo.rows.map(a => a.hostname),
      reason
    }, req);

    res.status(201).json({ message: `Dismantle request for ${assetsInfo.rows.length} assets submitted`, request: result.rows[0] });
  } catch (err) {
    console.error('Bulk dismantle request error:', err);
    res.status(500).json({ error: 'Failed to submit bulk dismantle request' });
  }
});

// Get dismantle requests (admin)
app.get('/api/admin/dismantle-requests', authenticateToken, requireRole('admin', 'super_admin'), async (req, res) => {
  try {
    const { status } = req.query;
    let query = `
      SELECT s.*, u.full_name as requester_name, ru.full_name as reviewer_name
      FROM asset_submissions s
      JOIN users u ON s.submitted_by = u.id
      LEFT JOIN users ru ON s.reviewed_by = ru.id
      WHERE s.submission_type IN ('dismantle', 'bulk_dismantle')
    `;
    const params = [];
    if (status) {
      query += ' AND s.status = $1';
      params.push(status);
    }
    query += ' ORDER BY s.created_at DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('Get dismantle requests error:', err);
    res.status(500).json({ error: 'Failed to load dismantle requests' });
  }
});

// Approve/reject dismantle request (admin)
app.put('/api/admin/dismantle-requests/:id', authenticateToken, requireRole('admin', 'super_admin'), async (req, res) => {
  try {
    const { status, reviewNotes } = req.body;
    const requestId = req.params.id;

    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    // Get request details
    const requestResult = await pool.query(
      'SELECT * FROM asset_submissions WHERE id = $1',
      [requestId]
    );

    if (requestResult.rows.length === 0) {
      return res.status(404).json({ error: 'Request not found' });
    }

    const request = requestResult.rows[0];
    const submissionData = request.submission_data;

    // Update request status
    await pool.query(
      'UPDATE asset_submissions SET status = $1, reviewed_by = $2, reviewed_at = NOW(), review_notes = $3 WHERE id = $4',
      [status, req.user.id, reviewNotes || '', requestId]
    );

    // If approved, deactivate the asset(s)
    if (status === 'approved') {
      if (request.submission_type === 'dismantle') {
        await pool.query('UPDATE assets SET is_active = false WHERE id = $1', [submissionData.assetId]);
      } else if (request.submission_type === 'bulk_dismantle') {
        const assetIds = submissionData.assets.map(a => a.id);
        await pool.query('UPDATE assets SET is_active = false WHERE id = ANY($1)', [assetIds]);
      }
    }

    // Notify requester
    const statusText = status === 'approved' ? 'approved' : 'rejected';
    const assetInfo = request.submission_type === 'dismantle'
      ? submissionData.hostname
      : `${submissionData.assets.length} assets`;

    await pool.query(
      `INSERT INTO alerts (user_id, alert_type, title, message) VALUES ($1, $2, $3, $4)`,
      [request.submitted_by, 'request', `Dismantle Request ${statusText.charAt(0).toUpperCase() + statusText.slice(1)}`,
       `Your request to dismantle ${assetInfo} has been ${statusText}${reviewNotes ? ': ' + reviewNotes : ''}`]
    );

    // Audit log
    await logAudit(req.user.id, status === 'approved' ? 'approve' : 'reject', 'dismantle_request', requestId,
      { status: 'pending' },
      { status, review_notes: reviewNotes, assets: assetInfo },
      req
    );

    res.json({ message: `Dismantle request ${statusText}` });
  } catch (err) {
    console.error('Process dismantle request error:', err);
    res.status(500).json({ error: 'Failed to process request' });
  }
});

// Multer error handling middleware
const handleMulterError = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'File too large. Maximum size is 10MB' });
    }
    return res.status(400).json({ error: `Upload error: ${err.message}` });
  } else if (err) {
    return res.status(400).json({ error: err.message });
  }
  next();
};

// Evidence upload endpoint
app.post('/api/evidence/upload', authenticateToken, requireRole('pic'), upload.single('file'), handleMulterError, async (req, res) => {
  try {
    const { assetId, objectId, weeklyPeriodId, description } = req.body;

    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    // Generate secure random filename
    const fileExt = path.extname(req.file.originalname);
    const randomFileName = crypto.randomBytes(16).toString('hex') + fileExt;
    const securePath = path.join('uploads', 'evidence', randomFileName);

    // Ensure evidence directory exists
    const evidenceDir = path.join('uploads', 'evidence');
    if (!fs.existsSync(evidenceDir)) {
      fs.mkdirSync(evidenceDir, { recursive: true });
    }

    // Move file to secure location with random name
    fs.renameSync(req.file.path, securePath);

    // Get or create asset_security_status record
    let assetSecurityResult = await pool.query(
      'SELECT id FROM asset_security_status WHERE asset_id = $1 AND object_id = $2 AND weekly_period_id = $3',
      [assetId, objectId, weeklyPeriodId]
    );

    let assetSecurityId;
    if (assetSecurityResult.rows.length === 0) {
      // Create asset_security_status record if it doesn't exist
      const insertResult = await pool.query(
        `INSERT INTO asset_security_status (asset_id, object_id, weekly_period_id, status, coverage_percentage, notes, updated_by)
         VALUES ($1, $2, $3, 'not_started', 0, '', $4) RETURNING id`,
        [assetId, objectId, weeklyPeriodId, req.user.id]
      );
      assetSecurityId = insertResult.rows[0].id;
    } else {
      assetSecurityId = assetSecurityResult.rows[0].id;
    }

    // Store evidence file info (original name for display, secure path for storage)
    const originalFileName = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_'); // Sanitize original name
    const filePath = securePath;
    const fileType = req.file.mimetype;
    const fileSize = req.file.size;

    const evidenceResult = await pool.query(
      `INSERT INTO evidence (asset_security_id, file_name, file_path, file_type, file_size, description, status, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'submitted', $7) RETURNING *`,
      [assetSecurityId, originalFileName, filePath, fileType, fileSize, description || '', req.user.id]
    );

    // Audit log the evidence upload
    const assetInfo = await pool.query('SELECT hostname FROM assets WHERE id = $1', [assetId]);
    const weekInfo = await pool.query('SELECT week_number FROM weekly_periods WHERE id = $1', [weeklyPeriodId]);

    await logAudit(
      req.user.id,
      'upload',
      'evidence',
      evidenceResult.rows[0].id,
      null,
      {
        file_name: originalFileName,
        file_size: fileSize,
        asset: assetInfo.rows[0]?.hostname,
        week: weekInfo.rows[0]?.week_number
      },
      req
    );

    res.json({
      message: 'Evidence uploaded successfully',
      evidence: evidenceResult.rows[0]
    });
  } catch (err) {
    console.error('Evidence upload error:', err);
    // Clean up uploaded file on error
    if (req.file) {
      fs.unlink(req.file.path, (unlinkErr) => {
        if (unlinkErr) console.error('Failed to delete file:', unlinkErr);
      });
    }
    res.status(500).json({ error: 'Failed to upload evidence' });
  }
});

// Get evidence for an asset
app.get('/api/evidence/:assetId/:objectId/:weekId', authenticateToken, async (req, res) => {
  try {
    const { assetId, objectId, weekId } = req.params;

    const result = await pool.query(
      `SELECT e.*, u.full_name as uploaded_by_name, v.full_name as verified_by_name
       FROM evidence e
       LEFT JOIN asset_security_status ass ON e.asset_security_id = ass.id
       LEFT JOIN users u ON e.uploaded_by = u.id
       LEFT JOIN users v ON e.verified_by = v.id
       WHERE ass.asset_id = $1 AND ass.object_id = $2 AND ass.weekly_period_id = $3
       ORDER BY e.uploaded_at DESC`,
      [assetId, objectId, weekId]
    );

    res.json(result.rows);
  } catch (err) {
    console.error('Get evidence error:', err);
    res.status(500).json({ error: 'Failed to load evidence' });
  }
});

// Download evidence file
app.get('/api/evidence/download/:evidenceId', authenticateToken, async (req, res) => {
  try {
    const { evidenceId } = req.params;

    const result = await pool.query(
      'SELECT file_path, file_name, file_type FROM evidence WHERE id = $1',
      [evidenceId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Evidence not found' });
    }

    const evidence = result.rows[0];
    const filePath = path.resolve(evidence.file_path);

    // Check if file exists
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'File not found on server' });
    }

    res.download(filePath, evidence.file_name);
  } catch (err) {
    console.error('Download evidence error:', err);
    res.status(500).json({ error: 'Failed to download evidence' });
  }
});

// Delete evidence
app.delete('/api/evidence/:evidenceId', authenticateToken, requireRole('pic'), async (req, res) => {
  try {
    const { evidenceId } = req.params;

    // Get evidence info and check ownership
    const evidenceResult = await pool.query(
      'SELECT file_path, uploaded_by FROM evidence WHERE id = $1',
      [evidenceId]
    );

    if (evidenceResult.rows.length === 0) {
      return res.status(404).json({ error: 'Evidence not found' });
    }

    const evidence = evidenceResult.rows[0];

    // Only allow deletion by uploader or admins
    if (evidence.uploaded_by !== req.user.id && !['admin', 'super_admin'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Not authorized to delete this evidence' });
    }

    // Delete file from filesystem
    if (fs.existsSync(evidence.file_path)) {
      fs.unlinkSync(evidence.file_path);
    }

    // Delete from database
    await pool.query('DELETE FROM evidence WHERE id = $1', [evidenceId]);

    res.json({ message: 'Evidence deleted successfully' });
  } catch (err) {
    console.error('Delete evidence error:', err);
    res.status(500).json({ error: 'Failed to delete evidence' });
  }
});

app.get('/api/assets', authenticateToken, async (req, res) => {
  try {
    const { segmentId } = req.query;
    let query = 'SELECT a.*, s.name as segment_name, s.code as segment_code FROM assets a LEFT JOIN segments s ON a.segment_id = s.id WHERE a.is_active = true';
    let params = [];
    if (segmentId) { query += ' AND a.segment_id = $1'; params.push(segmentId); }
    query += ' ORDER BY a.hostname';
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.get('/api/asset-security-status', authenticateToken, async (req, res) => {
  try {
    const { objectId, weeklyPeriodId } = req.query;
    let query = 'SELECT ass.*, a.hostname, a.ip_address, a.os, s.name as segment_name FROM asset_security_status ass JOIN assets a ON ass.asset_id = a.id LEFT JOIN segments s ON a.segment_id = s.id WHERE 1=1';
    let params = [];
    let i = 1;
    if (objectId) { query += ` AND ass.object_id = $${i++}`; params.push(objectId); }
    if (weeklyPeriodId) { query += ` AND ass.weekly_period_id = $${i++}`; params.push(weeklyPeriodId); }
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.post('/api/asset-security-status/save', authenticateToken, async (req, res) => {
  try {
    const { objectId, weeklyPeriodId, statuses } = req.body;
    for (const item of statuses) {
      await pool.query('INSERT INTO asset_security_status (asset_id, object_id, weekly_period_id, status, notes, updated_by) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (asset_id, object_id, weekly_period_id) DO UPDATE SET status = $4, notes = $5, updated_by = $6, updated_at = NOW()', [item.assetId, objectId, weeklyPeriodId, item.status, item.notes, req.user.id]);
    }
    res.json({ message: 'Saved' });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Failed' }); }
});

app.get('/api/alerts', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM alerts WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [req.user.id]);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.get('/api/alerts/unread-count', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query('SELECT COUNT(*) FROM alerts WHERE user_id = $1 AND is_read = false', [req.user.id]);
    res.json({ count: parseInt(result.rows[0].count) });
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.put('/api/alerts/mark-all-read', authenticateToken, async (req, res) => {
  try {
    await pool.query('UPDATE alerts SET is_read = true WHERE user_id = $1 AND is_read = false', [req.user.id]);
    res.json({ message: 'All marked as read' });
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.put('/api/alerts/:id/read', authenticateToken, async (req, res) => {
  try {
    await pool.query('UPDATE alerts SET is_read = true WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    res.json({ message: 'Read' });
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

// ============================================
// ADMIN REQUESTS & APPROVALS
// ============================================

app.get('/api/admin/requests', authenticateToken, async (req, res) => {
  try {
    const { status } = req.query;
    let query = `
      SELECT ar.*, u.full_name as requester_name, ru.full_name as reviewer_name
      FROM admin_requests ar
      JOIN users u ON ar.requested_by = u.id
      LEFT JOIN users ru ON ar.reviewed_by = ru.id
    `;
    let params = [];
    if (status) { query += ' WHERE ar.status = $1'; params.push(status); }
    query += ' ORDER BY ar.created_at DESC';
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.post('/api/admin/requests', authenticateToken, requireRole('admin'), async (req, res) => {
  try {
    const { requestType, requestData, reason } = req.body;
    const result = await pool.query(
      'INSERT INTO admin_requests (requested_by, request_type, request_data, reason) VALUES ($1, $2, $3, $4) RETURNING *',
      [req.user.id, requestType, JSON.stringify(requestData), reason]
    );

    // Audit log the request submission
    await logAudit(
      req.user.id,
      'create',
      'admin_request',
      result.rows[0].id,
      null,
      {
        request_type: requestType,
        request_data: requestData,
        reason: reason
      },
      req
    );

    res.status(201).json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.put('/api/admin/requests/:id', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const { status, reviewNotes } = req.body;

    // Get request details before approval for audit log
    const requestInfo = await pool.query(
      'SELECT request_type, request_data, requested_by FROM admin_requests WHERE id = $1',
      [req.params.id]
    );

    await pool.query(
      'UPDATE admin_requests SET status = $1, reviewed_by = $2, reviewed_at = NOW(), review_notes = $3 WHERE id = $4',
      [status, req.user.id, reviewNotes, req.params.id]
    );

    // Audit log the approval/rejection
    if (requestInfo.rows.length > 0) {
      await logAudit(
        req.user.id,
        status === 'approved' ? 'approve' : 'reject',
        'admin_request',
        req.params.id,
        { status: 'pending' },
        {
          status,
          request_type: requestInfo.rows[0].request_type,
          review_notes: reviewNotes
        },
        req
      );
    }

    res.json({ message: 'Updated' });
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.get('/api/admin/asset-submissions', authenticateToken, requireRole('admin', 'super_admin'), async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT s.*, u.full_name as submitted_by_name
      FROM asset_submissions s
      JOIN users u ON s.submitted_by = u.id
      ORDER BY s.created_at DESC
    `);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

// Upload Assets from Excel/CSV
app.post('/api/admin/assets/upload', authenticateToken, requireRole('admin', 'super_admin'), upload.single('file'), handleMulterError, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const filePath = req.file.path;
    const fileExt = path.extname(req.file.originalname).toLowerCase();

    let assets = [];

    // Parse CSV file
    if (fileExt === '.csv') {
      const fileContent = fs.readFileSync(filePath, 'utf-8');
      const lines = fileContent.split('\n').filter(line => line.trim());

      if (lines.length < 2) {
        fs.unlinkSync(filePath);
        return res.status(400).json({ error: 'File is empty or has no data' });
      }

      // Auto-detect delimiter (comma or semicolon) from header row
      const headerLine = lines[0];
      const delimiter = headerLine.includes(';') ? ';' : ',';

      // Parse CSV (skip header row)
      for (let i = 1; i < lines.length; i++) {
        const parts = lines[i].split(delimiter).map(p => p.trim().replace(/^"|"$/g, ''));
        if (parts.length >= 4) {
          assets.push({
            hostname: parts[0],
            ip_address: parts[1],
            os: parts[2],
            segment: parts[3]
          });
        }
      }
    } else if (fileExt === '.xlsx' || fileExt === '.xls') {
      // For Excel files - require xlsx package
      try {
        const XLSX = require('xlsx');
        const workbook = XLSX.readFile(filePath);
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const data = XLSX.utils.sheet_to_json(worksheet);

        assets = data.map(row => ({
          hostname: row['Hostname'] || row['hostname'],
          ip_address: row['IP Address'] || row['ip_address'] || row['IP'],
          os: row['OS'] || row['os'],
          segment: row['Segment'] || row['segment']
        }));
      } catch (err) {
        fs.unlinkSync(filePath);
        if (err.code === 'MODULE_NOT_FOUND') {
          return res.status(400).json({ error: 'Excel support not installed. Please use CSV format or install xlsx package.' });
        }
        throw err;
      }
    } else {
      fs.unlinkSync(filePath);
      return res.status(400).json({ error: 'Unsupported file format. Please use CSV or Excel (.xlsx)' });
    }

    // Get segments
    const segmentsResult = await pool.query('SELECT id, name, code FROM segments WHERE is_active = true');
    const segments = {};
    segmentsResult.rows.forEach(s => {
      segments[s.name.toUpperCase()] = s.id;
      segments[s.code.toUpperCase()] = s.id;
    });

    // Insert assets
    let insertedCount = 0;
    let skippedCount = 0;

    for (const asset of assets) {
      if (!asset.hostname || !asset.segment) {
        skippedCount++;
        continue;
      }

      const segmentKey = asset.segment.toUpperCase();
      const segmentId = segments[segmentKey];

      if (!segmentId) {
        console.log(`Skipping ${asset.hostname}: Unknown segment '${asset.segment}'`);
        skippedCount++;
        continue;
      }

      try {
        // Check if asset already exists
        const existing = await pool.query(
          'SELECT id FROM assets WHERE hostname = $1 OR ip_address = $2',
          [asset.hostname, asset.ip_address]
        );

        if (existing.rows.length > 0) {
          // Update existing asset
          await pool.query(
            'UPDATE assets SET ip_address = $1, os = $2, segment_id = $3, updated_at = NOW() WHERE id = $4',
            [asset.ip_address, asset.os, segmentId, existing.rows[0].id]
          );
        } else {
          // Insert new asset
          await pool.query(
            'INSERT INTO assets (hostname, ip_address, os, segment_id, is_active) VALUES ($1, $2, $3, $4, true)',
            [asset.hostname, asset.ip_address, asset.os, segmentId]
          );
        }
        insertedCount++;
      } catch (err) {
        console.error(`Error inserting asset ${asset.hostname}:`, err.message);
        skippedCount++;
      }
    }

    // Clean up uploaded file
    fs.unlinkSync(filePath);

    res.json({
      message: 'Upload completed',
      count: insertedCount,
      skipped: skippedCount,
      total: assets.length
    });
  } catch (err) {
    console.error('Asset upload error:', err);
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    res.status(500).json({ error: 'Upload failed: ' + err.message });
  }
});

app.put('/api/admin/asset-submissions/:id', authenticateToken, requireRole('admin', 'super_admin'), async (req, res) => {
  try {
    const { status, reviewNotes } = req.body;
    const submission = await pool.query('SELECT * FROM asset_submissions WHERE id = $1', [req.params.id]);
    if (submission.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    
    await pool.query(
      'UPDATE asset_submissions SET status = $1, reviewed_by = $2, reviewed_at = NOW(), review_notes = $3 WHERE id = $4',
      [status, req.user.id, reviewNotes, req.params.id]
    );
    
    if (status === 'approved' && submission.rows[0].submission_type === 'new_asset') {
      const data = submission.rows[0].submission_data;
      await pool.query(
        'INSERT INTO assets (hostname, ip_address, os, description, segment_id, category_id, is_critical) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [data.hostname, data.ipAddress, data.os, data.description, data.segmentId, data.categoryId, data.isCritical || false]
      );
    }
    res.json({ message: 'Updated' });
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.post('/api/assets/submit', authenticateToken, requireRole('pic'), async (req, res) => {
  try {
    const { hostname, ipAddress, os, description, segmentId, categoryId, isCritical } = req.body;
    const result = await pool.query(
      'INSERT INTO asset_submissions (submitted_by, submission_type, submission_data) VALUES ($1, $2, $3) RETURNING *',
      [req.user.id, 'new_asset', JSON.stringify({ hostname, ipAddress, os, description, segmentId, categoryId, isCritical })]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.get('/api/telegram-settings', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM telegram_settings WHERE user_id = $1', [req.user.id]);
    res.json(result.rows[0] || { is_enabled: false, telegram_chat_id: '' });
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.put('/api/telegram-settings', authenticateToken, async (req, res) => {
  try {
    const { telegramChatId, isEnabled } = req.body;
    await pool.query(
      'INSERT INTO telegram_settings (user_id, telegram_chat_id, is_enabled) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE SET telegram_chat_id = $2, is_enabled = $3',
      [req.user.id, telegramChatId, isEnabled]
    );
    res.json({ message: 'Saved' });
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.get('/api/dashboard/summary', async (req, res) => {
  try {
    const quarters = await pool.query('SELECT * FROM quarters WHERE is_current = true LIMIT 1');
    const categories = await pool.query('SELECT * FROM categories WHERE is_active = true ORDER BY sort_order');
    const items = await pool.query('SELECT i.*, c.code as category_code FROM items i JOIN categories c ON i.category_id = c.id WHERE i.is_active = true ORDER BY i.sort_order');
    const objects = await pool.query('SELECT * FROM objects WHERE is_active = true ORDER BY sort_order');
    
    res.json({
      currentQuarter: quarters.rows[0] || null,
      categories: categories.rows,
      items: items.rows,
      objects: objects.rows,
      overallScore: 0,
      governanceScore: 0,
      protectionScore: 0,
      operationScore: 0
    });
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});

app.get('/api/items/assignable', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query('SELECT id, name, code FROM items WHERE is_active = true ORDER BY sort_order');
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: 'Failed' }); }
});



const PORT = process.env.PORT || 3001;
// ============================================
// ALERT GENERATION FOR DEADLINES & OVERDUE
// ============================================

// Check and create deadline/overdue alerts (can be called by cron or interval)
async function checkAndCreateAlerts() {
  try {
    // Get upcoming deadlines (within 2 days)
    const upcomingDeadlines = await pool.query(
      `SELECT id, week_number, collection_deadline
       FROM weekly_periods
       WHERE collection_deadline BETWEEN NOW() AND NOW() + INTERVAL '2 days'
       AND is_locked = false`
    );

    for (const period of upcomingDeadlines.rows) {
      // Get all PICs with active assignments
      const pics = await pool.query(
        `SELECT DISTINCT u.id, u.full_name
         FROM users u
         JOIN pic_assignments pa ON u.id = pa.user_id
         WHERE u.role = 'pic' AND u.is_active = true AND pa.is_active = true`
      );

      const hoursUntilDeadline = Math.round((new Date(period.collection_deadline) - new Date()) / (1000 * 60 * 60));

      for (const pic of pics.rows) {
        // Check if alert already sent
        const existingAlert = await pool.query(
          `SELECT id FROM alerts WHERE user_id = $1 AND alert_type = 'deadline' AND message LIKE $2 AND created_at > NOW() - INTERVAL '1 day'`,
          [pic.id, `%Week ${period.week_number}%`]
        );

        if (existingAlert.rows.length === 0) {
          await pool.query(
            `INSERT INTO alerts (user_id, alert_type, title, message) VALUES ($1, $2, $3, $4)`,
            [pic.id, 'deadline', 'Upcoming Deadline', `Week ${period.week_number} submission deadline in ${hoursUntilDeadline} hours - ${new Date(period.collection_deadline).toLocaleDateString()} at 5PM`]
          );
        }
      }
    }

    // Check for overdue tasks
    const overduePeriods = await pool.query(
      `SELECT id, week_number, collection_deadline
       FROM weekly_periods
       WHERE collection_deadline < NOW()
       AND is_locked = false`
    );

    for (const period of overduePeriods.rows) {
      // Get PICs with incomplete tasks
      const picsWithIncomplete = await pool.query(
        `SELECT DISTINCT u.id, u.full_name, pa.item_id, i.name as item_name
         FROM users u
         JOIN pic_assignments pa ON u.id = pa.user_id
         JOIN items i ON pa.item_id = i.id
         WHERE u.role = 'pic' AND u.is_active = true
         AND pa.is_active = true
         AND NOT EXISTS (
           SELECT 1 FROM asset_security_status ass
           JOIN objects o ON ass.object_id = o.id
           WHERE o.item_id = pa.item_id
           AND ass.weekly_period_id = $1
           AND ass.status = 'done'
         )`,
        [period.id]
      );

      for (const pic of picsWithIncomplete.rows) {
        // Check if alert already sent to PIC
        const existingAlert = await pool.query(
          `SELECT id FROM alerts WHERE user_id = $1 AND alert_type = 'overdue' AND message LIKE $2 AND created_at > NOW() - INTERVAL '12 hours'`,
          [pic.id, `%${pic.item_name}%Week ${period.week_number}%`]
        );

        if (existingAlert.rows.length === 0) {
          await pool.query(
            `INSERT INTO alerts (user_id, alert_type, title, message) VALUES ($1, $2, $3, $4)`,
            [pic.id, 'overdue', 'Overdue Task', `${pic.item_name} for Week ${period.week_number} is overdue (deadline was ${new Date(period.collection_deadline).toLocaleDateString()})`]
          );
        }
      }

      // Notify admins about overdue PICs
      if (picsWithIncomplete.rows.length > 0) {
        const admins = await pool.query(
          `SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND is_active = true`
        );

        const overdueCount = picsWithIncomplete.rows.length;
        const picNames = picsWithIncomplete.rows.map(p => p.full_name).join(', ');

        for (const admin of admins.rows) {
          // Check if alert already sent to admin
          const existingAdminAlert = await pool.query(
            `SELECT id FROM alerts WHERE user_id = $1 AND alert_type = 'overdue' AND message LIKE $2 AND created_at > NOW() - INTERVAL '12 hours'`,
            [admin.id, `%Week ${period.week_number}%not submitted%`]
          );

          if (existingAdminAlert.rows.length === 0) {
            await pool.query(
              `INSERT INTO alerts (user_id, alert_type, title, message) VALUES ($1, $2, $3, $4)`,
              [admin.id, 'overdue', 'Overdue Submissions', `${overdueCount} PIC(s) have not submitted Week ${period.week_number}: ${picNames.substring(0, 100)}${picNames.length > 100 ? '...' : ''}`]
            );
          }
        }
      }
    }

    console.log('Alert check completed');
  } catch (err) {
    console.error('Error checking alerts:', err);
  }
}

// Manual trigger for alert check (admin only)
app.post('/api/admin/check-alerts', authenticateToken, requireRole('admin', 'super_admin'), async (req, res) => {
  try {
    await checkAndCreateAlerts();
    res.json({ message: 'Alert check completed successfully' });
  } catch (err) {
    console.error('Manual alert check error:', err);
    res.status(500).json({ error: 'Failed to check alerts' });
  }
});

// Run alert check every hour
setInterval(() => {
  checkAndCreateAlerts().catch(err => console.error('Alert check failed:', err.message));
}, 60 * 60 * 1000); // Check every hour

// Run initial check 10 seconds after startup
setTimeout(() => {
  checkAndCreateAlerts().catch(err => console.error('Initial alert check failed:', err.message));
}, 10000);

// Get audit trail (Admin and SuperAdmin only)
app.get('/api/audit-trail', authenticateToken, requireRole('admin', 'super_admin'), async (req, res) => {
  try {
    const { limit = 100, offset = 0, action, entityType, userId } = req.query;

    let query = `
      SELECT
        al.*,
        u.full_name as user_name,
        u.username,
        u.role as user_role
      FROM audit_log al
      LEFT JOIN users u ON al.user_id = u.id
      WHERE 1=1
    `;
    const params = [];
    let paramCount = 1;

    if (action) {
      query += ` AND al.action = $${paramCount++}`;
      params.push(action);
    }

    if (entityType) {
      query += ` AND al.entity_type = $${paramCount++}`;
      params.push(entityType);
    }

    if (userId) {
      query += ` AND al.user_id = $${paramCount++}`;
      params.push(userId);
    }

    query += ` ORDER BY al.created_at DESC LIMIT $${paramCount++} OFFSET $${paramCount++}`;
    params.push(parseInt(limit), parseInt(offset));

    const result = await pool.query(query, params);

    // Also get total count
    let countQuery = 'SELECT COUNT(*) as total FROM audit_log WHERE 1=1';
    const countParams = [];
    let countParamCount = 1;

    if (action) {
      countQuery += ` AND action = $${countParamCount++}`;
      countParams.push(action);
    }

    if (entityType) {
      countQuery += ` AND entity_type = $${countParamCount++}`;
      countParams.push(entityType);
    }

    if (userId) {
      countQuery += ` AND user_id = $${countParamCount++}`;
      countParams.push(userId);
    }

    const countResult = await pool.query(countQuery, countParams);

    res.json({
      logs: result.rows,
      total: parseInt(countResult.rows[0].total),
      limit: parseInt(limit),
      offset: parseInt(offset)
    });
  } catch (err) {
    console.error('Audit trail error:', err);
    res.status(500).json({ error: 'Failed to load audit trail' });
  }
});

app.listen(PORT, () => console.log('GPO API running on port ' + PORT));


