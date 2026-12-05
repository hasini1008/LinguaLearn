// LinguaLearn backend: serves the website and provides an AI tutor API.
require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");

const app = express();
app.set("trust proxy", 1);
const PORT = process.env.PORT || 3000;
const MODEL = process.env.MODEL || "claude-sonnet-5-5";
const API_KEY = process.env.ANTHROPIC_API_KEY;

app.use(cors());
app.use(express.json({ limit: "20kb" }));
app.use(express.static(path.join(__dirname, "public")));

// Very small rate limiter: max 20 requests per minute per IP
const hits = new Map();
function rateLimit(req, res, next) {
  const now = Date.now(), ip = req.ip;
  const list = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (list.length >= 20) return res.status(429).json({ error: "Too many requests. Please wait a minute." });
  list.push(now); hits.set(ip, list); next();
}

const SYSTEM = (lang) => `You are LinguaLearn's friendly language tutor for beginners.
The learner is studying ${lang}. Answer in simple English.
When translating, give: the ${lang} word or sentence, a pronunciation guide (romanization for non-Latin scripts), and one short example sentence.
Keep replies under 120 words. If the question is not about language learning, politely steer back to it.`;

app.get("/api/health", (req, res) => res.json({ ok: true, aiConfigured: Boolean(API_KEY) }));

app.post("/api/tutor", rateLimit, async (req, res) => {
  const { message, language = "Spanish", history = [] } = req.body || {};
  if (typeof message !== "string" || !message.trim() || message.length > 500)
    return res.status(400).json({ error: "Please send a message of up to 500 characters." });
  if (!API_KEY) return res.status(503).json({ error: "AI tutor is not configured. Add ANTHROPIC_API_KEY to .env." });

  // keep only the last 6 valid turns of history
  const turns = (Array.isArray(history) ? history : [])
    .filter(h => h && ["user", "assistant"].includes(h.role) && typeof h.content === "string")
    .slice(-6).map(h => ({ role: h.role, content: h.content.slice(0, 1000) }));

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": API_KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: MODEL, max_tokens: 400, system: SYSTEM(String(language).slice(0, 30)),
        messages: [...turns, { role: "user", content: message.trim() }]
      })
    });
    const data = await r.json();
    if (!r.ok) return res.status(502).json({ error: data?.error?.message || "AI service error." });
    const reply = (data.content || []).filter(b => b.type === "text").map(b => b.text).join("\n");
    res.json({ reply });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not reach the AI service." });
  }
});

app.listen(PORT, () => console.log(`LinguaLearn running at http://localhost:${PORT}`));
