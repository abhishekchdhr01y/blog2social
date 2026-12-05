import "dotenv/config";
import { GoogleGenAI } from "@google/genai";

// Tried in this order. Change the names here if Google retires one.
const MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"];
const CALL_TIMEOUT_MS = 90 * 1000; // give up on a single AI call after 90 seconds

const ai = new GoogleGenAI({});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const skipUntil = new Map(); // model -> time until which we skip it

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const e = new Error("The AI took too long to answer.");
      e.status = 504;
      reject(e);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function askAI(prompt, { json = false, retries = 5 } = {}) {
  for (const model of MODELS) {
    if ((skipUntil.get(model) || 0) > Date.now()) continue;

    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model,
            contents: prompt,
            config: json ? { responseMimeType: "application/json" } : {},
          }),
          CALL_TIMEOUT_MS
        );
        return response.text;
      } catch (err) {
        // Daily free limit reached: skip this model for an hour, try the next one
        if (String(err.message).includes("PerDay")) {
          skipUntil.set(model, Date.now() + 60 * 60 * 1000);
          console.log(`${model}: daily limit reached, trying the next model...`);
          break;
        }
        // 503 = busy, 429 = free-tier limit, 504 = our own timeout
        const retryable = err.status === 503 || err.status === 429 || err.status === 504;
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