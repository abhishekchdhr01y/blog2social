import express from "express";
import fs from "fs";
import crypto from "crypto";
import { runPipeline } from "./pipeline.js";

const app = express();
app.use(express.json({ limit: "300kb" }));
app.use(express.static("public"));

const voice = JSON.parse(fs.readFileSync("voice.json", "utf-8"));
const MAX_RUNS_PER_DAY = Number(process.env.MAX_RUNS_PER_DAY || 5);
const RUN_LIMIT_MS = 8 * 60 * 1000; // a run is stopped after 8 minutes, so the lock always releases

const jobs = new Map();
let busy = false;
let busySince = 0;
let day = new Date().toISOString().slice(0, 10);
let runsToday = 0;

// stop waiting for a run that takes too long
function withLimit(promise, ms) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const e = new Error("This run took too long and was stopped. Please try again.");
      e.status = 504;
      reject(e);
    }, ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

app.get("/health", (req, res) => res.send("ok"));

// Demo proofs (uses no AI requests): demo.json first, then posts-final.json
app.get("/api/sample", (req, res) => {
  const file = ["demo.json", "posts-final.json"].find((f) => fs.existsSync(f));
  if (!file) return res.status(404).json({ error: "No saved demo yet." });
  res.json(JSON.parse(fs.readFileSync(file, "utf-8")));
});

app.get("/api/blog", (req, res) => {
  if (!fs.existsSync("blog.txt")) return res.status(404).json({ error: "blog.txt not found" });
  res.type("text/plain").send(fs.readFileSync("blog.txt", "utf-8"));
});

function friendly(err) {
  const msg = String(err.message || "");
  if (msg.includes("location is not supported"))
    return "Live runs are not available from this server's location right now. Please try 'Watch a demo run'.";
  if (err.daily) return err.message;
  if (err.status === 503) return "Google's AI service is busy right now. Please try again in a minute.";
  if (err.status === 504) return err.message;
  if (err.status === 429) return "The free AI limit was reached for now. Please try again later.";
  return msg.slice(0, 200) || "Something went wrong";
}

// Start a run: returns a job id immediately
app.post("/api/generate", (req, res) => {
  const blog = String(req.body?.blog || "").trim();
  const words = blog.split(/\s+/).filter(Boolean).length;
  if (words < 80) return res.status(400).json({ error: "Paste a full essay first (at least 80 words)." });
  if (words > 6000) return res.status(400).json({ error: "That essay is too long. Please keep it under 6000 words." });

  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) { day = today; runsToday = 0; }
  if (runsToday >= MAX_RUNS_PER_DAY) {
    return res.status(429).json({
      error: `Today's live runs are used up (${MAX_RUNS_PER_DAY} per day keeps this free). Try "Watch a demo run", or come back tomorrow.`,
    });
  }

  // safety: if a lock is older than the run limit plus a minute, it is stuck, so release it
  if (busy && Date.now() - busySince > RUN_LIMIT_MS + 60 * 1000) busy = false;

  if (busy) {
    const secs = Math.round((Date.now() - busySince) / 1000);
    return res.status(429).json({
      error: `The press is busy with another run (started ${secs} seconds ago). A run takes about 5 minutes, so please try again shortly.`,
    });
  }

  busy = true;
  busySince = Date.now();
  runsToday++;
  const id = crypto.randomUUID();
  const job = { status: "running", stage: 0 };
  jobs.set(id, job);

  withLimit(runPipeline(blog, voice, (s) => { job.stage = s; }), RUN_LIMIT_MS)
    .then((result) => {
      job.status = "done";
      job.result = result;
      try { fs.writeFileSync("last-run.json", JSON.stringify(result.posts, null, 2)); } catch {}
    })
    .catch((err) => { console.error(err); job.status = "error"; job.error = friendly(err); })
    .finally(() => { busy = false; setTimeout(() => jobs.delete(id), 30 * 60 * 1000); });

  res.json({ id });
});

// Check on a run
app.get("/api/job/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: "That run was not found. Please start it again." });
  res.json(job);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Pressroom is running at http://localhost:${PORT}`));