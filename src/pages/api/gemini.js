import { GoogleGenAI } from "@google/genai";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { text, tone } = req.body || {};
  if (!text || typeof text !== "string" || !text.trim()) {
    return res.status(400).json({ error: "Missing or invalid 'text' in request body" });
  }

  const prompt = `
You are a professional social media copywriter.  
Write a single best detailed social media post about the topic: ${text}.  
- The post tone should be ${tone || "neutral"}.  
- Start with a strong hook.  
- Use simple, engaging, and conversational language.  
- Highlight the unique value or importance of the topic.  
- End with a clear and compelling call-to-action.  
- Do not provide multiple options, variations, or headings.  
- Just return one final post text without labels.  
`;

  // Helper: sleep for ms
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Retry configuration
  const maxRetries = 3;
  const baseDelayMs = 1000; // 1s

  // Initialize Google GenAI client. The SDK will also read credentials from env if not provided here.
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

  try {
    let attempt = 0;
    while (attempt <= maxRetries) {
      try {
        const interaction = await ai.interactions.create({
          model: "gemini-3.6-flash",
          input: prompt,
        });

        // The SDK may expose output in different shapes. Try common accessors.
        const outputText =
          interaction?.output_text ||
          (Array.isArray(interaction?.output)
            ? interaction.output
                .map((o) => (Array.isArray(o.content) ? o.content.map((c) => c.text || "").join(" ") : o.text || ""))
                .join(" ")
            : null) ||
          (typeof interaction === "string" ? interaction : JSON.stringify(interaction));

        return res.status(200).json({ output: outputText, raw: interaction });
      } catch (err) {
        // Attempt to parse status code if SDK error exposes it; fallback to generic
        const status = err?.status || err?.code || (err?.response && err.response.status);

        // Retry on rate limit or 5xx
        if (status === 429 || (typeof status === "number" && status >= 500 && status < 600)) {
          attempt += 1;
          if (attempt > maxRetries) {
            return res.status(status || 429).json({ error: "Request failed after retries due to rate limiting or server error", details: err?.message || err });
          }
          const jitter = Math.floor(Math.random() * 1000);
          const delay = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
          console.warn(`Retrying GenAI request (attempt ${attempt}) after ${delay}ms; status=${status}`);
          await sleep(delay);
          continue; // retry
        }

        // For network or unknown errors, also retry a few times
        attempt += 1;
        if (attempt > maxRetries) {
          return res.status(502).json({ error: "Failed to call GenAI API", details: err?.message || err });
        }
        const jitter = Math.floor(Math.random() * 1000);
        const delay = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
        console.warn(`Error calling GenAI API, retrying (attempt ${attempt}) after ${delay}ms:`, err?.message || err);
        await sleep(delay);
        continue;
      }
    }

    return res.status(500).json({ error: "Unexpected error calling GenAI API" });
  } catch (err) {
    return res.status(500).json({ error: "Something went wrong", details: err.message });
  }
}
