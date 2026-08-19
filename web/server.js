import express from 'express';
import cookieSession from 'cookie-session';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import net from 'net';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = parseInt(process.env.PORT || '3000', 10);
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'AdminPBX2026!';
const JWT_SECRET = process.env.JWT_SECRET || process.env.SESSION_SECRET || 'pbx_session_secret_key_92834_asterisk';

const ASTERISK_HOST = process.env.ASTERISK_HOST || 'asterisk';
const ASTERISK_AMI_PORT = parseInt(process.env.ASTERISK_AMI_PORT || '5038', 10);
const ASTERISK_AMI_USER = process.env.ASTERISK_AMI_USER || 'admin';
const ASTERISK_AMI_SECRET = process.env.ASTERISK_AMI_SECRET || 'pbx_ami_secret_2026_gidcam';

const DOMAIN = process.env.DOMAIN || 'pbx.gidcam.online';
const SIP_PORT = process.env.SIP_PORT || '51843';
const SIP_HOST = process.env.SIP_HOST || '2.26.124.211';

// Determine pjsip.conf path
const candidatePaths = [
  process.env.PJSIP_CONF_PATH,
  '/etc/asterisk/pjsip.conf',
  path.resolve(__dirname, '../config/pjsip.conf'),
  path.resolve(__dirname, 'config/pjsip.conf')
];
const PJSIP_CONF_PATH = candidatePaths.find(p => p && fs.existsSync(p)) || path.resolve(__dirname, '../config/pjsip.conf');

console.log(`[PBX-Admin] Using PJSIP config file: ${PJSIP_CONF_PATH}`);

// ==========================================
// Asterisk AMI Client
// ==========================================
class AsteriskAMI {
  constructor(host, port, username, secret) {
    this.host = host;
    this.port = port;
    this.username = username;
    this.secret = secret;
    this.connected = false;
    this.socket = null;
    this.buffer = '';
    this.responseHandlers = [];
  }

  async sendCommand(command) {
    return new Promise((resolve, reject) => {
      const socket = new net.Socket();
      let buffer = '';
      let loggedIn = false;
      let commandOutput = '';
      let commandSent = false;

      const timeout = setTimeout(() => {
        socket.destroy();
        reject(new Error('AMI connection timed out (5s)'));
      }, 5000);

      socket.connect(this.port, this.host, () => {
        // Connected, wait for Asterisk banner
      });

      socket.on('data', (data) => {
        buffer += data.toString('utf8');

        // Check if banner received and not yet logged in
        if (!loggedIn && buffer.includes('Asterisk Call Manager')) {
          buffer = '';
          const loginMsg = `Action: Login\r\nUsername: ${this.username}\r\nSecret: ${this.secret}\r\n\r\n`;
          socket.write(loginMsg);
          return;
        }

        // Check login response
        if (!loggedIn && (buffer.includes('Response: Success') || buffer.includes('Authentication accepted'))) {
          loggedIn = true;
          buffer = '';
          commandSent = true;
          const cmdMsg = `Action: Command\r\nCommand: ${command}\r\n\r\n`;
          socket.write(cmdMsg);
          return;
        }

        if (!loggedIn && buffer.includes('Response: Error')) {
          clearTimeout(timeout);
          socket.destroy();
          return reject(new Error('AMI Authentication failed'));
        }

        // Read command output
        if (commandSent) {
          if (buffer.includes('--END COMMAND--') || buffer.includes('Response: Error') || buffer.includes('\r\n\r\n')) {
            commandOutput = buffer;
            clearTimeout(timeout);
            socket.write(`Action: Logoff\r\n\r\n`);
            socket.destroy();
            resolve(commandOutput);
          }
        }
      });

      socket.on('error', (err) => {
        clearTimeout(timeout);
        reject(err);
      });

      socket.on('close', () => {
        clearTimeout(timeout);
        if (commandSent && commandOutput) {
          resolve(commandOutput);
        } else if (!commandSent) {
          reject(new Error('Connection closed before command completed'));
        }
      });
    });
  }

  async reloadPJSIP() {
    try {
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
      return this.parseEndpointsOutput(res);
    } catch (err) {
      // Return empty status map if AMI is not reachable
      return {};
    }
  }

  parseEndpointsOutput(output) {
    const statuses = {};
    if (!output) return statuses;

    const lines = output.split('\n');
    let currentEndpoint = null;

    for (const line of lines) {
      // Match endpoint line: " Endpoint:  <Endpoint/CID...................>  <State.....>  <Channels.>"
      // e.g. " Endpoint:  1001/1001                             Not in use    0 of inf"
      const epMatch = line.match(/Endpoint:\s+([^\s/]+)(?:\/([^\s]+))?\s+([A-Za-z0-9\s]+?)(?:\s+\d+\s+of\s+inf)?$/i);
      if (epMatch) {
        currentEndpoint = epMatch[1].trim();
        statuses[currentEndpoint] = {
          online: false,
          state: epMatch[3] ? epMatch[3].trim() : 'Unknown',
          contacts: []
        };
      }

      // Match contact line: " Contact:  <Aor/ContactUri....................> <Hash....> <RTT(ms)...>"
      // e.g. " Contact:  1001/sip:1001@192.168.1.50:5060       abcdef    12.345"
      // or " Contact:  1001/sip:1001@192.168.1.50:5060       Avail     12.345"
      const contactMatch = line.match(/Contact:\s+([^\s/]+)\/([^\s]+)\s+([^\s]+)(?:\s+([0-9.]+))?/i);
      if (contactMatch) {
        const ep = contactMatch[1].trim();
        const contactUri = contactMatch[2].trim();
        const statusStr = contactMatch[3].trim();
        const rtt = contactMatch[4] ? `${contactMatch[4]} ms` : null;

        if (!statuses[ep]) {
          statuses[ep] = { online: false, state: 'Unknown', contacts: [] };
        }

        const isAvail = statusStr.toLowerCase() === 'avail' || statusStr.toLowerCase() === 'reachable' || (rtt && !statusStr.toLowerCase().includes('unavail'));
        statuses[ep].online = isAvail;
        statuses[ep].contacts.push({
          uri: contactUri,
          status: statusStr,
          rtt: rtt
        });
      }
    }

    return statuses;
  }
}

const ami = new AsteriskAMI(ASTERISK_HOST, ASTERISK_AMI_PORT, ASTERISK_AMI_USER, ASTERISK_AMI_SECRET);

// ==========================================
// PJSIP Config Parser & Generator
// ==========================================
class PJSIPConfigManager {
  constructor(filePath) {
    this.filePath = filePath;
  }

  readRaw() {
    if (!fs.existsSync(this.filePath)) {
      return '';
    }
    return fs.readFileSync(this.filePath, 'utf8');
  }

  parse() {
    const raw = this.readRaw();
    const lines = raw.split('\n');

    let headerLines = [];
    let tg2sipLines = [];
    let isHeader = true;
    let isTg2sip = false;

    // Sections map
    const sections = [];
    let currentSection = null;
    let currentComments = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      // Comment
      if (trimmed.startsWith(';')) {
        if (isHeader) {
          if (trimmed.includes('Cisco') || trimmed.includes('Абонент') || trimmed.includes('tg2sip')) {
            isHeader = false;
          } else {
            headerLines.push(line);
            continue;
          }
        }

        if (trimmed.includes('tg2sip')) {
          isTg2sip = true;
        }

        if (isTg2sip) {
          tg2sipLines.push(line);
        } else {
          currentComments.push(trimmed.replace(/^;+\s*/, ''));
        }
        continue;
      }

      // Section header [section-name]
      const sectionMatch = trimmed.match(/^\[([^\]]+)\]$/);
      if (sectionMatch) {
        const sectionName = sectionMatch[1].trim();

        if (sectionName === 'global' || sectionName === 'transport-udp') {
          isHeader = true;
          headerLines.push(line);
          continue;
        } else {
          isHeader = false;
        }

        if (sectionName.startsWith('tg2sip')) {
          isTg2sip = true;
          tg2sipLines.push(line);
          continue;
        } else if (isTg2sip) {
          isTg2sip = false;
        }

        // New section
        currentSection = {
          name: sectionName,
          comments: [...currentComments],
          properties: {}
        };
        sections.push(currentSection);
        currentComments = [];
        continue;
      }

      // Inside a section or header
      if (isHeader) {
        headerLines.push(line);
      } else if (isTg2sip) {
        tg2sipLines.push(line);
      } else if (currentSection && trimmed.includes('=')) {
        const eqIdx = trimmed.indexOf('=');
        const key = trimmed.slice(0, eqIdx).trim();
        const value = trimmed.slice(eqIdx + 1).trim();
        currentSection.properties[key] = value;
      }
    }

    // Now group sections into subscribers
    // An endpoint [ext] references auth [ext-auth] or [cisco-auth] and aor [ext]
    const subscribers = [];

    // Add immutable tg2sip info for display
    subscribers.push({
      id: 'tg2sip',
      extension: 'tg2sip',
      name: 'Telegram SIP Bridge (tg2sip)',
      password: '••••••••',
      context: 'internal',
      maxContacts: 1,
      qualifyFrequency: 30,
      isProtected: true,
      authName: 'tg2sip-auth',
      description: 'Системный абонент для интеграции с Telegram. Защищен от изменений.'
    });

    // Find all endpoint sections
    const endpointSections = sections.filter(s => s.properties.type === 'endpoint');

    for (const ep of endpointSections) {
      const ext = ep.name;
      const authRef = ep.properties.auth || `${ext}-auth`;
      const aorRef = ep.properties.aors || ext;

      // Find auth section
      const authSection = sections.find(s => s.name === authRef && s.properties.type === 'auth');
      // Find aor section
      const aorSection = sections.find(s => s.name === aorRef && s.properties.type === 'aor');

      const password = authSection ? (authSection.properties.password || '') : '';
      const username = authSection ? (authSection.properties.username || ext) : ext;
      const qualify = aorSection && aorSection.properties.qualify_frequency !== undefined 
        ? parseInt(aorSection.properties.qualify_frequency, 10) 
        : 30;
      const maxContacts = aorSection && aorSection.properties.max_contacts 
        ? parseInt(aorSection.properties.max_contacts, 10) 
        : 1;

      // Find comment name
      let name = '';
      if (ep.comments && ep.comments.length > 0) {
        name = ep.comments.find(c => !c.startsWith('=')) || '';
      }
      if (!name && authSection && authSection.comments && authSection.comments.length > 0) {
        name = authSection.comments.find(c => !c.startsWith('=')) || '';
      }
      if (!name) {
        name = ext === '1001' ? 'Cisco SPA122 (1001)' : `Абонент ${ext}`;
      }

      subscribers.push({
        id: ext,
        extension: username,
        name: name,
        password: password,
        context: ep.properties.context || 'internal',
        maxContacts: maxContacts,
        qualifyFrequency: qualify,
        rtpTimeout: parseInt(ep.properties.rtp_timeout || '30', 10),
        rtpTimeoutHold: parseInt(ep.properties.rtp_timeout_hold || '60', 10),
        authName: authRef,
        isProtected: false
      });
    }

    return {
      headerLines: headerLines.join('\n').trim(),
      tg2sipRaw: tg2sipLines.join('\n').trim(),
      subscribers: subscribers
    };
  }

  saveSubscribers(updatedSubscribers) {
    const current = this.parse();
    let header = current.headerLines;
    if (!header || header.length < 10) {
      header = `[global]
type=global
user_agent=Asterisk-tg2sip

; =========================
; UDP transport
; =========================

[transport-udp]
type=transport
protocol=udp
bind=0.0.0.0:5060

; Публичный IP VPS
external_signaling_address=${SIP_HOST}
external_media_address=${SIP_HOST}
external_signaling_port = ${SIP_PORT}
local_net=172.19.0.0/16`;
    }

    let tg2sipBlock = current.tg2sipRaw;
    if (!tg2sipBlock || tg2sipBlock.length < 20) {
      tg2sipBlock = `; =========================================================
; tg2sip
; =========================================================

[tg2sip-auth]
type=auth
auth_type=userpass
username=tg2sip
password=Samshit100
realm=*

[tg2sip]
type=aor
contact=sip:172.19.0.1:5062
max_contacts=1
remove_existing=yes
qualify_frequency=30

[tg2sip]
type=endpoint
transport=transport-udp
context=internal

disallow=all
allow=alaw
allow=ulaw

auth=tg2sip-auth
aors=tg2sip

direct_media=no
rtp_symmetric=yes
force_rport=yes
rewrite_contact=yes

rtp_timeout=30
rtp_timeout_hold=60`;
    }

    const outputParts = [];
    outputParts.push(header);
    outputParts.push('\n');

    // Add user subscribers
    const customSubs = updatedSubscribers.filter(s => s.id !== 'tg2sip' && s.extension !== 'tg2sip');

    for (const sub of customSubs) {
      const ext = String(sub.extension).trim();
      const authName = sub.authName || (ext === '1001' ? 'cisco-auth' : `${ext}-auth`);
      const nameComment = sub.name ? sub.name : `Абонент ${ext}`;
      const qualify = sub.qualifyFrequency !== undefined ? sub.qualifyFrequency : 30;
      const maxContacts = sub.maxContacts || 1;
      const context = sub.context || 'internal';
      const rtpTimeout = sub.rtpTimeout || 30;
      const rtpTimeoutHold = sub.rtpTimeoutHold || 60;

      const subBlock = `; =========================================================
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

rtp_timeout=${rtpTimeout}
rtp_timeout_hold=${rtpTimeoutHold}
`;
      outputParts.push(subBlock);
    }

    // Append tg2sip at the end
    outputParts.push(tg2sipBlock);
    outputParts.push('\n');

    const finalContent = outputParts.join('\n');

    // Create backup
    try {
      if (fs.existsSync(this.filePath)) {
        fs.copyFileSync(this.filePath, `${this.filePath}.bak`);
      }
    } catch (err) {
      console.warn('[PJSIPConfigManager] Backup failed:', err.message);
    }

    // Write file atomically
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, finalContent, 'utf8');
    fs.renameSync(tmpPath, this.filePath);
    console.log(`[PJSIPConfigManager] Saved ${customSubs.length} subscribers to ${this.filePath}`);

    return true;
  }
}

const configManager = new PJSIPConfigManager(PJSIP_CONF_PATH);

// ==========================================
// Express Application & API
// ==========================================
const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieSession({
  name: 'pbx_session',
  secret: JWT_SECRET,
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  httpOnly: true,
  sameSite: 'lax'
}));

// Serve static frontend files
app.use(express.static(path.join(__dirname, 'public')));

// Auth Middleware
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
    const parsed = configManager.parse();
    let statuses = {};
    try {
      statuses = await ami.getEndpointsStatus();
    } catch (e) {
      console.warn('Could not query AMI status:', e.message);
    }

    const result = parsed.subscribers.map(sub => {
      const st = statuses[sub.extension] || statuses[sub.id] || { online: false, state: 'Unavailable', contacts: [] };
      return {
        ...sub,
        status: {
          online: sub.isProtected ? true : st.online,
          state: sub.isProtected ? 'Protected' : st.state,
          contacts: st.contacts || []
        }
      };
    });

    res.json({
      subscribers: result,
      serverInfo: {
        domain: DOMAIN,
        sipHost: SIP_HOST,
        sipPort: SIP_PORT
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка чтения конфигурации: ' + err.message });
  }
});

app.post('/api/subscribers', requireAuth, async (req, res) => {
  try {
    const { extension, name, password, maxContacts, qualifyFrequency } = req.body;

    const extStr = String(extension || '').trim();
    if (!extStr || !/^\d{3,6}$/.test(extStr)) {
      return res.status(400).json({ error: 'Номер абонента должен состоять из 3-6 цифр (например, 1005)' });
    }

    if (extStr === 'tg2sip') {
      return res.status(400).json({ error: 'Имя tg2sip зарезервировано системой' });
    }

    const parsed = configManager.parse();
    if (parsed.subscribers.some(s => s.extension === extStr)) {
      return res.status(400).json({ error: `Абонент с номером ${extStr} уже существует` });
    }

    const newSub = {
      id: extStr,
      extension: extStr,
      name: name ? name.trim() : `Абонент ${extStr}`,
      password: password ? String(password).trim() : `Pass${extStr}_${Math.random().toString(36).slice(-4)}`,
      context: 'internal',
      maxContacts: maxContacts ? parseInt(maxContacts, 10) : 1,
      qualifyFrequency: qualifyFrequency !== undefined ? parseInt(qualifyFrequency, 10) : 30,
      rtpTimeout: 30,
      rtpTimeoutHold: 60,
      authName: `${extStr}-auth`,
      isProtected: false
    };

    parsed.subscribers.push(newSub);
    configManager.saveSubscribers(parsed.subscribers);

    // Trigger PJSIP reload
    const reloadResult = await ami.reloadPJSIP();

    res.json({
      success: true,
      subscriber: newSub,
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

    const parsed = configManager.parse();
    const subIdx = parsed.subscribers.findIndex(s => s.id === id || s.extension === id);

    if (subIdx === -1) {
      return res.status(404).json({ error: 'Абонент не найден' });
    }

    const targetSub = parsed.subscribers[subIdx];

    if (newExtension && newExtension !== targetSub.extension) {
      const extStr = String(newExtension).trim();
      if (!/^\d{3,6}$/.test(extStr)) {
        return res.status(400).json({ error: 'Новый номер должен состоять из 3-6 цифр' });
      }
      if (parsed.subscribers.some(s => s.extension === extStr && s.id !== id)) {
        return res.status(400).json({ error: `Абонент с номером ${extStr} уже существует` });
      }
      targetSub.extension = extStr;
      targetSub.id = extStr;
      if (targetSub.authName === `${id}-auth`) {
        targetSub.authName = `${extStr}-auth`;
      }
    }

    if (name !== undefined) targetSub.name = name.trim();
    if (password !== undefined && String(password).trim() !== '') targetSub.password = String(password).trim();
    if (maxContacts !== undefined) targetSub.maxContacts = parseInt(maxContacts, 10) || 1;
    if (qualifyFrequency !== undefined) targetSub.qualifyFrequency = parseInt(qualifyFrequency, 10);

    configManager.saveSubscribers(parsed.subscribers);

    // Trigger PJSIP reload
    const reloadResult = await ami.reloadPJSIP();

    res.json({
      success: true,
      subscriber: targetSub,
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

    const parsed = configManager.parse();
    const initialLen = parsed.subscribers.length;
    parsed.subscribers = parsed.subscribers.filter(s => s.id !== id && s.extension !== id);

    if (parsed.subscribers.length === initialLen) {
      return res.status(404).json({ error: 'Абонент не найден' });
    }

    configManager.saveSubscribers(parsed.subscribers);

    // Trigger PJSIP reload
    const reloadResult = await ami.reloadPJSIP();

    res.json({
      success: true,
      message: `Абонент ${id} успешно удален`,
      reloadResult: reloadResult
    });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка удаления абонента: ' + err.message });
  }
});

app.post('/api/reload', requireAuth, async (req, res) => {
  try {
    const result = await ami.reloadPJSIP();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Ошибка перезагрузки PJSIP: ' + err.message });
  }
});

// Fallback to index.html for SPA routing
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[PBX-Admin] Server running on http://0.0.0.0:${PORT}`);
});
