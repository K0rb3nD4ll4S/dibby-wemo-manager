# Dibby Wemo Manager — Next-Phase Execution Plan

_Compiled 2026-12-12, against the code as of v2.2.0. This is the "how and what's needed" companion to
[FEATURE-ROADMAP.md](FEATURE-ROADMAP.md): for every remaining Tier 1–3 item, what has to be true for
it to be built **and** succeed — prerequisites, approach, test strategy, success criteria, and risks._

The guiding reality: Dibby already controls devices well. What's left splits into **four foundations**
that several features share, plus **leaf features** that ride on them or need hardware. Building the
foundations first is what makes the leaves cheap and safe; building leaves first is what creates the
drift and risk this plan is designed to avoid.

---

## Part A — Why these aren't done yet (the honest blockers)

Three things, not laziness, gate the remainder:

1. **No test hardware here.** Energy (built) can't be verified without an Insight plug; brightness
   needs a dimmer; long-press needs a physical switch; extra device classes need Makers/bulbs/sensors.
   A device-control app should not ship control code that was never run against a device.
2. **No UPnP eventing in the codebase.** Every state read today is a poll. Instant state, long-press,
   and efficient alerts all want device-pushed events — a subsystem that doesn't exist yet.
3. **Two drifting client implementations.** `apps/desktop/src/main/wemo.js` and
   `packages/homebridge-plugin/lib/wemo-client.js` are near-duplicate SOAP+SSDP clients (same function
   names, maintained separately). Anything new that controls devices from a *third* place (an MCP
   server) would become a third copy. This must be resolved before #2, not after.

---

## Part B — The four foundations (build these first)

### F1 · Shared Wemo client package  _(enabler for #2; pays down real debt)_

**What:** extract the SOAP/SSDP/rules client into one package both the desktop app and the Homebridge
plugin consume. Candidate home: `packages/wemo-core` (today it only holds `sun`/`types`).

**Why it's the keystone:** `wemo.js` (desktop) and `wemo-client.js` (plugin) already duplicate
`soapRequest`, `soapWithFallback`, `getBinaryState`, `setBinaryState`, `resolveProductModel`,
`getDeviceInfo`, `discoverDevices`, `fetchRules`/`storeRules`/`createRule`/… — and they *have already
drifted* (the desktop copy has reboot/wifi-setup/meta-info the plugin lacks). A third consumer (MCP)
makes this worse. One client fixes it.

**Approach:** move the pure protocol layer (SOAP, SSDP, Insight parse, rules DB CRUD) into
`wemo-core`; keep Electron-specific bits (logging sink, store, location state) injected, not imported,
so the package stays runtime-agnostic. Desktop `wemo.js` becomes a thin adapter; plugin `wemo-client.js`
becomes a thin adapter.

**Test:** the existing pure unit tests (`parseInsightParams`, energy math) move with it and must still
pass; add parity tests asserting desktop and plugin produce identical SOAP bodies for the same call.

**Success criteria:** both the app and the plugin build and their existing behavior is unchanged;
`grep` shows one `soapRequest`, not two. **Effort: M. Risk: medium** (touches the plugin's hot path —
do it behind the existing plugin test/CI, release the plugin only after a real Homebridge smoke test).

> **Revised after studying Wemo Ops Center** ([RESEARCH-wemo-ops-center.md](RESEARCH-wemo-ops-center.md)):
> that mature peer **polls with a state cache and ships no UPnP eventing at all.** So **F2 is demoted
> from a foundation to an optional differentiator** — a smarter consolidated poll is enough for instant-
> feeling state (#4), and eventing is only genuinely required for **#5 long-press**. Build it last, with
> hardware, not up front. The headings below keep F2's description for when/if #5 is tackled.

### F2 · UPnP eventing subsystem  _(now: optional; only truly needed for #5 long-press)_

**What:** a GENA client — `SUBSCRIBE` to a device's `basicevent1` (and `insight1`) event URL, host a
local HTTP callback that receives `NOTIFY` posts, parse the pushed `BinaryState`/`InsightParams`,
renew subscriptions before timeout, and unsubscribe on teardown.

**What's needed that we already have:** `web-server.js` already runs an `http.createServer` bound to
`0.0.0.0` — the `NOTIFY` callback can be hosted there (or a sibling server on a fixed port), so we are
not starting from zero on "a server the devices can reach."

**What's genuinely new / risky:** the callback host must be reachable by the devices on the LAN
(firewall rules on Windows; the right interface IP when the machine is multi-homed/VPN'd), and
subscriptions must be renewed on a timer and re-established after a device reboots. None of this is
verifiable without at least one real device on the same subnet.

**Approach:** additive and reversible — introduce eventing as an *augmentation* of the current poll,
not a replacement. If a device is subscribed and healthy, lengthen/skip its poll; if events stop
arriving, fall back to polling. This guarantees no regression even if eventing misbehaves on a given
network.

**Test:** against a real device — subscribe, toggle the device physically, confirm a `NOTIFY` updates
the UI with no poll; pull the network and confirm fallback. Add a unit test for the NOTIFY XML parser.

**Success criteria:** physical state changes appear in the UI in <1 s without polling, and disabling
eventing returns to exact current behavior. **Effort: L. Risk: high** (network-dependent; ship behind
a setting defaulted off until proven on several networks).

### F3 · Scheduler reconciliation  _(enabler for #6 Restart and any future server-run rule)_

**What:** make the in-process scheduler (`scheduler.js`) and the standalone Windows service
(`scheduler-standalone.js`) agree on how DWM time-based rules are built and fired. Today they diverge:
the standalone service builds its time schedule from **device firmware**, while the in-process one also
fires DWM Schedule/Countdown/Away. A new DWM rule type (e.g. Restart) added to only one will behave
differently depending on whether the service is installed — a silent, confusing inconsistency.

**Approach:** factor the "DWM rule → timed actions" builder into one shared module both schedulers call
(parallel to how `energy-alerts.js` is already shared between them). Then new rule types are added once.

**Test:** a shared unit test feeding the same rule set to both and asserting identical fire plans.

**Success criteria:** a DWM rule fires identically with the service on or off. **Effort: M. Risk: medium.**

### F4 · Hardware test bench  _(enabler for #4, #5, #13, #15, and verifying #1/#7)_

**What:** physical devices on the dev LAN. Not code — procurement. See the shopping list in Part D.
Without it, the items below can be written but not honestly called "done and tested."

---

## Part C — Leaf features (grouped by what unblocks them)

### Wave 1 — needs only F1 (no hardware)

- **#2 MCP server.** A standalone MCP server (stdio) exposing tools: `list_devices`, `get_state`,
  `set_state`, `discover`, and (for Insight) `get_energy`. **Build it as its own package consuming F1's
  client** — this is exactly why F1 comes first, and mirrors what the sibling `wemo-mcp-server` project
  did by keeping it separate. _Test:_ drive the server over stdio with scripted JSON-RPC (initialize →
  tools/list → tools/call) and assert framing/results; control calls can be checked against a mock
  client with no hardware. _Success:_ a real MCP client (Claude Desktop/Code) lists and toggles a
  device. **Effort: M. Risk: low once F1 exists.**

### Wave 2 — small UI, no hardware, no foundation

- **#16 per-device poll interval** — add an optional interval to device settings; the refresh loop
  (`App.jsx`) reads it. _Success:_ a device set to 30 s polls at 30 s; default unchanged. **S.**
- **#17 UI scaling** — a zoom setting via Electron `webFrame.setZoomFactor`, persisted. _Success:_
  setting survives restart and scales the UI. **S.**
- **#11 tray quick-toggles** — a tray menu listing devices/groups with on/off. Electron main-process
  (`Tray`/`Menu`); reuses existing set-state. _Caveat:_ GUI behavior can't be unit-tested — verify by
  running the app. **S–M.**
- **NEW · Discovery upgrade** (from the research) — SSDP first, then an active sweep of auto-detected +
  user-saved subnets (CIDR), skipping virtual adapters, with fast non-Wemo-port rejection. Finds devices
  on VLANs / where multicast is filtered, and softens the need for manual-IP-add. _Success:_ a device on
  a different subnet is found without typing its IP. **S–M, no hardware beyond a second subnet.**
- **#12 mobile PWA** — _reframed after the research:_ first make `web-server.js` the **canonical,
  documented device API** (the peer serves desktop + phone + HA + scripts from one :5050 API), then wrap
  a thin installable PWA around it. Adopt their **offline method**: poll every ~2 s; when the server is
  unreachable show last-seen state + staleness banner, grey out controls and **never queue toggles**
  (safety), but **queue setting/schedule edits** and replay in order on reconnect. _Success:_ phone on
  the LAN installs it and toggles a device; config edits made offline sync on reconnect; no actuation
  replays. **M.**

### Wave 3 — needs a foundation and/or hardware

- **#6 Restart (power-cycle) rule** — _needs F3._ New DWM rule: at scheduled time, OFF → wait N s → ON.
  Add once to the shared builder. _Test:_ unit-test the fire plan (two timed actions); verify live with
  any switch. **S once F3 exists.**
- **NEW · "Copy firmware rule → service rule"** (from the research) — convert an on-device rule to a
  DWM rule run by Dibby's scheduler. Small, and it's the **clean fix for the Dimmer V2 (WDS060) no-
  firmware-rules limitation**: run its schedule on the service instead. _Needs F3._ **S.**
- **#4 UPnP push state** — _optional; see the F2 note._ A smarter consolidated poll (the peer's approach)
  likely satisfies this without eventing; reach for F2 only if poll-based state proves not live enough.
- **#5 long-press actions** — _needs F2 + a physical switch._ Wemo switches emit a long-press event via
  eventing; map it to an action. Can't start before F2. **M after F2.**
- **#13 dimmer brightness** — _needs a WDS060 dimmer._ Add `SetBinaryState` brightness / `GetBinaryState`
  brightness parsing to F1's client and a slider in the UI. Model is already recognized
  (`resolveProductModel`). _Test:_ live against the dimmer. **M.**
- **#15 more device classes** (Maker, Motion sensor, bulbs/groups) — _needs those devices._ Each adds a
  device-type branch in F1's client + a tailored card. Scope per class once hardware is in hand. **M–L.**

---

## Part D — Hardware shopping list (the single biggest unblocker)

Post-shutdown these are second-hand only; prices approximate:

| Device | Model | Unblocks |
|---|---|---|
| Insight Smart Plug | F7C029 | **verify #1 energy + #7 alerts** (already built, unproven) |
| WiFi Smart Dimmer | WDS060 | #13 brightness; confirm the documented RTOS rules limitation |
| Light Switch | WLS040 | #5 long-press; general F2 eventing bench |
| Maker | F7C043 | #15 (contact-sensor/relay class) |
| Motion Sensor | F7C028 | #15 + validating the "Motion = Trigger" assumption live |

One Insight + one switch covers the highest-value verification (energy, alerts, eventing, long-press).

---

## Part E — Recommended sequence

1. **F1 shared client** — pays down real debt now, unblocks #2. _(no hardware)_
2. **Wave 2 quick wins** (#16, #17, #11) in parallel — cheap, visible, independent. _(no hardware)_
3. **#2 MCP server** — strategic, on top of F1. _(no hardware)_
4. **#12 PWA** — if mobile access is wanted. _(no hardware)_
5. **F4 hardware arrives** → **verify #1/#7**, then **F2 eventing**, then **#4/#5**, **#13**, **#15**.
6. **F3 + #6 Restart** — slot in whenever a power-cycle rule is wanted; independent of hardware.

Everything above the hardware line can proceed today. Everything below should wait for devices rather
than shipping unverified control code.

---

## Part F — Open decisions for the owner

1. **Hardware:** which devices can you put on the dev LAN, and when? This sets the whole below-the-line
   order. (One Insight + one switch is the minimum high-value bench.)
2. **MCP server home:** its own repo (like the sibling project) or a package in this monorepo? Affects
   how F1 is published.
3. **MCP scope:** control-only, or also expose rules CRUD and energy history as tools?
4. ~~**Eventing default**~~ — _resolved by the research:_ the peer ships no eventing and polls with a
   cache. Plan to do the same; revisit eventing only for #5 long-press. No decision needed now.
5. ~~**PWA auth**~~ — _resolved by the research:_ the peer runs the LAN API with **no auth** and documents
   "home network only, reach it via VPN, don't port-forward." Adopt the same posture (document it; treat
   an optional token as later hardening). Confirm you're comfortable with trusted-LAN-only for #12.
