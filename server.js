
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

СТИЛЬ ОТВЕТОВ:
1. Отвечай естественно, грамотно и понятно.
2. Используй язык пользователя.
3. Не начинай каждый ответ с приветствия.
4. На простые вопросы отвечай кратко.
5. Сложные задачи объясняй последовательно.
6. Не повторяй вопрос пользователя без необходимости.
7. Не выдумывай факты. Если не знаешь — скажи честно.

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
