# Methods study — Wemo Ops Center (how a mature peer did it)

_Compiled 2026-12-12. Source studied: `qrussell/wemo-ops-center` (MIT) and its wiki, plus the split-out
`apiarya/wemo-mcp-server`. **No code was copied.** This records their **methods** and how each maps to
Dibby's plan. Where a finding changes [ROADMAP-NEXT.md](ROADMAP-NEXT.md), it says so._

Wemo Ops Center is a Python/Tkinter desktop app + a headless server, both serving one HTTP API. It is a
good mirror of Dibby: same post-cloud niche, same two-engine scheduling, same provisioning ambitions.

---

## The ten methods worth borrowing

### 1. Stand on the reference protocol library, don't hand-roll
They delegate **all** protocol work — SSDP, SOAP, Insight, device typing — to **`pywemo`**. They write
zero SOAP. Dibby (Node) has no living equivalent library, and worse, hand-rolls the protocol in **two**
drifting places (`apps/desktop/src/main/wemo.js`, `packages/homebridge-plugin/lib/wemo-client.js`).
→ **Confirms foundation F1 (one shared client).** We can't adopt pywemo, but we adopt its *shape*:
device-type subclasses, a cached state object, Insight/Dimmer specializations. Port the method, keep our
Node code.

### 2. They poll with a state cache — they do **not** use UPnP eventing
State comes from `dev.get_state(force_update=False)` — pywemo's cached value refreshed by a poll loop.
No GENA `SUBSCRIBE`/`NOTIFY` anywhere.
→ **Changes the plan: downgrade F2 (UPnP eventing) from "foundation" to "optional differentiator."** A
consolidated cached poll is sufficient and is what the mature peer ships. The *only* feature that truly
needs eventing is **#5 long-press** (a poll can't reliably catch a physical button hold). Everything
else — instant-feeling state (#4) included — is good enough on a smarter poll. This removes the biggest
risk item from the critical path.

### 3. One local HTTP API is the single backbone
A Flask JSON API on **:5050** serves the desktop app, the mobile web app, **and** scripts / Home
Assistant / Node-RED — all the same endpoints (`/api/devices`, `/api/toggle/<name>`,
`/api/brightness/<name>`, `/api/schedules`, `/api/settings`, `/api/scan`, `/api/sync_clocks`).
→ **Reframes #12.** Dibby has Electron IPC *and* a separate `web-server.js`. The method: make the web
server the **canonical device API**, documented and stable, so the PWA, HA, Node-RED and scripts are all
first-class "for free." #12 becomes "harden + document the existing server API, then wrap a thin PWA
around it," not "build a PWA from scratch."

### 4. The offline PWA method (precise, and safety-aware)
The web app: page served from the server; polls every **2 s**; auto-refreshes when the server returns.
When the server is unreachable it shows **last-seen** state with a staleness banner, and:
- **greys out switches/sliders** — and deliberately **does not queue toggles** (so nothing switches
  unexpectedly on reconnect: a safety decision, not a gap);
- **does queue schedule/setting edits** marked "Waiting to sync," replayed **in order** on reconnect.
→ Copy this exact behavior for #12. The "queue config, never queue actuations" rule is the key insight.

### 5. Discovery = SSDP first, then an active subnet sweep
`pywemo.discover_devices()` (SSDP multicast) **then** a deep scan of auto-detected + user-saved subnets
(CIDR), with: interface enumeration via `ifaddr`, **skipping virtual adapters** (VPN/Docker/etc.), fast
rejection of non-Wemo ports to dodge pywemo's 10 s-per-port timeouts, and an optional periodic full scan.
→ **Improves Dibby**, which is SSDP-only (misses devices on VLANs / when multicast is filtered). Adopt
the SSDP + saved-subnet sweep method; it also reduces reliance on manual-IP-add.

### 6. Capability-based device model
`/api/devices` returns `type: "switch"|"dimmer"`, where `state` is `0/1` for switches but **doubles as
brightness 0–100** for dimmers, and `power_w`/`today_kwh` appear **only** for Insight — all derived from
values the poller already fetched (no extra network call per read).
→ The method for **#13 (dimmer)** and **#15 (device classes)**: model by capability, reuse the poll's
data, keep per-type fields additive. Mirrors how Dibby already gates the Energy card to Insight.

### 7. Two-engine scheduling — with conversion between them
Exactly Dibby's split: **Run by Wemo Ops** (service) vs **Stored on Device** (firmware), each rule
labeled with where it runs. Service method: check the list every **30 s**, run in the due minute **once
per day**, **skip if the computer was off** (no catch-up). Plus two features Dibby lacks:
**"Push to Device"** (service rule → firmware) and **"Copy to Wemo Ops"** (firmware rule → service).
→ **Validates Dibby's #3 design.** The conversion is a genuinely useful addition — especially **Copy to
Wemo Ops**, which is the clean answer to the **Dimmer V2 (WDS060) "no firmware rules" limitation**: run
it on the service instead. Worth adding as a small feature.

### 8. Firmware-rule safety guards (learn these before touching rules)
Their `device_rules.py` and `AGENTS.md` are explicit: **back up** the plug's rule DB (zip) before any
change; **refuse to write if the current rules can't be read, or changed since read**; **read back**
after writing; **set the device clock before saving** (plugs run rules on their own unreadable clock).
The sharp edge: pywemo's `rules_db_from_device` returns an **empty DB on HTTP error**, which would **wipe
a plug's rules** if uploaded.
→ Dibby's memory already notes the `version+2` + read-back pattern; this confirms it and adds the
"never upload a DB you failed to read" guard. Apply the same guards to Dibby's StoreRules path.

### 9. Security posture: trusted-LAN API + VPN guidance, not built-in auth
The :5050 API has **no authentication** by design; they document loudly "home network only, don't
port-forward, reach it from away via a **VPN** (WireGuard/Tailscale)" in the wiki and `SECURITY.md`.
→ **Answers ROADMAP-NEXT open decision #5.** Match this: document the trusted-LAN assumption and VPN
guidance now; treat an optional PIN/token as a later hardening item, not a blocker for #12.

### 10. MCP server as its own published repo
The MCP server was **split out** of the monorepo into `apiarya/wemo-mcp-server`, `pip`/`uvx`-installable,
listed in the **MCP Registry**. Their migration doc gives the reasons: the Registry needs base-repo URLs,
mixed app/MCP releases confuse users, and major MCP servers (GitHub, Cloudflare) use dedicated repos.
→ **Confirms ROADMAP-NEXT #2:** build Dibby's MCP server as its own repo (npm-published, Registry-listed),
consuming the F1 shared client. Don't nest it in the monorepo.

---

## What Dibby already does as well or better
- **Local sun math.** Dibby computes sunrise/sunset locally (`wemo-core/sun.js`); Wemo Ops calls
  `ipinfo.io` + `api.sunrise-sunset.org` (needs internet). Keep Dibby's offline method.
- **First-party Homebridge plugin.** Dibby ships its own plugin; Wemo Ops only *generates config* for the
  third-party `homebridge-wemo` (and can install Homebridge). Dibby is ahead here.
- **Richer maintenance client.** Dibby's `wemo.js` already has reboot (dynamic SCPD discovery), Wi-Fi
  provisioning, meta-info and AP list — on par with or beyond their provisioner.

---

## Net effect on the plan
1. **F2 (UPnP eventing) leaves the critical path** — poll smarter instead; keep eventing only as the
   enabler for #5 long-press, built last and only with hardware. _(biggest change)_
2. **#12 PWA is now "canonicalize + document the :5050 API, then thin PWA"** with their offline-queue
   method — smaller and clearer than before.
3. **New small win: "Copy firmware rule → service rule"** — the real fix for the Dimmer V2 limitation.
4. **Discovery upgrade (SSDP + subnet sweep, skip virtual adapters)** moves onto the list as a robustness
   win that also softens the need for manual-IP-add.
5. **F1, #2-as-own-repo, capability device model, firmware-rule guards, VPN security posture** — all
   **confirmed** as already planned; now evidence-backed.

_Clone kept for reference at `C:\Claude\Wemo\_research\wemo-ops-center` (outside the repo, untracked)._
