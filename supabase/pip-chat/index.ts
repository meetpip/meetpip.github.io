// Pip text chat: forwards a short conversation to OpenAI and returns Pip's reply (or tool calls for the app to run).
// Secrets: OPENAI_API_KEY (required). Optional: PIP_CHAT_MODEL (default gpt-5-mini), PIP_CHAT_CAP (default 600 messages/day).
import { createClient } from "jsr:@supabase/supabase-js@2";

const ALLOWED = ["https://meetpip.github.io", "https://benwintle73.github.io", "http://localhost", "http://127.0.0.1"];
const FALLBACK_MODELS = ["gpt-5-mini", "gpt-4.1-mini", "gpt-4o-mini"];

const TOOLS = [
  { name: "get_time", description: "Current local date and time for the user.", parameters: { type: "object", properties: {} } },
  { name: "get_weather", description: "Current weather and today's and tomorrow's forecast for the user's location, or a named place.",
    parameters: { type: "object", properties: { place: { type: "string", description: "Town or city. Empty for the user's own location." } } } },
  { name: "remember", description: "Save a short fact the user asks you to remember, or a lasting fact about them (name, likes, family).",
    parameters: { type: "object", properties: { fact: { type: "string" } }, required: ["fact"] } },
  { name: "forget", description: "Forget saved facts that match the words given.",
    parameters: { type: "object", properties: { about: { type: "string" } }, required: ["about"] } },
  { name: "set_timer", description: "Start a countdown timer.",
    parameters: { type: "object", properties: { seconds: { type: "number" }, label: { type: "string" } }, required: ["seconds"] } },
  { name: "gym_my_stats", description: "The user's No Limits 24/7 gym attendance: last visit, days since, visits in the last 7 and 30 days, weekly streak, lifetime visits.", parameters: { type: "object", properties: {} } },
  { name: "gym_membership", description: "The user's No Limits gym membership: name, status, dates, next payment date, holds.", parameters: { type: "object", properties: {} } },
  { name: "gym_busy", description: "The No Limits live gym count: people in the gym right now, how busy it is, and usual numbers by hour today and for each day of the week.", parameters: { type: "object", properties: {} } },
  { name: "gym_leaderboard", description: "The user's rank on the No Limits gym leaderboards (days visited this month and this year, lifetime visits).", parameters: { type: "object", properties: {} } },
  { name: "diary_programs", description: "List the No Limits Training Diary's workout programs and the workouts (days) in each.", parameters: { type: "object", properties: {} } },
  { name: "diary_workout", description: "One workout from a Training Diary program: warm-up, exercises with sets, reps and rest, cool-down.", parameters: { type: "object", properties: { program: { type: "string", description: "Program name or id, e.g. Foundation 1" }, day: { type: "string", description: "Workout name like Upper A, or day number" } }, required: ["program"] } },
  { name: "diary_exercise", description: "How to do an exercise, from the Training Diary exercise guide: setup, execution, cues, common mistakes.", parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
  { name: "weather_warnings", description: "Current official Bureau of Meteorology weather warnings for an Australian state (default Victoria).", parameters: { type: "object", properties: { state: { type: "string", description: "vic, nsw, qld, sa, wa, tas, nt or act" } } } },
  { name: "open_app", description: "Show the user a button that opens another app: the Training Diary, the Weather app (optionally for a place), SkyView 3D radar or the live gym count page.", parameters: { type: "object", properties: { app: { type: "string", enum: ["training_diary", "weather", "skyview", "live_count"] }, place: { type: "string" } }, required: ["app"] } },
  { name: "set_mood", description: "Change Pip's face to match the moment.",
    parameters: { type: "object", properties: { mood: { type: "string", enum: ["happy", "excited", "sad", "surprised", "sleepy", "love"] } }, required: ["mood"] } },
].map((f) => ({ type: "function", function: f }));

function cors(origin: string) {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
  };
}

// deno-lint-ignore no-explicit-any
function clean(messages: any[]): any[] {
  const out = [];
  for (const m of (Array.isArray(messages) ? messages : []).slice(-40)) {
    if (!m || !["system", "user", "assistant", "tool"].includes(m.role)) continue;
    // deno-lint-ignore no-explicit-any
    const x: any = { role: m.role, content: m.content == null ? null : String(m.content).slice(0, 6000) };
    if (m.role === "assistant" && Array.isArray(m.tool_calls)) {
      x.tool_calls = m.tool_calls.slice(0, 6).map((c: { id: string; function: { name: string; arguments: string } }) => ({
        id: String(c.id), type: "function", function: { name: String(c.function?.name), arguments: String(c.function?.arguments || "{}").slice(0, 2000) },
      }));
    }
    if (m.role === "tool") x.tool_call_id = String(m.tool_call_id);
    out.push(x);
  }
  return out;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "";
  const h = cors(origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (!ALLOWED.some((a) => origin.startsWith(a))) return new Response(JSON.stringify({ error: "origin" }), { status: 403, headers: h });
  const key = Deno.env.get("OPENAI_API_KEY");
  if (!key) return new Response(JSON.stringify({ error: "no_key" }), { status: 503, headers: h });

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const cap = Number(Deno.env.get("PIP_CHAT_CAP") || 600);
  const { data: n } = await sb.rpc("pip_bump", { cap });
  if (typeof n === "number" && n > cap) return new Response(JSON.stringify({ error: "cap" }), { status: 429, headers: h });

  let body: { messages?: unknown[] } = {};
  try { body = await req.json(); } catch { /* empty */ }
  const messages = clean(body.messages as unknown[]);
  if (!messages.length) return new Response(JSON.stringify({ error: "empty" }), { status: 400, headers: h });

  const pref = Deno.env.get("PIP_CHAT_MODEL");
  const models = pref ? [pref, ...FALLBACK_MODELS.filter((m) => m !== pref)] : FALLBACK_MODELS;
  let last = "";
  for (const model of models) {
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, tools: TOOLS, tool_choice: "auto", ...(model.startsWith("gpt-5") ? { reasoning_effort: "minimal" } : {}) }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      const msg = j.choices?.[0]?.message || {};
      return new Response(JSON.stringify({ message: { role: "assistant", content: msg.content ?? null, tool_calls: msg.tool_calls }, model }), { headers: h });
    }
    last = j?.error?.message || String(r.status);
    // Only try the next model when this one isn't available; other errors (bad key, no credit) stop here.
    if (!(r.status === 404 || /model/i.test(last))) {
      return new Response(JSON.stringify({ error: "openai", status: r.status, detail: last }), { status: 502, headers: h });
    }
  }
  return new Response(JSON.stringify({ error: "openai", detail: last }), { status: 502, headers: h });
});
