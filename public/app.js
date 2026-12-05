import { initHoverFill } from './hover-fill.js';

const I18N = {
  vi: {
    lock: 'KHÓA',
    subtitle:
      'Mã đăng nhập 4 số và liên kết xác minh Hộ gia đình từ Gmail — tự hết hạn đúng 15 phút.',
    demoBanner:
      'Đang chạy dữ liệu mẫu. Cấu hình APPS_SCRIPT_URL trong .env để đọc Gmail thật.',
    pinTitle: 'Xác thực mã PIN nhóm',
    pinSubtitle: 'Nhập mã PIN dùng chung để xem mã đăng nhập còn hiệu lực.',
    pinLabel: 'MÃ PIN',
    rememberDevice: 'Ghi nhớ thiết bị này trong 30 ngày',
    unlockBtn: 'Mở khóa',
    wrongPin: 'Sai mã PIN. Vui lòng thử lại.',
    lastCheckLabel: 'KIỂM TRA',
    autoRefresh: 'TỰ ĐỘNG 10S',
    refreshBtn: 'Kiểm tra email',
    activeHeading: 'Mã đang hoạt động',
    emptyTitle: 'Chưa có mã nào còn hiệu lực',
    emptyDesc:
      'Bấm gửi mã trên TV hoặc ứng dụng Netflix — mã mới sẽ tự hiện tại đây trong vài giây (hiệu lực 15 phút).',
    footerTip:
      'MẸO: GỬI MÃ TRÊN NETFLIX RỒI GIỮ MỞ TRANG NÀY — TỰ CẬP NHẬT MỖI 10 GIÂY.',
    statusLive: 'GMAIL LIVE',
    statusDemo: 'DEMO',
    statusLocked: 'ĐANG KHÓA',
    statusError: 'LỖI KẾT NỐI',
    receivedAt: (time) => `NHẬN LÚC ${time}`,
    expiresIn: (mmss) => `CÒN ${mmss}`,
    expiresSoon: (mmss) => `[!] CÒN ${mmss}`,
    badgeSignIn: 'MÃ ĐĂNG NHẬP 4 SỐ',
    badgeTemp: 'MÃ TRUY CẬP TẠM THỜI',
    badgeHousehold: 'CẬP NHẬT HỘ GIA ĐÌNH',
    copyCode: 'Sao chép mã',
    copiedCode: 'ĐÃ SAO CHÉP MÃ',
    copyLink: 'Sao chép liên kết',
    copiedLink: 'ĐÃ SAO CHÉP LIÊN KẾT',
    openLink: 'Mở trang xác minh Netflix',
    tapToCopyHint: 'BẤM VÀO KHUNG ĐỂ SAO CHÉP',
    lastExpired: (ago) => `Mã gần nhất đã hết hạn ${ago}.`,
    justNow: 'vừa xong',
    minsAgo: (m) => `${m} phút trước`,
    hoursAgo: (h) => `${h} giờ trước`,
    activeCount: (n) => `${String(n).padStart(2, '0')} ĐANG HIỆU LỰC`,
    showPin: 'HIỆN',
    hidePin: 'ẨN'
  },
  en: {
    lock: 'LOCK',
    subtitle:
      '4-digit sign-in codes and Household verification links from Gmail — auto-expires after 15 minutes.',
    demoBanner:
      'Running with preview data. Set APPS_SCRIPT_URL in .env to connect your live Gmail.',
    pinTitle: 'Group PIN Verification',
    pinSubtitle: 'Enter the shared group PIN to view active Netflix sign-in codes.',
    pinLabel: 'ACCESS PIN',
    rememberDevice: 'Remember this device for 30 days',
    unlockBtn: 'Unlock',
    wrongPin: 'Incorrect PIN. Please try again.',
    lastCheckLabel: 'CHECKED',
    autoRefresh: 'AUTO 10S',
    refreshBtn: 'Check Email',
    activeHeading: 'Active Codes',
    emptyTitle: 'No Active Codes Right Now',
    emptyDesc:
      'Request a sign-in or household code on your TV/app — it will appear here automatically within seconds (valid for 15 minutes).',
    footerTip:
      'TIP: REQUEST THE CODE ON NETFLIX AND KEEP THIS PAGE OPEN — AUTO-POLLS EVERY 10S.',
    statusLive: 'GMAIL LIVE',
    statusDemo: 'DEMO',
    statusLocked: 'LOCKED',
    statusError: 'ERROR',
    receivedAt: (time) => `RECV ${time}`,
    expiresIn: (mmss) => `${mmss} LEFT`,
    expiresSoon: (mmss) => `[!] ${mmss} LEFT`,
    badgeSignIn: '4-DIGIT SIGN-IN',
    badgeTemp: 'TEMPORARY ACCESS',
    badgeHousehold: 'HOUSEHOLD UPDATE',
    copyCode: 'Copy Code',
    copiedCode: 'CODE COPIED',
    copyLink: 'Copy Link',
    copiedLink: 'LINK COPIED',
    openLink: 'Open Verification Link',
    tapToCopyHint: 'CLICK TILE TO COPY CODE',
    lastExpired: (ago) => `Most recent code expired ${ago}.`,
    justNow: 'just now',
    minsAgo: (m) => `${m}m ago`,
    hoursAgo: (h) => `${h}h ago`,
    activeCount: (n) => `${String(n).padStart(2, '0')} ACTIVE`,
    showPin: 'SHOW',
    hidePin: 'HIDE'
  }
};

const state = {
  lang: localStorage.getItem('nf-hub:lang') || (navigator.language.startsWith('vi') ? 'vi' : 'en'),
  config: null,
  authenticated: false,
  items: [],
  lastExpiredAt: null,
  checkedAt: null,
  isFetching: false,
  pollTimer: null,
  tickTimer: null,
  toastTimer: null
};

const el = {
  siteTitle: document.getElementById('site-title'),
  statusBadge: document.getElementById('status-badge'),
  statusText: document.getElementById('status-text'),
  langToggle: document.getElementById('lang-toggle'),
  langLabel: document.getElementById('lang-label'),
  themeToggle: document.getElementById('theme-toggle'),
  themeLabel: document.getElementById('theme-label'),
  logoutBtn: document.getElementById('logout-btn'),
  demoBanner: document.getElementById('demo-banner'),
  loginView: document.getElementById('login-view'),
  loginForm: document.getElementById('login-form'),
  pinInput: document.getElementById('pin-input'),
  togglePinBtn: document.getElementById('toggle-pin-btn'),
  rememberCheckbox: document.getElementById('remember-checkbox'),
  loginError: document.getElementById('login-error'),
  loginSubmit: document.getElementById('login-submit'),
  dashboardView: document.getElementById('dashboard-view'),
  lastChecked: document.getElementById('last-checked'),
  autoPollToggle: document.getElementById('auto-poll-toggle'),
  refreshBtn: document.getElementById('refresh-btn'),
  refreshGlyph: document.getElementById('refresh-glyph'),
  errorBanner: document.getElementById('error-banner'),
  activeCount: document.getElementById('active-count'),
  codesList: document.getElementById('codes-list'),
  emptyState: document.getElementById('empty-state'),
  lastExpiredNote: document.getElementById('last-expired-note'),
  toast: document.getElementById('toast')
};

function t(key, ...args) {
  const dict = I18N[state.lang] || I18N.vi;
  const val = dict[key];
  return typeof val === 'function' ? val(...args) : val;
}

function isDarkMode() {
  return document.documentElement.classList.contains('dark');
}

function syncThemeLabel() {
  el.themeLabel.textContent = isDarkMode() ? 'LIGHT' : 'DARK';
  const tc = document.getElementById('theme-color-meta');
  if (tc) tc.setAttribute('content', isDarkMode() ? '#101010' : '#f7f7f7');
}

function toggleTheme() {
  const nextDark = !isDarkMode();
  document.documentElement.classList.toggle('dark', nextDark);
  localStorage.setItem('nf-hub:theme', nextDark ? 'dark' : 'light');
  syncThemeLabel();
}

function applyTranslations() {
  document.documentElement.lang = state.lang;
  el.langLabel.textContent = state.lang.toUpperCase();
  el.togglePinBtn.textContent = el.pinInput.type === 'password' ? t('showPin') : t('hidePin');

  document.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.dataset.i18n;
    const text = t(key);
    if (typeof text === 'string') {
      node.textContent = text;
    }
  });

  updateStatusPill();
  renderCodes();
}

function updateStatusPill(hasError = false) {
  let cls = 'status-tag';
  let label = t('statusLive');

  if (!state.authenticated && state.config?.pinRequired) {
    label = t('statusLocked');
  } else if (hasError) {
    cls += ' status-tag--error';
    label = t('statusError');
  } else if (state.config?.demoMode) {
    cls += ' status-tag--demo';
    label = t('statusDemo');
  } else {
    cls += ' status-tag--live';
    label = t('statusLive');
  }

  el.statusBadge.className = cls;
  el.statusText.textContent = label;
}

function showToast(message) {
  clearTimeout(state.toastTimer);
  el.toast.textContent = message;
  el.toast.classList.add('visible');
  state.toastTimer = setTimeout(() => {
    el.toast.classList.remove('visible');
  }, 1800);
}

function formatClock(isoStr) {
  if (!isoStr) return '--:--:--';
  const date = new Date(isoStr);
  return date.toLocaleTimeString(state.lang === 'vi' ? 'vi-VN' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
}

function formatCountdown(msRemaining) {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatRelativeAgo(isoStr) {
  const diffMs = Math.max(0, Date.now() - Date.parse(isoStr));
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return t('justNow');
  if (mins < 60) return t('minsAgo', mins);
  return t('hoursAgo', Math.floor(mins / 60));
}

async function copyText(text, successMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    document.body.removeChild(area);
    showToast(successMsg);
  }
}

function badgeMeta(type) {
  if (type === 'temp_access') {
    return { label: t('badgeTemp'), cls: 'type-tag--temp' };
  }
  if (type === 'household_update') {
    return { label: t('badgeHousehold'), cls: 'type-tag--household' };
  }
  return { label: t('badgeSignIn'), cls: 'type-tag--signin' };
}

function renderCodes() {
  if (!state.authenticated) return;

  const now = Date.now();
  const active = state.items.filter((item) => Date.parse(item.expiresAt) > now);

  el.activeCount.textContent = t('activeCount', active.length);
  if (state.checkedAt) {
    el.lastChecked.textContent = formatClock(state.checkedAt);
  }

  el.codesList.innerHTML = '';

  if (active.length === 0) {
    el.emptyState.classList.remove('hidden');
    if (state.lastExpiredAt) {
      el.lastExpiredNote.textContent = t('lastExpired', formatRelativeAgo(state.lastExpiredAt));
      el.lastExpiredNote.classList.remove('hidden');
    } else {
      el.lastExpiredNote.classList.add('hidden');
    }
    return;
  }

  el.emptyState.classList.add('hidden');

  active.forEach((item) => {
    const receivedMs = Date.parse(item.receivedAt);
    const expiresMs = Date.parse(item.expiresAt);
    const totalMs = Math.max(1000, expiresMs - receivedMs);
    const remainingMs = Math.max(0, expiresMs - now);
    const pct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
    const isDanger = remainingMs < 60_000;
    const isWarn = !isDanger && remainingMs < 180_000;

    const badge = badgeMeta(item.type);
    const card = document.createElement('article');
    card.className = 'code-card';
    card.dataset.receivedMs = String(receivedMs);
    card.dataset.expiresMs = String(expiresMs);

    const top = document.createElement('div');
    top.className = 'card-top';

    const typeTag = document.createElement('span');
    typeTag.className = `type-tag ${badge.cls}`;
    typeTag.textContent = badge.label;

    const countdownEl = document.createElement('span');
    countdownEl.className = `countdown-tag${
      isDanger ? ' countdown-tag--danger' : isWarn ? ' countdown-tag--warn' : ''
    }`;
    countdownEl.dataset.role = 'countdown';
    const mmss = formatCountdown(remainingMs);
    countdownEl.textContent = isDanger ? t('expiresSoon', mmss) : t('expiresIn', mmss);

    top.append(typeTag, countdownEl);
    card.appendChild(top);

    const body = document.createElement('div');
    body.className = 'card-body';

    const metaRow = document.createElement('div');
    metaRow.className = 'card-meta-row';

    const subjectEl = document.createElement('h3');
    subjectEl.className = 'card-subject';
    subjectEl.textContent = item.subject || badge.label;

    const timeEl = document.createElement('span');
    timeEl.className = 'card-time';
    timeEl.textContent = t('receivedAt', formatClock(item.receivedAt));

    metaRow.append(subjectEl, timeEl);
    body.appendChild(metaRow);

    if (item.code) {
      const otpTile = document.createElement('button');
      otpTile.type = 'button';
      otpTile.className = 'otp-tile fx';
      otpTile.addEventListener('click', () => copyText(item.code, t('copiedCode')));

      const digitsWrap = document.createElement('span');
      digitsWrap.className = 'otp-digits';
      for (const ch of String(item.code)) {
        const digit = document.createElement('span');
        digit.className = 'otp-digit';
        digit.textContent = ch;
        digitsWrap.appendChild(digit);
      }

      const hint = document.createElement('span');
      hint.className = 'otp-hint';
      hint.textContent = t('tapToCopyHint');

      otpTile.append(digitsWrap, hint);
      body.appendChild(otpTile);

      const actions = document.createElement('div');
      actions.className = 'card-actions';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn btn--primary fx';
      copyBtn.dataset.variant = 'default';
      copyBtn.textContent = t('copyCode');
      copyBtn.addEventListener('click', () => copyText(item.code, t('copiedCode')));

      actions.appendChild(copyBtn);
      body.appendChild(actions);
    } else if (item.actionUrl) {
      const actions = document.createElement('div');
      actions.className = 'card-actions';

      const openLink = document.createElement('a');
      openLink.className = 'btn btn--primary fx';
      openLink.dataset.variant = 'default';
      openLink.href = item.actionUrl;
      openLink.target = '_blank';
      openLink.rel = 'noopener noreferrer';
      openLink.textContent = t('openLink');

      const copyLinkBtn = document.createElement('button');
      copyLinkBtn.type = 'button';
      copyLinkBtn.className = 'btn btn--outline fx';
      copyLinkBtn.textContent = t('copyLink');
      copyLinkBtn.addEventListener('click', () => copyText(item.actionUrl, t('copiedLink')));

      actions.append(openLink, copyLinkBtn);
      body.appendChild(actions);
    }

    card.appendChild(body);

    const meterRow = document.createElement('div');
    meterRow.className = 'meter-row';
    const meterTrack = document.createElement('div');
    meterTrack.className = 'meter-track';
    const meterFill = document.createElement('div');
    meterFill.className = `meter-fill${isDanger || isWarn ? ' bar-weak' : ''}`;
    meterFill.dataset.role = 'progress';
    meterFill.style.width = `${pct}%`;
    meterTrack.appendChild(meterFill);
    meterRow.appendChild(meterTrack);
    card.appendChild(meterRow);

    el.codesList.appendChild(card);
  });
}

function tickCountdowns() {
  if (!state.authenticated || state.items.length === 0) return;

  const now = Date.now();
  let anyExpired = false;

  el.codesList.querySelectorAll('.code-card').forEach((card) => {
    const receivedMs = Number(card.dataset.receivedMs);
    const expiresMs = Number(card.dataset.expiresMs);
    const remainingMs = expiresMs - now;

    if (remainingMs <= 0) {
      anyExpired = true;
      return;
    }

    const totalMs = Math.max(1000, expiresMs - receivedMs);
    const pct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
    const isDanger = remainingMs < 60_000;
    const isWarn = !isDanger && remainingMs < 180_000;

    const countdownEl = card.querySelector('[data-role="countdown"]');
    const progressEl = card.querySelector('[data-role="progress"]');

    if (countdownEl) {
      countdownEl.className = `countdown-tag${
        isDanger ? ' countdown-tag--danger' : isWarn ? ' countdown-tag--warn' : ''
      }`;
      const mmss = formatCountdown(remainingMs);
      countdownEl.textContent = isDanger ? t('expiresSoon', mmss) : t('expiresIn', mmss);
    }
    if (progressEl) {
      progressEl.className = `meter-fill${isDanger || isWarn ? ' bar-weak' : ''}`;
      progressEl.style.width = `${pct}%`;
    }
  });

  if (anyExpired) {
    state.lastExpiredAt = new Date(now).toISOString();
    renderCodes();
    fetchCodes(false);
  }
}

async function fetchCodes(force = false) {
  if (!state.authenticated || state.isFetching) return;

  state.isFetching = true;
  el.refreshBtn.disabled = true;
  el.refreshGlyph.classList.add('spin');

  try {
    const res = await fetch(`/api/codes${force ? '?force=1' : ''}`, {
      credentials: 'same-origin'
    });

    if (res.status === 401) {
      state.authenticated = false;
      showView();
      return;
    }

    const raw = await res.text();
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error(`Unexpected response (HTTP ${res.status})`);
    }
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Request failed (HTTP ${res.status})`);
    }

    el.errorBanner.classList.add('hidden');
    state.items = data.activeItems || [];
    state.lastExpiredAt = data.lastExpiredAt || null;
    state.checkedAt = data.checkedAt || new Date().toISOString();
    updateStatusPill(false);
    renderCodes();
  } catch (err) {
    el.errorBanner.textContent = `[ERR] ${err.message || 'Could not load codes.'}`;
    el.errorBanner.classList.remove('hidden');
    updateStatusPill(true);
  } finally {
    state.isFetching = false;
    el.refreshBtn.disabled = false;
    el.refreshGlyph.classList.remove('spin');
  }
}

function restartPolling() {
  clearInterval(state.pollTimer);
  state.pollTimer = null;

  if (!state.authenticated || !el.autoPollToggle.checked) {
    return;
  }

  state.pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') {
      fetchCodes(false);
    }
  }, 10_000);
}

function showView() {
  const showDash = state.authenticated;
  el.loginView.classList.toggle('hidden', showDash);
  el.dashboardView.classList.toggle('hidden', !showDash);
  el.logoutBtn.classList.toggle('hidden', !showDash || !state.config?.pinRequired);
  updateStatusPill();

  if (showDash) {
    fetchCodes(false);
    restartPolling();
  } else {
    clearInterval(state.pollTimer);
    el.pinInput.value = '';
    setTimeout(() => el.pinInput.focus(), 40);
  }
}

async function init() {
  initHoverFill();
  syncThemeLabel();
  applyTranslations();

  el.langToggle.addEventListener('click', () => {
    state.lang = state.lang === 'vi' ? 'en' : 'vi';
    localStorage.setItem('nf-hub:lang', state.lang);
    applyTranslations();
  });

  el.themeToggle.addEventListener('click', toggleTheme);

  el.togglePinBtn.addEventListener('click', () => {
    el.pinInput.type = el.pinInput.type === 'password' ? 'text' : 'password';
    el.togglePinBtn.textContent = el.pinInput.type === 'password' ? t('showPin') : t('hidePin');
    el.pinInput.focus();
  });

  el.loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    el.loginError.classList.add('hidden');
    el.loginSubmit.disabled = true;

    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          pin: el.pinInput.value,
          remember: el.rememberCheckbox.checked
        })
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        el.loginError.textContent = res.status === 401 ? t('wrongPin') : data.error;
        el.loginError.classList.remove('hidden');
        el.loginView.classList.remove('shake');
        void el.loginView.offsetWidth;
        el.loginView.classList.add('shake');
        el.pinInput.select();
        return;
      }

      state.authenticated = true;
      showView();
    } catch {
      el.loginError.textContent = 'Network error.';
      el.loginError.classList.remove('hidden');
    } finally {
      el.loginSubmit.disabled = false;
    }
  });

  el.logoutBtn.addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
    state.authenticated = false;
    state.items = [];
    showView();
  });

  el.refreshBtn.addEventListener('click', () => fetchCodes(true));
  el.autoPollToggle.addEventListener('change', restartPolling);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.authenticated) {
      fetchCodes(false);
    }
  });

  try {
    const res = await fetch('/api/config', { credentials: 'same-origin' });
    const cfg = await res.json();
    state.config = cfg;
    state.authenticated = Boolean(cfg.authenticated);

    if (cfg.siteTitle) {
      el.siteTitle.innerHTML = '';
      el.siteTitle.append(document.createTextNode(cfg.siteTitle));
      const cursor = document.createElement('span');
      cursor.className = 'cursor-block';
      cursor.setAttribute('aria-hidden', 'true');
      el.siteTitle.append(cursor);
      document.title = cfg.siteTitle;
    }
    el.demoBanner.classList.toggle('hidden', !cfg.demoMode);
    showView();
  } catch {
    updateStatusPill(true);
  }

  state.tickTimer = setInterval(tickCountdowns, 1000);
}

init();
