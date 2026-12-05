# Pressroom

One blog post in, ten social posts out, written in the author's own voice,
with every claim checked against the original text.

**Live demo:** (add your Render link here)

## What it does

Paste a blog post. Pressroom picks the strongest ideas, writes posts for
LinkedIn, X, Instagram, a 5-tweet thread and a short video script, then checks
each post against the source. Posts it cannot verify get a **CHECK ME** stamp
with the reason, so a human approves the final version.

## How it works

1. **Strategist:** extracts 10 ideas, each with an exact supporting quote.
   Code verifies that every quote exists in the blog.
2. **Platform writers:** five writers run in parallel, one per platform, each
   with its own length and style rules.
3. **Fact-check:** an AI pass must cite an exact blog sentence for every claim.
   Code verifies those citations too.
4. **Repair:** flagged posts are rewritten in one batched call. A rewrite is
   kept only if it has fewer problems than before.
5. **Final check:** everything is checked again. Anything doubtful is stamped
   CHECK ME with the reasons listed.

## Quality checks counted by code (not by AI)

- Length limits per platform
- No pasted stretches of the original blog
- No numbers or amounts that are not in the source
- Banned clichés and stiff AI-sounding words
- No invented "I used to think..." beliefs
- No repeated phrases inside a post, no overused words across the batch

## Results

- A live run takes about 5 minutes on the free tier.
- Writing 10 platform-specific posts by hand takes me roughly 90 minutes (my
  estimate; the page lets you change it).

## Honest limits

- Runs on a free Gemini tier (about 20 requests per model per day), so the app
  falls back across models and caps live runs per day. The demo button always works.
- The AI fact-checker is imperfect. That is why a person approves every post.
- Tuned and tested on one blog so far.

## Run locally

```bash
npm install
echo "GEMINI_API_KEY=your-key" > .env
npm start
```

Open http://localhost:3000

## Tech

Node.js, Express, Google Gemini API (`@google/genai`), vanilla JavaScript front end.