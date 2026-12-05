import fs from "fs";
import { askAI } from "./llm.js";

const samples = fs.readFileSync("voice-samples.txt", "utf-8");

const prompt = `You are a brand voice analyst.
Read the sample posts below, all written by one person or brand.
Create a "voice card" that another writer could follow to sound exactly like them.

Return a JSON object with these keys:
"tone": short description of the overall tone,
"point_of_view": first person, second person, etc.,
"sentence_style": length, rhythm, punctuation habits,
"vocabulary_to_use": array of typical words or phrases,
"words_to_avoid": array of words or cliches they never use,
"hook_patterns": array of how their posts usually open,
"emoji_usage": how and when they use emojis,
"cta_style": how they end posts

SAMPLES:
${samples}`;

const raw = await askAI(prompt, { json: true });
const card = JSON.parse(raw);

fs.writeFileSync("voice.json", JSON.stringify(card, null, 2));
console.log(JSON.stringify(card, null, 2));