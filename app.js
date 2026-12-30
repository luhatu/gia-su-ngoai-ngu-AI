import { PcmStreamPlayer, arrayBufferToBase64 } from './audio.js';
import {
  LEVEL_OPTIONS_BY_LANG,
  buildTutorSystemInstruction,
  buildOpeningPrompt,
  buildPauseNudgePrompt,
  buildQuickCoachPrompts,
} from './tutor-prompt.js';

const MODEL_NAME = 'gemini-4-live';
const WS_ENDPOINT =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

const KEY_STORAGE = 'giasu_step1b_api_key_v1';
const VOICE_STORAGE = 'giasu_step1b_voice_v1';
const CHECKLIST_STORAGE = 'giasu_step1b_checklist_v1';
const SILENCE_MS_STORAGE = 'giasu_silence_ms_v1';
const LEVEL_STORAGE_EN = 'giasu_level_v1';
const LEVEL_STORAGE_ZH = 'giasu_level_zh_v1';
const AUTO_NUDGE_STORAGE = 'giasu_auto_nudge_v1';
const LANG_STORAGE = 'giasu_lang_v1';

const LANG_META = {
  en: {
    name: 'Tiếng Anh (English)',
    brand: 'Gia sư Tiếng Anh',
    subtitle: 'Tiếng Anh · Bản tĩnh nối WebSocket thẳng tới Gemini Live API',
    emptyDesc:
      'Dán Gemini API key rồi bấm Bắt đầu ở thanh phía dưới. Tutor sẽ chào chậm rãi, hỏi nắm trình độ, sửa câu cú và âm cuối.',
    pronChecklist: 'Thử nuốt âm cuối (/s/, /t/, /d/) hoặc "rye / rice"',
    codeSwitchChecklist: 'Thử trộn tiếng Anh và tiếng Việt trong một câu',
    levelStorageKey: LEVEL_STORAGE_EN,
  },
  zh: {
    name: 'Tiếng Trung (普通话)',
    brand: 'Gia sư Tiếng Trung',
    subtitle: 'Tiếng Trung (普通话 · Quan thoại) · Nối thẳng tới Gemini Live API',
    emptyDesc:
      'Dán Gemini API key rồi bấm Bắt đầu ở thanh phía dưới. Tutor sẽ chào chậm rãi, sửa thanh điệu, Pinyin có dấu và trật tự câu.',
    pronChecklist: 'Thử thanh điệu (1–4) hoặc âm zh/ch/sh/r vs z/c/s',
    codeSwitchChecklist: 'Thử trộn tiếng Trung và tiếng Việt trong một câu',
    levelStorageKey: LEVEL_STORAGE_ZH,
  },
};

const IDLE_WARN_SECONDS = 90;
const IDLE_CLOSE_SECONDS = 115; // Tự đóng gọn trước mốc ~120s của server
const PAUSE_NUDGE_FIRST_SEC = 10;
const PAUSE_NUDGE_SECOND_SEC = 18;
const MAX_AUTO_NUDGES = 2;
const NUDGE_IN_FLIGHT_TIMEOUT_MS = 15000;
const SPEECH_RMS_THRESHOLD = 0.02;
const ECHO_COOLDOWN_MS = 250; // Bỏ qua đuôi tiếng loa sau khi kết thúc lượt

const END_OF_SPEECH_SENSITIVITY = 'END_SENSITIVITY_LOW';
const DEFAULT_SILENCE_MS = 1500;
const MIN_SILENCE_MS = 800;
const MAX_SILENCE_MS = 3000;

const CHECKLIST_ITEMS = [
  { id: 'five-min', label: 'Nói chuyện liên tục 5 phút trên điện thoại' },
  { id: 'barge-in', label: 'Ngắt lời được khi Tutor đang nói (xem log interrupted)' },
  { id: 'no-echo', label: 'Không tự nghe tiếng loa của chính mình' },
  { id: 'ios-lock', label: 'Khóa rồi mở lại màn hình không bị chết mic' },
  {
    id: 'final-sounds',
    label: 'Thử nuốt âm cuối (/s/, /t/, /d/) xem Tutor có nhận ra',
    note: 'Giả thuyết cần kiểm chứng thực tế',
  },
  { id: 'code-switch', label: 'Thử trộn tiếng Anh và tiếng Việt trong một câu' },
  { id: 'idle-pause', label: 'Thử ngừng lâu hoặc tắt mic quá 120 giây' },
  { id: 'error-ux', label: 'Lỗi khóa API hoặc hết hạn mức hiện rõ ràng' },
];

// DOM refs
const brandEl = document.querySelector('.brand');
const languagePickerEl = document.getElementById('language-picker');
const workspaceEl = document.getElementById('workspace');
const workspaceSubtitleEl = document.getElementById('workspace-subtitle');
const controlBarEl = document.getElementById('control-bar');
const pickEnBtn = document.getElementById('pick-en-btn');
const pickZhBtn = document.getElementById('pick-zh-btn');
const recentEnTag = document.getElementById('recent-en-tag');
const recentZhTag = document.getElementById('recent-zh-tag');
const changeLangBtn = document.getElementById('change-lang-btn');
const apiKeyInput = document.getElementById('api-key-input');
const toggleKeyBtn = document.getElementById('toggle-key-btn');
const clearKeyBtn = document.getElementById('clear-key-btn');
const voiceSelect = document.getElementById('voice-select');
const levelSelect = document.getElementById('level-select');
const silenceSlider = document.getElementById('silence-slider');
const silenceValue = document.getElementById('silence-value');
const autoNudgeToggle = document.getElementById('auto-nudge-toggle');
const micPct = document.getElementById('mic-pct');
const tutorPct = document.getElementById('tutor-pct');
const micMeterEl = document.getElementById('mic-meter');
const tutorMeterEl = document.getElementById('tutor-meter');
const errorBox = document.getElementById('error-box');
const errorMessage = document.getElementById('error-message');
const errorCode = document.getElementById('error-code');
const idleBox = document.getElementById('idle-box');
const idleMessage = document.getElementById('idle-message');
const checklistEl = document.getElementById('checklist');
const checklistCountEl = document.getElementById('checklist-count');
const tabTranscript = document.getElementById('tab-transcript');
const tabLogs = document.getElementById('tab-logs');
const copyBtn = document.getElementById('copy-btn');
const clearLogsBtn = document.getElementById('clear-logs-btn');
const transcriptView = document.getElementById('transcript-view');
const transcriptEmpty = document.getElementById('transcript-empty');
const transcriptEmptyDesc = document.getElementById('transcript-empty-desc');
const transcriptList = document.getElementById('transcript-list');
const logsView = document.getElementById('logs-view');
const logsEmpty = document.getElementById('logs-empty');
const logsList = document.getElementById('logs-list');
const quickActionsEl = document.getElementById('quick-actions');
const qaSlowerBtn = document.getElementById('qa-slower-btn');
const qaFixBtn = document.getElementById('qa-fix-btn');
const qaViBtn = document.getElementById('qa-vi-btn');
const textForm = document.getElementById('text-form');
const textInput = document.getElementById('text-input');
const sendTextBtn = document.getElementById('send-text-btn');
const statusDot = document.getElementById('status-dot');
const statusLabel = document.getElementById('status-label');
const durationLabel = document.getElementById('duration-label');
const startStopBtn = document.getElementById('start-stop-btn');
const muteBtn = document.getElementById('mute-btn');
const installBtn = document.getElementById('install-btn');
const headerStopBtn = document.getElementById('header-stop-btn');
const chatPanelEl = document.querySelector('.card-panel');
const installModal = document.getElementById('install-modal');
const installModalBody = document.getElementById('install-modal-body');
const installNativeBtn = document.getElementById('install-native-btn');
const closeModalBtn = document.getElementById('close-modal-btn');
const installOkBtn = document.getElementById('install-ok-btn');

// Runtime state
let ws = null;
let inputCtx = null;
let micStream = null;
let sourceNode = null;
let workletNode = null;
let player = null;
let connState = 'idle'; // idle | connecting | listening | speaking | muted | error
let isMuted = false;
let isSetupReady = false;
let isStopping = false;
let durationSec = 0;
let sessionTimerId = null;
let tutorMeterTimerId = null;
let lastActivityAt = Date.now();
let userLastSpokeAt = null;
let lastTutorEndedAt = 0;
let tutorTurnActive = false;
let latencyLoggedForTurn = false;
let turnCount = 0;
let currentTurnLatencyMs = null;
let activeUserNode = null;
let activeTutorNode = null;
let lastMeterUpdateAt = 0;
let messageQueue = Promise.resolve();
let sampleRates = { inRate: 0, outRate: 0 };
let activeSessionSilenceMs = DEFAULT_SILENCE_MS;
let activeSessionLevel = 'auto';
let activeSessionLang = 'en';
let currentLang = null; // null (picker) | 'en' | 'zh'
let hasTutorFinishedTurn = false;
let autoNudgeCount = 0;
let nudgeInFlight = false;
let nudgeSentAt = 0;
let lastNudgeWaitBaseAt = 0;
let transcriptPinnedToBottom = true;
let scrollFrameId = null;
let deferredPrompt = null;

const transcriptData = [];
const logsData = [];

const isStandalone =
  window.matchMedia('(display-mode: standalone)').matches ||
  window.navigator.standalone === true;
const isIos =
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function formatClock(date = new Date()) {
  return date.toLocaleTimeString('vi-VN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDuration(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function clampSilenceMs(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_SILENCE_MS;
  const rounded = Math.round(num / 100) * 100;
  return Math.min(MAX_SILENCE_MS, Math.max(MIN_SILENCE_MS, rounded));
}

function formatSilenceLabel(ms) {
  return `${(ms / 1000).toFixed(1).replace('.', ',')} giây`;
}

function getSelectedSilenceMs() {
  return clampSilenceMs(Math.round(Number(silenceSlider.value) * 1000));
}

function updateSilenceDisplay(ms) {
  const safeMs = clampSilenceMs(ms);
  silenceSlider.value = (safeMs / 1000).toFixed(1);
  silenceValue.textContent = formatSilenceLabel(safeMs);
  return safeMs;
}

function rmsToLevel(rms) {
  if (rms <= 0.002) return 0;
  return Math.min(12, Math.max(1, Math.round(rms * 42)));
}

function buildMeterBars(container) {
  const bars = [];
  for (let i = 0; i < 12; i++) {
    const bar = document.createElement('div');
    bar.className = 'meter-bar';
    container.appendChild(bar);
    bars.push(bar);
  }
  return bars;
}

const micBars = buildMeterBars(micMeterEl);
const tutorBars = buildMeterBars(tutorMeterEl);

function updateMeter(bars, pctEl, level, activeClass) {
  for (let i = 0; i < bars.length; i++) {
    bars[i].classList.toggle(activeClass, i < level);
  }
  pctEl.textContent = `${Math.round((level / 12) * 100)}%`;
}

function updateActionButtonsEnabled() {
  const hasData = transcriptData.length > 0 || logsData.length > 0;
  copyBtn.disabled = !hasData;
  clearLogsBtn.disabled = !hasData;
}

function setStatus(nextState) {
  connState = nextState;
  const labels = {
    idle: 'Sẵn sàng',
    connecting: 'Đang kết nối...',
    listening: 'Đang nghe bạn',
    speaking: 'Tutor đang nói',
    muted: 'Đã tắt mic',
    error: 'Có lỗi kết nối',
  };
  statusLabel.textContent = labels[nextState] || 'Sẵn sàng';
  statusDot.className = `status-dot dot-${nextState}`;

  const active =
    nextState === 'connecting' ||
    nextState === 'listening' ||
    nextState === 'speaking' ||
    nextState === 'muted';

  apiKeyInput.disabled = active;
  voiceSelect.disabled = active;
  levelSelect.disabled = active;
  silenceSlider.disabled = active;
  const canSend = active && isSetupReady;
  textInput.disabled = !canSend;
  sendTextBtn.disabled = !canSend || !textInput.value.trim();
  qaSlowerBtn.disabled = !canSend;
  qaFixBtn.disabled = !canSend;
  qaViBtn.disabled = !canSend;

  if (active) {
    startStopBtn.textContent = 'Dừng';
    startStopBtn.classList.remove('btn-primary');
    startStopBtn.classList.add('btn-danger');
    muteBtn.classList.remove('hidden');
    headerStopBtn.classList.remove('hidden');
    changeLangBtn.classList.add('hidden');
    installBtn.classList.add('hidden');
  } else {
    startStopBtn.textContent = 'Bắt đầu';
    startStopBtn.classList.remove('btn-danger');
    startStopBtn.classList.add('btn-primary');
    muteBtn.classList.add('hidden');
    headerStopBtn.classList.add('hidden');
    if (currentLang) {
      changeLangBtn.classList.remove('hidden');
    } else {
      changeLangBtn.classList.add('hidden');
    }
    if (!isStandalone) installBtn.classList.remove('hidden');
  }

  if (nextState === 'speaking') {
    startTutorMeter();
  } else {
    stopTutorMeter();
    updateMeter(tutorBars, tutorPct, 0, 'active-tutor');
  }
}

function showError(code, message) {
  errorMessage.textContent = message;
  errorCode.textContent = `Mã: ${code}`;
  errorBox.classList.remove('hidden');
}

function clearError() {
  errorBox.classList.add('hidden');
  errorMessage.textContent = '';
  errorCode.textContent = '';
}

function addLog(level, message) {
  const entry = { time: formatClock(), level, message };
  logsData.push(entry);
  if (logsData.length > 300) {
    logsData.shift();
    if (logsList.firstChild) logsList.removeChild(logsList.firstChild);
  }
  logsEmpty.classList.add('hidden');

  const row = document.createElement('div');
  row.className = `log-row log-${level}`;
  const timeEl = document.createElement('span');
  timeEl.className = 'log-time';
  timeEl.textContent = entry.time;
  const msgEl = document.createElement('span');
  msgEl.textContent = entry.message;
  row.append(timeEl, msgEl);
  logsList.appendChild(row);
  logsView.scrollTop = logsView.scrollHeight;
  updateActionButtonsEnabled();
}

function addSystemTranscript(text) {
  activeUserNode = null;
  activeTutorNode = null;
  const time = formatClock();
  transcriptData.push({ role: 'system', text, time });
  transcriptEmpty.classList.add('hidden');

  const el = document.createElement('p');
  el.className = 'turn-system';
  el.textContent = `${time} · ${text}`;
  transcriptList.appendChild(el);
  scrollTranscriptBottom();
  updateActionButtonsEnabled();
}

function createTurnElement(role, time, text, latencyMs) {
  const wrap = document.createElement('div');
  wrap.className = `turn turn-${role}`;

  const meta = document.createElement('div');
  meta.className = 'turn-meta';

  const who = document.createElement('span');
  who.className = 'turn-who';
  who.textContent = role === 'user' ? 'Bạn' : 'Tutor';
  meta.appendChild(who);

  const sep1 = document.createElement('span');
  sep1.textContent = '·';
  meta.appendChild(sep1);

  const timeSpan = document.createElement('span');
  timeSpan.className = 'mono';
  timeSpan.textContent = time;
  meta.appendChild(timeSpan);

  const latencySpan = document.createElement('span');
  latencySpan.className = 'mono turn-latency hidden';
  if (typeof latencyMs === 'number') {
    latencySpan.textContent = `· Trễ ${latencyMs} ms`;
    latencySpan.classList.remove('hidden');
  }
  meta.appendChild(latencySpan);

  const interruptedSpan = document.createElement('span');
  interruptedSpan.className = 'turn-interrupted hidden';
  interruptedSpan.textContent = '· Đã ngắt lời';
  meta.appendChild(interruptedSpan);

  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = text;

  wrap.append(meta, bubble);
  transcriptList.appendChild(wrap);
  return { wrap, bubble, latencySpan, interruptedSpan };
}

function scrollTranscriptBottom(force = false) {
  if (!force && !transcriptPinnedToBottom) return;
  if (force) transcriptPinnedToBottom = true;
  if (scrollFrameId !== null) return;
  scrollFrameId = window.requestAnimationFrame(() => {
    scrollFrameId = null;
    transcriptView.scrollTop = transcriptView.scrollHeight;
  });
}

function focusChatPanelOnMobile() {
  if (window.innerWidth >= 960 || !chatPanelEl) return;
  window.requestAnimationFrame(() => {
    chatPanelEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

function appendUserTranscript(chunk) {
  if (!chunk) return;
  activeTutorNode = null;
  lastActivityAt = Date.now();
  transcriptEmpty.classList.add('hidden');

  if (activeUserNode) {
    activeUserNode.record.text += chunk;
    activeUserNode.dom.bubble.textContent = activeUserNode.record.text;
  } else {
    const time = formatClock();
    const record = { role: 'user', text: chunk.trimStart(), time };
    transcriptData.push(record);
    const dom = createTurnElement('user', time, record.text);
    activeUserNode = { record, dom };
  }
  scrollTranscriptBottom();
  updateActionButtonsEnabled();
}

function appendTutorTranscript(chunk) {
  if (!chunk) return;
  activeUserNode = null;
  lastActivityAt = Date.now();
  transcriptEmpty.classList.add('hidden');

  if (activeTutorNode) {
    activeTutorNode.record.text += chunk;
    activeTutorNode.dom.bubble.textContent = activeTutorNode.record.text;
    if (
      activeTutorNode.record.latencyMs === undefined &&
      typeof currentTurnLatencyMs === 'number'
    ) {
      activeTutorNode.record.latencyMs = currentTurnLatencyMs;
      activeTutorNode.dom.latencySpan.textContent = `· Trễ ${currentTurnLatencyMs} ms`;
      activeTutorNode.dom.latencySpan.classList.remove('hidden');
    }
  } else {
    const time = formatClock();
    const record = {
      role: 'tutor',
      text: chunk.trimStart(),
      time,
      latencyMs: typeof currentTurnLatencyMs === 'number' ? currentTurnLatencyMs : undefined,
    };
    transcriptData.push(record);
    const dom = createTurnElement('tutor', time, record.text, record.latencyMs);
    activeTutorNode = { record, dom };
  }
  scrollTranscriptBottom();
  updateActionButtonsEnabled();
}

function markTutorInterrupted() {
  if (!activeTutorNode) return;
  activeTutorNode.record.interrupted = true;
  activeTutorNode.dom.interruptedSpan.classList.remove('hidden');
  activeTutorNode = null;
}

function startTutorMeter() {
  stopTutorMeter();
  tutorMeterTimerId = window.setInterval(() => {
    if (player) {
      updateMeter(tutorBars, tutorPct, rmsToLevel(player.getOutputRms()), 'active-tutor');
    }
  }, 80);
}

function stopTutorMeter() {
  if (tutorMeterTimerId !== null) {
    window.clearInterval(tutorMeterTimerId);
    tutorMeterTimerId = null;
  }
}

function startSessionTimer() {
  stopSessionTimer();
  durationSec = 0;
  durationLabel.textContent = '00:00';
  sessionTimerId = window.setInterval(() => {
    durationSec += 1;
    durationLabel.textContent = formatDuration(durationSec);

    if (player && player.isPlaying) {
      lastActivityAt = Date.now();
      lastNudgeWaitBaseAt = Date.now();
      idleBox.classList.add('hidden');
      return;
    }

    const nowMs = Date.now();
    if (nudgeInFlight && nowMs - nudgeSentAt > NUDGE_IN_FLIGHT_TIMEOUT_MS) {
      nudgeInFlight = false;
      lastNudgeWaitBaseAt = nowMs;
    }

    if (
      autoNudgeToggle.checked &&
      hasTutorFinishedTurn &&
      !isMuted &&
      isSetupReady &&
      ws &&
      ws.readyState === WebSocket.OPEN &&
      !tutorTurnActive &&
      !nudgeInFlight &&
      autoNudgeCount < MAX_AUTO_NUDGES
    ) {
      const waitSec = autoNudgeCount === 0 ? PAUSE_NUDGE_FIRST_SEC : PAUSE_NUDGE_SECOND_SEC;
      const silentSec = (nowMs - lastNudgeWaitBaseAt) / 1000;
      if (silentSec >= waitSec) {
        autoNudgeCount += 1;
        nudgeInFlight = true;
        nudgeSentAt = nowMs;
        lastActivityAt = nowMs;
        const nudgePrompt = buildPauseNudgePrompt(autoNudgeCount, activeSessionLang);
        ws.send(JSON.stringify({ realtimeInput: { text: nudgePrompt } }));
        addLog(
          'info',
          `Im lặng ${Math.floor(silentSec)}s — Tutor chủ động bắt chuyện tiếp (lần ${autoNudgeCount}/${MAX_AUTO_NUDGES}).`,
        );
      }
    }

    const idleSec = Math.floor((nowMs - lastActivityAt) / 1000);
    if (idleSec >= IDLE_WARN_SECONDS) {
      const remain = Math.max(0, IDLE_CLOSE_SECONDS - idleSec);
      idleMessage.textContent = `Không có hoạt động trong ${idleSec} giây. Kết nối sẽ tự đóng gọn sau ${remain}s để tránh server ngắt đột ngột.`;
      idleBox.classList.remove('hidden');
    } else {
      idleBox.classList.add('hidden');
    }

    if (idleSec >= IDLE_CLOSE_SECONDS) {
      stopSession({
        reason:
          'Đã tự đóng kết nối gọn do tắt mic hoặc im lặng lâu (tránh server ngắt sau ~120 giây). Chạm Bắt đầu để nối lại.',
      });
    }
  }, 1000);
}

function stopSessionTimer() {
  if (sessionTimerId !== null) {
    window.clearInterval(sessionTimerId);
    sessionTimerId = null;
  }
  idleBox.classList.add('hidden');
}

function friendlyError(rawMessage) {
  const detail = String(rawMessage || 'Lỗi không xác định');
  const lower = detail.toLowerCase();
  if (
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate_limit')
  ) {
    return {
      code: 'RESOURCE_EXHAUSTED',
      message: 'Đã chạm hạn mức tạm thời (429 / hết quota). Hãy chờ một lúc hoặc thử lại sau.',
      detail,
    };
  }
  if (
    lower.includes('403') ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key')
  ) {
    return {
      code: 'API_KEY_ERROR',
      message: 'Khóa Gemini API chưa hợp lệ hoặc bị từ chối quyền. Kiểm tra lại khóa đã dán.',
      detail,
    };
  }
  if (lower.includes('404') || lower.includes('not_found')) {
    return {
      code: 'NOT_FOUND',
      message: `Không tìm thấy model "${MODEL_NAME}" trên endpoint v1beta.`,
      detail,
    };
  }
  if (lower.includes('1007') || lower.includes('invalid_argument')) {
    return {
      code: 'INVALID_ARGUMENT',
      message: 'Cấu hình phiên Live không hợp lệ (1007).',
      detail,
    };
  }
  return {
    code: 'LIVE_ERROR',
    message: 'Không thể kết nối hoặc duy trì phiên Gemini Live.',
    detail,
  };
}

async function teardownCapture() {
  if (workletNode) {
    workletNode.port.onmessage = null;
    try {
      workletNode.disconnect();
    } catch {
      // Bỏ qua
    }
    workletNode = null;
  }
  if (sourceNode) {
    try {
      sourceNode.disconnect();
    } catch {
      // Bỏ qua
    }
    sourceNode = null;
  }
  if (micStream) {
    for (const track of micStream.getTracks()) {
      track.stop();
    }
    micStream = null;
  }
  if (inputCtx && inputCtx.state !== 'closed') {
    try {
      await inputCtx.close();
    } catch {
      // Bỏ qua
    }
  }
  inputCtx = null;
  updateMeter(micBars, micPct, 0, 'active-mic');
}

async function setupCapture() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Trình duyệt này không hỗ trợ getUserMedia (cần HTTPS hoặc localhost).');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
  });
  micStream = stream;

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  try {
    inputCtx = new AudioCtx({ sampleRate: 16000 });
  } catch {
    inputCtx = new AudioCtx();
  }

  if (inputCtx.state === 'suspended') {
    await inputCtx.resume();
  }
  if (!inputCtx.audioWorklet) {
    throw new Error('Trình duyệt này không hỗ trợ AudioWorklet.');
  }

  await inputCtx.audioWorklet.addModule('./pcm-capture-worklet.js');

  sourceNode = inputCtx.createMediaStreamSource(stream);
  workletNode = new AudioWorkletNode(inputCtx, 'pcm-capture-processor', {
    numberOfInputs: 1,
    numberOfOutputs: 0,
  });
  workletNode.port.postMessage({ type: 'mute', value: isMuted });

  workletNode.port.onmessage = (event) => {
    const rms = event.data && typeof event.data.rms === 'number' ? event.data.rms : 0;
    const nowPerf = performance.now();
    if (nowPerf - lastMeterUpdateAt > 80) {
      lastMeterUpdateAt = nowPerf;
      updateMeter(micBars, micPct, isMuted ? 0 : rmsToLevel(rms), 'active-mic');
    }

    if (isMuted || !isSetupReady || !ws || ws.readyState !== WebSocket.OPEN) {
      return;
    }

    if (rms >= SPEECH_RMS_THRESHOLD) {
      const nowMs = Date.now();
      lastActivityAt = nowMs;
      // Chỉ cập nhật mốc dứt lời khi Tutor không nói và đã qua khoảng lặng ngắn chống vọng loa
      const pastEchoCooldown = nowMs - lastTutorEndedAt > ECHO_COOLDOWN_MS;
      if (!tutorTurnActive && !(player && player.isPlaying) && pastEchoCooldown) {
        userLastSpokeAt = nowMs;
        lastNudgeWaitBaseAt = nowMs;
        autoNudgeCount = 0;
        nudgeInFlight = false;
      }
    }

    if (event.data && event.data.pcm) {
      const base64 = arrayBufferToBase64(event.data.pcm);
      ws.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              mimeType: 'audio/pcm;rate=16000',
              data: base64,
            },
          },
        }),
      );
    }
  };

  sourceNode.connect(workletNode);
  const outRate = player ? player.sampleRate : 0;
  sampleRates = { inRate: inputCtx.sampleRate, outRate };
  addLog(
    'info',
    `AudioWorklet sẵn sàng · Mic ${inputCtx.sampleRate}Hz → PCM 16kHz · Loa ${outRate || 24000}Hz`,
  );
}

function handleServerPayload(msg) {
  if (!msg || typeof msg !== 'object') return;

  if (msg.error) {
    const errText = msg.error.message || JSON.stringify(msg.error);
    const formatted = friendlyError(errText);
    showError(formatted.code, formatted.message);
    addLog('error', `[${formatted.code}] ${formatted.message} (${formatted.detail})`);
    stopSession({ keepError: true });
    return;
  }

  if (msg.setupComplete || msg.setup_complete) {
    isSetupReady = true;
    lastActivityAt = Date.now();
    setStatus(isMuted ? 'muted' : 'listening');
    addLog(
      'info',
      `Phiên Gemini Live sẵn sàng (setupComplete) · ${MODEL_NAME} · ${LANG_META[activeSessionLang].name} · giọng ${voiceSelect.value} · trình độ=${activeSessionLevel} · ${END_OF_SPEECH_SENSITIVITY} · silenceDurationMs=${activeSessionSilenceMs}ms`,
    );
    addSystemTranscript(
      `Đã kết nối thẳng tới Gemini Live API (${LANG_META[activeSessionLang].name}). Tutor đang chào mở đầu chậm rãi để nắm trình độ của bạn.`,
    );
    if (ws && ws.readyState === WebSocket.OPEN) {
      const openingPrompt = buildOpeningPrompt(activeSessionLevel, activeSessionLang);
      ws.send(JSON.stringify({ realtimeInput: { text: openingPrompt } }));
      addLog(
        'info',
        `Đã gửi lời nhắc mở đầu gia sư (${activeSessionLang}, trình độ=${activeSessionLevel}).`,
      );
    }
    focusChatPanelOnMobile();
    scrollTranscriptBottom(true);
    return;
  }

  const goAway = msg.goAway || msg.go_away;
  if (goAway) {
    const timeLeft = goAway.timeLeft || goAway.time_left || '';
    addLog('warn', `Server báo sắp ngắt kết nối (GoAway${timeLeft ? `: còn ${timeLeft}` : ''}).`);
    addSystemTranscript('Phiên sắp tới giới hạn thời lượng WebSocket (Bước 3 sẽ tự nối tiếp).');
  }

  const content = msg.serverContent || msg.server_content;
  if (!content) return;

  const inputTrans = content.inputTranscription || content.input_transcription;
  if (inputTrans && inputTrans.text) {
    autoNudgeCount = 0;
    nudgeInFlight = false;
    lastNudgeWaitBaseAt = Date.now();
    appendUserTranscript(inputTrans.text);
  }

  const outputTrans = content.outputTranscription || content.output_transcription;
  if (outputTrans && outputTrans.text) {
    if (!tutorTurnActive) {
      tutorTurnActive = true;
      turnCount += 1;
    }
    appendTutorTranscript(outputTrans.text);
  }

  const modelTurn = content.modelTurn || content.model_turn;
  const parts = modelTurn && Array.isArray(modelTurn.parts) ? modelTurn.parts : [];
  for (const part of parts) {
    const inlineData = part.inlineData || part.inline_data;
    if (inlineData && inlineData.data) {
      lastActivityAt = Date.now();
      if (!tutorTurnActive) {
        tutorTurnActive = true;
        turnCount += 1;
      }
      if (!latencyLoggedForTurn) {
        latencyLoggedForTurn = true;
        const spokeAt = userLastSpokeAt;
        userLastSpokeAt = null;
        if (spokeAt !== null) {
          const delta = Math.round(Date.now() - spokeAt);
          if (delta >= 0 && delta < 30000) {
            currentTurnLatencyMs = delta;
            addLog('info', `Độ trễ lượt #${turnCount} (dứt lời → audio đầu tiên): ${delta} ms`);
          } else {
            addLog('warn', `Không đo được độ trễ lượt #${turnCount} (giá trị vượt ngưỡng: ${delta} ms).`);
          }
        } else {
          addLog('info', `Không đo được độ trễ lượt #${turnCount} (chưa có mốc dứt lời trước lượt Tutor).`);
        }
      }
      if (player) {
        player.enqueueBase64Pcm(inlineData.data, inlineData.mimeType || inlineData.mime_type);
      }
    }
  }

  if (content.interrupted) {
    const stoppedChunks = player ? player.stopAll() : 0;
    markTutorInterrupted();
    tutorTurnActive = false;
    latencyLoggedForTurn = false;
    currentTurnLatencyMs = null;
    nudgeInFlight = false;
    const nowMs = Date.now();
    lastTutorEndedAt = nowMs;
    lastNudgeWaitBaseAt = nowMs;
    addLog(
      'warn',
      `Server báo interrupted (ngắt lời) · đã dừng và xóa ${stoppedChunks} mảnh audio đang chờ.`,
    );
  }

  if (content.turnComplete || content.turn_complete) {
    addLog('info', `Kết thúc lượt Tutor #${turnCount || 1}.`);
    activeUserNode = null;
    activeTutorNode = null;
    currentTurnLatencyMs = null;
    tutorTurnActive = false;
    latencyLoggedForTurn = false;
    userLastSpokeAt = null;
    hasTutorFinishedTurn = true;
    nudgeInFlight = false;
    const nowMs = Date.now();
    lastTutorEndedAt = nowMs;
    lastNudgeWaitBaseAt = nowMs;
  }
}

async function stopSession(options = {}) {
  if (isStopping) return;
  isStopping = true;

  stopSessionTimer();
  stopTutorMeter();

  const currentWs = ws;
  ws = null;
  isSetupReady = false;

  if (currentWs) {
    try {
      if (currentWs.readyState === WebSocket.OPEN || currentWs.readyState === WebSocket.CONNECTING) {
        currentWs.close(1000, 'stopped_by_user');
      }
    } catch {
      // Bỏ qua lỗi đóng
    }
  }

  await teardownCapture();
  if (player) {
    await player.dispose();
    player = null;
  }

  isMuted = false;
  muteBtn.textContent = 'Tắt mic';
  muteBtn.classList.remove('is-muted');
  activeUserNode = null;
  activeTutorNode = null;
  currentTurnLatencyMs = null;
  userLastSpokeAt = null;
  tutorTurnActive = false;
  latencyLoggedForTurn = false;
  lastTutorEndedAt = 0;
  hasTutorFinishedTurn = false;
  autoNudgeCount = 0;
  nudgeInFlight = false;
  nudgeSentAt = 0;
  lastNudgeWaitBaseAt = 0;

  if (options.keepError) {
    setStatus('error');
  } else {
    clearError();
    setStatus('idle');
  }

  if (options.reason) {
    addLog('info', options.reason);
    addSystemTranscript(options.reason);
  }

  isStopping = false;
}

async function startSession() {
  if (ws || connState === 'connecting') return;

  const apiKey = apiKeyInput.value.trim();
  if (!apiKey) {
    showError('MISSING_KEY', 'Hãy dán Gemini API key vào ô phía trên trước khi bấm Bắt đầu.');
    apiKeyInput.focus();
    return;
  }

  try {
    localStorage.setItem(KEY_STORAGE, apiKey);
  } catch {
    // Bỏ qua lỗi bộ nhớ
  }

  clearError();
  isSetupReady = false;
  turnCount = 0;
  userLastSpokeAt = null;
  tutorTurnActive = false;
  latencyLoggedForTurn = false;
  currentTurnLatencyMs = null;
  lastTutorEndedAt = 0;
  hasTutorFinishedTurn = false;
  autoNudgeCount = 0;
  nudgeInFlight = false;
  nudgeSentAt = 0;
  lastNudgeWaitBaseAt = Date.now();
  lastActivityAt = Date.now();
  messageQueue = Promise.resolve();

  const silenceMs = getSelectedSilenceMs();
  const level = levelSelect.value || 'auto';
  const lang = currentLang === 'zh' ? 'zh' : 'en';
  activeSessionSilenceMs = silenceMs;
  activeSessionLevel = level;
  activeSessionLang = lang;

  setStatus('connecting');
  addLog(
    'info',
    `Bắt đầu nối WebSocket thẳng tới Google (${MODEL_NAME}, ${LANG_META[lang].name}, giọng ${voiceSelect.value}, trình độ=${level}, chờ ngừng nói ${silenceMs}ms, tự bắt chuyện=${autoNudgeToggle.checked ? 'bật' : 'tắt'})...`,
  );

  try {
    player = new PcmStreamPlayer({
      onPlaying: () => {
        if (connState !== 'idle' && connState !== 'error') {
          setStatus('speaking');
        }
      },
      onIdle: () => {
        const nowMs = Date.now();
        lastTutorEndedAt = nowMs;
        lastNudgeWaitBaseAt = nowMs;
        if (connState === 'speaking') {
          setStatus(isMuted ? 'muted' : 'listening');
        }
      },
    });
    await player.resume();
    await setupCapture();

    const socketUrl = `${WS_ENDPOINT}?key=${encodeURIComponent(apiKey)}`;
    const socket = new WebSocket(socketUrl);
    ws = socket;

    socket.onopen = () => {
      addLog('info', 'Đã mở WebSocket thẳng tới generativelanguage.googleapis.com (v1beta).');
      const setupPayload = {
        setup: {
          model: `models/${MODEL_NAME}`,
          generationConfig: {
            responseModalities: ['AUDIO'],
            thinkingConfig: {
              thinkingLevel: 'MINIMAL',
            },
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: voiceSelect.value,
                },
              },
            },
          },
          realtimeInputConfig: {
            automaticActivityDetection: {
              disabled: false,
              endOfSpeechSensitivity: END_OF_SPEECH_SENSITIVITY,
              silenceDurationMs: silenceMs,
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: {
            parts: [{ text: buildTutorSystemInstruction(level, lang) }],
          },
        },
      };
      addLog(
        'info',
        `Cấu hình VAD gửi server: endOfSpeechSensitivity=${END_OF_SPEECH_SENSITIVITY}, silenceDurationMs=${silenceMs}ms (tự động, gửi audio liên tục kể cả lúc im lặng, vẫn cho nói chen).`,
      );
      socket.send(JSON.stringify(setupPayload));
      startSessionTimer();
    };

    socket.onmessage = (event) => {
      // Xếp hàng giải mã Blob để giữ đúng thứ tự các mảnh âm thanh
      messageQueue = messageQueue
        .then(async () => {
          const text =
            event.data instanceof Blob ? await event.data.text() : String(event.data || '');
          if (!text) return;
          const parsed = JSON.parse(text);
          handleServerPayload(parsed);
        })
        .catch((err) => {
          addLog('warn', `Không đọc được gói tin từ server: ${err.message || err}`);
        });
    };

    socket.onerror = () => {
      addLog('error', 'WebSocket gặp lỗi kết nối tới Gemini Live API.');
      showError(
        'WS_ERROR',
        'Không thể nối WebSocket thẳng tới Gemini Live API. Kiểm tra mạng, khóa API và hạn mức.',
      );
      stopSession({ keepError: true });
    };

    socket.onclose = (ev) => {
      const reason = ev.reason || 'không có lý do';
      const userInitiated = isStopping || ws !== socket;
      const suffix = userInitiated ? ' · do người dùng dừng' : '';
      addLog(
        ev.code === 1000 ? 'info' : 'warn',
        `WebSocket Gemini đóng (mã ${ev.code}, lý do: "${reason}"${suffix}).`,
      );
      if (ws === socket && !isStopping) {
        if (ev.code === 1011 || ev.code === 1007 || ev.code === 1008) {
          const formatted = friendlyError(`(${ev.code}) ${reason}`);
          showError(formatted.code, formatted.message);
          stopSession({ keepError: true });
        } else {
          stopSession({
            reason: `WebSocket đã đóng (mã ${ev.code}, lý do: "${reason}"). Chạm Bắt đầu để nối lại.`,
          });
        }
      }
    };
  } catch (err) {
    const message = err && err.message ? err.message : 'Không thể mở micro hoặc kết nối.';
    showError('MIC_OR_INIT_ERROR', message);
    addLog('error', message);
    await stopSession({ keepError: true });
  }
}

function toggleMute() {
  if (!ws) return;
  isMuted = !isMuted;
  if (workletNode) {
    workletNode.port.postMessage({ type: 'mute', value: isMuted });
  }
  if (isMuted) {
    muteBtn.textContent = 'Bật mic';
    muteBtn.classList.add('is-muted');
    updateMeter(micBars, micPct, 0, 'active-mic');
    if (connState !== 'speaking') setStatus('muted');
    addLog('info', 'Đã tắt mic (ngừng gửi audio lên Google).');
  } else {
    muteBtn.textContent = 'Tắt mic';
    muteBtn.classList.remove('is-muted');
    const nowMs = Date.now();
    lastActivityAt = nowMs;
    lastNudgeWaitBaseAt = nowMs;
    autoNudgeCount = 0;
    nudgeInFlight = false;
    idleBox.classList.add('hidden');
    if (connState !== 'speaking') setStatus('listening');
    addLog('info', 'Đã bật lại mic.');
  }
}

// Khôi phục micro & AudioContext khi quay lại từ chế độ khóa màn hình (iOS Safari)
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  if (!ws || ws.readyState !== WebSocket.OPEN) return;

  addLog('info', 'Quay lại màn hình app — đang kiểm tra micro và AudioContext...');
  if (player) {
    try {
      await player.resume();
    } catch {
      addLog('warn', 'AudioContext phát bị treo, đang thử khôi phục...');
    }
  }

  const track = micStream ? micStream.getAudioTracks()[0] : null;
  let needsRebuild =
    !track || track.readyState !== 'live' || !inputCtx || inputCtx.state === 'closed';

  if (!needsRebuild && inputCtx && inputCtx.state === 'suspended') {
    try {
      await inputCtx.resume();
      if (inputCtx.state === 'suspended') needsRebuild = true;
    } catch {
      needsRebuild = true;
    }
  }

  if (needsRebuild) {
    addLog('warn', 'Mic hoặc AudioContext bị treo sau khi khóa màn hình — tạo lại hoàn toàn...');
    try {
      await teardownCapture();
      await setupCapture();
    } catch (err) {
      const msg = err && err.message ? err.message : 'Không khôi phục được micro.';
      addLog('error', `Lỗi khôi phục micro: ${msg}`);
      showError('MIC_RECOVERY_FAILED', `${msg} Hãy bấm Bắt đầu lại.`);
      await stopSession({ keepError: true });
    }
  } else {
    addLog('info', 'Micro và AudioContext vẫn hoạt động bình thường.');
  }
});

// Checklist (localStorage)
function loadChecklist() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(CHECKLIST_STORAGE) || '{}');
  } catch {
    saved = {};
  }

  const updateCount = () => {
    const done = CHECKLIST_ITEMS.filter((item) => Boolean(saved[item.id])).length;
    checklistCountEl.textContent = `${done}/${CHECKLIST_ITEMS.length}`;
  };

  for (const item of CHECKLIST_ITEMS) {
    const li = document.createElement('li');
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = Boolean(saved[item.id]);

    const span = document.createElement('span');
    span.textContent = item.label;
    if (checkbox.checked) span.className = 'done';

    if (item.note) {
      const note = document.createElement('span');
      note.className = 'item-note';
      note.textContent = item.note;
      span.appendChild(note);
    }

    checkbox.addEventListener('change', () => {
      saved[item.id] = checkbox.checked;
      span.classList.toggle('done', checkbox.checked);
      try {
        localStorage.setItem(CHECKLIST_STORAGE, JSON.stringify(saved));
      } catch {
        // Bỏ qua
      }
      updateCount();
    });

    label.append(checkbox, span);
    li.appendChild(label);
    checklistEl.appendChild(li);
  }

  updateCount();
}

// Install / Add to Home Screen
function renderInstallModal() {
  installModalBody.textContent = '';

  if (deferredPrompt) {
    const p = document.createElement('p');
    p.textContent =
      'Cài Gia sư ngoại ngữ AI lên màn hình chính để mở toàn màn hình, giữ ổn định dữ liệu và thao tác gọn hơn trên điện thoại.';
    installModalBody.appendChild(p);
    installNativeBtn.classList.remove('hidden');
  } else if (isIos) {
    installNativeBtn.classList.add('hidden');
    const p1 = document.createElement('p');
    p1.textContent = 'Trên iPhone / iPad (Safari), hãy làm theo 2 bước:';
    const ol = document.createElement('ol');
    const li1 = document.createElement('li');
    li1.textContent = 'Bấm biểu tượng Chia sẻ ở thanh dưới của Safari.';
    const li2 = document.createElement('li');
    li2.textContent = 'Chọn "Thêm vào MH chính" rồi bấm Thêm.';
    ol.append(li1, li2);
    const p2 = document.createElement('p');
    p2.className = 'small muted';
    p2.textContent =
      'Lưu ý iOS: app ở màn hình chính có bộ nhớ riêng tách khỏi Safari. Hãy thêm vào màn hình chính TRƯỚC rồi mới nhập API key và hồ sơ bên trong app đó, và sao lưu định kỳ.';
    installModalBody.append(p1, ol, p2);
  } else {
    installNativeBtn.classList.add('hidden');
    const p = document.createElement('p');
    p.textContent =
      'Mở menu trình duyệt (biểu tượng 3 chấm) và chọn "Cài đặt ứng dụng" hoặc "Thêm vào màn hình chính". Trên iPhone/iPad hãy mở bằng Safari.';
    installModalBody.appendChild(p);
  }
}

if (isStandalone) {
  installBtn.classList.add('hidden');
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredPrompt = event;
});

window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  installBtn.classList.add('hidden');
  installModal.classList.add('hidden');
});

function populateLevelOptions(lang) {
  const options = LEVEL_OPTIONS_BY_LANG[lang] || LEVEL_OPTIONS_BY_LANG.en;
  levelSelect.textContent = '';
  for (const opt of options) {
    const el = document.createElement('option');
    el.value = opt.value;
    el.textContent = opt.label;
    levelSelect.appendChild(el);
  }
  let savedLevel = 'auto';
  try {
    const candidate = localStorage.getItem(LANG_META[lang].levelStorageKey);
    if (candidate && ['auto', 'beginner', 'elementary', 'intermediate'].includes(candidate)) {
      savedLevel = candidate;
    }
  } catch {
    savedLevel = 'auto';
  }
  levelSelect.value = savedLevel;
}

function refreshChecklistLabelsForLang(lang) {
  const meta = LANG_META[lang] || LANG_META.en;
  const items = checklistEl.querySelectorAll('li');
  CHECKLIST_ITEMS.forEach((item, idx) => {
    const li = items[idx];
    if (!li) return;
    const span = li.querySelector('label > span');
    if (!span) return;
    let nextText = item.label;
    if (item.id === 'final-sounds') nextText = meta.pronChecklist;
    if (item.id === 'code-switch') nextText = meta.codeSwitchChecklist;
    if (span.firstChild) {
      span.firstChild.textContent = nextText;
    }
  });
}

function updateRecentLangTags() {
  let savedLang = null;
  try {
    savedLang = localStorage.getItem(LANG_STORAGE);
  } catch {
    savedLang = null;
  }
  recentEnTag.classList.toggle('hidden', savedLang !== 'en');
  recentZhTag.classList.toggle('hidden', savedLang !== 'zh');
}

function selectLanguage(lang) {
  const nextLang = lang === 'zh' ? 'zh' : 'en';
  const changed = currentLang !== null && currentLang !== nextLang;
  currentLang = nextLang;
  activeSessionLang = nextLang;
  try {
    localStorage.setItem(LANG_STORAGE, nextLang);
  } catch {
    // Bỏ qua
  }

  const meta = LANG_META[nextLang];
  brandEl.textContent = meta.brand;
  workspaceSubtitleEl.textContent = meta.subtitle;
  transcriptEmptyDesc.textContent = meta.emptyDesc;
  populateLevelOptions(nextLang);
  refreshChecklistLabelsForLang(nextLang);

  languagePickerEl.classList.add('hidden');
  workspaceEl.classList.remove('hidden');
  controlBarEl.classList.remove('hidden');
  changeLangBtn.classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'auto' });

  if (changed && transcriptData.length > 0) {
    addSystemTranscript(`Đã chuyển sang ${meta.brand}.`);
  }
  updateRecentLangTags();
  setStatus(connState);
}

function showLanguagePicker() {
  if (ws || connState === 'connecting') return;
  currentLang = null;
  brandEl.textContent = 'Gia sư ngoại ngữ AI';
  workspaceEl.classList.add('hidden');
  controlBarEl.classList.add('hidden');
  changeLangBtn.classList.add('hidden');
  languagePickerEl.classList.remove('hidden');
  updateRecentLangTags();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

// Event listeners
try {
  const savedKey = localStorage.getItem(KEY_STORAGE);
  if (savedKey) apiKeyInput.value = savedKey;
  const savedVoice = localStorage.getItem(VOICE_STORAGE);
  if (savedVoice) voiceSelect.value = savedVoice;
  const savedSilenceMs = localStorage.getItem(SILENCE_MS_STORAGE);
  if (savedSilenceMs !== null) {
    updateSilenceDisplay(savedSilenceMs);
  } else {
    updateSilenceDisplay(DEFAULT_SILENCE_MS);
  }
  const savedAutoNudge = localStorage.getItem(AUTO_NUDGE_STORAGE);
  if (savedAutoNudge !== null) {
    autoNudgeToggle.checked = savedAutoNudge === 'true';
  }
} catch {
  updateSilenceDisplay(DEFAULT_SILENCE_MS);
}

pickEnBtn.addEventListener('click', () => selectLanguage('en'));
pickZhBtn.addEventListener('click', () => selectLanguage('zh'));
changeLangBtn.addEventListener('click', showLanguagePicker);

apiKeyInput.addEventListener('input', () => {
  try {
    localStorage.setItem(KEY_STORAGE, apiKeyInput.value.trim());
  } catch {
    // Bỏ qua
  }
});

toggleKeyBtn.addEventListener('click', () => {
  const show = apiKeyInput.type === 'password';
  apiKeyInput.type = show ? 'text' : 'password';
  toggleKeyBtn.textContent = show ? 'Ẩn' : 'Hiện';
});

clearKeyBtn.addEventListener('click', () => {
  apiKeyInput.value = '';
  try {
    localStorage.removeItem(KEY_STORAGE);
  } catch {
    // Bỏ qua
  }
});

voiceSelect.addEventListener('change', () => {
  try {
    localStorage.setItem(VOICE_STORAGE, voiceSelect.value);
  } catch {
    // Bỏ qua
  }
});

levelSelect.addEventListener('change', () => {
  const lang = currentLang === 'zh' ? 'zh' : 'en';
  try {
    localStorage.setItem(LANG_META[lang].levelStorageKey, levelSelect.value);
  } catch {
    // Bỏ qua
  }
});

silenceSlider.addEventListener('input', () => {
  const ms = updateSilenceDisplay(getSelectedSilenceMs());
  try {
    localStorage.setItem(SILENCE_MS_STORAGE, String(ms));
  } catch {
    // Bỏ qua
  }
});

autoNudgeToggle.addEventListener('change', () => {
  lastNudgeWaitBaseAt = Date.now();
  autoNudgeCount = 0;
  try {
    localStorage.setItem(AUTO_NUDGE_STORAGE, String(autoNudgeToggle.checked));
  } catch {
    // Bỏ qua
  }
});

function sendQuickCoachPrompt(label, promptText) {
  if (!ws || ws.readyState !== WebSocket.OPEN || !isSetupReady) return;
  activeUserNode = null;
  activeTutorNode = null;
  const nowMs = Date.now();
  lastActivityAt = nowMs;
  userLastSpokeAt = nowMs;
  lastNudgeWaitBaseAt = nowMs;
  autoNudgeCount = 0;
  nudgeInFlight = false;
  tutorTurnActive = false;
  latencyLoggedForTurn = false;
  idleBox.classList.add('hidden');

  const time = formatClock();
  const display = `(Yêu cầu nhanh) ${label}`;
  transcriptData.push({ role: 'user', text: display, time });
  transcriptEmpty.classList.add('hidden');
  createTurnElement('user', time, display);
  scrollTranscriptBottom(true);
  updateActionButtonsEnabled();

  ws.send(JSON.stringify({ realtimeInput: { text: promptText } }));
  addLog('info', `Đã gửi yêu cầu gia sư nhanh: ${label}`);
}

qaSlowerBtn.addEventListener('click', () => {
  const prompts = buildQuickCoachPrompts(activeSessionLang);
  sendQuickCoachPrompt('Nói chậm hơn', prompts.slower);
});

qaFixBtn.addEventListener('click', () => {
  const prompts = buildQuickCoachPrompts(activeSessionLang);
  sendQuickCoachPrompt('Sửa câu vừa rồi', prompts.fix);
});

qaViBtn.addEventListener('click', () => {
  const prompts = buildQuickCoachPrompts(activeSessionLang);
  sendQuickCoachPrompt('Giải thích tiếng Việt', prompts.vi);
});

startStopBtn.addEventListener('click', () => {
  if (ws || connState === 'connecting') {
    stopSession({ reason: 'Bạn đã dừng phiên.' });
  } else {
    startSession();
  }
});

headerStopBtn.addEventListener('click', () => {
  if (ws || connState === 'connecting') {
    stopSession({ reason: 'Bạn đã dừng phiên.' });
  }
});

transcriptView.addEventListener(
  'scroll',
  () => {
    const gap =
      transcriptView.scrollHeight - transcriptView.scrollTop - transcriptView.clientHeight;
    transcriptPinnedToBottom = gap < 64;
  },
  { passive: true },
);

muteBtn.addEventListener('click', toggleMute);

textInput.addEventListener('input', () => {
  sendTextBtn.disabled = !isSetupReady || !textInput.value.trim();
});

textForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const trimmed = textInput.value.trim();
  if (!trimmed || !ws || ws.readyState !== WebSocket.OPEN || !isSetupReady) return;

  activeUserNode = null;
  activeTutorNode = null;
  const nowMs = Date.now();
  lastActivityAt = nowMs;
  userLastSpokeAt = nowMs;
  lastNudgeWaitBaseAt = nowMs;
  autoNudgeCount = 0;
  nudgeInFlight = false;
  tutorTurnActive = false;
  latencyLoggedForTurn = false;
  idleBox.classList.add('hidden');

  const time = formatClock();
  transcriptData.push({ role: 'user', text: trimmed, time });
  transcriptEmpty.classList.add('hidden');
  createTurnElement('user', time, trimmed);
  scrollTranscriptBottom(true);
  updateActionButtonsEnabled();

  ws.send(JSON.stringify({ realtimeInput: { text: trimmed } }));
  textInput.value = '';
  sendTextBtn.disabled = true;
});

tabTranscript.addEventListener('click', () => {
  tabTranscript.classList.add('active');
  tabTranscript.setAttribute('aria-selected', 'true');
  tabLogs.classList.remove('active');
  tabLogs.setAttribute('aria-selected', 'false');
  transcriptView.classList.remove('hidden');
  quickActionsEl.classList.remove('hidden');
  textForm.classList.remove('hidden');
  logsView.classList.add('hidden');
  scrollTranscriptBottom(true);
});

tabLogs.addEventListener('click', () => {
  tabLogs.classList.add('active');
  tabLogs.setAttribute('aria-selected', 'true');
  tabTranscript.classList.remove('active');
  tabTranscript.setAttribute('aria-selected', 'false');
  logsView.classList.remove('hidden');
  transcriptView.classList.add('hidden');
  quickActionsEl.classList.add('hidden');
  textForm.classList.add('hidden');
});

copyBtn.addEventListener('click', async () => {
  const lines = [
    '=== Gia sư ngoại ngữ AI (Bước 2 · GitHub Pages) ===',
    `Ngôn ngữ: ${LANG_META[activeSessionLang].name} · Model: ${MODEL_NAME} · Kết nối trực tiếp WebSocket · Mic ${sampleRates.inRate || 0}Hz · Loa ${sampleRates.outRate || 0}Hz`,
    `Trình độ phiên: ${activeSessionLevel} · VAD: ${END_OF_SPEECH_SENSITIVITY} · silenceDurationMs=${activeSessionSilenceMs}ms (cài đặt hiện tại: ${getSelectedSilenceMs()}ms)`,
    '',
    '--- Hội thoại ---',
    ...transcriptData.map((item) => {
      const who = item.role === 'user' ? 'Bạn' : item.role === 'tutor' ? 'Tutor' : 'Hệ thống';
      const lat = typeof item.latencyMs === 'number' ? ` [trễ ${item.latencyMs}ms]` : '';
      const intr = item.interrupted ? ' [ngắt lời]' : '';
      return `[${item.time}] ${who}${lat}${intr}: ${item.text}`;
    }),
    '',
    '--- Nhật ký kỹ thuật ---',
    ...logsData.map((l) => `[${l.time}] [${l.level.toUpperCase()}] ${l.message}`),
  ];

  try {
    await navigator.clipboard.writeText(lines.join('\n'));
    const prev = copyBtn.textContent;
    copyBtn.textContent = 'Đã chép';
    window.setTimeout(() => {
      copyBtn.textContent = prev;
    }, 1800);
  } catch {
    addLog('warn', 'Không sao chép được vào clipboard trên trình duyệt này.');
  }
});

clearLogsBtn.addEventListener('click', () => {
  transcriptData.length = 0;
  logsData.length = 0;
  transcriptList.textContent = '';
  logsList.textContent = '';
  activeUserNode = null;
  activeTutorNode = null;
  transcriptEmpty.classList.remove('hidden');
  logsEmpty.classList.remove('hidden');
  updateActionButtonsEnabled();
});

installBtn.addEventListener('click', async () => {
  if (deferredPrompt) {
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') deferredPrompt = null;
    return;
  }
  renderInstallModal();
  installModal.classList.remove('hidden');
});

installNativeBtn.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  await deferredPrompt.prompt();
  const choice = await deferredPrompt.userChoice;
  if (choice.outcome === 'accepted') {
    deferredPrompt = null;
    installModal.classList.add('hidden');
  }
});

closeModalBtn.addEventListener('click', () => installModal.classList.add('hidden'));
installOkBtn.addEventListener('click', () => installModal.classList.add('hidden'));
installModal.addEventListener('click', (event) => {
  if (event.target === installModal) installModal.classList.add('hidden');
});

window.addEventListener('beforeunload', () => {
  if (ws) {
    try {
      ws.close(1000, 'page_unload');
    } catch {
      // Bỏ qua
    }
  }
});

loadChecklist();
updateRecentLangTags();
setStatus('idle');
