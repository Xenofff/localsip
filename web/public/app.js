// Asterisk PBX Web Manager - Frontend Logic & Dashboard Analytics
(function() {
  let subscribers = [];
  let statsData = null;
  let serverInfo = { domain: 'pbx.gidcam.online', sipHost: '2.26.124.211', sipPort: '51843' };
  let currentFilter = 'all';
  let searchQuery = '';
  let deleteTargetId = null;
  let statusPollInterval = null;
  let callsChartInstance = null;

  // Selected periods for KPIs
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

  // DOM Elements - Navigation Tabs
  const tabBtnDashboard = document.getElementById('tabBtnDashboard');
  const tabBtnSubscribers = document.getElementById('tabBtnSubscribers');
  const tabDashboardContent = document.getElementById('tabDashboardContent');
  const tabSubscribersContent = document.getElementById('tabSubscribersContent');
  const navSubscribersBadge = document.getElementById('navSubscribersBadge');

  // DOM Elements - Live Clock
  const liveClockText = document.getElementById('liveClockText');

  // DOM Elements - Dashboard Stats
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

  const dirInternalCount = document.getElementById('dirInternalCount');
  const dirInternalBar = document.getElementById('dirInternalBar');
  const dirTgCount = document.getElementById('dirTgCount');
  const dirTgBar = document.getElementById('dirTgBar');
  const effRateNumber = document.getElementById('effRateNumber');

  const cdrTableBody = document.getElementById('cdrTableBody');
  const refreshCdrBtn = document.getElementById('refreshCdrBtn');

  // DOM Elements - Subscribers Tab
  const subscribersList = document.getElementById('subscribersList');
  const emptyState = document.getElementById('emptyState');
  const searchInput = document.getElementById('searchInput');
  const pjsipReloadBtn = document.getElementById('pjsipReloadBtn');
  const refreshStatusBtn = document.getElementById('refreshStatusBtn');
  const openAddModalBtn = document.getElementById('openAddModalBtn');

  const countAll = document.getElementById('countAll');
  const countOnline = document.getElementById('countOnline');
  const countOffline = document.getElementById('countOffline');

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

  const toastContainer = document.getElementById('toastContainer');

  // ==========================================
  // Toast Notifications & Helpers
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
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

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
  // Navigation Tabs Switching
  // ==========================================
  function switchTab(tabName) {
    if (tabName === 'dashboard') {
      tabBtnDashboard.classList.add('active');
      tabBtnSubscribers.classList.remove('active');
      tabDashboardContent.classList.add('active');
      tabSubscribersContent.classList.remove('active');
      loadStats();
    } else if (tabName === 'subscribers') {
      tabBtnSubscribers.classList.add('active');
      tabBtnDashboard.classList.remove('active');
      tabSubscribersContent.classList.add('active');
      tabDashboardContent.classList.remove('active');
      loadSubscribers();
    }
    localStorage.setItem('pbx_active_tab', tabName);
  }

  tabBtnDashboard.addEventListener('click', () => switchTab('dashboard'));
  tabBtnSubscribers.addEventListener('click', () => switchTab('subscribers'));

  // ==========================================
  // Auth Flow
  // ==========================================
  async function checkAuth() {
    try {
      const data = await apiFetch('/api/auth/me');
      if (data.authenticated) {
        if (data.user?.username) {
          userBadge.textContent = data.user.username;
        }
        if (data.serverInfo) {
          serverInfo = data.serverInfo;
        }
        showDashboardScreen();

        const savedTab = localStorage.getItem('pbx_active_tab') || 'dashboard';
        switchTab(savedTab);
        loadSubscribers();
        loadStats();
      } else {
        showAuthScreen();
      }
    } catch (e) {
      showAuthScreen();
    }
  }

  function showAuthScreen() {
    if (statusPollInterval) clearInterval(statusPollInterval);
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

      if (data.token) {
        localStorage.setItem('pbx_token', data.token);
      }
      userBadge.textContent = data.user?.username || username;
      showDashboardScreen();
      switchTab('dashboard');
      loadSubscribers();
      loadStats();
      showToast('Успешный вход в систему', 'success');
    } catch (err) {
      loginError.textContent = err.message;
      loginError.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  });

  logoutBtn.addEventListener('click', async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch (e) {}
    localStorage.removeItem('pbx_token');
    showAuthScreen();
    showToast('Вы вышли из системы', 'success');
  });

  // ==========================================
  // Tab 1: Statistics & Analytics Loading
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

    const { summary, chart, recentCalls, serverInfo: sInfo } = statsData;

    // Header Status
    if (dashSipHost && sInfo) {
      dashSipHost.textContent = `${sInfo.sipHost}:${sInfo.sipPort}`;
    }
    if (dashUptime && sInfo) {
      dashUptime.textContent = sInfo.uptime;
    }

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

    // Highlights & Directions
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

    // Render Chart.js
    renderCallsChart(chart);

    // Render Recent Calls Table
    renderRecentCallsTable(recentCalls);
  }

  function getPeriodLabel(periodKey) {
    if (periodKey === 'today') return 'Сегодня';
    if (periodKey === 'week') return 'За 7 дней';
    if (periodKey === 'month') return 'За 30 дней';
    return 'Сегодня';
  }

  // KPI Period buttons listener
  document.querySelectorAll('.kpi-period-toggle').forEach(group => {
    const target = group.getAttribute('data-target');
    group.querySelectorAll('.kpi-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        group.querySelectorAll('.kpi-btn').forEach(b => b.classList.remove('active'));
        e.currentTarget.classList.add('active');
        const period = e.currentTarget.getAttribute('data-period');
        kpiPeriods[target] = period;
        renderStatsUI();
      });
    });
  });

  // Chart Rendering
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
            pointRadius: 3,
            pointHoverRadius: 5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'index',
          intersect: false
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#0f172a',
            titleColor: '#fff',
            bodyColor: '#cbd5e1',
            borderColor: '#334155',
            borderWidth: 1,
            padding: 10,
            boxPadding: 4,
            usePointStyle: true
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
            ticks: { color: '#64748b', font: { family: 'Inter', size: 11 }, precision: 0 },
            title: { display: true, text: 'Звонки', color: '#64748b', font: { size: 10 } }
          },
          y1: {
            type: 'linear',
            display: true,
            position: 'right',
            grid: { drawOnChartArea: false },
            ticks: { color: '#10b981', font: { family: 'Inter', size: 11 }, precision: 0 },
            title: { display: true, text: 'Минуты', color: '#10b981', font: { size: 10 } }
          }
        }
      }
    });
  }

  // Recent CDR Table Rendering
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
      if (isAns) {
        dispHtml = `<span class="badge-disposition disp-answered"><span class="status-dot" style="background:#10b981"></span>Отвечен</span>`;
      } else if (isBusy) {
        dispHtml = `<span class="badge-disposition disp-busy"><span class="status-dot" style="background:#f59e0b"></span>Занято</span>`;
      } else {
        dispHtml = `<span class="badge-disposition disp-failed"><span class="status-dot" style="background:#ef4444"></span>Нет ответа</span>`;
      }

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
      if (data.serverInfo) {
        serverInfo = data.serverInfo;
      }
      renderSubscribers();
      if (statsData) renderStatsUI();
    } catch (err) {
      showToast('Ошибка загрузки абонентов: ' + err.message, 'error');
    }
  }

  async function loadSubscribersStatusOnly() {
    try {
      const data = await apiFetch('/api/subscribers');
      subscribers = data.subscribers || [];
      renderSubscribers();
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
      statusBadgeHtml = `
        <span class="status-pill status-protected" title="Системный мост Telegram SIP">
          <span class="status-dot"></span>
          <span>Системный / tg2sip</span>
        </span>`;
    } else if (isOnline) {
      const contactInfo = sub.status?.contacts?.[0];
      const rttText = contactInfo?.rtt ? ` (${contactInfo.rtt})` : '';
      statusBadgeHtml = `
        <span class="status-pill status-online" title="Зарегистрирован на сервере${rttText}">
          <span class="status-dot"></span>
          <span>Онлайн${rttText}</span>
        </span>`;
    } else {
      statusBadgeHtml = `
        <span class="status-pill status-offline">
          <span class="status-dot"></span>
          <span>Оффлайн</span>
        </span>`;
    }

    let contactDetailHtml = '';
    if (sub.status?.contacts && sub.status.contacts.length > 0) {
      const c = sub.status.contacts[0];
      contactDetailHtml = `
        <div class="detail-row">
          <span class="detail-label">IP Клиента:</span>
          <span class="detail-val mono text-sm" title="${escapeHtml(c.uri)}">${escapeHtml(c.uri.replace('sip:', ''))}</span>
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
            <span class="text-xs text-muted" style="font-size: 11px; padding: 4px 8px;">🔒 Защищен</span>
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
        if (mask.textContent === '••••••••') {
          mask.textContent = pass;
        } else {
          mask.textContent = '••••••••';
        }
      });
    });

    document.querySelectorAll('[data-copy]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const text = e.currentTarget.getAttribute('data-copy');
        navigator.clipboard.writeText(text);
        showToast('Пароль скопирован в буфер обмена');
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
        const id = e.currentTarget.getAttribute('data-id');
        openEditModal(id);
      });
    });

    document.querySelectorAll('[data-action="delete"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = e.currentTarget.getAttribute('data-id');
        const name = e.currentTarget.getAttribute('data-name');
        openDeleteModal(id, name);
      });
    });
  }

  // ==========================================
  // Modals Management
  // ==========================================
  function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.add('hidden');
  }

  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const modalId = e.currentTarget.getAttribute('data-close-modal');
      closeModal(modalId);
    });
  });

  document.querySelectorAll('.modal-backdrop').forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.classList.add('hidden');
      }
    });
  });

  openAddModalBtn.addEventListener('click', () => {
    const numericExts = subscribers
      .map(s => parseInt(s.extension, 10))
      .filter(n => !isNaN(n) && n >= 1000 && n < 9999);
    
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
      showToast(`Абонент ${extension} успешно создан! PJSIP перезагружен.`, 'success');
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
      showToast(`Изменения абонента ${newExtension} сохранены! PJSIP перезагружен.`, 'success');
      loadSubscribers();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      saveBtn.disabled = false;
    }
  });

  function openDeleteModal(id, name) {
    deleteTargetId = id;
    deleteExtName.textContent = `${name} (${id})`;
    deleteModal.classList.remove('hidden');
  }

  confirmDeleteBtn.addEventListener('click', async () => {
    if (!deleteTargetId) return;
    confirmDeleteBtn.disabled = true;

    try {
      await apiFetch(`/api/subscribers/${deleteTargetId}`, { method: 'DELETE' });
      closeModal('deleteModal');
      showToast(`Абонент ${deleteTargetId} удален. PJSIP перезагружен.`, 'success');
      loadSubscribers();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      confirmDeleteBtn.disabled = false;
      deleteTargetId = null;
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

  // PJSIP Manual Reload
  pjsipReloadBtn.addEventListener('click', async () => {
    const icon = pjsipReloadBtn.querySelector('.spin-icon');
    icon.classList.add('spin');
    pjsipReloadBtn.disabled = true;

    try {
      await apiFetch('/api/reload', { method: 'POST' });
      showToast('PJSIP успешно перезагружен', 'success');
      loadSubscribers();
      loadStats();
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

  // Search & Filter Tabs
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
