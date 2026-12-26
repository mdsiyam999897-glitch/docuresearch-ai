import express from "express";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

dotenv.config();
const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.post("/api/research", async (req, res) => {
  try {
    const topic = String(req.body?.topic || "").trim();
    if (topic.length < 3) return res.status(400).json({ error: "অনুগ্রহ করে অন্তত ৩ অক্ষরের একটি বিষয় লিখুন।" });
    if (topic.length > 300) return res.status(400).json({ error: "বিষয়টি ৩০০ অক্ষরের মধ্যে রাখুন।" });
    if (!process.env.TAVILY_API_KEY) return res.status(503).json({ error: "সার্চ চালু করতে সার্ভারে TAVILY_API_KEY যোগ করতে হবে। README.md দেখুন।" });

    const searchResp = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: process.env.TAVILY_API_KEY,
        query: topic,
        search_depth: "advanced",
        topic: "general",
        max_results: 12,
        include_answer: "advanced",
        include_raw_content: false
      })
    });
    const searchData = await searchResp.json();
    if (!searchResp.ok) {
      return res.status(searchResp.status).json({ error: searchData?.detail || searchData?.message || "সার্চ সেবা থেকে উত্তর পাওয়া যায়নি।" });
    }

    let banglaReport = "";
    let aiWarning = "";
    if (process.env.GEMINI_API_KEY && (searchData.results || []).length) {
      const sourceText = (searchData.results || []).map((r, i) =>
        `[${i + 1}] শিরোনাম: ${r.title || ""}\nURL: ${r.url || ""}\nতারিখ: ${r.published_date || "উল্লেখ নেই"}\nপ্রাপ্ত অংশ: ${r.content || ""}`
      ).join("\n\n").slice(0, 24000);

      const prompt = `তুমি একজন সতর্ক বাংলা তথ্য-গবেষণা সহকারী। নিচের সার্চ ফলাফলের ভিত্তিতে "${topic}" বিষয়ে বাংলায় একটি সংক্ষিপ্ত, নিরপেক্ষ গবেষণা নোট তৈরি করো।\nনিয়ম:\n- উৎসে নেই এমন তথ্য যোগ করবে না।\n- নিশ্চিত তথ্য ও অনিশ্চিত/যাচাই-প্রয়োজন তথ্য আলাদা করবে।\n- পরিসংখ্যানের বছর ও প্রেক্ষাপট থাকলে উল্লেখ করবে।\n- প্রতিটি দাবির শেষে সংশ্লিষ্ট উৎস নম্বর [১], [২] এভাবে দেবে।\n- উৎসের মধ্যে মতবিরোধ থাকলে তা জানাবে।\n- এটি চূড়ান্ত সত্য নয়; প্রাথমিক গবেষণা নোট।\n\nসার্চ ফলাফল:\n${sourceText}`;
      try {
        const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
        const aiResp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2 } })
        });
        const aiData = await aiResp.json();
        if (aiResp.ok) {
          banglaReport = aiData?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("\n") || "";
        } else {
          aiWarning = "বাংলা AI সারাংশ তৈরি হয়নি; সার্চের মূল ফলাফল নিচে আছে।";
        }
      } catch {
        aiWarning = "বাংলা AI সারাংশ তৈরি করা যায়নি; মূল উৎসগুলো পাওয়া গেছে।";
      }
    } else {
      aiWarning = "বাংলা AI সারাংশের জন্য GEMINI_API_KEY যোগ করুন। আপাতত সার্চের পাওয়া অংশ ও মূল লিংক দেখানো হচ্ছে।";
    }

    res.json({
      topic,
      answer: searchData.answer || "",
      report: banglaReport,
      aiWarning,
      results: (searchData.results || []).map(r => ({
        title: r.title || "শিরোনাম পাওয়া যায়নি",
        url: r.url || "",
        content: r.content || "",
        publishedDate: r.published_date || "",
        score: typeof r.score === "number" ? r.score : null
      }))
    });
  } catch (e) {
    res.status(500).json({ error: "সার্চ করার সময় সমস্যা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।" });
  }
});

app.get("/api/status", (_req, res) => {
  res.json({ searchReady: Boolean(process.env.TAVILY_API_KEY), aiReady: Boolean(process.env.GEMINI_API_KEY) });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`DocuResearch AI চলছে: http://localhost:${port}`));