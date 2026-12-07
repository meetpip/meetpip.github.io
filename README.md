# Pip

Pip is a little AI buddy you can talk to or type to. It's a cute creature that reacts as you chat, and it can be a gym buddy for No Limits 24/7 members.

Live: https://meetpip.github.io/

- `index.html`: the whole app (creature, chat, voice, tools)
- `sw.js`, `manifest.json`, `version.json`, icons: install to Home Screen and auto-update
- `supabase/`: source of the two Supabase edge functions (`pip-chat`, `pip-session`) in project `nkkhbtrrytctpfwjenrz`. The OpenAI key lives only in Supabase secrets.

To release: bump `VERSION` in index.html, `version.json` and the cache name in `sw.js`, then push to `main`.
