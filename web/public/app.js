// Asterisk PBX Web Manager - Frontend Logic
// Supports 6 Tabs: Dashboard, Subscribers, Live Monitoring, Diagnostics & Logs, Security, Telegram
(function() {
  let subscribers = [];
  let statsData = null;
  let securityData = null;
  let tgContacts = [];
  let tgRules = [];
  let serverInfo = { domain: 'pbx.gidcam.online', sipHost: '2.26.124.211', sipPort: '51843' };
  let currentFilter = 'all';
  let searchQuery = '';
  let deleteTarget = { type: null, id: null };

  let statusPollInterval = null;
  let livePollInterval = null;
  let logsPollInterval = null;
  let isLogAutoscroll = true;

  let callsChartInstance = null;
  let leafletMap = null;
  let leafletMarkers = [];

  const kpiPeriods = {
    calls: 'today',
    duration: 'today',
    avg: 'today'
  };

  // DOM Elements - Auth & Views
  const authView = document.getElementById('authView');
  const dashboardView = document.getElementById('dashboardView');
  const loginForm = document.getElementById('loginForm');
  const loginError = document.getElementById('loginError');
  const logoutBtn = document.getElementById('logoutBtn');
  const userBadge = document.getElementById('userBadge');
  const pjsipReloadBtn = document.getElementById('pjsipReloadBtn');

  // DOM Elements - 6 Navigation Tabs
  const tabBtnDashboard = document.getElementById('tabBtnDashboard');
  const tabBtnSubscribers = document.getElementById('tabBtnSubscribers');
  const tabBtnLive = document.getElementById('tabBtnLive');
  const tabBtnDiagnostics = document.getElementById('tabBtnDiagnostics');
  const tabBtnSecurity = document.getElementById('tabBtnSecurity');
  const tabBtnTelegram = document.getElementById('tabBtnTelegram');

  const tabDashboardContent = document.getElementById('tabDashboardContent');
  const tabSubscribersContent = document.getElementById('tabSubscribersContent');
  const tabLiveContent = document.getElementById('tabLiveContent');
  const tabDiagnosticsContent = document.getElementById('tabDiagnosticsContent');
  const tabSecurityContent = document.getElementById('tabSecurityContent');
  const tabTelegramContent = document.getElementById('tabTelegramContent');

  const navSubscribersBadge = document.getElementById('navSubscribersBadge');
  const navActiveCallsBadge = document.getElementById('navActiveCallsBadge');
  const navBansBadge = document.getElementById('navBansBadge');
  const liveClockText = document.getElementById('liveClockText');

  // DOM Elements - Tab 1: Dashboard
  const dashSipHost = document.getElementById('dashSipHost');
  const dashUptime = document.getElementById('dashUptime');
  const kpiCallsTotal = document.getElementById('kpiCallsTotal');
  const kpiCallsRate = document.getElementById('kpiCallsRate');
  const kpiCallsBreakdown = document.getElementById('kpiCallsBreakdown');
  const kpiDurationTotal = document.getElementById('kpiDurationTotal');
  const kpiDurationSub = document.getElementById('kpiDurationSub');
  const kpiAvgDuration = document.getElementById('kpiAvgDuration');
  const kpiAvgSub = document.getElementById('kpiAvgSub');
  const kpiOnlineRatio = document.getElementById('kpiOnlineRatio');
  const kpiOnlineNames = document.getElementById('kpiOnlineNames');
  const dashActiveBans = document.getElementById('dashActiveBans');
  const dashSecuritySub = document.getElementById('dashSecuritySub');
  const dirInternalCount = document.getElementById('dirInternalCount');
  const dirInternalBar = document.getElementById('dirInternalBar');
  const dirTgCount = document.getElementById('dirTgCount');
  const dirTgBar = document.getElementById('dirTgBar');
  const effRateNumber = document.getElementById('effRateNumber');
  const cdrTableBody = document.getElementById('cdrTableBody');
  const refreshCdrBtn = document.getElementById('refreshCdrBtn');

  // DOM Elements - Tab 2: Subscribers
  const subscribersList = document.getElementById('subscribersList');
  const emptyState = document.getElementById('emptyState');
  const searchInput = document.getElementById('searchInput');
  const refreshStatusBtn = document.getElementById('refreshStatusBtn');
  const openAddModalBtn = document.getElementById('openAddModalBtn');
  const countAll = document.getElementById('countAll');
  const countOnline = document.getElementById('countOnline');
  const countOffline = document.getElementById('countOffline');

  // DOM Elements - Tab 3: Live Monitoring
  const liveActiveCallsCount = document.getElementById('liveActiveCallsCount');
  const liveChannelsTableBody = document.getElementById('liveChannelsTableBody');
  const liveLineMatrixGrid = document.getElementById('liveLineMatrixGrid');
  const hangupAllBtn = document.getElementById('hangupAllBtn');

  // DOM Elements - Tab 4: Diagnostics & Logs
  const diagAsteriskBadge = document.getElementById('diagAsteriskBadge');
  const diagAsteriskVer = document.getElementById('diagAsteriskVer');
  const diagAsteriskUptime = document.getElementById('diagAsteriskUptime');
  const diagTg2sipBadge = document.getElementById('diagTg2sipBadge');
  const diagTg2sipSub = document.getElementById('diagTg2sipSub');
  const diagFail2banBans = document.getElementById('diagFail2banBans');

  const logSourceSelect = document.getElementById('logSourceSelect');
  const logFilterInput = document.getElementById('logFilterInput');
  const logAutoscrollBtn = document.getElementById('logAutoscrollBtn');
  const logAutoscrollIndicator = document.getElementById('logAutoscrollIndicator');
  const logAutoscrollText = document.getElementById('logAutoscrollText');
  const clearLogBtn = document.getElementById('clearLogBtn');
  const terminalLogBox = document.getElementById('terminalLogBox');

  // DOM Elements - Tab 5: Security
  const secActiveBansCount = document.getElementById('secActiveBansCount');
  const secTopCountry = document.getElementById('secTopCountry');
  const secTopCountryCount = document.getElementById('secTopCountryCount');
  const secWhitelistCount = document.getElementById('secWhitelistCount');
  const mapMarkersCount = document.getElementById('mapMarkersCount');
  const secCountryBars = document.getElementById('secCountryBars');
  const manualBanForm = document.getElementById('manualBanForm');
  const banIpInput = document.getElementById('banIpInput');
  const bannedIpsTableBody = document.getElementById('bannedIpsTableBody');
  const refreshSecurityBtn = document.getElementById('refreshSecurityBtn');
  const addWhitelistForm = document.getElementById('addWhitelistForm');
  const whitelistIpInput = document.getElementById('whitelistIpInput');
  const whitelistDescInput = document.getElementById('whitelistDescInput');
  const whitelistTableBody = document.getElementById('whitelistTableBody');
  const secIncidentsStream = document.getElementById('secIncidentsStream');

  // DOM Elements - Tab 6: Telegram
  const openAddTgContactBtn = document.getElementById('openAddTgContactBtn');
  const tgContactsTableBody = document.getElementById('tgContactsTableBody');
  const openAddRuleBtn = document.getElementById('openAddRuleBtn');
  const tgRulesTableBody = document.getElementById('tgRulesTableBody');

  // Modals
  const addModal = document.getElementById('addModal');
  const addSubscriberForm = document.getElementById('addSubscriberForm');
  const addExtensionInput = document.getElementById('addExtension');
  const addPasswordInput = document.getElementById('addPassword');
  const generatePassBtn = document.getElementById('generatePassBtn');

  const editModal = document.getElementById('editModal');
  const editSubscriberForm = document.getElementById('editSubscriberForm');
  const editModalExtBadge = document.getElementById('editModalExtBadge');
  const editOriginalId = document.getElementById('editOriginalId');
  const editExtensionInput = document.getElementById('editExtension');
  const editNameInput = document.getElementById('editName');
  const editPasswordInput = document.getElementById('editPassword');
  const editQualifyInput = document.getElementById('editQualify');
  const editMaxContactsInput = document.getElementById('editMaxContacts');
  const editGeneratePassBtn = document.getElementById('editGeneratePassBtn');

  const sipInfoModal = document.getElementById('sipInfoModal');
  const deleteModal = document.getElementById('deleteModal');
  const deleteExtName = document.getElementById('deleteExtName');
  const confirmDeleteBtn = document.getElementById('confirmDeleteBtn');

  const tgContactModal = document.getElementById('tgContactModal');
  const tgContactModalTitle = document.getElementById('tgContactModalTitle');
  const tgContactForm = document.getElementById('tgContactForm');
  const tgContactId = document.getElementById('tgContactId');
  const tgShortExt = document.getElementById('tgShortExt');
  const tgContactName = document.getElementById('tgContactName');
  const tgUsername = document.getElementById('tgUsername');
  const tgId = document.getElementById('tgId');

  const tgRuleModal = document.getElementById('tgRuleModal');
  const tgRuleForm = document.getElementById('tgRuleForm');
  const ruleSubExt = document.getElementById('ruleSubExt');
  const ruleTimeout = document.getElementById('ruleTimeout');
  const ruleTgContact = document.getElementById('ruleTgContact');

  const toastContainer = document.getElementById('toastContainer');

  // ==========================================
  // Toast & Helpers
  // ==========================================
  function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    const icon = type === 'success'
      ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>`
      : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`;

    toast.innerHTML = `${icon}<span>${escapeHtml(message)}</span>`;
    toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(50px)';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }

  function escapeHtml(text) {
    if (!text) return '';
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function generateRandomPassword(length = 16) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    let result = '';
    for (let i = 0; i < length; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
  }

  function getCountryFlag(countryCode) {
    if (!countryCode || countryCode === 'UN' || countryCode === 'LAN') return '🌐';
    const code = countryCode.toUpperCase();
    const flags = {
      'RU': '🇷🇺', 'US': '🇺🇸', 'CN': '🇨🇳', 'DE': '🇩🇪', 'NL': '🇳🇱',
      'GB': '🇬🇧', 'FR': '🇫🇷', 'UA': '🇺🇦', 'KZ': '🇰🇿', 'BY': '🇧🇾',
      'BR': '🇧🇷', 'IN': '🇮🇳', 'SG': '🇸🇬', 'CA': '🇨🇦', 'TR': '🇹🇷'
    };
    return flags[code] || '🚩';
  }

  // ==========================================
  // Live Clock
  // ==========================================
  function updateLiveClock() {
    if (!liveClockText) return;
    const now = new Date();
    const dateStr = now.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const timeStr = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    liveClockText.textContent = `${dateStr} ${timeStr}`;
  }
  setInterval(updateLiveClock, 1000);
  updateLiveClock();

  // ==========================================
  // API Fetch Wrapper
  // ==========================================
  async function apiFetch(url, options = {}) {
    const token = localStorage.getItem('pbx_token');
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const response = await fetch(url, { credentials: 'include', ...options, headers });
    if (response.status === 401) {
      showAuthScreen();
      throw new Error('Сессия завершена');
    }
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Произошла ошибка запроса');
    }
    return data;
  }

  // ==========================================
  // 6 Navigation Tabs Switching
  // ==========================================
  function switchTab(tabName) {
    const tabs = [
      { name: 'dashboard', btn: tabBtnDashboard, pane: tabDashboardContent },
      { name: 'subscribers', btn: tabBtnSubscribers, pane: tabSubscribersContent },
      { name: 'live', btn: tabBtnLive, pane: tabLiveContent },
      { name: 'diagnostics', btn: tabBtnDiagnostics, pane: tabDiagnosticsContent },
      { name: 'security', btn: tabBtnSecurity, pane: tabSecurityContent },
      { name: 'telegram', btn: tabBtnTelegram, pane: tabTelegramContent }
    ];

    tabs.forEach(t => {
      if (t.name === tabName) {
        t.btn?.classList.add('active');
        t.pane?.classList.add('active');
      } else {
        t.btn?.classList.remove('active');
        t.pane?.classList.remove('active');
      }
    });

    localStorage.setItem('pbx_active_tab', tabName);

    if (livePollInterval) clearInterval(livePollInterval);
    if (logsPollInterval) clearInterval(logsPollInterval);

    if (tabName === 'dashboard') {
      loadStats();
    } else if (tabName === 'subscribers') {
      loadSubscribers();
    } else if (tabName === 'live') {
      loadLiveChannels();
      livePollInterval = setInterval(loadLiveChannels, 1500);
    } else if (tabName === 'diagnostics') {
      loadDiagnosticsHealth();
      loadLogs();
      logsPollInterval = setInterval(loadLogs, 2500);
    } else if (tabName === 'security') {
      loadSecurityStats();
      setTimeout(initOrInvalidateMap, 200);
    } else if (tabName === 'telegram') {
      loadTelegramData();
    }
  }

  tabBtnDashboard.addEventListener('click', () => switchTab('dashboard'));
  tabBtnSubscribers.addEventListener('click', () => switchTab('subscribers'));
  tabBtnLive.addEventListener('click', () => switchTab('live'));
  tabBtnDiagnostics.addEventListener('click', () => switchTab('diagnostics'));
  tabBtnSecurity.addEventListener('click', () => switchTab('security'));
  tabBtnTelegram.addEventListener('click', () => switchTab('telegram'));

  // ==========================================
  // Auth Flow
  // ==========================================
  async function checkAuth() {
    try {
      const data = await apiFetch('/api/auth/me');
      if (data.authenticated) {
        if (data.user?.username) userBadge.textContent = data.user.username;
        if (data.serverInfo) serverInfo = data.serverInfo;
        showDashboardScreen();

        const savedTab = localStorage.getItem('pbx_active_tab') || 'dashboard';
        switchTab(savedTab);
        loadSubscribers();
        loadStats();
        loadSecurityStats();
        loadTelegramData();
        loadLiveChannels();
      } else {
        showAuthScreen();
      }
    } catch (e) {
      showAuthScreen();
    }
  }

  function showAuthScreen() {
    if (statusPollInterval) clearInterval(statusPollInterval);
    if (livePollInterval) clearInterval(livePollInterval);
    if (logsPollInterval) clearInterval(logsPollInterval);
    authView.classList.remove('hidden');
    dashboardView.classList.add('hidden');
  }

  function showDashboardScreen() {
    authView.classList.add('hidden');
    dashboardView.classList.remove('hidden');
    if (statusPollInterval) clearInterval(statusPollInterval);
    statusPollInterval = setInterval(() => {
      loadSubscribersStatusOnly();
      loadStats();
      loadSecurityStats();
    }, 15000);
  }

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.classList.add('hidden');
    const username = loginForm.username.value.trim();
    const password = loginForm.password.value;
    const btn = document.getElementById('loginBtn');
    btn.disabled = true;

    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
      if (data.token) localStorage.setItem('pbx_token', data.token);
      userBadge.textContent = data.user?.username || username;
      showDashboardScreen();
      switchTab('dashboard');
      loadSubscribers();
      loadStats();
      loadSecurityStats();
      loadTelegramData();
      showToast('Успешный вход в систему', 'success');
    } catch (err) {
      loginError.textContent = err.message;
      loginError.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  });

  logoutBtn.addEventListener('click', async () => {
    try { await apiFetch('/api/auth/logout', { method: 'POST' }); } catch (e) {}
    localStorage.removeItem('pbx_token');
    showAuthScreen();
    showToast('Вы вышли из системы', 'success');
  });

  // ==========================================
  // Tab 1: Dashboard Statistics
  // ==========================================
  async function loadStats() {
    try {
      const data = await apiFetch('/api/stats');
      statsData = data;
      renderStatsUI();
    } catch (err) {
      console.warn('Stats fetch error:', err.message);
    }
  }

  function renderStatsUI() {
    if (!statsData) return;
    const { summary, chart, recentCalls, security, serverInfo: sInfo } = statsData;

    if (dashSipHost && sInfo) dashSipHost.textContent = `${sInfo.sipHost}:${sInfo.sipPort}`;
    if (dashUptime && sInfo) dashUptime.textContent = sInfo.uptime;

    // KPI 1: Calls
    const callsPeriodData = summary[kpiPeriods.calls] || summary.today;
    kpiCallsTotal.textContent = callsPeriodData.total;
    const rateNum = callsPeriodData.total > 0 ? Math.round((callsPeriodData.answered / callsPeriodData.total) * 100) : 0;
    kpiCallsRate.textContent = `${rateNum}% отв.`;
    kpiCallsBreakdown.textContent = `${callsPeriodData.answered} отвечено • ${callsPeriodData.missed} пропущено`;

    // KPI 2: Duration
    const durPeriodData = summary[kpiPeriods.duration] || summary.today;
    kpiDurationTotal.textContent = durPeriodData.formattedDuration;
    kpiDurationSub.textContent = `Период: ${getPeriodLabel(kpiPeriods.duration)}`;

    // KPI 3: Avg Duration
    const avgPeriodData = summary[kpiPeriods.avg] || summary.today;
    kpiAvgDuration.textContent = `${avgPeriodData.avgDuration} мин`;
    kpiAvgSub.textContent = `Среднее время на линии`;

    // KPI 4: Online ratio
    const onlineCount = subscribers.filter(s => s.status?.online && !s.isProtected).length;
    const totalCount = subscribers.filter(s => !s.isProtected).length;
    kpiOnlineRatio.textContent = `${onlineCount} / ${totalCount}`;
    const onlineNames = subscribers.filter(s => s.status?.online && !s.isProtected).map(s => s.extension);
    kpiOnlineNames.textContent = onlineNames.length > 0 ? `Активны: ${onlineNames.join(', ')}` : 'Нет активных регистраций';

    // KPI 5: Security Widget
    if (security) {
      dashActiveBans.textContent = security.activeBans;
      dashSecuritySub.textContent = `Отражено атак за 24ч: ${security.blockedToday} (${getCountryFlag(security.topCountry?.code)} ${security.topCountry?.name || 'Russia'})`;
      if (navBansBadge) navBansBadge.textContent = security.activeBans;
    }

    // Direction Breakdown
    let intCount = 0, tgCount = 0;
    for (const c of recentCalls) {
      if (c.isTg) tgCount++;
      else intCount++;
    }
    const totDir = intCount + tgCount || 1;
    const intPct = Math.round((intCount / totDir) * 100);
    const tgPct = 100 - intPct;

    if (dirInternalCount) dirInternalCount.textContent = `${intCount} зв. (${intPct}%)`;
    if (dirInternalBar) dirInternalBar.style.width = `${intPct}%`;
    if (dirTgCount) dirTgCount.textContent = `${tgCount} зв. (${tgPct}%)`;
    if (dirTgBar) dirTgBar.style.width = `${tgPct}%`;

    const overallAnswerRate = summary.month.total > 0 
      ? Math.round((summary.month.answered / summary.month.total) * 100)
      : (summary.today.total > 0 ? Math.round((summary.today.answered / summary.today.total) * 100) : 100);
    if (effRateNumber) effRateNumber.textContent = `${overallAnswerRate}%`;

    renderCallsChart(chart);
    renderRecentCallsTable(recentCalls);
  }

  function getPeriodLabel(periodKey) {
    if (periodKey === 'today') return 'Сегодня';
    if (periodKey === 'week') return 'За 7 дней';
    if (periodKey === 'month') return 'За 30 дней';
    return 'Сегодня';
  }

  document.querySelectorAll('.kpi-period-toggle').forEach(group => {
    const target = group.getAttribute('data-target');
    group.querySelectorAll('.kpi-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        group.querySelectorAll('.kpi-btn').forEach(b => b.classList.remove('active'));
        e.currentTarget.classList.add('active');
        kpiPeriods[target] = e.currentTarget.getAttribute('data-period');
        renderStatsUI();
      });
    });
  });

  function renderCallsChart(chartData) {
    const ctx = document.getElementById('callsHistoryChart');
    if (!ctx || !window.Chart) return;

    if (callsChartInstance) {
      callsChartInstance.data.labels = chartData.labels;
      callsChartInstance.data.datasets[0].data = chartData.answered;
      callsChartInstance.data.datasets[1].data = chartData.missed;
      callsChartInstance.data.datasets[2].data = chartData.durationMinutes;
      callsChartInstance.update();
      return;
    }

    callsChartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: chartData.labels,
        datasets: [
          {
            label: 'Отвеченные',
            data: chartData.answered,
            backgroundColor: 'rgba(59, 130, 246, 0.75)',
            borderColor: '#3b82f6',
            borderWidth: 1,
            borderRadius: 4,
            yAxisID: 'y'
          },
          {
            label: 'Пропущенные',
            data: chartData.missed,
            backgroundColor: 'rgba(239, 68, 68, 0.75)',
            borderColor: '#ef4444',
            borderWidth: 1,
            borderRadius: 4,
            yAxisID: 'y'
          },
          {
            type: 'line',
            label: 'Длительность (мин)',
            data: chartData.durationMinutes,
            borderColor: '#10b981',
            backgroundColor: 'rgba(16, 185, 129, 0.1)',
            borderWidth: 2,
            tension: 0.35,
            fill: true,
            yAxisID: 'y1',
            pointRadius: 3
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#0f172a',
            titleColor: '#fff',
            bodyColor: '#cbd5e1',
            borderColor: '#334155',
            borderWidth: 1,
            padding: 10
          }
        },
        scales: {
          x: {
            grid: { color: 'rgba(255, 255, 255, 0.04)' },
            ticks: { color: '#64748b', font: { family: 'Inter', size: 11 } }
          },
          y: {
            type: 'linear',
            display: true,
            position: 'left',
            grid: { color: 'rgba(255, 255, 255, 0.05)' },
            ticks: { color: '#64748b', font: { family: 'Inter', size: 11 }, precision: 0 }
          },
          y1: {
            type: 'linear',
            display: true,
            position: 'right',
            grid: { drawOnChartArea: false },
            ticks: { color: '#10b981', font: { family: 'Inter', size: 11 }, precision: 0 }
          }
        }
      }
    });
  }

  function renderRecentCallsTable(recentCalls) {
    if (!cdrTableBody) return;
    if (!recentCalls || recentCalls.length === 0) {
      cdrTableBody.innerHTML = `<tr><td colspan="6" class="text-center py-4 text-muted">Записей звонков пока нет</td></tr>`;
      return;
    }

    cdrTableBody.innerHTML = recentCalls.map(call => {
      const isAns = String(call.disposition || '').toUpperCase() === 'ANSWERED';
      const isBusy = String(call.disposition || '').toUpperCase() === 'BUSY';
      
      let dispHtml = '';
      if (isAns) dispHtml = `<span class="badge-disposition disp-answered"><span class="status-dot" style="background:#10b981"></span>Отвечен</span>`;
      else if (isBusy) dispHtml = `<span class="badge-disposition disp-busy"><span class="status-dot" style="background:#f59e0b"></span>Занято</span>`;
      else dispHtml = `<span class="badge-disposition disp-failed"><span class="status-dot" style="background:#ef4444"></span>Нет ответа</span>`;

      const routeHtml = call.isTg 
        ? `<span class="badge-route route-tg">📱 Telegram</span>`
        : `<span class="badge-route route-internal">📞 Внутренний</span>`;

      return `
        <tr>
          <td class="mono text-muted text-sm">${escapeHtml(call.calldate)}</td>
          <td><strong class="mono" style="color:#fff">${escapeHtml(call.src)}</strong> <span class="text-xs text-muted">${escapeHtml(call.clid !== call.src ? '(' + call.clid + ')' : '')}</span></td>
          <td><strong class="mono" style="color:#60a5fa">${escapeHtml(call.dst)}</strong></td>
          <td>${routeHtml}</td>
          <td>${dispHtml}</td>
          <td class="mono font-semibold" style="color:#e2e8f0">${escapeHtml(call.formattedDuration)}</td>
        </tr>
      `;
    }).join('');
  }

  if (refreshCdrBtn) {
    refreshCdrBtn.addEventListener('click', () => {
      loadStats();
      showToast('Журнал вызовов обновлен');
    });
  }

  // ==========================================
  // Tab 2: Subscribers Management
  // ==========================================
  async function loadSubscribers() {
    try {
      const data = await apiFetch('/api/subscribers');
      subscribers = data.subscribers || [];
      if (data.serverInfo) serverInfo = data.serverInfo;
      renderSubscribers();
      if (statsData) renderStatsUI();
      populateRuleSelects();
    } catch (err) {
      showToast('Ошибка загрузки абонентов: ' + err.message, 'error');
    }
  }

  async function loadSubscribersStatusOnly() {
    try {
      const data = await apiFetch('/api/subscribers');
      subscribers = data.subscribers || [];
      renderSubscribers();
      populateRuleSelects();
    } catch (e) {}
  }

  function renderSubscribers() {
    let filtered = subscribers.filter(s => {
      if (currentFilter === 'online' && !s.status?.online) return false;
      if (currentFilter === 'offline' && (s.status?.online || s.isProtected)) return false;

      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const extMatch = String(s.extension).toLowerCase().includes(q);
        const nameMatch = (s.name || '').toLowerCase().includes(q);
        const contactMatch = s.status?.contacts?.some(c => c.uri.toLowerCase().includes(q));
        if (!extMatch && !nameMatch && !contactMatch) return false;
      }
      return true;
    });

    const onlineCount = subscribers.filter(s => s.status?.online && !s.isProtected).length;
    const offlineCount = subscribers.filter(s => !s.status?.online && !s.isProtected).length;
    const totalCount = subscribers.filter(s => !s.isProtected).length;

    if (countAll) countAll.textContent = subscribers.length;
    if (countOnline) countOnline.textContent = subscribers.filter(s => s.status?.online).length;
    if (countOffline) countOffline.textContent = offlineCount;
    if (navSubscribersBadge) navSubscribersBadge.textContent = `${onlineCount}/${totalCount}`;

    if (filtered.length === 0) {
      subscribersList.innerHTML = '';
      emptyState.classList.remove('hidden');
      return;
    }

    emptyState.classList.add('hidden');
    subscribersList.innerHTML = filtered.map(sub => renderSubscriberCard(sub)).join('');
    attachCardEventListeners();
  }

  function renderSubscriberCard(sub) {
    const isTg2sip = sub.isProtected || sub.extension === 'tg2sip';
    const isOnline = sub.status?.online;
    
    let statusBadgeHtml = '';
    if (isTg2sip) {
      statusBadgeHtml = `<span class="status-pill status-protected"><span class="status-dot"></span><span>Системный / tg2sip</span></span>`;
    } else if (isOnline) {
      const contactInfo = sub.status?.contacts?.[0];
      const rttText = contactInfo?.rtt ? ` (${contactInfo.rtt})` : '';
      statusBadgeHtml = `<span class="status-pill status-online"><span class="status-dot"></span><span>Онлайн${rttText}</span></span>`;
    } else {
      statusBadgeHtml = `<span class="status-pill status-offline"><span class="status-dot"></span><span>Оффлайн</span></span>`;
    }

    let contactDetailHtml = '';
    if (sub.status?.contacts && sub.status.contacts.length > 0) {
      const c = sub.status.contacts[0];
      contactDetailHtml = `
        <div class="detail-row">
          <span class="detail-label">IP Клиента:</span>
          <span class="detail-val mono text-sm">${escapeHtml(c.uri.replace('sip:', ''))}</span>
        </div>`;
    }

    return `
      <div class="subscriber-card ${isTg2sip ? 'protected-card' : ''}" data-id="${escapeHtml(sub.id)}">
        <div class="card-top">
          <div class="ext-badge">${escapeHtml(sub.extension)}</div>
          <div class="sub-title-group">
            <h3 class="sub-name">${escapeHtml(sub.name || 'Абонент ' + sub.extension)}</h3>
            <span class="sub-meta">Context: ${escapeHtml(sub.context || 'internal')}</span>
          </div>
          ${statusBadgeHtml}
        </div>

        <div class="card-details">
          <div class="detail-row">
            <span class="detail-label">SIP Пароль:</span>
            <div class="detail-val">
              <span class="password-mask" data-pass="${escapeHtml(sub.password)}">${isTg2sip ? '••••••••' : '••••••••'}</span>
              ${!isTg2sip ? `
                <button class="secret-toggle" title="Показать/скрыть пароль" data-action="toggle-pass">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                </button>
                <button class="btn-copy-sm" title="Скопировать пароль" data-copy="${escapeHtml(sub.password)}">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                </button>
              ` : ''}
            </div>
          </div>

          <div class="detail-row">
            <span class="detail-label">Qualify / Контакты:</span>
            <span class="detail-val">${sub.qualifyFrequency}s / max ${sub.maxContacts || 1}</span>
          </div>
          ${contactDetailHtml}
        </div>

        <div class="card-actions">
          <button class="btn btn-secondary btn-sm" data-action="sip-info" data-ext="${escapeHtml(sub.extension)}" data-pass="${escapeHtml(sub.password)}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
            <span>Настройки SIP</span>
          </button>

          ${!isTg2sip ? `
            <button class="btn btn-secondary btn-sm" data-action="edit" data-id="${escapeHtml(sub.id)}">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
              <span>Изменить</span>
            </button>
            <button class="btn btn-ghost btn-sm text-danger" title="Удалить абонента" data-action="delete" data-id="${escapeHtml(sub.id)}" data-name="${escapeHtml(sub.name || sub.extension)}">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
          ` : `
            <span class="text-xs text-muted" style="padding: 4px 8px;">🔒 Защищен</span>
          `}
        </div>
      </div>
    `;
  }

  function attachCardEventListeners() {
    document.querySelectorAll('[data-action="toggle-pass"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const mask = e.currentTarget.closest('.detail-val').querySelector('.password-mask');
        const pass = mask.getAttribute('data-pass');
        mask.textContent = mask.textContent === '••••••••' ? pass : '••••••••';
      });
    });

    document.querySelectorAll('[data-copy]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const text = e.currentTarget.getAttribute('data-copy');
        navigator.clipboard.writeText(text);
        showToast('Пароль скопирован');
      });
    });

    document.querySelectorAll('[data-action="sip-info"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const ext = e.currentTarget.getAttribute('data-ext');
        const pass = e.currentTarget.getAttribute('data-pass');
        openSipInfoModal(ext, pass);
      });
    });

    document.querySelectorAll('[data-action="edit"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        openEditModal(e.currentTarget.getAttribute('data-id'));
      });
    });

    document.querySelectorAll('[data-action="delete"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = e.currentTarget.getAttribute('data-id');
        const name = e.currentTarget.getAttribute('data-name');
        openDeleteModal('subscriber', id, name);
      });
    });
  }

  // ==========================================
  // Tab 3: Live PBX Monitoring (Channels & BLF)
  // ==========================================
  async function loadLiveChannels() {
    try {
      const data = await apiFetch('/api/live/channels');
      const { channels = [], lineMatrix = [], stats = {} } = data;

      if (liveActiveCallsCount) liveActiveCallsCount.textContent = stats.activeCallsCount || 0;
      if (navActiveCallsBadge) navActiveCallsBadge.textContent = stats.activeCallsCount || 0;

      // Render Active Channels Table
      if (!liveChannelsTableBody) return;
      if (channels.length === 0) {
        liveChannelsTableBody.innerHTML = `<tr><td colspan="6" class="text-center py-4 text-muted">В данный момент активных разговоров нет. Все линии свободны.</td></tr>`;
      } else {
        liveChannelsTableBody.innerHTML = channels.map(c => {
          const st = String(c.state || '').toLowerCase();
          let stateBadge = '';
          if (st.includes('up')) stateBadge = `<span class="badge-disposition disp-answered"><span class="status-dot" style="background:#10b981"></span>Разговор (Up)</span>`;
          else if (st.includes('ring')) stateBadge = `<span class="badge-disposition disp-busy"><span class="status-dot" style="background:#f59e0b"></span>Вызов (Ringing)</span>`;
          else stateBadge = `<span class="badge-disposition disp-answered"><span class="status-dot" style="background:#3b82f6"></span>${escapeHtml(c.state)}</span>`;

          const dstFormatted = c.dst.includes('tg') || c.appdata.includes('tg2sip')
            ? `<span style="color:#c4b5fd">📱 Telegram (${escapeHtml(c.dst)})</span>`
            : `<strong style="color:#60a5fa">${escapeHtml(c.dst)}</strong>`;

          return `
            <tr>
              <td><code class="mono text-xs text-muted">${escapeHtml(c.channelId)}</code></td>
              <td><strong class="mono" style="color:#fff">${escapeHtml(c.src)}</strong> <span class="text-xs text-muted">(${escapeHtml(c.callerid || c.src)})</span></td>
              <td>${dstFormatted}</td>
              <td>${stateBadge}</td>
              <td><span class="mono font-semibold" style="color:#34d399">${escapeHtml(c.formattedDuration)}</span></td>
              <td>
                <button class="btn btn-danger btn-sm" onclick="window.hangupChannel('${escapeHtml(c.channelId)}')">Сбросить</button>
              </td>
            </tr>
          `;
        }).join('');
      }

      // Render BLF Matrix
      if (liveLineMatrixGrid) {
        liveLineMatrixGrid.innerHTML = lineMatrix.map(l => {
          let cardStateClass = 'line-card-offline';
          let statusPillHtml = `<span class="status-pill status-offline"><span class="status-dot"></span>Оффлайн</span>`;

          if (l.lineState === 'IDLE') {
            cardStateClass = 'line-card-idle';
            statusPillHtml = `<span class="status-pill status-online"><span class="status-dot"></span>Свободен</span>`;
          } else if (l.lineState === 'RINGING') {
            cardStateClass = 'line-card-ringing';
            statusPillHtml = `<span class="status-pill status-protected"><span class="status-dot"></span>Идет вызов</span>`;
          } else if (l.lineState === 'IN_USE') {
            cardStateClass = 'line-card-busy';
            statusPillHtml = `<span class="badge-danger-pill">Разговор</span>`;
          }

          let callDetailHtml = '';
          if (l.activeCall) {
            callDetailHtml = `
              <div class="line-active-call-box">
                <span class="mono text-xs">📞 ${escapeHtml(l.activeCall.partner)}</span>
                <span class="mono text-xs" style="color:#34d399">${escapeHtml(l.activeCall.duration)}</span>
              </div>
            `;
          }

          return `
            <div class="line-card ${cardStateClass}">
              <div class="line-card-top">
                <span class="line-ext-number">${escapeHtml(l.extension)}</span>
                ${statusPillHtml}
              </div>
              <span class="line-info-name">${escapeHtml(l.name)}</span>
              ${callDetailHtml}
            </div>
          `;
        }).join('');
      }
    } catch (err) {
      console.warn('Live channels error:', err.message);
    }
  }

  window.hangupChannel = async (channelId) => {
    try {
      await apiFetch('/api/live/hangup', {
        method: 'POST',
        body: JSON.stringify({ channelId })
      });
      showToast(`Вызов сброшен`);
      loadLiveChannels();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  if (hangupAllBtn) {
    hangupAllBtn.addEventListener('click', async () => {
      try {
        await apiFetch('/api/diagnostics/action', {
          method: 'POST',
          body: JSON.stringify({ action: 'hangup_all' })
        });
        showToast('Все зависшие каналы сброшены');
        loadLiveChannels();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  // ==========================================
  // Tab 4: Diagnostics & Live Logs
  // ==========================================
  async function loadDiagnosticsHealth() {
    try {
      const data = await apiFetch('/api/diagnostics/health');
      if (diagAsteriskVer) diagAsteriskVer.textContent = data.asterisk?.version || 'Asterisk 22';
      if (diagAsteriskUptime) diagAsteriskUptime.textContent = `Аптайм: ${data.asterisk?.uptime || '--'}`;
      if (diagAsteriskBadge) {
        diagAsteriskBadge.className = data.asterisk?.online ? 'status-pill status-online' : 'status-pill status-offline';
        diagAsteriskBadge.innerHTML = `<span class="status-dot"></span>${data.asterisk?.online ? 'Online' : 'Offline'}`;
      }

      if (diagTg2sipBadge) {
        diagTg2sipBadge.className = data.tg2sip?.running ? 'status-pill status-online' : 'status-pill status-offline';
        diagTg2sipBadge.innerHTML = `<span class="status-dot"></span>${data.tg2sip?.running ? 'Running' : 'Stopped'}`;
      }

      if (diagFail2banBans) {
        diagFail2banBans.textContent = `${data.fail2ban?.bannedCount || 0} заблокированных IP`;
      }
    } catch (err) {
      console.warn('Diagnostics health error:', err.message);
    }
  }

  window.runDiagAction = async (action) => {
    try {
      const res = await apiFetch('/api/diagnostics/action', {
        method: 'POST',
        body: JSON.stringify({ action })
      });
      showToast(res.message || 'Действие выполнено', 'success');
      loadDiagnosticsHealth();
      loadLogs();
      loadSubscribers();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  async function loadLogs() {
    if (!terminalLogBox) return;
    const source = logSourceSelect ? logSourceSelect.value : 'asterisk';
    const filter = logFilterInput ? logFilterInput.value.trim() : '';

    try {
      const data = await apiFetch(`/api/logs?source=${encodeURIComponent(source)}&filter=${encodeURIComponent(filter)}&lines=150`);
      const logs = data.logs || [];

      if (logs.length === 0) {
        terminalLogBox.innerHTML = `<div class="terminal-line text-muted">[Записей не найдено по заданным фильтрам]</div>`;
        return;
      }

      terminalLogBox.innerHTML = logs.map(line => {
        let lineClass = 'terminal-line';
        const lStr = String(line);
        if (lStr.includes('ERROR') || lStr.includes('Failed') || lStr.includes('BANNED')) lineClass += ' log-error';
        else if (lStr.includes('WARNING') || lStr.includes('WARN')) lineClass += ' log-warning';
        else if (lStr.includes('NOTICE') || lStr.includes('INFO')) lineClass += ' log-notice';
        else if (lStr.includes('INVITE') || lStr.includes('200 OK') || lStr.includes('BYE')) lineClass += ' log-sip';

        return `<div class="${lineClass}">${escapeHtml(lStr)}</div>`;
      }).join('');

      if (isLogAutoscroll) {
        terminalLogBox.scrollTop = terminalLogBox.scrollHeight;
      }
    } catch (err) {
      console.warn('Log fetch error:', err.message);
    }
  }

  if (logSourceSelect) logSourceSelect.addEventListener('change', loadLogs);
  if (logFilterInput) logFilterInput.addEventListener('input', loadLogs);

  if (logAutoscrollBtn) {
    logAutoscrollBtn.addEventListener('click', () => {
      isLogAutoscroll = !isLogAutoscroll;
      logAutoscrollText.textContent = isLogAutoscroll ? 'Автоскролл: Вкл' : 'Автоскролл: Пауза';
      logAutoscrollIndicator.style.background = isLogAutoscroll ? '#10b981' : '#64748b';
    });
  }

  if (clearLogBtn) {
    clearLogBtn.addEventListener('click', () => {
      if (terminalLogBox) terminalLogBox.innerHTML = `<div class="terminal-line text-muted">[Терминал очищен пользователем]</div>`;
    });
  }

  // ==========================================
  // Tab 5: Security & Fail2ban Logic
  // ==========================================
  async function loadSecurityStats() {
    try {
      const data = await apiFetch('/api/security/stats');
      securityData = data;
      renderSecurityUI();
    } catch (err) {
      console.warn('Security stats fetch error:', err.message);
    }
  }

  function renderSecurityUI() {
    if (!securityData) return;
    const { activeBans, allBans, whitelist, incidents, summary } = securityData;

    secActiveBansCount.textContent = summary.activeCount;
    if (navBansBadge) navBansBadge.textContent = summary.activeCount;

    const topC = summary.topCountries?.[0];
    secTopCountry.textContent = topC ? `${getCountryFlag(topC.code)} ${topC.name}` : '--';
    secTopCountryCount.textContent = topC ? `${topC.count} заблокированных IP` : 'Атак не зафиксировано';
    secWhitelistCount.textContent = summary.whitelistCount;
    mapMarkersCount.textContent = `${activeBans.length} точек`;

    // Country Activity Bars
    const totalCount = summary.totalBanned || 1;
    secCountryBars.innerHTML = (summary.topCountries || []).slice(0, 5).map(c => {
      const pct = Math.round((c.count / totalCount) * 100);
      return `
        <div class="country-threat-item">
          <div class="country-threat-header">
            <span><span class="flag-icon">${getCountryFlag(c.code)}</span>${escapeHtml(c.name)}</span>
            <span class="mono">${c.count} IP (${pct}%)</span>
          </div>
          <div class="progress-bar-bg">
            <div class="progress-bar-fill fill-rose" style="width: ${pct}%"></div>
          </div>
        </div>
      `;
    }).join('');

    // Banned IPs Table
    if (activeBans.length === 0) {
      bannedIpsTableBody.innerHTML = `<tr><td colspan="5" class="text-center py-4 text-muted">Активных блокировок нет</td></tr>`;
    } else {
      bannedIpsTableBody.innerHTML = activeBans.map(b => `
        <tr>
          <td><strong class="mono" style="color:#fca5a5">${escapeHtml(b.ip)}</strong></td>
          <td><span class="flag-icon">${getCountryFlag(b.country_code)}</span>${escapeHtml(b.country || 'Unknown')}, ${escapeHtml(b.city || 'Any')}</td>
          <td><span class="text-xs text-muted">${escapeHtml(b.reason || 'SIP Scan')}</span></td>
          <td class="mono text-xs text-muted">${escapeHtml(b.banned_at)}</td>
          <td>
            <button class="btn btn-secondary btn-sm" onclick="window.unbanIp('${escapeHtml(b.ip)}')">Разбанить</button>
          </td>
        </tr>
      `).join('');
    }

    // Whitelist Table
    whitelistTableBody.innerHTML = whitelist.map(w => `
      <tr>
        <td><strong class="mono" style="color:#93c5fd">${escapeHtml(w.ip)}</strong></td>
        <td>${escapeHtml(w.description || 'Доверенный')}</td>
        <td class="mono text-xs text-muted">${escapeHtml(w.created_at || '')}</td>
        <td>
          <button class="btn btn-ghost btn-sm text-danger" onclick="window.deleteWhitelist('${escapeHtml(w.id)}')">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
          </button>
        </td>
      </tr>
    `).join('');

    // Incidents Stream
    secIncidentsStream.innerHTML = incidents.map(inc => `
      <div class="incident-item">
        <div>
          <span class="flag-icon">${getCountryFlag(inc.country_code)}</span>
          <strong class="mono">${escapeHtml(inc.ip)}</strong>
          <span class="text-muted text-xs">(${escapeHtml(inc.country || 'Unknown')})</span>
        </div>
        <span class="badge-danger-pill text-xs">${escapeHtml(inc.action)}</span>
      </div>
    `).join('');

    updateMapMarkers(activeBans);
  }

  // Interactive Leaflet Map
  function initOrInvalidateMap() {
    const mapEl = document.getElementById('securityGeoMap');
    if (!mapEl || !window.L) return;

    if (!leafletMap) {
      leafletMap = L.map('securityGeoMap', {
        center: [30, 10],
        zoom: 2,
        zoomControl: false,
        attributionControl: false
      });

      L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        maxZoom: 18
      }).addTo(leafletMap);
    } else {
      leafletMap.invalidateSize();
    }

    if (securityData?.activeBans) {
      updateMapMarkers(securityData.activeBans);
    }
  }

  function updateMapMarkers(bannedIps) {
    if (!leafletMap || !window.L) return;

    leafletMarkers.forEach(m => leafletMap.removeLayer(m));
    leafletMarkers = [];

    bannedIps.forEach(b => {
      if (b.lat && b.lon && !(b.lat === 0 && b.lon === 0)) {
        const marker = L.circleMarker([b.lat, b.lon], {
          radius: 7,
          fillColor: '#f43f5e',
          color: '#ffffff',
          weight: 1.5,
          opacity: 1,
          fillOpacity: 0.8
        }).addTo(leafletMap);

        marker.bindPopup(`
          <div style="font-family:sans-serif; font-size:12px; color:#0f172a;">
            <strong>${escapeHtml(b.ip)}</strong><br>
            <span>${getCountryFlag(b.country_code)} ${escapeHtml(b.country)}, ${escapeHtml(b.city)}</span><br>
            <span style="color:#e11d48">${escapeHtml(b.reason)}</span>
          </div>
        `);
        leafletMarkers.push(marker);
      }
    });
  }

  manualBanForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ip = banIpInput.value.trim();
    if (!ip) return;
    try {
      await apiFetch('/api/security/ban', {
        method: 'POST',
        body: JSON.stringify({ ip, reason: 'Ручная блокировка' })
      });
      banIpInput.value = '';
      showToast(`IP ${ip} заблокирован`, 'success');
      loadSecurityStats();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  window.unbanIp = async (ip) => {
    try {
      await apiFetch('/api/security/unban', {
        method: 'POST',
        body: JSON.stringify({ ip })
      });
      showToast(`IP ${ip} разблокирован`, 'success');
      loadSecurityStats();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  addWhitelistForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ip = whitelistIpInput.value.trim();
    const description = whitelistDescInput.value.trim();
    if (!ip) return;
    try {
      await apiFetch('/api/security/whitelist', {
        method: 'POST',
        body: JSON.stringify({ ip, description })
      });
      whitelistIpInput.value = '';
      whitelistDescInput.value = '';
      showToast(`IP ${ip} добавлен в белый список`, 'success');
      loadSecurityStats();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  window.deleteWhitelist = async (id) => {
    try {
      await apiFetch(`/api/security/whitelist/${id}`, { method: 'DELETE' });
      showToast('Удалено из белого списка');
      loadSecurityStats();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  if (refreshSecurityBtn) {
    refreshSecurityBtn.addEventListener('click', () => {
      loadSecurityStats();
      showToast('Данные безопасности обновлены');
    });
  }

  // ==========================================
  // Tab 6: Telegram Bridge & Speed Dial Logic (Strictly by Telegram ID)
  // ==========================================
  async function loadTelegramData() {
    try {
      const [cData, rData] = await Promise.all([
        apiFetch('/api/telegram/contacts'),
        apiFetch('/api/telegram/rules')
      ]);
      tgContacts = cData.contacts || [];
      tgRules = rData.rules || [];
      renderTelegramUI();
      populateRuleSelects();
    } catch (err) {
      console.warn('Telegram data fetch error:', err.message);
    }
  }

  function renderTelegramUI() {
    if (tgContacts.length === 0) {
      tgContactsTableBody.innerHTML = `<tr><td colspan="6" class="text-center py-4 text-muted">Контакты Telegram не добавлены</td></tr>`;
    } else {
      tgContactsTableBody.innerHTML = tgContacts.map(c => `
        <tr>
          <td><span class="ext-badge mono" style="font-size:15px; color:#34d399">${escapeHtml(c.short_ext)}</span></td>
          <td><strong>${escapeHtml(c.name)}</strong></td>
          <td><strong class="mono" style="color:#fbbf24">${escapeHtml(c.tg_id)}</strong></td>
          <td><span class="mono" style="color:#60a5fa">${c.tg_username ? '@' + escapeHtml(c.tg_username) : '<span class="text-muted text-xs">не указан</span>'}</span></td>
          <td><span class="status-pill status-online text-xs"><span class="status-dot"></span>Активен</span></td>
          <td>
            <button class="btn btn-secondary btn-sm" onclick="window.editTgContact(${c.id})">Изменить</button>
            <button class="btn btn-ghost btn-sm text-danger" onclick="window.deleteTgContact(${c.id}, '${escapeHtml(c.name)}')">Удалить</button>
          </td>
        </tr>
      `).join('');
    }

    if (tgRules.length === 0) {
      tgRulesTableBody.innerHTML = `<tr><td colspan="5" class="text-center py-4 text-muted">Правила переадресации не настроены</td></tr>`;
    } else {
      tgRulesTableBody.innerHTML = tgRules.map(r => `
        <tr>
          <td><strong class="mono text-sm" style="color:#fff">Абонент ${escapeHtml(r.subscriber_ext)}</strong></td>
          <td><span class="mono" style="color:#fbbf24">${r.timeout_sec} сек.</span></td>
          <td><strong style="color:#34d399">${escapeHtml(r.contact_name || 'TG Contact')}</strong> <span class="mono text-muted text-xs">(ID: ${escapeHtml(r.tg_id || '')})</span></td>
          <td><span class="badge-success-pill text-xs">Включено</span></td>
          <td>
            <button class="btn btn-ghost btn-sm text-danger" onclick="window.deleteTgRule(${r.id}, '${escapeHtml(r.subscriber_ext)}')">Удалить</button>
          </td>
        </tr>
      `).join('');
    }
  }

  function populateRuleSelects() {
    if (!ruleSubExt || !ruleTgContact) return;

    ruleSubExt.innerHTML = subscribers
      .filter(s => !s.isProtected)
      .map(s => `<option value="${escapeHtml(s.extension)}">${escapeHtml(s.extension)} - ${escapeHtml(s.name || 'Абонент ' + s.extension)}</option>`)
      .join('');

    ruleTgContact.innerHTML = tgContacts
      .map(c => `<option value="${c.id}">${escapeHtml(c.short_ext)} - ${escapeHtml(c.name)} (ID: ${escapeHtml(c.tg_id)})</option>`)
      .join('');
  }

  openAddTgContactBtn.addEventListener('click', () => {
    tgContactModalTitle.textContent = 'Добавить Telegram контакт';
    tgContactId.value = '';
    
    const usedExts = tgContacts.map(c => parseInt(c.short_ext, 10)).filter(n => !isNaN(n));
    const nextExt = usedExts.length > 0 ? Math.max(...usedExts) + 1 : 201;

    tgShortExt.value = nextExt;
    tgContactName.value = '';
    tgUsername.value = '';
    tgId.value = '';

    tgContactModal.classList.remove('hidden');
    tgContactName.focus();
  });

  window.editTgContact = (id) => {
    const contact = tgContacts.find(c => c.id === id);
    if (!contact) return;

    tgContactModalTitle.textContent = 'Редактировать контакт';
    tgContactId.value = contact.id;
    tgShortExt.value = contact.short_ext;
    tgContactName.value = contact.name;
    tgUsername.value = contact.tg_username || '';
    tgId.value = contact.tg_id || contact.telegram_id || '';

    tgContactModal.classList.remove('hidden');
    tgId.focus();
  };

  tgContactForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = tgContactId.value;
    const short_ext = tgShortExt.value.trim();
    const name = tgContactName.value.trim();
    const tg_username = tgUsername.value.trim();
    const tg_id = tgId.value.trim();

    if (!tg_id || !/^\d+$/.test(tg_id)) {
      showToast('Telegram ID обязателен и должен состоять только из цифр (User ID)', 'error');
      return;
    }

    try {
      if (id) {
        await apiFetch(`/api/telegram/contacts/${id}`, {
          method: 'PUT',
          body: JSON.stringify({ short_ext, name, tg_username, tg_id, telegram_id: tg_id })
        });
        showToast('Контакт Telegram обновлен! Маршрутизация по ID применена.');
      } else {
        await apiFetch('/api/telegram/contacts', {
          method: 'POST',
          body: JSON.stringify({ short_ext, name, tg_username, tg_id, telegram_id: tg_id })
        });
        showToast(`Контакт ${short_ext} (ID: ${tg_id}) добавлен! Диалплан обновлен.`);
      }
      closeModal('tgContactModal');
      loadTelegramData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  window.deleteTgContact = (id, name) => {
    openDeleteModal('tgContact', id, name);
  };

  openAddRuleBtn.addEventListener('click', () => {
    populateRuleSelects();
    tgRuleModal.classList.remove('hidden');
  });

  tgRuleForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const subscriber_ext = ruleSubExt.value;
    const timeout_sec = parseInt(ruleTimeout.value, 10) || 15;
    const forward_to_tg_contact_id = parseInt(ruleTgContact.value, 10);

    try {
      await apiFetch('/api/telegram/rules', {
        method: 'POST',
        body: JSON.stringify({ subscriber_ext, timeout_sec, forward_to_tg_contact_id, is_enabled: 1 })
      });
      closeModal('tgRuleModal');
      showToast(`Правило для ${subscriber_ext} сохранено!`);
      loadTelegramData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  window.deleteTgRule = async (id, subExt) => {
    try {
      await apiFetch(`/api/telegram/rules/${id}`, { method: 'DELETE' });
      showToast(`Правило для ${subExt} удалено`);
      loadTelegramData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  // ==========================================
  // Modals Management
  // ==========================================
  function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.add('hidden');
  }

  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      closeModal(e.currentTarget.getAttribute('data-close-modal'));
    });
  });

  document.querySelectorAll('.modal-backdrop').forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.add('hidden');
    });
  });

  openAddModalBtn.addEventListener('click', () => {
    const numericExts = subscribers.map(s => parseInt(s.extension, 10)).filter(n => !isNaN(n) && n >= 1000 && n < 9999);
    const nextExt = numericExts.length > 0 ? Math.max(...numericExts) + 1 : 1005;
    addExtensionInput.value = nextExt;
    addPasswordInput.value = generateRandomPassword(16);
    document.getElementById('addName').value = `Абонент ${nextExt}`;
    document.getElementById('addQualify').value = '30';
    document.getElementById('addMaxContacts').value = '1';
    addModal.classList.remove('hidden');
    addExtensionInput.focus();
  });

  generatePassBtn.addEventListener('click', () => {
    addPasswordInput.value = generateRandomPassword(16);
  });

  addSubscriberForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const saveBtn = document.getElementById('saveAddBtn');
    saveBtn.disabled = true;

    try {
      const extension = addExtensionInput.value.trim();
      const name = document.getElementById('addName').value.trim();
      const password = addPasswordInput.value.trim();
      const qualifyFrequency = parseInt(document.getElementById('addQualify').value, 10);
      const maxContacts = parseInt(document.getElementById('addMaxContacts').value, 10);

      await apiFetch('/api/subscribers', {
        method: 'POST',
        body: JSON.stringify({ extension, name, password, qualifyFrequency, maxContacts })
      });

      closeModal('addModal');
      showToast(`Абонент ${extension} успешно создан!`, 'success');
      loadSubscribers();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      saveBtn.disabled = false;
    }
  });

  function openEditModal(id) {
    const sub = subscribers.find(s => s.id === id || s.extension === id);
    if (!sub) return;
    editModalExtBadge.textContent = sub.extension;
    editOriginalId.value = sub.id;
    editExtensionInput.value = sub.extension;
    editNameInput.value = sub.name || '';
    editPasswordInput.value = sub.password;
    editQualifyInput.value = sub.qualifyFrequency !== undefined ? sub.qualifyFrequency : 30;
    editMaxContactsInput.value = sub.maxContacts || 1;
    editModal.classList.remove('hidden');
  }

  editGeneratePassBtn.addEventListener('click', () => {
    editPasswordInput.value = generateRandomPassword(16);
  });

  editSubscriberForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const saveBtn = document.getElementById('saveEditBtn');
    saveBtn.disabled = true;

    try {
      const id = editOriginalId.value;
      const newExtension = editExtensionInput.value.trim();
      const name = editNameInput.value.trim();
      const password = editPasswordInput.value.trim();
      const qualifyFrequency = parseInt(editQualifyInput.value, 10);
      const maxContacts = parseInt(editMaxContactsInput.value, 10);

      await apiFetch(`/api/subscribers/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ newExtension, name, password, qualifyFrequency, maxContacts })
      });

      closeModal('editModal');
      showToast(`Изменения абонента ${newExtension} сохранены!`, 'success');
      loadSubscribers();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      saveBtn.disabled = false;
    }
  });

  function openDeleteModal(type, id, name) {
    deleteTarget = { type, id };
    deleteExtName.textContent = `${name} (${id})`;
    deleteModal.classList.remove('hidden');
  }

  confirmDeleteBtn.addEventListener('click', async () => {
    if (!deleteTarget.id) return;
    confirmDeleteBtn.disabled = true;

    try {
      if (deleteTarget.type === 'subscriber') {
        await apiFetch(`/api/subscribers/${deleteTarget.id}`, { method: 'DELETE' });
        showToast(`Абонент удален`);
        loadSubscribers();
      } else if (deleteTarget.type === 'tgContact') {
        await apiFetch(`/api/telegram/contacts/${deleteTarget.id}`, { method: 'DELETE' });
        showToast('Контакт Telegram удален');
        loadTelegramData();
      }
      closeModal('deleteModal');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      confirmDeleteBtn.disabled = false;
      deleteTarget = { type: null, id: null };
    }
  });

  function openSipInfoModal(extension, password) {
    document.getElementById('sipServerVal').textContent = serverInfo.sipHost || '2.26.124.211';
    document.getElementById('sipPortVal').textContent = serverInfo.sipPort || '51843';
    document.getElementById('sipUserVal').textContent = extension;
    document.getElementById('sipPassVal').textContent = password;
    sipInfoModal.classList.remove('hidden');
  }

  document.querySelectorAll('[data-copy-target]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const targetId = e.currentTarget.getAttribute('data-copy-target');
      const val = document.getElementById(targetId)?.textContent;
      if (val) {
        navigator.clipboard.writeText(val);
        showToast('Значение скопировано');
      }
    });
  });

  pjsipReloadBtn.addEventListener('click', async () => {
    const icon = pjsipReloadBtn.querySelector('.spin-icon');
    icon.classList.add('spin');
    pjsipReloadBtn.disabled = true;
    try {
      await apiFetch('/api/reload', { method: 'POST' });
      showToast('PJSIP и Диалплан перезагружены', 'success');
      loadSubscribers();
      loadStats();
      loadTelegramData();
    } catch (err) {
      showToast('Ошибка перезагрузки: ' + err.message, 'error');
    } finally {
      icon.classList.remove('spin');
      pjsipReloadBtn.disabled = false;
    }
  });

  refreshStatusBtn.addEventListener('click', () => {
    loadSubscribers();
    showToast('Статусы абонентов обновлены');
  });

  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value.trim();
    renderSubscribers();
  });

  document.querySelectorAll('.filter-tab').forEach(tab => {
    tab.addEventListener('click', (e) => {
      document.querySelectorAll('.filter-tab').forEach(t => t.classList.remove('active'));
      e.currentTarget.classList.add('active');
      currentFilter = e.currentTarget.getAttribute('data-filter');
      renderSubscribers();
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach(modal => {
        modal.classList.add('hidden');
      });
    }
  });

  checkAuth();
})();
