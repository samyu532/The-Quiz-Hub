
import express from "express";
import fetch from "node-fetch";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const GEMINI_KEY = process.env.GEMINI_API_KEY;
if (!GEMINI_KEY) {
  console.warn("⚠️ GEMINI_API_KEY is missing in .env");
}

app.get("/", (req, res) => res.send("✅ Quiz API running"));

function parsePlainTextQuiz(raw) {
  
  raw = raw.replace(/```json|```/g, "").trim();

  
  const blocks = raw.split(/\n\s*\d+\s*[\.\)]\s*/).filter(Boolean);

  const questions = blocks.map((block) => {
    const lines = block.split("\n").map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) return null;

    
    let questionLine = lines[0];
    
    questionLine = questionLine.replace(/^\*\*|\*\*$/g, "").trim();

    
    const optionLines = lines.filter(l => /^[a-d]\s*[\)\.:\-]\s*/i.test(l) || /^[abcd]\)/i.test(l));
   
    if (optionLines.length === 0) {
      for (const l of lines.slice(1)) {
        if (/^[a-d]\)/i.test(l) || /^[a-d]\./i.test(l)) optionLines.push(l);
      }
    }

    
    const options = optionLines.map(l => l.replace(/^[a-d]\s*[\)\.:\-]\s*/i, "").replace(/\*\*/g, "").trim());

    
    let answer = null;
    const ansLine = lines.find(l => /correct answer/i.test(l) || /^answer[:\s]/i.test(l));
    if (ansLine) {
      
      const m = ansLine.match(/([a-d])\)?\s*[:\)]?\s*(.+)$/i);
      if (m) {
        answer = m[2].replace(/\*\*/g, "").trim();
      } else {
        
        const parts = ansLine.split(":");
        answer = parts.slice(1).join(":").replace(/\*\*/g, "").trim();
      }
    } else {
      
      const boldOpt = optionLines.find(l => /\*\*/.test(l));
      if (boldOpt) answer = boldOpt.replace(/^[a-d]\s*[\)\.:\-]\s*/i, "").replace(/\*\*/g, "").trim();
    }

    
    if (!answer && options.length) answer = options[0];

    return {
      question: questionLine,
      options,
      answer
    };
  }).filter(Boolean);

  return questions;
}

app.post("/generate-quiz", async (req, res) => {
  try {
    const { text, num_questions = 5 } = req.body;
    if (!text) return res.status(400).json({ error: "Missing 'text' in request body" });

    
    const prompt = `Generate ${num_questions} multiple-choice quiz questions from the text below.
RETURN ONLY VALID JSON in this exact schema (no explanations, no extra text):

{
  "quiz": [
    {
      "question": "string",
      "options": ["string","string","string","string"],
      "answer": "string"
    }
  ]
}

Text:
"""${text}"""`;

    const hfResp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${GEMINI_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      }
    );

    const data = await hfResp.json();

    
    console.log("🔎 GEMINI RAW RESPONSE:", JSON.stringify(data, null, 2));

    
    const candidateText =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ||
      data?.candidates?.[0]?.output?.content ||
      data?.candidates?.[0]?.message?.content ||
      (typeof data === "string" ? data : "");

    if (!candidateText) {
      return res.status(500).json({ error: "No text returned by Gemini", raw: data });
    }

    
    let parsed = null;
    try {
      parsed = JSON.parse(candidateText);
    } catch (e) {
      
      const jsonMatch = candidateText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          parsed = JSON.parse(jsonMatch[0]);
        } catch (e2) {
          
          parsed = null;
        }
      }
    }

    if (parsed && Array.isArray(parsed.quiz)) {
      return res.json(parsed);
    }

    
    const questions = parsePlainTextQuiz(candidateText);

    if (!questions || questions.length === 0) {
      
      return res.json({ quiz: [], raw: candidateText });
    }

    return res.json({ quiz: questions });
  } catch (err) {
    console.error("Server error:", err);
    res.status(500).json({ error: err.message });
  }
});

app.listen(3000, () => console.log("✅ Server listening on http://localhost:3000"));
