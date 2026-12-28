function trackEvent(eventName, eventParams = {}) {
  try {
    if (typeof window.gtag === 'function') {
      window.gtag('event', eventName, eventParams);
    }
    if (Array.isArray(window.dataLayer)) {
      window.dataLayer.push({ event: eventName, ...eventParams });
    }
    if (typeof window.fbq === 'function') {
      window.fbq('trackCustom', eventName, eventParams);
    }
    window.dispatchEvent(new CustomEvent('app_event', { detail: { name: eventName, params: eventParams } }));
  } catch (e) {
    // Ignore analytics errors
  }
}

const DEFAULT_HF_BACKEND = 'https://ilhamdev-wa-full-pfp.hf.space';
const DEFAULT_TURNSTILE_SITE_KEY = '0x4AAAAAAFQXC-hDYo4lIswr';

function getDefaultBackendUrl() {
  const saved = localStorage.getItem('wa_pfp_backend_url');
  if (saved && saved.trim() !== '') {
    const cleanSaved = saved.trim().replace(/\/+$/, '');
    // Ignore legacy saved frontend URLs that are not the Go backend
    if (!cleanSaved.includes('mangrusdi.my.id') && !cleanSaved.includes('vercel.app')) {
      return cleanSaved;
    }
    localStorage.removeItem('wa_pfp_backend_url');
  }
  if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
    return window.location.origin;
  }
  if (window.location.hostname.includes('hf.space')) {
    return window.location.origin;
  }
  return DEFAULT_HF_BACKEND;
}

// Application State
const state = {
  currentImageBase64: null,
  connectionMethod: 'qr', // 'qr' or 'phone'
  socket: null,
  backendUrl: getDefaultBackendUrl(),
  isProcessing: false,
  turnstileEnabled: true,
  turnstileSiteKey: DEFAULT_TURNSTILE_SITE_KEY,
  turnstileToken: null,
  turnstileWidgetId: null,
};

// DOM Elements
const dropZone = document.getElementById('drop-zone');
const btnPickFile = document.getElementById('btn-pick-file');
const fileInput = document.getElementById('file-input');
const dropPreview = document.getElementById('drop-preview');
const previewImage = document.getElementById('preview-image');
const previewAvatarCircleImg = document.getElementById('preview-avatar-circle-img');
const fileNameDisplay = document.getElementById('file-name-display');
const fileDimDisplay = document.getElementById('file-dim-display');
const ratioWarning = document.getElementById('ratio-warning');
const btnChangeImage = document.getElementById('btn-change-image');
const btnStart = document.getElementById('btn-start-process');
const startHint = document.getElementById('start-hint');

const toolAlert = document.getElementById('tool-alert');
const toolAlertText = document.getElementById('tool-alert-text');
const btnDismissAlert = document.getElementById('btn-dismiss-alert');

const btnCopyPairing = document.getElementById('btn-copy-pairing');
const copyBtnText = document.getElementById('copy-btn-text');

const turnstileWrapper = document.getElementById('turnstile-wrapper');
const turnstileWidget = document.getElementById('turnstile-widget');
const turnstileFeedback = document.getElementById('turnstile-feedback');

const tabQr = document.getElementById('tab-qr');
const tabPhone = document.getElementById('tab-phone');
const panelQr = document.getElementById('panel-qr');
const panelPhone = document.getElementById('panel-phone');
const inputPhoneNumber = document.getElementById('input-phone-number');

// Views & Steps
const viewUpload = document.getElementById('view-upload');
const viewScan = document.getElementById('view-scan');
const viewSuccess = document.getElementById('view-success');

const stepNav1 = document.getElementById('step-nav-1');
const stepNav2 = document.getElementById('step-nav-2');
const stepNav3 = document.getElementById('step-nav-3');

// Scan View Elements
const qrBox = document.getElementById('qr-box');
const qrImage = document.getElementById('qr-image');
const qrSpinner = document.getElementById('qr-loading-spinner');
const pairingBox = document.getElementById('pairing-box');
const pairingCodeText = document.getElementById('pairing-code-text');
const liveStatusMessage = document.getElementById('live-status-message');
const btnCancelSession = document.getElementById('btn-cancel-session');
const cancelConfirm = document.getElementById('cancel-confirm');
const btnConfirmCancel = document.getElementById('btn-confirm-cancel');
const btnKeepSession = document.getElementById('btn-keep-session');
const btnRestart = document.getElementById('btn-restart');

// Theme Elements
const btnThemeToggle = document.getElementById('btn-theme-toggle');
const themeIconSun = document.getElementById('theme-icon-sun');
const themeIconMoon = document.getElementById('theme-icon-moon');

// Settings Elements
const serverStatusBtn = document.getElementById('server-status-btn');
const serverStatusText = document.getElementById('server-status-text');
const btnOpenSettings = document.getElementById('btn-open-settings');
const settingsModal = document.getElementById('settings-modal');
const settingsForm = document.getElementById('settings-form');
const btnCloseModal = document.getElementById('btn-close-modal');
const btnResetSettings = document.getElementById('btn-reset-settings');
const inputBackendUrl = document.getElementById('input-backend-url');

/* ==========================================================================
   Inline Feedback Helpers (replaces window.alert / window.confirm)
   ========================================================================== */
function showAlert(message) {
  if (!toolAlert || !toolAlertText) return;
  toolAlertText.textContent = message;
  toolAlert.classList.remove('hidden');
}

function clearAlert() {
  if (!toolAlert || !toolAlertText) return;
  toolAlertText.textContent = '';
  toolAlert.classList.add('hidden');
}

/* ==========================================================================
   Backend URL & WebSocket Helpers
   ========================================================================== */
function getBackendHttpUrl() {
  if (state.backendUrl && state.backendUrl.trim() !== '') {
    return state.backendUrl.trim().replace(/\/+$/, '');
  }
  return getDefaultBackendUrl();
}

function getBackendWsUrl() {
  const httpUrl = getBackendHttpUrl();
  if (httpUrl.startsWith('https://')) {
    return 'wss://' + httpUrl.replace('https://', '') + '/ws';
  }
  if (httpUrl.startsWith('http://')) {
    return 'ws://' + httpUrl.replace('http://', '') + '/ws';
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

let isWakingUp = false;
let healthTimer = null;

function setServerStatus(statusClass, label) {
  if (!serverStatusBtn || !serverStatusText) return;
  serverStatusBtn.className = `status-chip ${statusClass}`;
  serverStatusText.textContent = label;
  serverStatusBtn.setAttribute('aria-label', `${label}. Klik untuk memeriksa ulang.`);
  serverStatusBtn.setAttribute('title', `${label}. Klik untuk memeriksa ulang.`);
}

function updateStartButtonState() {
  if (!state.currentImageBase64) {
    btnStart.disabled = true;
    btnStart.title = 'Pilih foto profil terlebih dahulu';
    if (startHint) startHint.textContent = 'Pilih foto terlebih dahulu untuk memulai.';
    return;
  }
  if (state.turnstileEnabled && !state.turnstileToken) {
    btnStart.disabled = true;
    btnStart.title = 'Selesaikan verifikasi keamanan Cloudflare di atas';
    if (startHint) startHint.textContent = 'Selesaikan verifikasi keamanan Cloudflare di atas.';
    return;
  }
  btnStart.disabled = false;
  btnStart.title = 'Mulai pasang foto profil';
  if (startHint) startHint.textContent = 'Siap dipasang. Klik tombol untuk membuat kode tautan.';
}

function resetTurnstile() {
  state.turnstileToken = null;
  if (window.turnstile && state.turnstileWidgetId !== null) {
    try {
      window.turnstile.reset(state.turnstileWidgetId);
    } catch (e) {
      console.warn('[Turnstile] Gagal reset widget:', e);
    }
  }
  if (turnstileFeedback) {
    turnstileFeedback.textContent = state.turnstileEnabled
      ? 'Selesaikan centang keamanan di atas sebelum memasang foto.'
      : '';
    turnstileFeedback.className = 'turnstile-note';
  }
  updateStartButtonState();
}

let turnstileRetryCount = 0;
const MAX_TURNSTILE_RETRIES = 20;

window.onloadTurnstileCallback = function () {
  if (state.turnstileEnabled && state.turnstileSiteKey) {
    renderTurnstileWidget();
  }
};

function renderTurnstileWidget() {
  if (!state.turnstileEnabled || !state.turnstileSiteKey) {
    if (turnstileWrapper) turnstileWrapper.classList.add('hidden');
    updateStartButtonState();
    return;
  }

  if (turnstileWrapper) turnstileWrapper.classList.remove('hidden');

  if (window.turnstile) {
    if (state.turnstileWidgetId !== null) {
      return;
    }
    try {
      const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';
      if (turnstileFeedback) {
        turnstileFeedback.textContent = 'Selesaikan centang keamanan di atas sebelum memasang foto.';
        turnstileFeedback.className = 'turnstile-note';
      }
      state.turnstileWidgetId = window.turnstile.render('#turnstile-widget', {
        sitekey: state.turnstileSiteKey,
        theme: currentTheme === 'dark' ? 'dark' : 'light',
        callback: (token) => {
          state.turnstileToken = token;
          if (turnstileFeedback) {
            turnstileFeedback.textContent = 'Verifikasi keamanan selesai.';
            turnstileFeedback.className = 'turnstile-note success';
          }
          trackEvent('turnstile_success');
          updateStartButtonState();
        },
        'expired-callback': () => {
          state.turnstileToken = null;
          if (turnstileFeedback) {
            turnstileFeedback.textContent = 'Verifikasi kedaluwarsa. Centang ulang untuk melanjutkan.';
            turnstileFeedback.className = 'turnstile-note error';
          }
          updateStartButtonState();
          if (window.turnstile && state.turnstileWidgetId !== null) {
            window.turnstile.reset(state.turnstileWidgetId);
          }
        },
        'error-callback': () => {
          state.turnstileToken = null;
          if (turnstileFeedback) {
            turnstileFeedback.textContent = 'Gagal memuat Cloudflare Turnstile. Periksa koneksi atau matikan pemblokir iklan.';
            turnstileFeedback.className = 'turnstile-note error';
          }
          updateStartButtonState();
        },
      });
    } catch (err) {
      console.error('[Turnstile] Gagal render widget:', err);
      if (turnstileFeedback) {
        turnstileFeedback.textContent = 'Gagal menyiapkan widget verifikasi. Muat ulang halaman untuk mencoba lagi.';
        turnstileFeedback.className = 'turnstile-note error';
      }
    }
  } else {
    turnstileRetryCount++;
    if (turnstileRetryCount <= MAX_TURNSTILE_RETRIES) {
      setTimeout(renderTurnstileWidget, 300);
    } else if (turnstileFeedback) {
      turnstileFeedback.textContent = 'Cloudflare Turnstile belum termuat. Periksa koneksi internet atau matikan pemblokir iklan.';
      turnstileFeedback.className = 'turnstile-note error';
    }
  }
}

async function fetchBackendConfig() {
  try {
    const base = getBackendHttpUrl();
    const res = await fetch(`${base}/config`, {
      method: 'GET',
      mode: 'cors',
    });
    if (res.ok) {
      const data = await res.json();
      if (data.turnstile_enabled !== false && (data.turnstile_site_key || state.turnstileSiteKey)) {
        state.turnstileEnabled = true;
        if (data.turnstile_site_key) {
          state.turnstileSiteKey = data.turnstile_site_key;
        }
        renderTurnstileWidget();
      } else if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
        state.turnstileEnabled = false;
        state.turnstileSiteKey = null;
        state.turnstileToken = null;
        if (turnstileWrapper) turnstileWrapper.classList.add('hidden');
        updateStartButtonState();
      }
    }
  } catch (err) {
    console.warn('[Config] Gagal mengambil konfigurasi backend:', err);
  }
}

async function checkBackendHealth(manualTrigger = false) {
  const base = getBackendHttpUrl();
  if (manualTrigger) {
    isWakingUp = false;
    clearTimeout(healthTimer);
  }
  if (!isWakingUp) {
    setServerStatus('status-checking', 'Memeriksa server');
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    const res = await fetch(`${base}/health`, {
      method: 'GET',
      mode: 'cors',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      isWakingUp = false;
      setServerStatus('status-online', 'Server siap');
      fetchBackendConfig();
    } else if (res.status === 502 || res.status === 503 || res.status === 504 || res.status === 429) {
      isWakingUp = true;
      setServerStatus(
        'status-waking',
        res.status === 429 ? 'Antrean penuh' : 'Menyalakan server'
      );
      healthTimer = setTimeout(() => checkBackendHealth(false), 4000);
    } else {
      throw new Error(`Status ${res.status}`);
    }
  } catch (err) {
    if (err.name === 'AbortError' || isWakingUp) {
      isWakingUp = true;
      setServerStatus('status-waking', 'Menyalakan server');
      healthTimer = setTimeout(() => checkBackendHealth(false), 4000);
    } else {
      isWakingUp = false;
      setServerStatus('status-offline', 'Server offline');
    }
  }
}

/* ==========================================================================
   File Upload & Drag-and-Drop
   ========================================================================== */
function initDropZone() {
  btnPickFile.addEventListener('click', () => {
    fileInput.click();
  });

  btnChangeImage.addEventListener('click', () => {
    fileInput.click();
  });

  ['dragenter', 'dragover'].forEach((name) => {
    dropZone.addEventListener(name, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropZone.classList.add('drag-over');
    });
  });

  ['dragleave', 'drop'].forEach((name) => {
    dropZone.addEventListener(name, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropZone.classList.remove('drag-over');
    });
  });

  dropZone.addEventListener('drop', (e) => {
    const files = e.dataTransfer.files;
    if (files.length > 0) {
      handleSelectedFile(files[0]);
    }
  });

  fileInput.addEventListener('change', () => {
    if (fileInput.files.length > 0) {
      handleSelectedFile(fileInput.files[0]);
    }
  });
}

function handleSelectedFile(file) {
  clearAlert();

  if (!file.type || !file.type.startsWith('image/')) {
    showAlert('File harus berupa gambar JPG, PNG, atau WEBP. Pilih ulang file gambar.');
    return;
  }

  const MAX_FILE_SIZE = 15 * 1024 * 1024;
  if (file.size > MAX_FILE_SIZE) {
    showAlert('Ukuran file melebihi batas 15 MB. Perkecil atau pilih foto lain.');
    return;
  }

  trackEvent('image_selected', { name: file.name, size: file.size });
  fileNameDisplay.textContent = file.name;

  const reader = new FileReader();
  reader.onerror = () => {
    showAlert('File gambar tidak bisa dibaca oleh browser. Coba pilih file lain.');
  };
  reader.onload = (e) => {
    const rawData = e.target.result;
    const tempImg = new Image();
    tempImg.onerror = () => {
      showAlert('Gambar rusak atau formatnya tidak didukung browser. Gunakan JPG, PNG, atau WEBP.');
    };
    tempImg.onload = () => {
      let w = tempImg.naturalWidth;
      let h = tempImg.naturalHeight;
      const ratio = w / h;

      let ratioText = 'vertikal';
      let warnText = '';
      if (Math.abs(ratio - 9 / 16) < 0.08) {
        ratioText = '9:16, vertikal';
      } else if (Math.abs(ratio - 3 / 4) < 0.08) {
        ratioText = '3:4, vertikal';
      } else if (Math.abs(ratio - 1) < 0.08) {
        ratioText = '1:1, persegi';
        warnText = 'Foto ini sudah persegi, jadi hasilnya sama dengan unggahan normal dari ponsel.';
      } else if (ratio > 1.08) {
        ratioText = 'horizontal';
        warnText = 'Foto mendatar (landscape). Gunakan foto vertikal 3:4 atau 9:16 agar lebih penuh di info kontak.';
      }

      fileDimDisplay.textContent = `${tempImg.naturalWidth} × ${tempImg.naturalHeight} px (${ratioText})`;
      if (warnText) {
        ratioWarning.textContent = warnText;
        ratioWarning.classList.remove('hidden');
      } else {
        ratioWarning.textContent = '';
        ratioWarning.classList.add('hidden');
      }

      const maxW = 1080;
      const maxH = 1920;
      if (w > maxW || h > maxH) {
        const scale = Math.min(maxW / w, maxH / h);
        w = Math.round(w * scale);
        h = Math.round(h * scale);
      }

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(tempImg, 0, 0, w, h);

      state.currentImageBase64 = canvas.toDataURL('image/jpeg', 0.95);
      previewImage.src = state.currentImageBase64;
      if (previewAvatarCircleImg) {
        previewAvatarCircleImg.src = state.currentImageBase64;
      }

      btnPickFile.classList.add('hidden');
      dropPreview.classList.remove('hidden');
      updateStartButtonState();
    };
    tempImg.src = rawData;
  };
  reader.readAsDataURL(file);
}

/* ==========================================================================
   Accessible Tabs (QR / Pairing Code)
   ========================================================================== */
function selectMethod(method, focusTab = false) {
  state.connectionMethod = method;
  const isQr = method === 'qr';

  tabQr.classList.toggle('active', isQr);
  tabQr.setAttribute('aria-selected', String(isQr));
  tabQr.tabIndex = isQr ? 0 : -1;

  tabPhone.classList.toggle('active', !isQr);
  tabPhone.setAttribute('aria-selected', String(!isQr));
  tabPhone.tabIndex = isQr ? -1 : 0;

  panelQr.classList.toggle('hidden', !isQr);
  panelPhone.classList.toggle('hidden', isQr);

  if (focusTab) {
    (isQr ? tabQr : tabPhone).focus();
  }
  trackEvent('click_whatsapp', { method });
}

function initTabs() {
  tabQr.addEventListener('click', () => selectMethod('qr', false));
  tabPhone.addEventListener('click', () => {
    selectMethod('phone', false);
    inputPhoneNumber.focus();
  });

  const tabs = [tabQr, tabPhone];
  tabs.forEach((tab, index) => {
    tab.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const nextIndex = e.key === 'ArrowRight'
          ? (index + 1) % tabs.length
          : (index - 1 + tabs.length) % tabs.length;
        selectMethod(tabs[nextIndex].dataset.method, true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        selectMethod('qr', true);
      } else if (e.key === 'End') {
        e.preventDefault();
        selectMethod('phone', true);
      }
    });
  });

  if (inputPhoneNumber) {
    inputPhoneNumber.addEventListener('input', () => {
      let val = inputPhoneNumber.value.replace(/\D/g, '');
      if (val.startsWith('0')) {
        val = '62' + val.slice(1);
      }
      inputPhoneNumber.value = val;
    });
  }
}

/* ==========================================================================
   View & Stepper Navigation
   ========================================================================== */
function setStep(stepNumber) {
  viewUpload.classList.add('hidden');
  viewScan.classList.add('hidden');
  viewSuccess.classList.add('hidden');

  const steps = [stepNav1, stepNav2, stepNav3];
  steps.forEach((el, idx) => {
    const num = idx + 1;
    el.classList.toggle('active', num === stepNumber);
    el.classList.toggle('is-done', num < stepNumber);
    if (num === stepNumber) {
      el.setAttribute('aria-current', 'step');
    } else {
      el.removeAttribute('aria-current');
    }
  });

  if (cancelConfirm) cancelConfirm.classList.add('hidden');
  if (btnCancelSession) btnCancelSession.classList.remove('hidden');

  if (stepNumber === 1) {
    viewUpload.classList.remove('hidden');
  } else if (stepNumber === 2) {
    viewScan.classList.remove('hidden');
  } else if (stepNumber === 3) {
    viewSuccess.classList.remove('hidden');
  }
}

/* ==========================================================================
   WebSocket & Process Execution
   ========================================================================== */
function startProcess() {
  clearAlert();

  if (!state.currentImageBase64) {
    showAlert('Pilih foto terlebih dahulu sebelum memulai.');
    btnPickFile.focus();
    return;
  }

  if (state.turnstileEnabled && !state.turnstileToken) {
    showAlert('Selesaikan verifikasi keamanan Cloudflare terlebih dahulu.');
    return;
  }

  let pairNumber = '';
  if (state.connectionMethod === 'phone') {
    pairNumber = inputPhoneNumber.value.trim().replace(/\D+/g, '');
    if (!pairNumber || pairNumber.length < 10 || pairNumber.length > 16) {
      showAlert('Masukkan nomor WhatsApp yang valid dengan kode negara (minimal 10 digit, contoh: 6281234567890).');
      inputPhoneNumber.focus();
      return;
    }
  }

  trackEvent('click_cta', { cta: 'start_profile_process' });
  trackEvent('form_submit', { method: state.connectionMethod, has_phone: !!pairNumber });

  setStep(2);
  state.isProcessing = true;

  qrImage.classList.add('hidden');
  qrSpinner.classList.remove('hidden');
  liveStatusMessage.textContent = 'Menghubungkan ke server...';

  if (state.connectionMethod === 'phone') {
    qrBox.classList.add('hidden');
    pairingBox.classList.remove('hidden');
    pairingCodeText.textContent = '---- ----';
  } else {
    qrBox.classList.remove('hidden');
    pairingBox.classList.add('hidden');
  }

  const wsUrl = getBackendWsUrl();
  try {
    state.socket = new WebSocket(wsUrl);
  } catch (err) {
    handleError('Gagal membuka koneksi WebSocket: ' + err.message);
    return;
  }

  state.socket.onopen = () => {
    liveStatusMessage.textContent = 'Mengirim gambar ke server...';
    const sentToken = state.turnstileToken || '';
    state.turnstileToken = null;
    state.socket.send(JSON.stringify({
      action: 'start',
      image: state.currentImageBase64,
      pair_number: pairNumber,
      turnstile_token: sentToken,
    }));
  };

  state.socket.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      handleServerMessage(msg);
    } catch (err) {
      console.error('Invalid message from server:', event.data);
    }
  };

  state.socket.onerror = () => {
    handleError('Tidak bisa terhubung ke server backend. Periksa status server di pojok kanan atas lalu coba lagi.');
  };

  state.socket.onclose = (e) => {
    if (state.isProcessing) {
      const detail = e.reason ? `: ${e.reason}` : (e.code ? ` (kode ${e.code})` : '');
      handleError(`Koneksi ke server terputus${detail}. Periksa koneksi Anda dan coba lagi.`);
    }
  };
}

function handleServerMessage(msg) {
  if (msg.message) {
    liveStatusMessage.textContent = msg.message;
  }

  switch (msg.type) {
    case 'status':
      break;

    case 'qr':
      if (msg.qr_image) {
        qrImage.src = msg.qr_image;
        qrImage.classList.remove('hidden');
        qrSpinner.classList.add('hidden');
      }
      break;

    case 'pairing_code':
      if (msg.code) {
        pairingCodeText.textContent = formatPairingCode(msg.code);
      }
      break;

    case 'success':
      state.isProcessing = false;
      if (state.socket) {
        state.socket.close();
        state.socket = null;
      }
      clearAlert();
      resetTurnstile();
      trackEvent('process_success', { method: state.connectionMethod });
      setStep(3);
      break;

    case 'error':
      handleError(msg.message || 'Terjadi kesalahan pada server WhatsApp. Silakan coba lagi.');
      break;
  }
}

function formatPairingCode(code) {
  const clean = code.replace(/\s+/g, '');
  if (clean.length === 8) {
    return clean.slice(0, 4) + ' - ' + clean.slice(4);
  }
  return clean;
}

function handleError(errorMessage) {
  state.isProcessing = false;
  if (state.socket) {
    state.socket.close();
    state.socket = null;
  }
  resetTurnstile();

  if (typeof errorMessage === 'string') {
    const lower = errorMessage.toLowerCase();
    if (lower.includes('zerogpu') || lower.includes('runs limit') || lower.includes('quota')) {
      errorMessage = 'Batas kuota server Hugging Face tercapai pada sesi ini. Muat ulang halaman atau coba beberapa saat lagi.';
    }
  }

  setStep(1);
  showAlert(errorMessage);
}

function requestCancelSession() {
  btnCancelSession.classList.add('hidden');
  cancelConfirm.classList.remove('hidden');
  btnConfirmCancel.focus();
}

function keepSession() {
  cancelConfirm.classList.add('hidden');
  btnCancelSession.classList.remove('hidden');
  btnCancelSession.focus();
}

function confirmCancelSession() {
  state.isProcessing = false;
  if (state.socket) {
    state.socket.close();
    state.socket = null;
  }
  clearAlert();
  resetTurnstile();
  setStep(1);
}

function restartApp() {
  trackEvent('click_cta', { cta: 'restart_app' });
  state.isProcessing = false;
  if (state.socket) {
    state.socket.close();
    state.socket = null;
  }
  fileInput.value = '';
  state.currentImageBase64 = null;
  ratioWarning.textContent = '';
  ratioWarning.classList.add('hidden');
  dropPreview.classList.add('hidden');
  btnPickFile.classList.remove('hidden');
  clearAlert();
  resetTurnstile();
  setStep(1);
  btnPickFile.focus();
}

/* ==========================================================================
   Settings Modal (with focus trap & Escape handling)
   ========================================================================== */
function initSettings() {
  inputBackendUrl.value = state.backendUrl;
  let lastTrigger = null;

  const getFocusable = () => Array.from(
    settingsModal.querySelectorAll('a[href], button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])')
  );

  const openModal = (trigger) => {
    lastTrigger = trigger || null;
    inputBackendUrl.value = state.backendUrl;
    settingsModal.classList.remove('hidden');
    settingsModal.setAttribute('aria-hidden', 'false');
    inputBackendUrl.focus();
  };

  const closeModal = () => {
    settingsModal.classList.add('hidden');
    settingsModal.setAttribute('aria-hidden', 'true');
    if (lastTrigger) {
      lastTrigger.focus();
      lastTrigger = null;
    }
  };

  btnOpenSettings.addEventListener('click', () => openModal(btnOpenSettings));
  btnCloseModal.addEventListener('click', closeModal);

  settingsModal.addEventListener('click', (e) => {
    if (e.target === settingsModal) {
      closeModal();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (settingsModal.classList.contains('hidden')) return;

    if (e.key === 'Escape') {
      closeModal();
      return;
    }

    if (e.key === 'Tab') {
      const focusable = getFocusable();
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  btnResetSettings.addEventListener('click', () => {
    localStorage.removeItem('wa_pfp_backend_url');
    state.backendUrl = getDefaultBackendUrl();
    inputBackendUrl.value = state.backendUrl;
  });

  settingsForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = inputBackendUrl.value.trim();
    if (val) {
      state.backendUrl = val.replace(/\/+$/, '');
      localStorage.setItem('wa_pfp_backend_url', state.backendUrl);
    } else {
      localStorage.removeItem('wa_pfp_backend_url');
      state.backendUrl = getDefaultBackendUrl();
    }
    closeModal();
    state.turnstileWidgetId = null;
    if (turnstileWidget) turnstileWidget.innerHTML = '';
    resetTurnstile();
    checkBackendHealth(true);
  });
}

function initCopyButton() {
  if (!btnCopyPairing) return;
  btnCopyPairing.addEventListener('click', async () => {
    const raw = pairingCodeText.textContent.replace(/[^A-Za-z0-9]/g, '');
    if (!raw || raw.length < 4) return;
    try {
      await navigator.clipboard.writeText(raw);
      trackEvent('click_whatsapp', { action: 'copy_pairing_code' });
      if (copyBtnText) copyBtnText.textContent = 'Tersalin';
      setTimeout(() => {
        if (copyBtnText) copyBtnText.textContent = 'Salin';
      }, 2000);
    } catch (err) {
      showAlert('Gagal menyalin otomatis. Pilih teks kode pairing lalu salin manual.');
    }
  });
}

/* ==========================================================================
   Theme Management (Light / Dark)
   ========================================================================== */
function applyTheme(theme, persist = true) {
  document.documentElement.setAttribute('data-theme', theme);
  if (persist) {
    localStorage.setItem('wa_pfp_theme', theme);
  }
  const isDark = theme === 'dark';
  if (themeIconSun) themeIconSun.classList.toggle('hidden', !isDark);
  if (themeIconMoon) themeIconMoon.classList.toggle('hidden', isDark);
  if (btnThemeToggle) {
    btnThemeToggle.setAttribute('aria-label', isDark ? 'Ganti ke tema terang' : 'Ganti ke tema gelap');
    btnThemeToggle.setAttribute('title', isDark ? 'Ganti ke tema terang' : 'Ganti ke tema gelap');
  }

  // Re-render Turnstile in the matching theme and keep token state honest
  if (window.turnstile && state.turnstileWidgetId !== null) {
    try {
      window.turnstile.remove(state.turnstileWidgetId);
      state.turnstileWidgetId = null;
      state.turnstileToken = null;
      renderTurnstileWidget();
      updateStartButtonState();
    } catch (e) {
      // Ignore if unsupported
    }
  }
}

function initTheme() {
  const saved = localStorage.getItem('wa_pfp_theme');
  const currentAttr = document.documentElement.getAttribute('data-theme');
  if (saved === 'dark' || saved === 'light') {
    applyTheme(saved, false);
  } else if (currentAttr === 'dark' || currentAttr === 'light') {
    applyTheme(currentAttr, false);
  } else {
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(prefersDark ? 'dark' : 'light', false);
  }

  if (btnThemeToggle) {
    btnThemeToggle.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || 'light';
      applyTheme(current === 'dark' ? 'light' : 'dark', true);
    });
  }
}

function initComparisonDemo() {
  if (typeof DEMO_COMPARISON_IMAGE !== 'undefined') {
    const demoImgs = document.querySelectorAll('.ratio-demo-img');
    demoImgs.forEach((img) => {
      img.src = DEMO_COMPARISON_IMAGE;
    });
  }
}

/* ==========================================================================
   Initialization
   ========================================================================== */
document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  initComparisonDemo();
  initDropZone();
  initTabs();
  initSettings();
  initCopyButton();

  btnDismissAlert.addEventListener('click', clearAlert);
  serverStatusBtn.addEventListener('click', () => checkBackendHealth(true));
  btnStart.addEventListener('click', startProcess);
  btnCancelSession.addEventListener('click', requestCancelSession);
  btnConfirmCancel.addEventListener('click', confirmCancelSession);
  btnKeepSession.addEventListener('click', keepSession);
  btnRestart.addEventListener('click', restartApp);

  renderTurnstileWidget();
  fetchBackendConfig();
  checkBackendHealth(false);
  setInterval(() => {
    if (!isWakingUp) checkBackendHealth(false);
  }, 20000);
});
