// Pip: relays the No Limits live gym count (counts only, no member data) so the Pip app can read it.
const ALLOWED = ["https://meetpip.github.io", "https://benwintle73.github.io", "http://localhost", "http://127.0.0.1"];
const SRC = "https://www.nolimitshealthclubs.com.au/.netlify/functions/live-occupancy";

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "";
  const h = { "Access-Control-Allow-Origin": origin || "*", "Access-Control-Allow-Headers": "content-type", "Content-Type": "application/json", "Cache-Control": "no-store" };
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (!ALLOWED.some((a) => origin.startsWith(a))) return new Response(JSON.stringify({ error: "origin" }), { status: 403, headers: h });
  try {
    const r = await fetch(SRC, { headers: { Accept: "application/json" } });
    const d = await r.json();
    if (!d || !d.ok) return new Response(JSON.stringify({ ok: false }), { headers: h });
    const hourNow = Number(new Date().toLocaleString("en-US", { timeZone: "Australia/Melbourne", hour: "numeric", hour12: false })) % 24;
    const hours = (d.busy && d.busy.hours) || [];
    const out = {
      ok: true, people_now: d.count, likely_range: d.range, level: d.levelLabel, message: d.message,
      updated: d.updatedAt, delayed: !!d.stale,
      usual_rest_of_today: hours.filter((x: { hour: number }) => x.hour >= hourNow).map((x: { hour: number; expected: number }) => ({ hour: x.hour, usual_people: Math.round(x.expected) })),
      next_quieter_hour: d.busy && d.busy.quieter ? d.busy.quieter.hour : null,
      week: ((d.busy && d.busy.week) || []).map((w: { dow: number; hours: { hour: number; expected: number }[] }) => ({
        day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][w.dow],
        hours: w.hours.map((x) => [x.hour, Math.round(x.expected)]),
      })),
    };
    return new Response(JSON.stringify(out), { headers: h });
  } catch {
    return new Response(JSON.stringify({ ok: false }), { status: 502, headers: h });
  }
});
