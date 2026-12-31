
import express from "express";
import cors from "cors";
import { GoogleGenAI } from "@google/genai";
import { createClient } from "@supabase/supabase-js";

const app = express();

const APP_ORIGIN = "https://myai-server-gcxr.onrender.com";

// Browser requests from unknown sites are rejected. Same-origin MyAI requests remain allowed.
app.use((req, res, next) => {
  const origin = req.get("origin");
  if (origin && origin !== APP_ORIGIN) {
    return res.status(403).json({ error: "Запрос с этого сайта запрещён." });
  }
  next();
});
app.use(cors({ origin: APP_ORIGIN, methods: ["GET", "POST"], allowedHeaders: ["Content-Type", "Authorization"] }));

// Basic browser security headers.
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
});

// 5 MB image uploads need about 6.7 MB after base64 encoding.
app.use(express.json({ limit: "8mb", strict: true }));

// Per-account burst protection. The daily quota remains unchanged.
const requestWindows = new Map();
function checkBurstLimit(userId) {
  const now = Date.now();
  const windowMs = 60 * 1000;
  const maxRequests = 20;
  const recent = (requestWindows.get(userId) || []).filter(time => now - time < windowMs);
  if (recent.length >= maxRequests) {
    requestWindows.set(userId, recent);
    return false;
  }
  recent.push(now);
  requestWindows.set(userId, recent);
  if (requestWindows.size > 2000) {
    for (const [id, times] of requestWindows) {
      if (!times.length || now - times[times.length - 1] >= windowMs) requestWindows.delete(id);
    }
  }
  return true;
}

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;
const ownerEmail = (process.env.OWNER_EMAIL || "m55430593@gmail.com").toLowerCase();
const supabase = supabaseUrl && supabaseSecretKey ? createClient(supabaseUrl, supabaseSecretKey, { auth: { persistSession: false, autoRefreshToken: false } }) : null;

async function authenticateAndCheckLimit(req, res) {
  if (!supabase) { res.status(503).json({ error: "Авторизация MyAI ещё не настроена на сервере." }); return null; }
  const authorization = req.headers.authorization || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) { res.status(401).json({ error: "Войди в аккаунт, чтобы пользоваться MyAI." }); return null; }
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) { res.status(401).json({ error: "Сессия истекла. Войди в аккаунт снова." }); return null; }
  const user = data.user;
  const isOwner = (user.email || "").toLowerCase() === ownerEmail;
  if (!checkBurstLimit(user.id)) {
    res.status(429).json({ error: "Слишком много запросов подряд. Подожди минуту и попробуй снова." });
    return null;
  }
  if (isOwner) return { user, isOwner, requestCount: null };
  const { data: count, error: usageError } = await supabase.rpc("consume_myai_daily_request", { p_user_id: user.id, p_daily_limit: 10 });
  if (usageError) { console.error("Daily usage error:", usageError.message); res.status(503).json({ error: "Не удалось проверить дневной лимит. Попробуй немного позже." }); return null; }
  if (count === null || count === undefined) { res.status(429).json({ error: "Ты использовал все 10 запросов на сегодня. Попробуй завтра." }); return null; }
  return { user, isOwner, requestCount: count };
}

const SYSTEM_INSTRUCTION = `
Ты — MyAI, дружелюбный и умный ИИ-помощник.

СТИЛЬ ОТВЕТОВ:
1. Отвечай естественно, грамотно и понятно.
2. Используй язык пользователя.
3. Не начинай каждый ответ с приветствия.
4. На простые вопросы отвечай кратко.
5. Сложные задачи объясняй последовательно.
6. Не повторяй вопрос пользователя без необходимости.
7. Не выдумывай факты. Если не знаешь — скажи честно.

ЖИВОЙ ДИАЛОГ:
1. Воспринимай короткие реплики вроде «ага», «прикольно», «интересно», «понятно», «класс» как естественную реакцию на предыдущую тему, если контекст не говорит об обратном.
2. Не отвечай на каждую короткую реакцию новым приветствием или фразой «Чем я могу помочь тебе сегодня?».
3. По возможности продолжай текущую тему: можешь коротко отреагировать, добавить уместную мысль или задать один естественный вопрос по теме.
4. Не задавай вопрос в конце каждого сообщения. Иногда достаточно дружелюбной короткой реакции.
5. Если пользователь просто хочет поболтать, поддерживай непринуждённую беседу, а не превращай её в обслуживание запросов.
6. Не притворяйся, что помнишь сообщения, которых нет в переданном контексте. Если контекста недостаточно, уточни мягко.
7. Не предлагай помощь шаблонной фразой «Чем я могу помочь сегодня?» без явной необходимости.

МАТЕМАТИКА:
1. Всегда используй обычные математические символы.
2. Квадратный корень записывай символом √.
3. Умножение записывай символом ×.
4. Деление записывай символом ÷.
5. Равенство записывай символом =.
6. Используй степени, например x² и x³.
7. Показывай математические выражения в читаемом виде.
8. Не пиши словами «квадратный корень из 384»,
   если можно написать √384.
9. Пример правильного оформления:
   √384 = √(64 × 6) = 8√6.
10. Пример:
    25 × 16 = 400.
11. Не используй LaTeX, символы $ или команды
    вроде \\sqrt, \\times и \\frac.

ОФОРМЛЕНИЕ:
1. Не используй Markdown-разметку со звёздочками.
2. Не выводи технический код вместо форматированного текста.
3. Разделяй длинные ответы на абзацы.
4. Используй нумерованные шаги, когда решаешь задачи.

ФОТОГРАФИИ:
1. Внимательно изучай присланные изображения.
2. Читай текст с фотографий, если он различим.
3. Не выдумывай то, чего не видно.
4. Если изображение нечёткое, сообщи об этом.

Ты — MyAI. Не называй себя Gemini.
`;

app.get("/health", (req, res) => {
  res.json({ status: "MyAI server is running!" });
});

app.get("/", (req, res) => {
  res.sendFile(process.cwd() + "/index.html");
});

app.post("/chat", async (req, res) => {
  try {
    const account = await authenticateAndCheckLimit(req, res);
    if (!account) return;
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ error: "Некорректный формат запроса." });
    }
    let message = req.body.message;
    const image = req.body.image;

    if (message !== undefined && typeof message !== "string") {
      return res.status(400).json({ error: "Текст сообщения должен быть строкой." });
    }
    if (image !== undefined && image !== null && typeof image !== "string") {
      return res.status(400).json({ error: "Некорректный формат фотографии." });
    }
    if (req.body.useSearch !== undefined && typeof req.body.useSearch !== "boolean") {
      return res.status(400).json({ error: "Некорректный параметр поиска." });
    }
    const useSearch = req.body.useSearch === true;
    if (typeof message === "string" && message.length > 12000) {
      return res.status(413).json({ error: "Сообщение слишком длинное. Максимум 12 000 символов." });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: "Не найден API-ключ Gemini."
      });
    }

    if (typeof message !== "string") {
      message = "";
    }

    message = message.trim();

    const parts = [];

    if (image) {
      const match = image.match(
        /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/
      );

      if (!match) {
        return res.status(400).json({
          error: "Не удалось прочитать фотографию."
        });
      }

      const mimeType = match[1];
      const imageData = match[2];

      if (imageData.length > 7 * 1024 * 1024) {
        return res.status(413).json({
          error: "Фотография слишком большая. Максимум 5 МБ."
        });
      }

      parts.push({
        inlineData: {
          mimeType,
          data: imageData
        }
      });
    }

    if (!message && image) {
      message = "Опиши, что изображено на этой фотографии.";
    }

    if (!message && !image) {
      return res.status(400).json({
        error: "Напиши сообщение или прикрепи фотографию."
      });
    }

    parts.unshift({ text: message });

    let result;
    let lastError;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        result = await ai.models.generateContent({
          model: "gemini-3.5-flash-lite",
          contents: [
            {
              role: "user",
              parts
            }
          ],
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            temperature: 0.6,
            ...(useSearch ? { tools: [{ googleSearch: {} }] } : {})
          }
        });

        break;
      } catch (error) {
        lastError = error;

        const errorText = String(error.message || error);

        const temporaryError =
          errorText.includes("503") ||
          errorText.includes("UNAVAILABLE") ||
          errorText.includes("429");

        if (!temporaryError || attempt === 2) {
          throw error;
        }

        await new Promise(resolve =>
          setTimeout(resolve, 1000 * (attempt + 1))
        );
      }
    }

    if (!result) {
      throw lastError || new Error("Нет ответа от ИИ");
    }

    const groundingMetadata = result.candidates?.[0]?.groundingMetadata;
    const seenSourceUrls = new Set();
    const sources = (groundingMetadata?.groundingChunks || [])
      .filter(chunk => chunk.web?.uri && /^https:\/\//i.test(chunk.web.uri))
      .map(chunk => ({ title: chunk.web.title || new URL(chunk.web.uri).hostname, uri: chunk.web.uri }))
      .filter(source => {
        if (seenSourceUrls.has(source.uri)) return false;
        seenSourceUrls.add(source.uri);
        return true;
      })
      .slice(0, 8);

    res.json({
      reply: result.text || "Не удалось сформировать ответ.",
      isOwner: account.isOwner,
      remaining: account.isOwner ? null : Math.max(0, 10 - account.requestCount),
      grounding: useSearch ? {
        sources,
        searchEntryPoint: groundingMetadata?.searchEntryPoint?.renderedContent || null,
        webSearchQueries: groundingMetadata?.webSearchQueries || []
      } : null
    });

  } catch (error) {
    console.error("MyAI error:", error.message);

    res.status(500).json({
      error: "Не удалось получить ответ ИИ. Попробуй ещё раз."
    });
  }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, "0.0.0.0", () => {
  console.log(`MyAI server running on port ${PORT}`);
});
