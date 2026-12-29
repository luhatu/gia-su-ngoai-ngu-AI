/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Send,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { InstallModal } from './components/InstallModal';
import { PcmStreamPlayer, arrayBufferToBase64 } from './lib/audio';

type ConnectionState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'speaking'
  | 'muted'
  | 'error';

interface TranscriptEntry {
  id: string;
  role: 'user' | 'tutor' | 'system';
  text: string;
  time: string;
  latencyMs?: number;
  interrupted?: boolean;
}

interface LogEntry {
  id: string;
  time: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

interface ChecklistItem {
  id: string;
  label: string;
  note?: string;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const VOICE_OPTIONS = [
  { id: 'Zephyr', label: 'Zephyr (ấm, tự nhiên)' },
  { id: 'Puck', label: 'Puck (nhẹ nhàng)' },
  { id: 'Kore', label: 'Kore (rõ ràng)' },
  { id: 'Aoede', label: 'Aoede (trầm ấm)' },
  { id: 'Charon', label: 'Charon (điềm tĩnh)' },
  { id: 'Fenrir', label: 'Fenrir (mạnh mẽ)' },
];

const CHECKLIST_ITEMS: ChecklistItem[] = [
  { id: 'five-min', label: 'Nói chuyện liên tục 5 phút trên điện thoại' },
  { id: 'barge-in', label: 'Ngắt lời được khi Tutor đang nói' },
  { id: 'no-echo', label: 'Không tự nghe tiếng loa của chính mình' },
  { id: 'ios-lock', label: 'Khóa rồi mở lại màn hình không bị chết mic' },
  {
    id: 'final-sounds',
    label: 'Thử nuốt âm cuối (/s/, /t/, /d/) xem Tutor có nhận ra',
    note: 'Giả thuyết cần kiểm chứng thực tế',
  },
  { id: 'code-switch', label: 'Thử trộn tiếng Anh và tiếng Việt trong một câu' },
  { id: 'idle-pause', label: 'Thử ngừng lâu giữa câu / tắt mic quá 120 giây' },
  { id: 'error-ux', label: 'Lỗi kết nối hoặc hết hạn mức hiện rõ ràng' },
];

const CHECKLIST_STORAGE_KEY = 'giasu_step1_checklist_v1';
const VOICE_STORAGE_KEY = 'giasu_step1_voice_v1';
const IDLE_CLOSE_SECONDS = 115; // Close cleanly right before ~120s server timeout
const IDLE_WARN_SECONDS = 90;
const SPEECH_RMS_THRESHOLD = 0.02;

function formatClock(date = new Date()): string {
  return date.toLocaleTimeString('vi-VN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function rmsToLevel(rms: number): number {
  if (rms <= 0.002) return 0;
  return Math.min(12, Math.max(1, Math.round(rms * 42)));
}

function LevelMeter({ label, level, tone }: { label: string; level: number; tone: 'teal' | 'slate' }) {
  const bars = Array.from({ length: 12 }, (_, idx) => idx);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs text-slate-600">
        <span>{label}</span>
        <span className="font-mono tabular-nums text-slate-400">
          {Math.round((level / 12) * 100)}%
        </span>
      </div>
      <div className="grid grid-cols-12 gap-1" aria-hidden="true">
        {bars.map((idx) => {
          const active = idx < level;
          const activeColor = tone === 'teal' ? 'bg-teal-600' : 'bg-slate-700';
          return (
            <div
              key={idx}
              className={`h-2 rounded-xs transition-colors duration-75 ${
                active ? activeColor : 'bg-slate-200/80'
              }`}
            />
          );
        })}
      </div>
    </div>
  );
}

export default function App() {
  const [connState, setConnState] = useState<ConnectionState>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [selectedVoice, setSelectedVoice] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(VOICE_STORAGE_KEY);
      if (saved && VOICE_OPTIONS.some((v) => v.id === saved)) return saved;
    } catch {
      // Ignore storage access errors.
    }
    return 'Zephyr';
  });
  const [activeTab, setActiveTab] = useState<'transcript' | 'logs'>('transcript');
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [errorText, setErrorText] = useState<{ code: string; message: string } | null>(null);
  const [durationSec, setDurationSec] = useState(0);
  const [idleSec, setIdleSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [tutorLevel, setTutorLevel] = useState(0);
  const [draftText, setDraftText] = useState('');
  const [copied, setCopied] = useState(false);
  const [healthConfigured, setHealthConfigured] = useState<boolean | null>(null);
  const [sampleRates, setSampleRates] = useState<{ inRate: number; outRate: number }>({
    inRate: 0,
    outRate: 0,
  });

  const [checklist, setChecklist] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIos, setIsIos] = useState(false);

  // Refs for real-time audio & WebSocket callbacks (avoid stale closures)
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const playerRef = useRef<PcmStreamPlayer | null>(null);
  const connStateRef = useRef<ConnectionState>('idle');
  const mutedRef = useRef(false);
  const stoppingRef = useRef(false);
  const lastActivityRef = useRef<number>(Date.now());
  const userLastSpokeAtRef = useRef<number | null>(null);
  const tutorTurnActiveRef = useRef(false);
  const latencyLoggedForTurnRef = useRef(false);
  const turnCountRef = useRef(0);
  const currentUserEntryIdRef = useRef<string | null>(null);
  const currentTutorEntryIdRef = useRef<string | null>(null);
  const currentTurnLatencyRef = useRef<number | undefined>(undefined);
  const lastMeterUpdateRef = useRef(0);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const voiceRef = useRef(selectedVoice);

  useEffect(() => {
    connStateRef.current = connState;
  }, [connState]);

  useEffect(() => {
    mutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    voiceRef.current = selectedVoice;
    try {
      localStorage.setItem(VOICE_STORAGE_KEY, selectedVoice);
    } catch {
      // Ignore storage access errors.
    }
  }, [selectedVoice]);

  useEffect(() => {
    try {
      localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(checklist));
    } catch {
      // Ignore storage access errors.
    }
  }, [checklist]);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsStandalone(standalone);

    const ua = window.navigator.userAgent;
    const iosDevice = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    setIsIos(iosDevice);

    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleInstalled = () => {
      setIsStandalone(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => setHealthConfigured(Boolean(data?.configured)))
      .catch(() => setHealthConfigured(null));
  }, []);

  useEffect(() => {
    if (activeTab === 'transcript') {
      transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [transcript, activeTab]);

  const addLog = useCallback((level: LogEntry['level'], message: string) => {
    setLogs((prev) => {
      const next = [...prev, { id: makeId(), time: formatClock(), level, message }];
      return next.length > 250 ? next.slice(-250) : next;
    });
  }, []);

  const addSystemTranscript = useCallback((text: string) => {
    currentUserEntryIdRef.current = null;
    currentTutorEntryIdRef.current = null;
    setTranscript((prev) => [
      ...prev,
      { id: makeId(), role: 'system', text, time: formatClock() },
    ]);
  }, []);

  const appendUserTranscript = useCallback((chunk: string) => {
    const cleaned = chunk;
    if (!cleaned) return;
    currentTutorEntryIdRef.current = null;
    lastActivityRef.current = Date.now();

    setTranscript((prev) => {
      const activeId = currentUserEntryIdRef.current;
      if (activeId) {
        return prev.map((item) =>
          item.id === activeId ? { ...item, text: item.text + cleaned } : item,
        );
      }
      const id = makeId();
      currentUserEntryIdRef.current = id;
      return [
        ...prev,
        { id, role: 'user', text: cleaned.trimStart(), time: formatClock() },
      ];
    });
  }, []);

  const appendTutorTranscript = useCallback((chunk: string) => {
    if (!chunk) return;
    currentUserEntryIdRef.current = null;
    lastActivityRef.current = Date.now();

    setTranscript((prev) => {
      const activeId = currentTutorEntryIdRef.current;
      if (activeId) {
        return prev.map((item) =>
          item.id === activeId
            ? {
                ...item,
                text: item.text + chunk,
                latencyMs: item.latencyMs ?? currentTurnLatencyRef.current,
              }
            : item,
        );
      }
      const id = makeId();
      currentTutorEntryIdRef.current = id;
      return [
        ...prev,
        {
          id,
          role: 'tutor',
          text: chunk.trimStart(),
          time: formatClock(),
          latencyMs: currentTurnLatencyRef.current,
        },
      ];
    });
  }, []);

  const markLastTutorInterrupted = useCallback(() => {
    const activeId = currentTutorEntryIdRef.current;
    if (!activeId) return;
    setTranscript((prev) =>
      prev.map((item) => (item.id === activeId ? { ...item, interrupted: true } : item)),
    );
    currentTutorEntryIdRef.current = null;
  }, []);

  const teardownCapture = useCallback(async () => {
    if (workletNodeRef.current) {
      workletNodeRef.current.port.onmessage = null;
      try {
        workletNodeRef.current.disconnect();
      } catch {
        // Ignore disconnect error.
      }
      workletNodeRef.current = null;
    }

    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {
        // Ignore disconnect error.
      }
      sourceNodeRef.current = null;
    }

    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        track.stop();
      }
      micStreamRef.current = null;
    }

    if (inputCtxRef.current && inputCtxRef.current.state !== 'closed') {
      try {
        await inputCtxRef.current.close();
      } catch {
        // Ignore close error.
      }
    }
    inputCtxRef.current = null;
    setMicLevel(0);
  }, []);

  const setupCapture = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Trình duyệt này không hỗ trợ truy cập micro (getUserMedia).');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    micStreamRef.current = stream;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    let ctx: AudioContext;
    try {
      ctx = new AudioCtx({ sampleRate: 16000 });
    } catch {
      ctx = new AudioCtx();
    }
    inputCtxRef.current = ctx;

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    if (!ctx.audioWorklet) {
      throw new Error('Trình duyệt này không hỗ trợ AudioWorklet.');
    }

    await ctx.audioWorklet.addModule('/pcm-capture-worklet.js');

    const source = ctx.createMediaStreamSource(stream);
    const worklet = new AudioWorkletNode(ctx, 'pcm-capture-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 0,
    });

    worklet.port.postMessage({ type: 'mute', value: mutedRef.current });

    worklet.port.onmessage = (event: MessageEvent<{ pcm?: ArrayBuffer; rms?: number }>) => {
      const rms = event.data?.rms ?? 0;
      const now = performance.now();
      if (now - lastMeterUpdateRef.current > 80) {
        lastMeterUpdateRef.current = now;
        setMicLevel(mutedRef.current ? 0 : rmsToLevel(rms));
      }

      if (mutedRef.current) return;

      // Only update user's last-spoke timestamp while Tutor is NOT actively replying,
      // preventing speaker echo or delayed noise from resetting turn latency.
      if (rms >= SPEECH_RMS_THRESHOLD) {
        lastActivityRef.current = Date.now();
        if (!tutorTurnActiveRef.current && !playerRef.current?.isPlaying) {
          userLastSpokeAtRef.current = Date.now();
        }
      }

      if (event.data?.pcm && wsRef.current?.readyState === WebSocket.OPEN) {
        const base64 = arrayBufferToBase64(event.data.pcm);
        wsRef.current.send(JSON.stringify({ type: 'audio', data: base64 }));
      }
    };

    source.connect(worklet);
    sourceNodeRef.current = source;
    workletNodeRef.current = worklet;

    const outRate = playerRef.current?.sampleRate ?? 0;
    setSampleRates({ inRate: ctx.sampleRate, outRate });
    addLog('info', `AudioWorklet sẵn sàng · Mic ${ctx.sampleRate}Hz → PCM 16kHz · Loa ${outRate || 24000}Hz`);
  }, [addLog]);

  const stopSession = useCallback(
    async (options?: { reason?: string; keepError?: boolean }) => {
      if (stoppingRef.current) return;
      stoppingRef.current = true;

      const ws = wsRef.current;
      wsRef.current = null;
      if (ws) {
        try {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'stop' }));
            await new Promise((resolve) => window.setTimeout(resolve, 250));
          }
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            ws.close(1000, 'stopped_by_user');
          }
        } catch {
          // Ignore close errors.
        }
      }

      await teardownCapture();
      await playerRef.current?.dispose();
      playerRef.current = null;

      setTutorLevel(0);
      setIsMuted(false);
      mutedRef.current = false;
      setIdleSec(0);
      currentUserEntryIdRef.current = null;
      currentTutorEntryIdRef.current = null;
      currentTurnLatencyRef.current = undefined;
      userLastSpokeAtRef.current = null;
      tutorTurnActiveRef.current = false;
      latencyLoggedForTurnRef.current = false;

      if (!options?.keepError) {
        setErrorText(null);
        setConnState('idle');
      }

      if (options?.reason) {
        addLog('info', options.reason);
        addSystemTranscript(options.reason);
      }

      stoppingRef.current = false;
    },
    [addLog, addSystemTranscript, teardownCapture],
  );

  const startSession = useCallback(async () => {
    if (connStateRef.current === 'connecting' || wsRef.current) return;

    setErrorText(null);
    setConnState('connecting');
    setDurationSec(0);
    setIdleSec(0);
    lastActivityRef.current = Date.now();
    userLastSpokeAtRef.current = null;
    tutorTurnActiveRef.current = false;
    latencyLoggedForTurnRef.current = false;
    turnCountRef.current = 0;
    currentTurnLatencyRef.current = undefined;

    addLog('info', `Bắt đầu kết nối gemini-4-live (giọng ${voiceRef.current})…`);

    try {
      const player = new PcmStreamPlayer({
        onPlaying: () => {
          if (connStateRef.current !== 'idle' && connStateRef.current !== 'error') {
            setConnState('speaking');
          }
        },
        onIdle: () => {
          if (connStateRef.current === 'speaking') {
            setConnState(mutedRef.current ? 'muted' : 'listening');
          }
        },
      });
      playerRef.current = player;
      await player.resume();

      await setupCapture();

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live`);
      wsRef.current = ws;

      ws.onopen = () => {
        addLog('info', 'Đã mở WebSocket tới máy chủ cầu nối.');
        ws.send(JSON.stringify({ type: 'start', voiceName: voiceRef.current }));
      };

      ws.onmessage = (event) => {
        let msg: {
          type?: string;
          source?: string;
          initiatedByUser?: boolean;
          data?: string;
          mimeType?: string;
          text?: string;
          code?: string | number;
          reason?: string;
          message?: string;
          detail?: string;
          timeLeft?: string;
          model?: string;
          voiceName?: string;
        };
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === 'ready') {
          lastActivityRef.current = Date.now();
          setConnState(mutedRef.current ? 'muted' : 'listening');
          addLog('info', `Phiên Live sẵn sàng · ${msg.model ?? 'gemini-4-live'} · giọng ${msg.voiceName ?? voiceRef.current}`);
          addSystemTranscript('Đã kết nối. Bạn có thể bắt đầu nói chuyện.');
          return;
        }

        if (msg.type === 'audio' && msg.data) {
          lastActivityRef.current = Date.now();
          if (!tutorTurnActiveRef.current) {
            tutorTurnActiveRef.current = true;
            turnCountRef.current += 1;
          }
          if (!latencyLoggedForTurnRef.current) {
            latencyLoggedForTurnRef.current = true;
            const spokeAt = userLastSpokeAtRef.current;
            userLastSpokeAtRef.current = null;
            if (spokeAt !== null) {
              const delta = Math.round(Date.now() - spokeAt);
              if (delta >= 0 && delta < 30000) {
                currentTurnLatencyRef.current = delta;
                addLog(
                  'info',
                  `Độ trễ lượt #${turnCountRef.current} (dứt lời → audio đầu tiên): ${delta} ms`,
                );
              } else {
                addLog('warn', `Không đo được độ trễ lượt #${turnCountRef.current} (giá trị vượt ngưỡng: ${delta} ms).`);
              }
            } else {
              addLog('info', `Không đo được độ trễ lượt #${turnCountRef.current} (chưa có mốc dứt lời trước lượt Tutor).`);
            }
          }
          playerRef.current?.enqueueBase64Pcm(msg.data, msg.mimeType);
          return;
        }

        if (msg.type === 'inputTranscript' && msg.text) {
          appendUserTranscript(msg.text);
          return;
        }

        if (msg.type === 'outputTranscript' && msg.text) {
          if (!tutorTurnActiveRef.current) {
            tutorTurnActiveRef.current = true;
            turnCountRef.current += 1;
          }
          appendTutorTranscript(msg.text);
          return;
        }

        if (msg.type === 'interrupted') {
          const stoppedChunks = playerRef.current?.stopAll() ?? 0;
          markLastTutorInterrupted();
          tutorTurnActiveRef.current = false;
          latencyLoggedForTurnRef.current = false;
          currentTurnLatencyRef.current = undefined;
          addLog(
            'warn',
            `Server báo interrupted (ngắt lời) · đã dừng và xóa ${stoppedChunks} mảnh audio đang chờ.`,
          );
          return;
        }

        if (msg.type === 'turnComplete') {
          addLog('info', `Kết thúc lượt Tutor #${turnCountRef.current || 1}.`);
          currentUserEntryIdRef.current = null;
          currentTutorEntryIdRef.current = null;
          currentTurnLatencyRef.current = undefined;
          tutorTurnActiveRef.current = false;
          latencyLoggedForTurnRef.current = false;
          userLastSpokeAtRef.current = null;
          return;
        }

        if (msg.type === 'goAway') {
          addLog('warn', `Server báo sắp ngắt kết nối (GoAway${msg.timeLeft ? `: còn ${msg.timeLeft}` : ''}).`);
          addSystemTranscript('Phiên sắp tới giới hạn thời lượng WebSocket (sẽ cần nối lại ở Bước 3).');
          return;
        }

        if (msg.type === 'error') {
          const code = String(msg.code ?? 'ERROR');
          const message = msg.message || 'Có lỗi xảy ra với phiên Gemini Live.';
          setErrorText({ code, message });
          setConnState('error');
          addLog('error', `[${code}] ${message}${msg.detail ? ` (${msg.detail})` : ''}`);
          void stopSession({ keepError: true });
          return;
        }

        if (msg.type === 'closed') {
          const closeCode = msg.code ?? 1000;
          const reason = msg.reason || 'không có lý do';
          const src = msg.source === 'gemini' ? 'Gemini upstream' : 'máy chủ cầu nối';
          const suffix = msg.initiatedByUser ? ' · do người dùng dừng' : '';
          addLog(
            closeCode === 1000 ? 'info' : 'warn',
            `Kết nối ${src} đóng (mã ${closeCode}, lý do: "${reason}"${suffix}).`,
          );
          if (wsRef.current === ws && !stoppingRef.current) {
            void stopSession({
              reason:
                closeCode === 1000
                  ? undefined
                  : `Kết nối ${src} bị đóng (mã ${closeCode}, lý do: "${reason}"). Chạm Bắt đầu để nối lại.`,
            });
          }
        }
      };

      ws.onerror = () => {
        setErrorText({
          code: 'WS_ERROR',
          message: 'Mất kết nối WebSocket tới máy chủ cầu nối.',
        });
        setConnState('error');
        addLog('error', 'WebSocket trình duyệt gặp lỗi kết nối.');
        void stopSession({ keepError: true });
      };

      ws.onclose = (ev) => {
        const reason = ev.reason || 'không có lý do';
        addLog(
          ev.code === 1000 ? 'info' : 'warn',
          `WebSocket trình duyệt đóng (mã ${ev.code}, lý do: "${reason}").`,
        );
        if (wsRef.current === ws && !stoppingRef.current) {
          void stopSession({
            reason: `WebSocket đã đóng (mã ${ev.code}, lý do: "${reason}"). Chạm Bắt đầu để nối lại.`,
          });
        }
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể mở micro hoặc kết nối.';
      setErrorText({ code: 'MIC_OR_INIT_ERROR', message: msg });
      setConnState('error');
      addLog('error', msg);
      await stopSession({ keepError: true });
    }
  }, [
    addLog,
    addSystemTranscript,
    appendTutorTranscript,
    appendUserTranscript,
    markLastTutorInterrupted,
    setupCapture,
    stopSession,
  ]);

  // Timer + clean idle disconnect (~115s before ~120s server timeout)
  useEffect(() => {
    const active = connState === 'listening' || connState === 'speaking' || connState === 'muted';
    if (!active) return;

    const timer = window.setInterval(() => {
      setDurationSec((s) => s + 1);

      const player = playerRef.current;
      if (player) {
        setTutorLevel(rmsToLevel(player.getOutputRms()));
      }

      if (player?.isPlaying) {
        lastActivityRef.current = Date.now();
        setIdleSec(0);
        return;
      }

      const elapsedIdle = Math.floor((Date.now() - lastActivityRef.current) / 1000);
      setIdleSec(elapsedIdle);

      if (elapsedIdle >= IDLE_CLOSE_SECONDS) {
        void stopSession({
          reason: 'Đã tự đóng kết nối gọn do tắt mic hoặc im lặng lâu (tránh server ngắt sau ~120 giây). Chạm Bắt đầu để nối lại.',
        });
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [connState, stopSession]);

  // Higher-frequency Tutor output meter while speaking
  useEffect(() => {
    if (connState !== 'speaking') {
      setTutorLevel(0);
      return;
    }
    const interval = window.setInterval(() => {
      const player = playerRef.current;
      if (player) {
        setTutorLevel(rmsToLevel(player.getOutputRms()));
      }
    }, 80);
    return () => window.clearInterval(interval);
  }, [connState]);

  // iOS Safari resilience: rebuild MediaStream & AudioContext if locked/backgrounded
  useEffect(() => {
    const handleVisibility = async () => {
      if (document.visibilityState !== 'visible') return;
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;

      addLog('info', 'Quay lại màn hình app — đang kiểm tra micro và AudioContext…');

      const outPlayer = playerRef.current;
      if (outPlayer) {
        try {
          await outPlayer.resume();
        } catch {
          addLog('warn', 'AudioContext phát bị treo, đang thử khôi phục…');
        }
      }

      const track = micStreamRef.current?.getAudioTracks()[0];
      const ctx = inputCtxRef.current;
      let needsRebuild = !track || track.readyState !== 'live' || !ctx || ctx.state === 'closed';

      if (!needsRebuild && ctx && ctx.state === 'suspended') {
        try {
          await ctx.resume();
          if (ctx.state === 'suspended') {
            needsRebuild = true;
          }
        } catch {
          needsRebuild = true;
        }
      }

      if (needsRebuild) {
        addLog('warn', 'Phát hiện mic hoặc AudioContext treo sau khi khóa màn hình — tạo lại hoàn toàn…');
        try {
          await teardownCapture();
          await setupCapture();
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Không khôi phục được micro.';
          addLog('error', `Lỗi khôi phục micro: ${message}`);
          setErrorText({ code: 'MIC_RECOVERY_FAILED', message: `${message} Hãy bấm Bắt đầu lại.` });
          setConnState('error');
          await stopSession({ keepError: true });
        }
      } else {
        addLog('info', 'Micro và AudioContext vẫn hoạt động bình thường.');
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [addLog, setupCapture, stopSession, teardownCapture]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      void stopSession();
    };
  }, [stopSession]);

  const toggleMute = () => {
    if (!wsRef.current) return;
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    mutedRef.current = nextMuted;
    workletNodeRef.current?.port.postMessage({ type: 'mute', value: nextMuted });
    if (nextMuted) {
      setMicLevel(0);
      if (connState !== 'speaking') setConnState('muted');
      addLog('info', 'Đã tắt mic (ngừng gửi audio lên server).');
    } else {
      lastActivityRef.current = Date.now();
      setIdleSec(0);
      if (connState !== 'speaking') setConnState('listening');
      addLog('info', 'Đã bật lại mic.');
    }
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftText.trim();
    if (!trimmed || wsRef.current?.readyState !== WebSocket.OPEN) return;
    currentTutorEntryIdRef.current = null;
    currentUserEntryIdRef.current = null;
    lastActivityRef.current = Date.now();
    userLastSpokeAtRef.current = Date.now();
    tutorTurnActiveRef.current = false;
    latencyLoggedForTurnRef.current = false;
    setIdleSec(0);

    setTranscript((prev) => [
      ...prev,
      { id: makeId(), role: 'user', text: trimmed, time: formatClock() },
    ]);
    wsRef.current.send(JSON.stringify({ type: 'text', text: trimmed }));
    setDraftText('');
  };

  const handleCopyLogs = async () => {
    const lines = [
      `=== Gia sư ngoại ngữ AI (Bước 1) ===`,
      `Model: gemini-4-live · Mic ${sampleRates.inRate || 0}Hz · Loa ${sampleRates.outRate || 0}Hz`,
      '',
      '--- Hội thoại ---',
      ...transcript.map((item) => {
        const who = item.role === 'user' ? 'Bạn' : item.role === 'tutor' ? 'Tutor' : 'Hệ thống';
        const lat = item.latencyMs !== undefined ? ` [trễ ${item.latencyMs}ms]` : '';
        const int = item.interrupted ? ' [ngắt lời]' : '';
        return `[${item.time}] ${who}${lat}${int}: ${item.text}`;
      }),
      '',
      '--- Nhật ký kỹ thuật ---',
      ...logs.map((l) => `[${l.time}] [${l.level.toUpperCase()}] ${l.message}`),
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      addLog('warn', 'Không sao chép được vào clipboard trên trình duyệt này.');
    }
  };

  const handleClearLogs = () => {
    setTranscript([]);
    setLogs([]);
  };

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
      return;
    }
    setInstallModalOpen(true);
  };

  const isActive =
    connState === 'connecting' ||
    connState === 'listening' ||
    connState === 'speaking' ||
    connState === 'muted';

  const completedCount = CHECKLIST_ITEMS.filter((item) => checklist[item.id]).length;

  const stateLabel: Record<ConnectionState, string> = {
    idle: 'Sẵn sàng',
    connecting: 'Đang kết nối…',
    listening: 'Đang nghe bạn',
    speaking: 'Tutor đang nói',
    muted: 'Đã tắt mic',
    error: 'Có lỗi kết nối',
  };

  const stateDotColor: Record<ConnectionState, string> = {
    idle: 'bg-slate-300',
    connecting: 'bg-amber-500',
    listening: 'bg-teal-600',
    speaking: 'bg-sky-600',
    muted: 'bg-slate-400',
    error: 'bg-rose-600',
  };

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <h1 className="truncate text-base font-semibold tracking-tight text-slate-900 whitespace-nowrap sm:text-lg">
            Gia sư ngoại ngữ AI
          </h1>

          {!isStandalone && (
            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="flex min-h-[40px] shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap sm:px-3.5"
            >
              <Smartphone className="h-4 w-4 text-teal-700" />
              <span className="hidden sm:inline">Thêm vào màn hình chính</span>
              <span className="sm:hidden">Cài app</span>
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm text-slate-600">
            Bước 1 · Thử nghiệm giọng nói trực tiếp hai chiều trên điện thoại và máy tính
          </p>
          <p className="text-xs font-mono text-slate-500 whitespace-nowrap">
            gemini-4-live · 16kHz vào / 24kHz ra · v1beta
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* Left column: voice controls, meters, checklist */}
          <div className="space-y-6 lg:col-span-5">
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${stateDotColor[connState]}`}
                      aria-hidden="true"
                    />
                    <h2 className="text-lg font-semibold tracking-tight text-slate-900">
                      {stateLabel[connState]}
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {healthConfigured === false
                      ? 'Chưa phát hiện khóa GEMINI_API_KEY trong Settings > Secrets.'
                      : 'Kết nối qua máy chủ cầu nối nội bộ (khóa API được bảo vệ phía server).'}
                  </p>
                </div>

                <span className="font-mono text-sm font-medium tabular-nums text-slate-600 whitespace-nowrap">
                  {formatDuration(durationSec)}
                </span>
              </div>

              {errorText && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-900"
                >
                  <p className="font-medium">{errorText.message}</p>
                  <p className="mt-1 font-mono text-xs text-rose-700">Mã: {errorText.code}</p>
                </div>
              )}

              {isActive && idleSec >= IDLE_WARN_SECONDS && (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  Không có hoạt động trong {idleSec} giây. Kết nối sẽ tự đóng gọn sau{' '}
                  <span className="font-mono tabular-nums font-medium">
                    {Math.max(0, IDLE_CLOSE_SECONDS - idleSec)}s
                  </span>{' '}
                  để tránh server ngắt đột ngột.
                </div>
              )}

              <div className="mt-5 space-y-4">
                <LevelMeter label="Mic của bạn" level={micLevel} tone="teal" />
                <LevelMeter label="Giọng Tutor" level={tutorLevel} tone="slate" />
              </div>

              <div className="mt-5">
                <label
                  htmlFor="voice-select"
                  className="block text-xs font-medium text-slate-600"
                >
                  Giọng đọc của Tutor
                </label>
                <select
                  id="voice-select"
                  value={selectedVoice}
                  disabled={isActive}
                  onChange={(e) => setSelectedVoice(e.target.value)}
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 transition-colors focus:border-teal-600 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
                >
                  {VOICE_OPTIONS.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="mt-6 flex items-center gap-3">
                {!isActive ? (
                  <button
                    type="button"
                    onClick={() => void startSession()}
                    className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-teal-800 active:scale-[0.99] whitespace-nowrap"
                  >
                    <Phone className="h-4 w-4" />
                    <span>Bắt đầu</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void stopSession({ reason: 'Bạn đã dừng phiên.' })}
                      className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-rose-700 px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-rose-800 active:scale-[0.99] whitespace-nowrap"
                    >
                      <PhoneOff className="h-4 w-4" />
                      <span>Dừng</span>
                    </button>
                    <button
                      type="button"
                      onClick={toggleMute}
                      className={`flex min-h-[48px] min-w-[120px] items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium transition-colors active:scale-[0.99] whitespace-nowrap ${
                        isMuted
                          ? 'border-slate-300 bg-slate-100 text-slate-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                      <span>{isMuted ? 'Bật mic' : 'Tắt mic'}</span>
                    </button>
                  </>
                )}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Danh sách thử nghiệm Bước 1</h2>
                <span className="font-mono text-xs tabular-nums text-slate-500">
                  {completedCount}/{CHECKLIST_ITEMS.length}
                </span>
              </div>
              <ul className="mt-3 divide-y divide-slate-100">
                {CHECKLIST_ITEMS.map((item) => {
                  const checked = Boolean(checklist[item.id]);
                  return (
                    <li key={item.id}>
                      <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2.5 text-sm">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setChecklist((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                          }
                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-teal-700"
                        />
                        <span className={checked ? 'text-slate-400 line-through' : 'text-slate-700'}>
                          {item.label}
                          {item.note && (
                            <span className="mt-0.5 block text-xs text-slate-400">
                              {item.note}
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="space-y-2.5 px-1 text-xs leading-relaxed text-slate-600">
              <h3 className="font-semibold text-slate-800">Bảo mật khóa API & quyền riêng tư</h3>
              <p>
                Bản thử nghiệm này chạy trên máy chủ cầu nối của ứng dụng, khóa API nằm trong <strong>Settings &gt; Secrets</strong> và không gửi xuống trình duyệt. Nếu triển khai bản GitHub Pages dán khóa trực tiếp ở trình duyệt, bất kỳ ai dùng chung máy hoặc mở DevTools đều có thể đọc khóa đó — vì vậy sang Bước 6 sẽ chuyển sang Cloudflare Worker cấp ephemeral token cho endpoint <span className="font-mono">BidiGenerateContentConstrained</span>.
              </p>
              <p>
                Ở gói miễn phí của Gemini API, dữ liệu và luồng âm thanh có thể được xem xét ẩn danh để cải thiện dịch vụ. Chỉ người lớn dùng và tránh nói thông tin nhạy cảm (mật khẩu, tài chính, sức khỏe, địa chỉ).
              </p>
            </section>
          </div>

          {/* Right column: live two-sided transcript + technical logs */}
          <section className="flex min-h-[520px] flex-col rounded-2xl border border-slate-200/80 bg-white lg:col-span-7 lg:min-h-[680px]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('transcript')}
                  className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    activeTab === 'transcript'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Hội thoại
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('logs')}
                  className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    activeTab === 'logs'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Nhật ký kỹ thuật
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleCopyLogs()}
                  disabled={transcript.length === 0 && logs.length === 0}
                  className="flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:text-slate-300 whitespace-nowrap"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-teal-700" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? 'Đã chép' : 'Chép log'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleClearLogs}
                  disabled={transcript.length === 0 && logs.length === 0}
                  className="flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:text-slate-300 whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Xóa</span>
                </button>
              </div>
            </div>

            {activeTab === 'transcript' ? (
              <>
                <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
                  {transcript.length === 0 ? (
                    <div className="flex h-full min-h-[320px] flex-col items-center justify-center text-center">
                      <p className="text-sm font-medium text-slate-700">
                        Chưa có hội thoại nào
                      </p>
                      <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
                        Bấm <strong>Bắt đầu</strong> và nói một câu tiếng Anh ngắn (hoặc trộn Anh–Việt) để xem phụ đề hai chiều và độ trễ từng lượt.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {transcript.map((item) => {
                        if (item.role === 'system') {
                          return (
                            <p
                              key={item.id}
                              className="py-1 text-center text-xs text-slate-400"
                            >
                              {item.time} · {item.text}
                            </p>
                          );
                        }

                        const isUser = item.role === 'user';
                        return (
                          <div
                            key={item.id}
                            className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                          >
                            <div className="mb-1 flex items-center gap-2 text-xs text-slate-500">
                              <span className="font-medium text-slate-700">
                                {isUser ? 'Bạn' : 'Tutor'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{item.time}</span>
                              {item.latencyMs !== undefined && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums text-teal-700">
                                    Trễ {item.latencyMs} ms
                                  </span>
                                </>
                              )}
                              {item.interrupted && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-amber-700">Đã ngắt lời</span>
                                </>
                              )}
                            </div>
                            <div
                              className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                                isUser
                                  ? 'bg-teal-700 text-white'
                                  : 'bg-slate-100 text-slate-900'
                              }`}
                            >
                              {item.text}
                            </div>
                          </div>
                        );
                      })}
                      <div ref={transcriptEndRef} />
                    </div>
                  )}
                </div>

                <form
                  onSubmit={handleSendText}
                  className="flex items-center gap-2 border-t border-slate-100 p-3 sm:p-4"
                >
                  <input
                    type="text"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    disabled={!isActive}
                    placeholder={
                      isActive
                        ? 'Hoặc gõ một câu để thử nhanh độ trễ…'
                        : 'Bấm Bắt đầu để nói hoặc gõ thử…'
                    }
                    className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none disabled:bg-slate-50"
                  />
                  <button
                    type="submit"
                    disabled={!isActive || !draftText.trim()}
                    aria-label="Gửi tin nhắn thử"
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-teal-700 text-white transition-colors hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-400"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              </>
            ) : (
              <div className="flex-1 overflow-y-auto px-4 py-4 font-mono text-xs sm:px-5">
                {logs.length === 0 ? (
                  <p className="py-12 text-center text-slate-400">
                    Chưa có sự kiện kỹ thuật nào.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {logs.map((entry) => {
                      const color =
                        entry.level === 'error'
                          ? 'text-rose-700'
                          : entry.level === 'warn'
                            ? 'text-amber-700'
                            : 'text-slate-700';
                      return (
                        <div key={entry.id} className={`flex gap-3 ${color}`}>
                          <span className="shrink-0 tabular-nums text-slate-400">
                            {entry.time}
                          </span>
                          <span className="break-words">{entry.message}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </main>

      <InstallModal
        open={installModalOpen}
        onClose={() => setInstallModalOpen(false)}
        isIos={isIos}
        canNativeInstall={Boolean(deferredPrompt)}
        onTriggerNativeInstall={() => void handleInstallClick()}
      />
    </div>
  );
}
