
import express from "express";
import cors from "cors";
import { GoogleGenAI } from "@google/genai";

const app = express();

app.use(cors());
app.use(express.json({ limit: "8mb" }));
app.use(express.static(process.cwd()));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY
});

app.get("/health", (req, res) => {
  res.json({ status: "MyAI server is running!" });
});

app.get("/", (req, res) => {
  res.sendFile(process.cwd() + "/index.html");
});

function isTemporaryError(error) {
  const message = String(
    error?.message || error || ""
  ).toLowerCase();

  return (
    message.includes("503") ||
    message.includes("429") ||
    message.includes("unavailable") ||
    message.includes("high demand") ||
    message.includes("resource_exhausted")
  );
}

async function generateWithRetry(contents) {
  const delays = [2000, 4000, 8000];

  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents
      });
    } catch (error) {
      console.error(
        `Gemini attempt ${attempt + 1} failed:`,
        error?.message || error
      );

      if (!isTemporaryError(error) || attempt === 3) {
        throw error;
      }

      await new Promise(resolve =>
        setTimeout(resolve, delays[attempt])
      );
    }
  }

  throw new Error("Gemini did not respond");
}

app.post("/chat", async (req, res) => {
  try {
    const message = req.body.message;
    const image = req.body.image;

    if (
      (!message || typeof message !== "string") &&
      !image
    ) {
      return res.status(400).json({
        error: "Введите сообщение или прикрепите фотографию."
      });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: "Не найден API-ключ Gemini."
      });
    }

    const parts = [];

    if (message && typeof message === "string") {
      parts.push({ text: message });
    } else {
      parts.push({
        text: "Опиши, что изображено на фотографии."
      });
    }

    if (image) {
      const match = image.match(
        /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/
      );

      if (!match) {
        return res.status(400).json({
          error: "Неподдерживаемый формат фотографии."
        });
      }

      const mimeType = match[1];
      const data = match[2];

      if (data.length > 7 * 1024 * 1024) {
        return res.status(413).json({
          error: "Фотография слишком большая."
        });
      }

      parts.push({
        inlineData: {
          mimeType,
          data
        }
      });
    }

    const result = await generateWithRetry([
      {
        role: "user",
        parts
      }
    ]);

    res.json({
      reply: result.text || "Gemini не вернула текстовый ответ."
    });

  } catch (error) {
    console.error("MyAI final error:", error?.message || error);

    const message = String(
      error?.message || ""
    ).toLowerCase();

    if (isTemporaryError(error)) {
      return res.status(503).json({
        error: "Gemini сейчас перегружена. Я попробовала повторить запрос, но ответа пока нет. Попробуйте ещё раз немного позже."
      });
    }

    res.status(500).json({
      error: "Не удалось получить ответ от ИИ. Попробуйте позже."
    });
  }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, "0.0.0.0", () => {
  console.log(`MyAI server running on port ${PORT}`);
});
