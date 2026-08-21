import express from 'express';
import cookieSession from 'cookie-session';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import net from 'net';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import sqlite3 from 'sqlite3';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = parseInt(process.env.PORT || '3000', 10);
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'AdminPBX2026!';
const JWT_SECRET = process.env.JWT_SECRET || process.env.SESSION_SECRET || 'pbx_session_secret_key_92834_asterisk';

const ASTERISK_HOST = process.env.ASTERISK_HOST || '127.0.0.1';
const ASTERISK_AMI_PORT = parseInt(process.env.ASTERISK_AMI_PORT || '5038', 10);
const ASTERISK_AMI_USER = process.env.ASTERISK_AMI_USER || 'admin';
const ASTERISK_AMI_SECRET = process.env.ASTERISK_AMI_SECRET || 'pbx_ami_secret_2026_gidcam';

const DOMAIN = process.env.DOMAIN || 'pbx.gidcam.online';
const SIP_PORT = process.env.SIP_PORT || '51843';
const SIP_HOST = process.env.SIP_HOST || '2.26.124.211';

// Path configuration for SQLite & Dynamic PJSIP Endpoints Include
let DB_PATH = process.env.DB_PATH || path.resolve(__dirname, '../data/subscribers.db');

try {
  const dbDir = path.dirname(DB_PATH);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }
} catch (e) {
  console.warn(`[PBX-Admin] Cannot write to directory of ${DB_PATH}, falling back to local ./subscribers.db`);
  DB_PATH = path.resolve(__dirname, 'subscribers.db');
}

const PJSIP_ENDPOINTS_PATH = process.env.PJSIP_ENDPOINTS_PATH || '/etc/asterisk/pjsip_endpoints.conf';

console.log(`[PBX-Admin] SQLite Database Path: ${DB_PATH}`);
console.log(`[PBX-Admin] Dynamic PJSIP Endpoints Path: ${PJSIP_ENDPOINTS_PATH}`);
console.log(`[PBX-Admin] Target Asterisk AMI: ${ASTERISK_HOST}:${ASTERISK_AMI_PORT}`);

// ==========================================
// SQLite Database Setup (sqlite3 driver)
// ==========================================
let db;
try {
  db = new sqlite3.Database(DB_PATH, (err) => {
    if (err) {
      console.error(`[PBX-Admin] Failed to open SQLite database at ${DB_PATH}:`, err.message);
    } else {
      console.log(`[PBX-Admin] SQLite Database opened successfully: ${DB_PATH}`);
    }
  });
} catch (err) {
  console.error('[PBX-Admin] Fatal error opening database:', err);
}

// Promisified database helpers
function dbRun(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
      if (err) return reject(err);
      resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function dbAll(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows || []);
    });
  });
}

function dbGet(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row);
    });
  });
}

function dbExec(sql) {
  return new Promise((resolve, reject) => {
    db.exec(sql, (err) => {
      if (err) return reject(err);
      resolve();
    });
  });
}

// Dynamic PJSIP Endpoints Generator
async function syncEndpointsFile() {
  try {
    const rows = await dbAll('SELECT * FROM subscribers WHERE is_system = 0 ORDER BY CAST(extension AS INTEGER) ASC, extension ASC');

    const outputParts = [];

    for (const sub of rows) {
      const ext = String(sub.extension).trim();
      const authName = ext === '1001' ? 'cisco-auth' : `${ext}-auth`;
      const nameComment = sub.name ? sub.name : `Абонент ${ext}`;
      const qualify = sub.qualify_frequency !== null && sub.qualify_frequency !== undefined ? sub.qualify_frequency : 30;
      const maxContacts = sub.max_contacts || 1;
      const context = sub.context || 'internal';

      const block = `; =========================================================
; ${nameComment}
; =========================================================

[${authName}]
type=auth
auth_type=userpass
username=${ext}
password=${sub.password}
realm=*

[${ext}]
type=aor
max_contacts=${maxContacts}
remove_existing=yes
qualify_frequency=${qualify}

[${ext}]
type=endpoint
transport=transport-udp
context=${context}

disallow=all
allow=alaw
allow=ulaw

auth=${authName}
aors=${ext}

direct_media=no
rtp_symmetric=yes
force_rport=yes
rewrite_contact=yes

rtp_timeout=30
rtp_timeout_hold=60
`;
      outputParts.push(block);
    }

    const finalContent = outputParts.join('\n');

    const targetDir = path.dirname(PJSIP_ENDPOINTS_PATH);
    if (!fs.existsSync(targetDir)) {
      try { fs.mkdirSync(targetDir, { recursive: true }); } catch (_) {}
    }

    fs.writeFileSync(PJSIP_ENDPOINTS_PATH, finalContent, 'utf8');
    console.log(`[PBX-Admin] Successfully synchronized ${rows.length} endpoints to ${PJSIP_ENDPOINTS_PATH}`);
    return true;
  } catch (err) {
    console.error('[PBX-Admin] Failed to sync endpoints file:', err.message);
    return false;
  }
}

// Database initialization & initial sync
async function initDatabase() {
  try {
    await dbExec(`
      CREATE TABLE IF NOT EXISTS subscribers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        extension TEXT UNIQUE NOT NULL,
        name TEXT,
        password TEXT NOT NULL,
        context TEXT DEFAULT 'internal',
        qualify_frequency INTEGER DEFAULT 30,
        max_contacts INTEGER DEFAULT 1,
        is_system INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);

    const countRow = await dbGet('SELECT COUNT(*) as count FROM subscribers');
    if (!countRow || countRow.count === 0) {
      console.log('[PBX-Admin] Initializing SQLite database with default subscribers (1001-1004)...');
      const initial = [
        ['1001', 'Cisco SPA122 (1001)', 'jbjqnazUkiXHvv1E', 'internal', 0, 1, 0],
        ['1002', 'Абонент 1002', 'oMSEEShkUz2LPIKA', 'internal', 30, 1, 0],
        ['1003', 'Абонент 1003', 'RRbNHcsPuYHOBFK2', 'internal', 30, 1, 0],
        ['1004', 'Абонент 1004', 'uoFD0iy2ifk1R8Yj', 'internal', 30, 1, 0]
      ];
      for (const sub of initial) {
        await dbRun(`
          INSERT INTO subscribers (extension, name, password, context, qualify_frequency, max_contacts, is_system)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `, sub);
      }
    }

    await syncEndpointsFile();
  } catch (err) {
    console.error('[PBX-Admin] Database initialization error:', err.message);
  }
}

initDatabase();

// ==========================================
// Asterisk AMI Client
// ==========================================
class AsteriskAMI {
  constructor(host, port, username, secret) {
    this.host = host;
    this.port = port;
    this.username = username;
    this.secret = secret;
  }

  async sendCommand(command) {
    return new Promise((resolve, reject) => {
      const socket = new net.Socket();
      let buffer = '';
      let loggedIn = false;
      let commandSent = false;
      let isResolved = false;

      const finish = (result, isError = false) => {
        if (isResolved) return;
        isResolved = true;
        clearTimeout(timeout);
        try { socket.write(`Action: Logoff\r\n\r\n`); } catch (_) {}
        socket.destroy();
        if (isError) {
          reject(result instanceof Error ? result : new Error(result));
        } else {
          resolve(result);
        }
      };

      const timeout = setTimeout(() => {
        finish(`AMI command "${command}" timed out after 5s`, true);
      }, 5000);

      socket.connect(this.port, this.host, () => {
        // Connected
      });

      socket.on('data', (data) => {
        buffer += data.toString('utf8');

        // 1. Initial banner
        if (!loggedIn && buffer.includes('Asterisk Call Manager')) {
          buffer = '';
          const loginMsg = `Action: Login\r\nUsername: ${this.username}\r\nSecret: ${this.secret}\r\nEvents: off\r\nActionID: login_cmd\r\n\r\n`;
          socket.write(loginMsg);
          return;
        }

        // 2. Login response
        if (!loggedIn && (buffer.includes('Response: Success') || buffer.includes('Authentication accepted'))) {
          loggedIn = true;
          buffer = '';
          commandSent = true;

          // Pipeline command + Ping for instant completion detection
          const cmdMsg = `Action: Command\r\nCommand: ${command}\r\nActionID: run_cmd\r\n\r\nAction: Ping\r\nActionID: end_of_cmd\r\n\r\n`;
          socket.write(cmdMsg);
          return;
        }

        if (!loggedIn && buffer.includes('Response: Error')) {
          finish('AMI Authentication failed (check secret in manager.conf)', true);
          return;
        }

        // 3. Command output completion via Ping Pong response or end markers
        if (commandSent) {
          if (
            buffer.includes('ActionID: end_of_cmd') ||
            buffer.includes('Ping: Pong') ||
            buffer.includes('--END COMMAND--')
          ) {
            finish(buffer);
          }
        }
      });

      socket.on('error', (err) => {
        finish(err, true);
      });

      socket.on('close', () => {
        if (commandSent && buffer.length > 0) {
          finish(buffer);
        } else if (!isResolved) {
          finish(`AMI Connection closed before command completed`, true);
        }
      });
    });
  }

  async reloadPJSIP() {
    try {
      console.log(`[AMI] Sending "pjsip reload" to ${this.host}:${this.port}...`);
      const res = await this.sendCommand('pjsip reload');
      console.log('[AMI] pjsip reload output:\n', res);
      return { success: true, message: res };
    } catch (err) {
      console.warn('[AMI] Could not reload pjsip via AMI:', err.message);
      return { success: false, message: err.message };
    }
  }

  async getEndpointsStatus() {
    try {
      const res = await this.sendCommand('pjsip show endpoints');
      const parsed = this.parseEndpointsOutput(res);
      return parsed;
    } catch (err) {
      console.warn(`[AMI] Could not query endpoints status from ${this.host}:${this.port}:`, err.message);
      return {};
    }
  }

  parseEndpointsOutput(output) {
    const statuses = {};
    if (!output) return statuses;

    const lines = output.split('\n');
    let currentEndpoint = null;

    for (const rawLine of lines) {
      // Strip leading "Output: " from AMI
      const line = rawLine.replace(/^Output:\s*/i, '').trim();
      if (!line) continue;

      if (line.includes('<Endpoint') || line.includes('<Aor') || line.startsWith('===') || line.startsWith('Objects found')) {
        continue;
      }

      // Check Endpoint line
      if (line.startsWith('Endpoint:')) {
        const parts = line.substring(9).trim().split(/\s+/);
        const epRaw = parts[0] || '';
        const epName = epRaw.split('/')[0].trim();
        if (!epName || epName.startsWith('<')) continue;

        const state = parts.slice(1).join(' ').replace(/\s+\d+\s+of\s+(inf|\d+).*$/i, '').trim();

        currentEndpoint = epName;
        const isOnlineState = state && 
          state.toLowerCase() !== 'unavailable' && 
          state.toLowerCase() !== 'unknown' &&
          state.toLowerCase() !== 'offline';

        statuses[currentEndpoint] = {
          state: state || 'Unknown',
          online: isOnlineState,
          contacts: []
        };
        continue;
      }

      // Check Contact line
      if (line.startsWith('Contact:')) {
        const parts = line.substring(8).trim().split(/\s+/);
        const aorAndUri = parts[0] || '';
        if (aorAndUri.startsWith('<')) continue;

        const slashIdx = aorAndUri.indexOf('/');
        const ep = slashIdx !== -1 ? aorAndUri.slice(0, slashIdx).trim() : currentEndpoint;
        const contactUri = slashIdx !== -1 ? aorAndUri.slice(slashIdx + 1).trim() : aorAndUri;

        const statusStr = parts[2] || parts[1] || '';
        const rttVal = parts[3];
        const rtt = (rttVal && !rttVal.toLowerCase().includes('nan')) ? `${rttVal} ms` : null;

        const isAvail = statusStr.toLowerCase() === 'avail' ||
                        statusStr.toLowerCase() === 'reachable' ||
                        statusStr.toLowerCase() === 'nonqual';

        if (ep) {
          if (!statuses[ep]) {
            statuses[ep] = { state: 'Unknown', online: false, contacts: [] };
          }
          if (isAvail) {
            statuses[ep].online = true;
          }
          statuses[ep].contacts.push({
            uri: contactUri,
            status: statusStr || 'Registered',
            rtt: rtt
          });
        }
      }
    }

    return statuses;
  }
}

const ami = new AsteriskAMI(ASTERISK_HOST, ASTERISK_AMI_PORT, ASTERISK_AMI_USER, ASTERISK_AMI_SECRET);

// ==========================================
// Express Application & API
// ==========================================
const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieSession({
  name: 'pbx_session',
  secret: JWT_SECRET,
  maxAge: 7 * 24 * 60 * 60 * 1000,
  httpOnly: true,
  sameSite: 'lax'
}));

app.use(express.static(path.join(__dirname, 'public')));

function requireAuth(req, res, next) {
  let token = req.session?.token;
  if (!token && req.headers.authorization) {
    const authHeader = req.headers.authorization;
    if (authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7);
    }
  }

  if (!token) {
    return res.status(401).json({ error: 'Необходима авторизация' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Сессия истекла или недействительна' });
  }
}

// ------------------------------------------
// Auth Endpoints
// ------------------------------------------
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body;

  if (username === ADMIN_USERNAME && password === ADMIN_PASSWORD) {
    const token = jwt.sign({ username: ADMIN_USERNAME, role: 'admin' }, JWT_SECRET, { expiresIn: '7d' });
    req.session.token = token;
    return res.json({
      success: true,
      token,
      user: { username: ADMIN_USERNAME }
    });
  }

  return res.status(401).json({ error: 'Неверный логин или пароль' });
});

app.post('/api/auth/logout', (req, res) => {
  req.session = null;
  res.json({ success: true });
});

app.get('/api/auth/me', (req, res) => {
  let token = req.session?.token;
  if (!token && req.headers.authorization?.startsWith('Bearer ')) {
    token = req.headers.authorization.substring(7);
  }

  if (!token) {
    return res.json({ authenticated: false });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    return res.json({
      authenticated: true,
      user: { username: decoded.username },
      serverInfo: {
        domain: DOMAIN,
        sipHost: SIP_HOST,
        sipPort: SIP_PORT
      }
    });
  } catch (err) {
    return res.json({ authenticated: false });
  }
});

// ------------------------------------------
// Subscribers CRUD Endpoints
// ------------------------------------------
app.get('/api/subscribers', requireAuth, async (req, res) => {
  try {
    const rows = await dbAll('SELECT * FROM subscribers WHERE is_system = 0 ORDER BY CAST(extension AS INTEGER) ASC, extension ASC');

    let statuses = {};
    try {
      statuses = await ami.getEndpointsStatus();
    } catch (e) {
      console.warn('[API] Could not query AMI status:', e.message);
    }

    const subscribersList = [
      // System subscriber tg2sip
      {
        id: 'tg2sip',
        extension: 'tg2sip',
        name: 'Telegram SIP Bridge (tg2sip)',
        password: '••••••••',
        context: 'from-tg',
        maxContacts: 1,
        qualifyFrequency: 30,
        isProtected: true,
        authName: 'tg2sip-auth',
        status: {
          online: true,
          state: 'Protected',
          contacts: statuses['tg2sip']?.contacts || []
        },
        description: 'Системный абонент для интеграции с Telegram. Защищен от изменений.'
      },
      ...rows.map(sub => {
        const st = statuses[sub.extension] || { online: false, state: 'Unavailable', contacts: [] };
        return {
          id: String(sub.id),
          extension: sub.extension,
          name: sub.name || `Абонент ${sub.extension}`,
          password: sub.password,
          context: sub.context || 'internal',
          maxContacts: sub.max_contacts || 1,
          qualifyFrequency: sub.qualify_frequency !== null ? sub.qualify_frequency : 30,
          authName: sub.extension === '1001' ? 'cisco-auth' : `${sub.extension}-auth`,
          isProtected: false,
          status: {
            online: st.online,
            state: st.state,
            contacts: st.contacts || []
          }
        };
      })
    ];

    res.json({
      subscribers: subscribersList,
      serverInfo: {
        domain: DOMAIN,
        sipHost: SIP_HOST,
        sipPort: SIP_PORT
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка чтения абонентов из базы данных: ' + err.message });
  }
});

app.post('/api/subscribers', requireAuth, async (req, res) => {
  try {
    const { extension, name, password, maxContacts, qualifyFrequency, context } = req.body;

    const extStr = String(extension || '').trim();
    if (!extStr || !/^\d{3,6}$/.test(extStr)) {
      return res.status(400).json({ error: 'Номер абонента должен состоять из 3-6 цифр (например, 1005)' });
    }

    if (extStr === 'tg2sip') {
      return res.status(400).json({ error: 'Имя tg2sip зарезервировано системой' });
    }

    const existing = await dbGet('SELECT id FROM subscribers WHERE extension = ?', [extStr]);
    if (existing) {
      return res.status(400).json({ error: `Абонент с номером ${extStr} уже существует` });
    }

    const subName = name ? name.trim() : `Абонент ${extStr}`;
    const subPassword = password ? String(password).trim() : `Pass${extStr}_${Math.random().toString(36).slice(-4)}`;
    const subContext = context || 'internal';
    const subQualify = qualifyFrequency !== undefined ? parseInt(qualifyFrequency, 10) : 30;
    const subMaxContacts = maxContacts ? parseInt(maxContacts, 10) : 1;

    const result = await dbRun(`
      INSERT INTO subscribers (extension, name, password, context, qualify_frequency, max_contacts, is_system)
      VALUES (?, ?, ?, ?, ?, ?, 0)
    `, [extStr, subName, subPassword, subContext, subQualify, subMaxContacts]);

    // Sync to config/pjsip_endpoints.conf
    await syncEndpointsFile();

    // Trigger PJSIP reload via Asterisk AMI
    const reloadResult = await ami.reloadPJSIP();

    const createdSub = {
      id: String(result.lastID),
      extension: extStr,
      name: subName,
      password: subPassword,
      context: subContext,
      maxContacts: subMaxContacts,
      qualifyFrequency: subQualify,
      isProtected: false
    };

    res.json({
      success: true,
      subscriber: createdSub,
      reloadResult: reloadResult
    });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка добавления абонента: ' + err.message });
  }
});

app.put('/api/subscribers/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, password, maxContacts, qualifyFrequency, newExtension } = req.body;

    if (id === 'tg2sip') {
      return res.status(403).json({ error: 'tg2sip является системным абонентом и защищен от изменений' });
    }

    const sub = await dbGet('SELECT * FROM subscribers WHERE id = ? OR extension = ?', [id, id]);
    if (!sub) {
      return res.status(404).json({ error: 'Абонент не найден' });
    }

    let targetExt = sub.extension;
    if (newExtension && newExtension !== sub.extension) {
      const extStr = String(newExtension).trim();
      if (!/^\d{3,6}$/.test(extStr)) {
        return res.status(400).json({ error: 'Новый номер должен состоять из 3-6 цифр' });
      }
      const existing = await dbGet('SELECT id FROM subscribers WHERE extension = ? AND id != ?', [extStr, sub.id]);
      if (existing) {
        return res.status(400).json({ error: `Абонент с номером ${extStr} уже существует` });
      }
      targetExt = extStr;
    }

    const updatedName = name !== undefined ? name.trim() : sub.name;
    const updatedPassword = password !== undefined && String(password).trim() !== '' ? String(password).trim() : sub.password;
    const updatedQualify = qualifyFrequency !== undefined ? parseInt(qualifyFrequency, 10) : sub.qualify_frequency;
    const updatedMaxContacts = maxContacts !== undefined ? parseInt(maxContacts, 10) : sub.max_contacts;

    await dbRun(`
      UPDATE subscribers
      SET extension = ?, name = ?, password = ?, qualify_frequency = ?, max_contacts = ?
      WHERE id = ?
    `, [targetExt, updatedName, updatedPassword, updatedQualify, updatedMaxContacts, sub.id]);

    // Sync to config/pjsip_endpoints.conf
    await syncEndpointsFile();

    // Trigger PJSIP reload via Asterisk AMI
    const reloadResult = await ami.reloadPJSIP();

    res.json({
      success: true,
      subscriber: {
        id: String(sub.id),
        extension: targetExt,
        name: updatedName,
        password: updatedPassword,
        maxContacts: updatedMaxContacts,
        qualifyFrequency: updatedQualify,
        isProtected: false
      },
      reloadResult: reloadResult
    });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка обновления абонента: ' + err.message });
  }
});

app.delete('/api/subscribers/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;

    if (id === 'tg2sip') {
      return res.status(403).json({ error: 'tg2sip является системным абонентом и не может быть удален' });
    }

    const sub = await dbGet('SELECT * FROM subscribers WHERE id = ? OR extension = ?', [id, id]);
    if (!sub) {
      return res.status(404).json({ error: 'Абонент не найден' });
    }

    await dbRun('DELETE FROM subscribers WHERE id = ?', [sub.id]);

    // Sync to config/pjsip_endpoints.conf
    await syncEndpointsFile();

    // Trigger PJSIP reload via Asterisk AMI
    const reloadResult = await ami.reloadPJSIP();

    res.json({
      success: true,
      message: `Абонент ${sub.extension} успешно удален`,
      reloadResult: reloadResult
    });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка удаления абонента: ' + err.message });
  }
});

app.post('/api/reload', requireAuth, async (req, res) => {
  try {
    await syncEndpointsFile();
    const result = await ami.reloadPJSIP();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Ошибка перезагрузки PJSIP: ' + err.message });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[PBX-Admin] Server running on http://0.0.0.0:${PORT}`);
});
