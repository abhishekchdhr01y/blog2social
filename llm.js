import "dotenv/config";
import { GoogleGenAI } from "@google/genai";

// Tried in this order. Change the names here if Google retires one.
const MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"];

const ai = new GoogleGenAI({});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const skipUntil = new Map(); // model -> time until which we skip it

export async function askAI(prompt, { json = false, retries = 5 } = {}) {
  for (const model of MODELS) {
    if ((skipUntil.get(model) || 0) > Date.now()) continue;

    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: json ? { responseMimeType: "application/json" } : {},
        });
        return response.text;
      } catch (err) {
        // Daily free limit reached: skip this model for an hour, try the next one
        if (String(err.message).includes("PerDay")) {
          skipUntil.set(model, Date.now() + 60 * 60 * 1000);
          console.log(`${model}: daily limit reached, trying the next model...`);
          break;
        }
        const retryable = err.status === 503 || err.status === 429;
        if (!retryable || attempt === retries) throw err;

        const wait = 2000 * 2 ** (attempt - 1); // 2s, 4s, 8s, 16s
        console.log(`${model} returned ${err.status}. Retry ${attempt}/${retries - 1} in ${wait / 1000}s...`);
        await sleep(wait);
      }
    }
  }
  const e = new Error("All free models have reached today's limit. Please try again tomorrow.");
  e.status = 429;
  e.daily = true;
  throw e;
}