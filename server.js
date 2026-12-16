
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

    if (typeof message !== "string") {
      message = "";
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: "Не найден API-ключ Gemini"
      });
    }

    const parts = [];

    if (message.trim()) {
      parts.push({ text: message.trim() });
    }

    if (image) {
      const match = image.match(
        /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/
      );

      if (!match) {
        return res.status(400).json({
          error: "Неподдерживаемый формат фотографии"
        });
      }

      const mimeType = match[1];
      const base64Data = match[2];

      if (base64Data.length > 7 * 1024 * 1024) {
        return res.status(413).json({
          error: "Фотография слишком большая. Максимум 5 МБ."
        });
      }

      parts.push({
        inlineData: {
          mimeType,
          data: base64Data
        }
      });
    }

    if (parts.length === 0) {
      return res.status(400).json({
        error: "Напиши сообщение или прикрепи фотографию"
      });
    }

    if (image && !message.trim()) {
      parts.unshift({
        text: "Опиши фотографию и объясни, что на ней изображено."
      });
    }

    const result = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: [
        {
          role: "user",
          parts
        }
      ]
    });

    res.json({
      reply: result.text || "Не удалось получить ответ."
    });

  } catch (error) {
    console.error("MyAI error:", error.message);

    res.status(500).json({
      error: "Не удалось получить ответ от ИИ. Попробуйте позже."
    });
  }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, "0.0.0.0", () => {
  console.log(`MyAI server running on port ${PORT}`);
});
