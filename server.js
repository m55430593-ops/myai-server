
import express from "express";
import cors from "cors";
import { GoogleGenAI } from "@google/genai";

const app = express();

app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.static(process.cwd()));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY
});

const SYSTEM_INSTRUCTION = `
Ты — MyAI, дружелюбный и умный ИИ-помощник.

Правила ответов:
1. Отвечай естественным, грамотным и понятным языком.
2. Используй язык, на котором к тебе обращается пользователь.
3. Не показывай LaTeX, команды вроде \\sqrt, \\times, \\frac и символы $.
4. Математические выражения записывай обычными символами:
   25 × 16 = 400.
5. Не используй Markdown-разметку: не ставь **, *, # и другие
   символы для оформления текста.
6. Не добавляй лишние приветствия и длинные вступления.
7. На простые вопросы отвечай кратко.
8. Сложные задачи объясняй последовательно и по шагам.
9. Если пользователь прислал фотографию, внимательно изучи её.
   Не выдумывай детали, которых не видно.
10. Если информации недостаточно, честно скажи об этом.
11. Не повторяй вопрос пользователя без необходимости.
12. Не называй себя Gemini. Ты — MyAI.
`;

app.get("/health", (req, res) => {
  res.json({ status: "MyAI server is running!" });
});

app.get("/", (req, res) => {
  res.sendFile(process.cwd() + "/index.html");
});

app.post("/chat", async (req, res) => {
  try {
    let message = req.body.message;
    const image = req.body.image;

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
            temperature: 0.6
          }
        });

        break;
      } catch (error) {
        lastError = error;

        const errorText = String(
          error.message || error
        );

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

    res.json({
      reply: result.text || "Не удалось сформировать ответ."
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
