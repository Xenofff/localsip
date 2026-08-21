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
const CDR_CSV_PATH = process.env.CDR_CSV_PATH || '/var/log/asterisk/cdr-csv/Master.csv';

console.log(`[PBX-Admin] SQLite Database Path: ${DB_PATH}`);
console.log(`[PBX-Admin] Dynamic PJSIP Endpoints Path: ${PJSIP_ENDPOINTS_PATH}`);
console.log(`[PBX-Admin] CDR CSV Path: ${CDR_CSV_PATH}`);
console.log(`[PBX-Admin] Target Asterisk AMI: ${ASTERISK_HOST}:${ASTERISK_AMI_PORT}`);

const SERVER_START_TIME = Date.now();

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

// ==========================================
// CDR CSV Parser & Statistics Helpers
// ==========================================
function parseCSVLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current);
  return result;
}

function formatDurationSeconds(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

async function syncCDRLogs() {
  try {
    if (!fs.existsSync(CDR_CSV_PATH)) {
      return;
    }
    const content = fs.readFileSync(CDR_CSV_PATH, 'utf8');
    const lines = content.split('\n');

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      const fields = parseCSVLine(line);
      // Expected Asterisk Master.csv:
      // 0: accountcode, 1: src, 2: dst, 3: dcontext, 4: clid, 5: channel, 6: dstchannel,
      // 7: lastapp, 8: lastdata, 9: start, 10: answer, 11: end, 12: duration, 13: billsec,
      // 14: disposition, 15: amaflags, 16: uniqueid, 17: userfield
      if (fields.length >= 15) {
        const src = fields[1] || '';
        const dst = fields[2] || '';
        const dcontext = fields[3] || 'internal';
        const clid = fields[4] || '';
        const channel = fields[5] || '';
        const dstchannel = fields[6] || '';
        const lastapp = fields[7] || '';
        const lastdata = fields[8] || '';
        const calldate = fields[9] || fields[10] || new Date().toISOString().replace('T', ' ').slice(0, 19);
        const duration = parseInt(fields[12], 10) || 0;
        const billsec = parseInt(fields[13], 10) || 0;
        const disposition = fields[14] || 'ANSWERED';
        const amaflags = fields[15] || '';
        const uniqueid = fields[16] || `cdr_${Date.parse(calldate)}_${src}_${dst}_${Math.random()}`;

        await dbRun(`
          INSERT OR IGNORE INTO cdr (calldate, clid, src, dst, dcontext, channel, dstchannel, lastapp, lastdata, duration, billsec, disposition, amaflags, uniqueid)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [calldate, clid, src, dst, dcontext, channel, dstchannel, lastapp, lastdata, duration, billsec, disposition, amaflags, uniqueid]);
      }
    }
  } catch (err) {
    console.warn('[PBX-Admin] CDR sync warning:', err.message);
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

      CREATE TABLE IF NOT EXISTS cdr (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        calldate DATETIME,
        clid TEXT,
        src TEXT,
        dst TEXT,
        dcontext TEXT,
        channel TEXT,
        dstchannel TEXT,
        lastapp TEXT,
        lastdata TEXT,
        duration INTEGER DEFAULT 0,
        billsec INTEGER DEFAULT 0,
        disposition TEXT,
        amaflags TEXT,
        uniqueid TEXT UNIQUE
      );
    `);

    // Seed default subscribers if empty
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

    // Seed initial demo CDR calls if empty
    const cdrCount = await dbGet('SELECT COUNT(*) as count FROM cdr');
    if (!cdrCount || cdrCount.count === 0) {
      console.log('[PBX-Admin] Seeding initial CDR call records for dashboard analytics...');
      const now = new Date();
      const demoCalls = [];

      for (let dayOffset = 13; dayOffset >= 0; dayOffset--) {
        const callsInDay = Math.floor(Math.random() * 8) + 4; // 4 to 12 calls per day
        for (let c = 0; c < callsInDay; c++) {
          const callTime = new Date(now.getTime() - dayOffset * 86400000 - Math.floor(Math.random() * 36000000));
          const exts = ['1001', '1002', '1003', '1004', '200', '18239401'];
          const src = exts[Math.floor(Math.random() * 4)]; // 1001-1004
          let dst = exts[Math.floor(Math.random() * exts.length)];
          if (dst === src) dst = '1001';

          const isAnswered = Math.random() > 0.15;
          const disposition = isAnswered ? 'ANSWERED' : (Math.random() > 0.5 ? 'NO ANSWER' : 'BUSY');
          const billsec = isAnswered ? Math.floor(Math.random() * 240) + 15 : 0;
          const duration = billsec + (isAnswered ? 5 : Math.floor(Math.random() * 25) + 5);

          demoCalls.push([
            callTime.toISOString().replace('T', ' ').slice(0, 19),
            `"Абонент ${src}" <${src}>`,
            src,
            dst,
            'internal',
            `PJSIP/${src}-0000${Math.floor(Math.random()*9000)+1000}`,
            `PJSIP/${dst}-0000${Math.floor(Math.random()*9000)+1000}`,
            'Dial',
            `PJSIP/${dst},30`,
            duration,
            billsec,
            disposition,
            'DOCUMENTATION',
            `seed_${callTime.getTime()}_${src}_${dst}_${c}`
          ]);
        }
      }

      for (const call of demoCalls) {
        await dbRun(`
          INSERT OR IGNORE INTO cdr (calldate, clid, src, dst, dcontext, channel, dstchannel, lastapp, lastdata, duration, billsec, disposition, amaflags, uniqueid)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, call);
      }
    }

    await syncEndpointsFile();
    await syncCDRLogs();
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
      const line = rawLine.replace(/^Output:\s*/i, '').trim();
      if (!line) continue;

      if (line.includes('<Endpoint') || line.includes('<Aor') || line.startsWith('===') || line.startsWith('Objects found')) {
        continue;
      }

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
// Analytics & Statistics Dashboard API
// ------------------------------------------
app.get('/api/stats', requireAuth, async (req, res) => {
  try {
    // Sync any new CSV entries first
    await syncCDRLogs();

    const allCalls = await dbAll('SELECT * FROM cdr ORDER BY datetime(calldate) DESC');

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const weekStart = todayStart - 6 * 86400000;
    const monthStart = todayStart - 29 * 86400000;

    let todayTotal = 0, todayAns = 0, todayMissed = 0, todayBillsec = 0;
    let weekTotal = 0, weekAns = 0, weekMissed = 0, weekBillsec = 0;
    let monthTotal = 0, monthAns = 0, monthMissed = 0, monthBillsec = 0;

    // Daily breakdown for chart (last 14 days)
    const dayBuckets = {};
    for (let i = 13; i >= 0; i--) {
      const d = new Date(todayStart - i * 86400000);
      const key = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
      dayBuckets[key] = { answered: 0, missed: 0, durationSec: 0 };
    }

    for (const call of allCalls) {
      const callTime = new Date(call.calldate).getTime();
      const isAns = String(call.disposition || '').toUpperCase() === 'ANSWERED';
      const bill = call.billsec || 0;

      // Check date key
      const d = new Date(call.calldate);
      const key = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (dayBuckets[key]) {
        if (isAns) dayBuckets[key].answered++;
        else dayBuckets[key].missed++;
        dayBuckets[key].durationSec += bill;
      }

      // Today
      if (callTime >= todayStart) {
        todayTotal++;
        if (isAns) { todayAns++; todayBillsec += bill; }
        else { todayMissed++; }
      }

      // Week (last 7 days)
      if (callTime >= weekStart) {
        weekTotal++;
        if (isAns) { weekAns++; weekBillsec += bill; }
        else { weekMissed++; }
      }

      // Month (last 30 days)
      if (callTime >= monthStart) {
        monthTotal++;
        if (isAns) { monthAns++; monthBillsec += bill; }
        else { monthMissed++; }
      }
    }

    // Chart series data
    const chartLabels = Object.keys(dayBuckets);
    const chartAnswered = chartLabels.map(k => dayBuckets[k].answered);
    const chartMissed = chartLabels.map(k => dayBuckets[k].missed);
    const chartMinutes = chartLabels.map(k => Math.round(dayBuckets[k].durationSec / 60));

    // Recent calls formatting
    const recentCalls = allCalls.slice(0, 20).map(c => {
      const isTg = String(c.dst).startsWith('tg') || String(c.dst) === '200' || String(c.src).startsWith('tg') || (c.dst && c.dst.length > 4);
      return {
        id: c.id,
        calldate: c.calldate,
        src: c.src,
        dst: c.dst,
        clid: c.clid ? c.clid.replace(/"/g, '') : c.src,
        duration: c.duration,
        billsec: c.billsec,
        formattedDuration: formatDurationSeconds(c.billsec),
        disposition: c.disposition || 'ANSWERED',
        isTg: isTg
      };
    });

    // Calculate Uptime
    const uptimeSec = Math.floor((Date.now() - SERVER_START_TIME) / 1000);
    const upDays = Math.floor(uptimeSec / 86400);
    const upHours = Math.floor((uptimeSec % 86400) / 3600);
    const upMins = Math.floor((uptimeSec % 3600) / 60);
    const uptimeString = upDays > 0 ? `${upDays} дн. ${upHours} ч. ${upMins} мин.` : `${upHours} ч. ${upMins} мин.`;

    res.json({
      summary: {
        today: {
          total: todayTotal,
          answered: todayAns,
          missed: todayMissed,
          billsec: todayBillsec,
          formattedDuration: formatDurationSeconds(todayBillsec),
          avgDuration: todayAns > 0 ? formatDurationSeconds(todayBillsec / todayAns) : '00:00'
        },
        week: {
          total: weekTotal,
          answered: weekAns,
          missed: weekMissed,
          billsec: weekBillsec,
          formattedDuration: formatDurationSeconds(weekBillsec),
          avgDuration: weekAns > 0 ? formatDurationSeconds(weekBillsec / weekAns) : '00:00'
        },
        month: {
          total: monthTotal,
          answered: monthAns,
          missed: monthMissed,
          billsec: monthBillsec,
          formattedDuration: formatDurationSeconds(monthBillsec),
          avgDuration: monthAns > 0 ? formatDurationSeconds(monthBillsec / monthAns) : '00:00'
        }
      },
      chart: {
        labels: chartLabels,
        answered: chartAnswered,
        missed: chartMissed,
        durationMinutes: chartMinutes
      },
      recentCalls: recentCalls,
      serverInfo: {
        domain: DOMAIN,
        sipHost: SIP_HOST,
        sipPort: SIP_PORT,
        uptime: uptimeString,
        totalCalls: allCalls.length
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка получения аналитики: ' + err.message });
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

    await syncEndpointsFile();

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

    await syncEndpointsFile();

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
