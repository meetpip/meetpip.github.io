// Pip voice session: mints a short-lived OpenAI Realtime key so the real key never reaches the phone.
// Secrets: OPENAI_API_KEY (required). Optional: PIP_DAILY_CAP (default 150 sessions/day).
import { createClient } from "jsr:@supabase/supabase-js@2";

const ALLOWED = ["https://meetpip.github.io", "https://benwintle73.github.io", "http://localhost", "http://127.0.0.1"];
const MODEL = "gpt-realtime-2.1";
const VOICES = ["marin", "cedar", "coral", "sage", "verse", "alloy", "shimmer", "ash", "ballad", "echo"];

function cors(origin: string) {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
  };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "";
  const h = cors(origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (!ALLOWED.some((a) => origin.startsWith(a))) {
    return new Response(JSON.stringify({ error: "origin" }), { status: 403, headers: h });
  }
  const key = Deno.env.get("OPENAI_API_KEY");
  if (!key) return new Response(JSON.stringify({ error: "no_key" }), { status: 503, headers: h });

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const cap = Number(Deno.env.get("PIP_DAILY_CAP") || 150);
  const { data: n } = await sb.rpc("pip_bump", { cap });
  if (typeof n === "number" && n > cap) {
    return new Response(JSON.stringify({ error: "cap" }), { status: 429, headers: h });
  }

  let body: { voice?: string; instructions?: string } = {};
  try { body = await req.json(); } catch { /* empty */ }
  const voice = VOICES.includes(String(body.voice)) ? body.voice : "marin";
  const instructions = String(body.instructions || "").slice(0, 6000);

  const tools = [
    { type: "function", name: "get_time", description: "Current local date and time for the user.", parameters: { type: "object", properties: {} } },
    { type: "function", name: "get_weather", description: "Current weather and today's forecast for the user's location, or a named place.",
      parameters: { type: "object", properties: { place: { type: "string", description: "Town or city. Leave empty for the user's own location." } } } },
    { type: "function", name: "remember", description: "Save a short fact the user asks you to remember, or a lasting fact about them (name, likes, family).",
      parameters: { type: "object", properties: { fact: { type: "string" } }, required: ["fact"] } },
    { type: "function", name: "forget", description: "Forget saved facts that match the words given.",
      parameters: { type: "object", properties: { about: { type: "string" } }, required: ["about"] } },
    { type: "function", name: "set_timer", description: "Start a countdown timer.",
      parameters: { type: "object", properties: { seconds: { type: "number" }, label: { type: "string" } }, required: ["seconds"] } },
    { type: "function", name: "gym_my_stats", description: "The user's No Limits 24/7 gym attendance: last visit, days since, visits in the last 7 and 30 days, weekly streak, lifetime visits.", parameters: { type: "object", properties: {} } },
    { type: "function", name: "gym_membership", description: "The user's No Limits gym membership: name, status, dates, next payment date, holds.", parameters: { type: "object", properties: {} } },
    { type: "function", name: "gym_busy", description: "The No Limits live gym count: people in the gym right now, how busy it is, and usual numbers by hour today and for each day of the week.", parameters: { type: "object", properties: {} } },
    { type: "function", name: "gym_leaderboard", description: "The user's rank on the No Limits gym leaderboards (days visited this month and this year, lifetime visits).", parameters: { type: "object", properties: {} } },
    { type: "function", name: "diary_programs", description: "List the No Limits Training Diary's workout programs and the workouts (days) in each.", parameters: { type: "object", properties: {} } },
    { type: "function", name: "diary_workout", description: "One workout from a Training Diary program: warm-up, exercises with sets, reps and rest, cool-down.", parameters: { type: "object", properties: { program: { type: "string", description: "Program name or id, e.g. Foundation 1" }, day: { type: "string", description: "Workout name like Upper A, or day number" } }, required: ["program"] } },
    { type: "function", name: "diary_exercise", description: "How to do an exercise, from the Training Diary exercise guide: setup, execution, cues, common mistakes.", parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
    { type: "function", name: "weather_warnings", description: "Current official Bureau of Meteorology weather warnings for an Australian state (default Victoria).", parameters: { type: "object", properties: { state: { type: "string", description: "vic, nsw, qld, sa, wa, tas, nt or act" } } } },
    { type: "function", name: "open_app", description: "Show the user a button that opens another app: the Training Diary, the Weather app (optionally for a place), SkyView 3D radar or the live gym count page.", parameters: { type: "object", properties: { app: { type: "string", enum: ["training_diary", "weather", "skyview", "live_count"] }, place: { type: "string" } }, required: ["app"] } },
    { type: "function", name: "set_mood", description: "Change Pip's face to match the moment.",
      parameters: { type: "object", properties: { mood: { type: "string", enum: ["happy", "excited", "sad", "surprised", "sleepy", "love"] } }, required: ["mood"] } },
  ];

  const session = (withTranscribe: boolean) => ({
    session: {
      type: "realtime",
      model: MODEL,
      instructions,
      tools,
      tool_choice: "auto",
      audio: {
        input: {
          ...(withTranscribe ? { transcription: { model: "gpt-4o-mini-transcribe" } } : {}),
          turn_detection: { type: "semantic_vad", eagerness: "auto" },
        },
        output: { voice },
      },
    },
  });

  const mint = (withTranscribe: boolean) =>
    fetch("https://api.openai.com/v1/realtime/client_secrets", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(session(withTranscribe)),
    });

  let r = await mint(true);
  if (r.status === 400) r = await mint(false);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    return new Response(JSON.stringify({ error: "openai", status: r.status, detail: j?.error?.message || "" }), { status: 502, headers: h });
  }
  return new Response(JSON.stringify({ key: j.value, expires_at: j.expires_at, model: MODEL }), { headers: h });
});
