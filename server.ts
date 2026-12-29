/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import dotenv from 'dotenv';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  GoogleGenAI,
  Modality,
  ThinkingLevel,
  type LiveServerMessage,
  type Session,
} from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const LIVE_MODEL = 'gemini-4-live';
const ALLOWED_VOICES = new Set(['Zephyr', 'Puck', 'Kore', 'Fenrir', 'Charon', 'Aoede']);
const DEFAULT_VOICE = 'Zephyr';
const MAX_AUDIO_BASE64_LEN = 512 * 1024;
const MAX_TEXT_LEN = 1000;

const STEP1_SYSTEM_INSTRUCTION = `You are a warm, relaxed English conversation friend for Vietnamese adults practicing spoken English.
Rules:
- Keep replies short and natural: usually 1 to 2 short sentences and at most 1 follow-up question.
- Feel like two friends chatting, not a classroom. Never lecture or give scores.
- If the speaker mixes Vietnamese words or pauses/hesitates mid-sentence, briefly offer one natural English phrase and let them continue.
- If they ask you to repeat, speak slower, explain in Vietnamese, or show text, follow immediately and briefly.
- For light grammar slips, naturally recast the right phrase in your reply without scolding.
- Only explain a mistake if it causes confusion, repeats several times, or they ask. If unsure what you heard, do not correct it.
- Pay attention to spoken delivery naturally, and only gently model clearer endings if you genuinely heard a missed sound.`;

// Dedicated module-scope client for Live API (requires v1beta).
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

function formatFriendlyError(err: unknown): { code: string; message: string; detail: string } {
  const detail = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const lower = detail.toLowerCase();

  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota') || lower.includes('rate_limit')) {
    return {
      code: 'RESOURCE_EXHAUSTED',
      message: 'Đã chạm hạn mức tạm thời (429 / hết quota). Hãy chờ một lúc hoặc thử lại sau.',
      detail,
    };
  }
  if (lower.includes('403') || lower.includes('permission_denied') || lower.includes('api_key_invalid') || lower.includes('api key')) {
    return {
      code: 'API_KEY_ERROR',
      message: 'Khóa Gemini API chưa hợp lệ hoặc chưa được cấp quyền. Hãy kiểm tra Settings > Secrets.',
      detail,
    };
  }
  if (lower.includes('404') || lower.includes('not_found')) {
    return {
      code: 'NOT_FOUND',
      message: `Không tìm thấy model "${LIVE_MODEL}" trên endpoint v1beta.`,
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

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      model: LIVE_MODEL,
      configured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', (clientWs: WebSocket) => {
    let session: Session | null = null;
    let sessionPromise: Promise<Session> | null = null;
    let closedByClient = false;

    const closeGeminiSession = () => {
      if (session) {
        try {
          session.close();
        } catch {
          // Session may already be closed.
        }
        session = null;
      }
      sessionPromise = null;
    };

    clientWs.on('message', async (raw) => {
      let msg: { type?: string; data?: string; text?: string; voiceName?: string };
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        sendJson(clientWs, {
          type: 'error',
          code: 'BAD_PAYLOAD',
          message: 'Dữ liệu gửi lên không đúng định dạng JSON.',
        });
        return;
      }

      if (msg.type === 'start') {
        if (sessionPromise) {
          return;
        }
        if (!process.env.GEMINI_API_KEY) {
          sendJson(clientWs, {
            type: 'error',
            code: 'MISSING_KEY',
            message: 'Chưa cấu hình GEMINI_API_KEY trong Settings > Secrets.',
          });
          return;
        }

        const requestedVoice = typeof msg.voiceName === 'string' && ALLOWED_VOICES.has(msg.voiceName)
          ? msg.voiceName
          : DEFAULT_VOICE;

        closedByClient = false;
        sendJson(clientWs, { type: 'connecting', model: LIVE_MODEL, voiceName: requestedVoice });

        try {
          sessionPromise = liveAi.live.connect({
            model: LIVE_MODEL,
            config: {
              responseModalities: [Modality.AUDIO],
              thinkingConfig: {
                thinkingLevel: ThinkingLevel.MINIMAL,
              },
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: requestedVoice },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction: STEP1_SYSTEM_INSTRUCTION,
            },
            callbacks: {
              onopen: () => {
                sendJson(clientWs, {
                  type: 'ready',
                  model: LIVE_MODEL,
                  voiceName: requestedVoice,
                });
              },
              onmessage: (message: LiveServerMessage) => {
                const content = message.serverContent;

                if (content?.inputTranscription?.text) {
                  sendJson(clientWs, {
                    type: 'inputTranscript',
                    text: content.inputTranscription.text,
                  });
                }

                if (content?.outputTranscription?.text) {
                  sendJson(clientWs, {
                    type: 'outputTranscript',
                    text: content.outputTranscription.text,
                  });
                }

                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendJson(clientWs, {
                      type: 'audio',
                      data: part.inlineData.data,
                      mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                    });
                  }
                }

                if (content?.interrupted) {
                  sendJson(clientWs, { type: 'interrupted' });
                }

                if (content?.turnComplete) {
                  sendJson(clientWs, { type: 'turnComplete' });
                }

                if (content?.interactionStatus) {
                  sendJson(clientWs, {
                    type: 'interactionStatus',
                    status: content.interactionStatus,
                  });
                }

                const goAway = (message as { goAway?: { timeLeft?: string } }).goAway;
                if (goAway) {
                  sendJson(clientWs, {
                    type: 'goAway',
                    timeLeft: goAway.timeLeft || '',
                  });
                }
              },
              onerror: (err: unknown) => {
                const formatted = formatFriendlyError(err);
                sendJson(clientWs, {
                  type: 'error',
                  ...formatted,
                });
              },
              onclose: (event: { code?: number; reason?: string }) => {
                session = null;
                sessionPromise = null;
                sendJson(clientWs, {
                  type: 'closed',
                  source: 'gemini',
                  code: event?.code ?? 1000,
                  reason: event?.reason ?? '',
                  initiatedByUser: closedByClient,
                });
              },
            },
          });

          session = await sessionPromise;
        } catch (err) {
          session = null;
          sessionPromise = null;
          const formatted = formatFriendlyError(err);
          sendJson(clientWs, {
            type: 'error',
            ...formatted,
          });
        }
        return;
      }

      if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0 && msg.data.length <= MAX_AUDIO_BASE64_LEN) {
        if (!sessionPromise) return;
        try {
          const active = await sessionPromise;
          active.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch (err) {
          const formatted = formatFriendlyError(err);
          sendJson(clientWs, { type: 'error', ...formatted });
        }
        return;
      }

      if (msg.type === 'text' && typeof msg.text === 'string') {
        const trimmed = msg.text.trim().slice(0, MAX_TEXT_LEN);
        if (!trimmed || !sessionPromise) return;
        try {
          const active = await sessionPromise;
          active.sendRealtimeInput({ text: trimmed });
        } catch (err) {
          const formatted = formatFriendlyError(err);
          sendJson(clientWs, { type: 'error', ...formatted });
        }
        return;
      }

      if (msg.type === 'stop') {
        closedByClient = true;
        const hadSession = Boolean(session || sessionPromise);
        closeGeminiSession();
        if (!hadSession) {
          sendJson(clientWs, {
            type: 'closed',
            source: 'bridge',
            code: 1000,
            reason: 'stopped_by_user',
            initiatedByUser: true,
          });
        }
      }
    });

    clientWs.on('close', () => {
      closedByClient = true;
      closeGeminiSession();
    });

    clientWs.on('error', () => {
      closedByClient = true;
      closeGeminiSession();
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
