import { askAI } from "./llm.js";

export async function runPipeline(blog, voice, onStage = () => {}) {
  // ---------- helpers ----------
  const clean = (s) =>
    s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const blogClean = clean(blog);
  const blogWords = new Set(blogClean.split(" "));
  const wordCount = (s) => s.trim().split(/\s+/).filter(Boolean).length;
  const has = (text, phrase) =>
    (" " + clean(text) + " ").includes(" " + clean(phrase) + " ");

  function sharedRun(text, source, n) {
    const src = " " + clean(source) + " ";
    const w = clean(text).split(" ").filter(Boolean);
    for (let i = 0; i + n <= w.length; i++) {
      const run = w.slice(i, i + n).join(" ");
      if (src.includes(" " + run + " ")) return run;
    }
    return null;
  }

  // a phrase of 4 words that appears twice inside one post
  function repeatedPhrase(text) {
    const noNumbers = text.replace(/(^|\n)\s*\d\s*\/\s*/g, "$1");
    const w = clean(noNumbers).split(" ").filter(Boolean);
    const seen = new Set();
    for (let i = 0; i + 4 <= w.length; i++) {
      const g = w.slice(i, i + 4).join(" ");
      if (seen.has(g)) return g;
      seen.add(g);
    }
    return null;
  }

  async function askJSON(prompt) {
    for (let i = 0; i < 3; i++) {
      try {
        return JSON.parse(await askAI(prompt, { json: true }));
      } catch (e) {
        if (e.status) throw e; // a real API error, not a JSON problem
        console.log("Bad JSON from the AI, retrying...");
      }
    }
    throw new Error("The AI kept returning invalid JSON");
  }

  const asText = (t) => (Array.isArray(t) ? t.join("\n\n") : String(t));

  // tidy spacing. For threads: split before each "1/", "2/"..., fix the space after
  // the slash, and put a blank line between tweets.
  const tidy = (platform, text) => {
    let t = String(text).replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();
    if (platform === "Thread") {
      t = t
        .split(/\n+(?=\s*\d\s*\/)/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => s.replace(/^(\d)\s*\/\s*/, "$1/ "))
        .join("\n\n");
    }
    return t;
  };

  // ---------- platform definitions ----------
  const PLATFORMS = [
    {
      name: "LinkedIn",
      count: 3,
      energies: [
        "a personal story moment, told with one concrete scene from the blog",
        "a bold, slightly provocative claim that the blog supports",
        "a practical takeaway the reader can try today",
      ],
      rules:
        "500 to 1000 characters. Short paragraphs separated by blank lines. A specific statement as the hook (not a question). End with a gentle invitation.",
      check: (t) =>
        t.length < 500 || t.length > 1000
          ? [`LinkedIn post is ${t.length} characters, it must be 500 to 1000`]
          : [],
    },
    {
      name: "X/Twitter",
      count: 3,
      energies: ["a sharp one-line insight", "an honest confession from the blog", "a contrast between two things"],
      rules:
        "120 to 260 characters. ONE complete thought in one or two sentences, not a list of short lines. No hashtags. No quotes unless under 15 words.",
      check: (t) =>
        t.length > 260 || t.length < 120
          ? [`tweet is ${t.length} characters, it must be 120 to 260`]
          : [],
    },
    {
      name: "Instagram",
      count: 2,
      energies: ["a tender, intimate moment", "a small invitation to try something today"],
      rules:
        "300 to 700 characters. Short lines with line breaks. A specific hook in the first line. Soft call to action.",
      check: (t) =>
        t.length < 300 || t.length > 700
          ? [`Instagram caption is ${t.length} characters, it must be 300 to 700`]
          : [],
    },
    {
      name: "Thread",
      count: 1,
      energies: ["a story told in 5 steps"],
      rules:
        "Exactly 5 tweets written as '1/ ...' to '5/ ...', each tweet on its own line, with a blank line between tweets. Each under 270 characters. Tweet 1 is the hook.",
      check: (t) => {
        const parts = t.split(/\n\s*\n/).filter(Boolean);
        const f = [];
        if (parts.length !== 5) f.push(`thread has ${parts.length} tweets, it must have 5`);
        if (parts.some((x) => x.length > 280)) f.push("a tweet in the thread is over 280 characters");
        return f;
      },
    },
    {
      name: "Video Script",
      count: 1,
      energies: ["spoken straight to the camera"],
      rules:
        "70 to 90 words. Written as 6 to 9 SHORT spoken lines, one line per beat, separated by line breaks. Conversational. The first line is a hook that works in 3 seconds. Every line says something NEW, no repeating. No stage directions.",
      check: (t) => {
        const n = wordCount(t);
        return n < 70 || n > 90 ? [`script is ${n} words, it must be 70 to 90`] : [];
      },
    },
  ];
  const platformOf = (name) => PLATFORMS.find((p) => p.name === name);

  // ---------- code-checked rules ----------
  const BANNED = [
    "have you ever", "did you know", "imagine", "in a world",
    "unlock", "game changer", "transform your life", "dive into", "embark",
    "the author", "journey",
    // stiff, AI-sounding words
    "conflate", "paradoxically", "utilize", "cognitive", "delve", "tapestry",
    "testament", "profound", "realm", "foster", "harness", "leverage",
    "elevate", "resonate", "navigate", "landscape",
  ];
  // formal words: only flagged when the blog itself does not use them
  const STIFF = [
    "individuals", "practitioners", "possess", "inequalities", "varying degrees",
    "directly produce", "thereby", "moreover", "furthermore", "additionally",
    "ultimately", "essentially", "significantly", "numerous", "multitude",
    "plethora", "facilitate", "regarding", "enables you", "by product",
  ];
  const INVENTED_BELIEF = [
    "i used to think", "i used to believe", "i expected", "i assumed",
    "i thought", "i wanted to quit", "i was wrong",
  ];
  // claims the blog must itself make before a post may make them
  const RISKY = [
    "studies", "research", "scientists", "science", "scientific", "proven",
    "percent", "centuries", "decades", "every single", "high achievers",
    "across industries", "everyone", "nobody", "always",
  ];
  const NUMBER_WORDS = [
    "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "eleven", "twelve", "twenty", "thirty", "fifty", "hundred", "thousand",
    "million", "double", "triple", "tenfold", "twofold", "twice",
  ];
  const OVERUSED = [
    ["transformation begins", 1], ["sit still", 2], ["noise", 2],
    ["quiet", 3], ["notice", 3], ["restless", 3],
  ];

  function numbersNotInBlog(text) {
    const noThreadNumbers = text.replace(/(^|\n)\s*\d\s*\/\s*/g, "$1");
    const found = [];
    for (const tok of clean(noThreadNumbers).split(" ")) {
      const isNum = /^\d+$/.test(tok) || NUMBER_WORDS.includes(tok);
      if (isNum && !blogWords.has(tok)) found.push(tok);
    }
    return [...new Set(found)];
  }

  function problems(p) {
    const f = [...platformOf(p.platform).check(p.text)];
    const pasted = sharedRun(p.text, blog, 12);
    if (pasted) f.push(`pasted from the blog: "${pasted}"`);
    for (const b of BANNED) if (has(p.text, b)) f.push(`uses banned phrase "${b}"`);
    for (const s of STIFF)
      if (has(p.text, s) && !has(blog, s)) f.push(`stiff wording "${s}", say it in plain words`);
    for (const b of INVENTED_BELIEF)
      if (has(p.text, b) && !has(blog, b))
        f.push(`invents a belief ("${b}") that is not in the blog`);
    const nums = numbersNotInBlog(p.text);
    if (nums.length)
      f.push(`uses numbers or amounts that are not in the blog: ${nums.join(", ")}`);
    for (const w of RISKY)
      if (has(p.text, w) && !has(blog, w)) f.push(`claims "${w}", which the blog does not say`);
    const rep = repeatedPhrase(p.text);
    if (rep) f.push(`repeats itself: "${rep}"`);
    const first = p.text.trim().split("\n")[0];
    if (first.trim().endsWith("?"))
      f.push("opens with a question, open with a specific statement instead");
    return f;
  }

  function batchProblems(posts) {
    const out = posts.map(() => []);
    for (const [phrase, max] of OVERUSED) {
      let seen = 0;
      posts.forEach((p, i) => {
        if (has(p.text, phrase)) {
          seen++;
          if (seen > max) out[i].push(`overused: "${phrase}" appears in too many posts, rephrase it`);
        }
      });
    }
    let q = 0;
    posts.forEach((p, i) => {
      if (p.text.trim().endsWith("?")) {
        q++;
        if (q > 3) out[i].push("too many posts end with a question, end with a statement instead");
      }
    });
    return out;
  }

  // ---------- stage 1: strategist ----------
  async function extractIdeas() {
    const prompt = `You are a content strategist. Read the blog and extract the 10 strongest, most DIFFERENT ideas for social posts: a surprising line, a personal moment, a counterintuitive point, a practical takeaway, a memorable quote. Order them from strongest to weakest.

For each idea return:
"angle": one sentence describing the post idea,
"facts": array of 2 to 4 facts or experiences the blog clearly states, briefly reworded. Include ONLY what the blog states. No numbers or amounts unless the blog gives them.
"quote": one complete sentence copied EXACTLY from the blog that supports the idea.

Return a JSON array of 10 items.

BLOG:
${blog}`;
    const ideas = await askJSON(prompt);
    if (!Array.isArray(ideas)) return [];
    return ideas.filter((i) => i && i.quote && blogClean.includes(clean(i.quote)));
  }

  // ---------- stage 2: platform writers ----------
  async function writePlatform(plat, ideas) {
    const briefs = ideas.map((idea, i) => ({
      post: i + 1,
      energy: plat.energies[i],
      angle: idea.angle,
      allowed_facts: idea.facts,
      supporting_quote: idea.quote,
    }));

    const prompt = `You are ghostwriting ${plat.count} ${plat.name} post(s) for the author of a blog. The posts must sound like a real person with a point of view, never like generic AI content.

BRAND VOICE CARD:
${JSON.stringify(voice, null, 2)}

BRIEFS (one post per brief; match each post's energy):
${JSON.stringify(briefs, null, 2)}

PLATFORM RULES (${plat.name}): ${plat.rules}

HONESTY RULES
- Use ONLY the allowed_facts for each post. Never invent experiences, beliefs, feelings, numbers, amounts, time spans, results or quotes.
- Do NOT add numbers or amounts of any kind (no "ten minutes", "tenfold", "five minutes") unless they appear in the allowed facts.
- Never write what the author "used to think", "expected" or "thought" unless it is in the allowed facts.
- Do not exaggerate. Keep the strength of the blog's claims ("can help" stays "can help"). No "studies show", "centuries", "always", "every single time".
- Write in fresh words. Do not copy sentences from the quote. One short exact quote (under 15 words) is allowed per post.

STYLE RULES
- Use plain, warm, everyday words, like a thoughtful friend talking. Short sentences. Be concrete.
- No formal or abstract words (for example: individuals, practitioners, possess, inequalities, conflate, paradoxically, cognitive, utilize, profound, foster, realm).
- Never repeat the same phrase twice inside one post. Every sentence must add something new.
- The first line must be a specific statement that creates curiosity or tension. NEVER open with a question, "Did you know", "Have you ever", or "Imagine".
- Make each post different in energy and structure. At most ONE of your posts may end with a question.
- Banned: "unlock", "game-changer", "transform your life", "dive into", "embark", "the author", "journey".
- Keep the voice card's words to avoid and emoji rules. Avoid the words quiet, noise, restless, notice unless truly needed.

Return a JSON array of exactly ${plat.count} items with keys "text" (one string) and "hook_style".`;

    const out = await askJSON(prompt);
    const list = Array.isArray(out) ? out : [];
    return list.slice(0, plat.count).map((o, i) => ({
      platform: plat.name,
      idea: ideas[i],
      text: tidy(plat.name, asText(o.text)),
      hook_style: o.hook_style || "",
    }));
  }

  // ---------- batched repair: ONE call fixes all flagged posts ----------
  async function repairAll(items) {
    if (items.length === 0) return;
    const payload = items.map((it) => ({
      number: it.number,
      platform: it.post.platform,
      platform_rules: platformOf(it.post.platform).rules,
      allowed_facts: it.post.idea.facts,
      supporting_quote: it.post.idea.quote,
      problems: it.flags,
      current_text: it.post.text,
    }));
    const prompt = `Rewrite each social post below to fix its listed problems. Keep what is already good, keep the author's voice and the same core idea, and keep it vivid, not flat. If a sentence is unsupported, replace it with something from that post's allowed_facts. Use plain, warm, everyday words. Add NO numbers or amounts. Never repeat a phrase inside one post. Follow each post's platform_rules (a thread keeps 5 tweets, each starting "1/ " to "5/ ", with a blank line between tweets). Do not copy more than 10 consecutive words from the blog. Never open with a question. Never write "the author" or "journey".

Return a JSON array with one item per post: {"number": 1, "text": "..."}

POSTS:
${JSON.stringify(payload, null, 2)}

BLOG (for reference only):
${blog}`;
    const out = await askJSON(prompt);
    if (!Array.isArray(out)) return;
    for (const o of out) {
      const it = items.find((x) => x.number === o.number);
      if (!it || !o.text) continue;
      const before = it.post.text;
      const oldScore = problems(it.post).length;
      it.post.text = tidy(it.post.platform, asText(o.text));
      if (problems(it.post).length > oldScore) it.post.text = before; // keep the better version
    }
  }

  // ---------- fact-checker with evidence verified by code ----------
  async function factCheck(posts) {
    const input = posts.map((p, i) => ({ number: i + 1, text: p.text }));
    const prompt = `You are a strict fact-checker. Go through each social post below sentence by sentence.
For every sentence that states something about the author's life, beliefs, feelings or experiences, or states a fact about the world, give the EXACT sentence from the blog that supports it. If no blog sentence supports it, set "evidence" to null.
Skip sentences that are only questions, invitations, advice or greetings.
Rewording a supported idea is fine. Invented past beliefs, invented events, invented numbers or time spans, invented feelings, and exaggerations that change the blog's meaning count as unsupported (evidence null).

Return a JSON array with one item per post:
{"number": 1, "claims": [{"sentence": "...", "evidence": "exact blog sentence or null"}]}

BLOG:
${blog}

POSTS:
${JSON.stringify(input, null, 2)}`;

    const report = await askJSON(prompt);
    const result = posts.map(() => []);
    if (!Array.isArray(report)) return result;
    for (const r of report) {
      const i = r.number - 1;
      if (!result[i]) continue;
      for (const c of r.claims || []) {
        const ok = c.evidence && blogClean.includes(clean(c.evidence)); // verified by code
        if (!ok) result[i].push(c.sentence);
      }
    }
    return result;
  }

  // ---------- run ----------
  onStage(0);
  const ideas = await extractIdeas();
  if (ideas.length === 0)
    throw new Error("Could not find quotable ideas in this text. Try a longer, cleaner essay.");
  const pool = Array.from({ length: 10 }, (_, i) => ideas[i % ideas.length]);

  onStage(1);
  let cursor = 0;
  const jobs = PLATFORMS.map((plat) => {
    const assigned = pool.slice(cursor, cursor + plat.count);
    cursor += plat.count;
    return writePlatform(plat, assigned);
  });
  const posts = (await Promise.all(jobs)).flat();

  const batch0 = batchProblems(posts);
  const firstDraftBroken = posts.filter((p, i) => problems(p).length || batch0[i].length).length;

  onStage(2);
  const unsupported = await factCheck(posts);
  const firstUnsupportedClaims = unsupported.reduce((n, u) => n + u.length, 0);
  const batch = batchProblems(posts);

  onStage(3);
  const items = [];
  posts.forEach((p, i) => {
    const flags = [
      ...problems(p),
      ...batch[i],
      ...unsupported[i].map((s) => `unsupported claim, remove it or replace it with something from the allowed facts: "${s}"`),
    ];
    if (flags.length) items.push({ number: i + 1, post: p, flags });
  });
  await repairAll(items);

  const finalUnsupported = await factCheck(posts);
  const finalBatch = batchProblems(posts);

  const short = (s) => (s.length > 150 ? s.slice(0, 147) + "..." : s);
  const result = posts.map((p, i) => {
    const notes = [
      ...problems(p),
      ...finalBatch[i],
      ...finalUnsupported[i].map((s) => `could not verify in your blog: "${s}"`),
    ];
    return {
      platform: p.platform,
      hook_style: p.hook_style,
      text: p.text,
      needs_review: notes.length > 0,
      notes: notes.slice(0, 3).map(short),
    };
  });

  return {
    posts: result,
    report: {
      firstDraftBroken,
      firstUnsupportedClaims,
      remainingUnsupportedClaims: finalUnsupported.reduce((n, u) => n + u.length, 0),
      stillFailingRules: posts.filter((p, i) => problems(p).length || finalBatch[i].length).length,
    },
  };
}