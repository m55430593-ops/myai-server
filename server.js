
import express from "express";
import cors from "cors";
import { GoogleGenAI } from "@google/genai";

const app = express();

app.use(cors());
app.use(express.json({ limit: "20kb" }));
app.use(express.static(process.cwd()));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY
});

// Проверка работы сервера
app.get("/health", (req, res) => {
  res.json({ status: "MyAI server is running!" });
});

// Главная страница MyAI
app.get("/", (req, res) => {
  res.sendFile(process.cwd() + "/index.html");
});

// Общение с настоящим ИИ
app.post("/chat", async (req, res) => {
  try {
    const message = req.body.message;

    if (!message || typeof message !== "string") {
      return res.status(400).json({
        error: "Введите сообщение"
      });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: "Не найден API-ключ Gemini"
      });
    }

    const result = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: message
    });

    res.json({
      reply: result.text
    });

  } catch (error) {
    console.error("MyAI error:", error);

    res.status(500).json({
      error: "Не удалось получить ответ от ИИ. Попробуйте позже."
    });
  }
});

// Запуск сервера
const PORT = process.env.PORT || 3000;

app.listen(PORT, "0.0.0.0", () => {
  console.log(`MyAI server running on port ${PORT}`);
});
