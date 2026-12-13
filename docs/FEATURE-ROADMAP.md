# Dibby Wemo Manager — Feature Roadmap

_Compiled 2026-12-12. A competitive feature survey mapped to this codebase, with effort/value and the files each item touches. This is a planning document, not a commitment._

> **Status (as of v2.2.0).** Shipped: **#1 Insight energy** (live watts, history, cost — v2.1.0) and **#7 energy alerts**, **#8 standby threshold**, **#9 backup/restore**, **#10 All Off** (v2.2.0).
> Already present, no work needed: **#3** (DWM rules = run-here, firmware rules = on-device; both editable), **sunrise/sunset offsets** (ScheduleEditor), **#6 Auto-off** (Countdown `on_to_off`), **#6 Motion** (existing Trigger rule), **#14 manual add-by-IP** (sidebar "+").
> The execution plan for everything remaining — prerequisites, approach, how to test, success criteria — is in **[ROADMAP-NEXT.md](ROADMAP-NEXT.md)**.

## Context

Belkin ended Wemo cloud services and app support on **2026-01-31**. The entire "keep inert Wemo hardware alive on the LAN" category is now community-driven. Dibby's niche — a local-first desktop manager with an always-on scheduler service, HomeKit bridge, MQTT bridge, Node-RED node and a Homebridge plugin — is already one of the most complete offerings. This roadmap is about widening that lead.

## Where Dibby already stands (baseline)

So the roadmap is read against reality, not reinvented:

- **Discovery + control**: SSDP discovery, `GetBinaryState`/`SetBinaryState` over a generic `soapWithFallback()` helper — `src/main/wemo.js`.
- **Device info**: name, model, IP, UDN, MAC, serial, firmware, hardware, signal strength — `DeviceInfoTab.jsx`.
- **Rules (two engines already!)**:
  - _On-device firmware rules_: FetchRules → SQLite → StoreRules (Schedule / Countdown / Away) — `src/main/wemo.js`, `rules.ipc.js`, editors under `components/rules/`.
  - _App/service-run "DWM rules"_: `scheduler.js` + `scheduler-standalone.js` (Windows service via node-windows) fire SOAP at scheduled times and also run **AlwaysOn** (enforce ON every 10 s) and **Trigger** (device A state change → action on device B).
- **Provisioning**: Wi-Fi AP list + ConnectHomeNetwork (2.4 GHz setup) — `wifi.ipc.js`.
- **Maintenance**: rename, reset data/Wi-Fi, factory reset, reboot, time sync — `wemo.js`.
- **Integrations**: HomeKit bridge + QR (`homekit-bridge`, hap-nodejs), MQTT bridge, Node-RED node, Homebridge plugin, local web server (`web-server.js`), Synology SPK + Docker packaging.
- **Organization**: device groups, custom ordering, voice aliases/commands.
- **State refresh**: 8-second polling loop (`App.jsx:154`).
- **Known limitation**: Wemo Dimmer V2 (WDS060) on newer RTOS firmware does **not** expose FetchRules/StoreRules.

## Prioritized roadmap

Effort: **S** ≈ <1 day · **M** ≈ a few days · **L** ≈ 1–2 weeks.

### Tier 1 — Strategic (changes what Dibby *is*)

| # | Feature | Idea source | Value | Effort | Depends on | Files / area |
|---|---------|-------------|-------|--------|-----------|--------------|
| 1 | **Insight energy: live + history + cost** | SwitchPilot, Insight app, node-red | High | M | — | `wemo.js` (add `getInsightParams`, `insight:1`/`/upnp/control/insight1`), `devices.ipc.js`, `store.js` (persist readings via bundled `sql.js`), new `EnergyTab`/card in `DeviceInfoTab.jsx`, chart in renderer |
| 2 | **MCP server edition** (control Wemo by natural language) | Wemo Ops Center | High (differentiator) | M | stable IPC/core actions | new `apps/mcp` or `packages/wemo-mcp` wrapping `wemo-core`; reuse existing SOAP layer |
| 3 | **"Run here vs store on device" as an explicit, first-class choice** | Wemo Ops Center | High (fixes a real gap) | M | existing DWM engine | `scheduler-standalone.js` (already runs schedules), `RuleEditor.jsx` (surface the toggle), `sun.js` (add sunrise/sunset offsets to DWM schedules) — **mostly exposing what exists** |
| 4 | **UPnP event subscriptions (push state)** | wemo-client, HA, Homebridge | High (feel) | M | — | `wemo.js` (SUBSCRIBE to eventing), replace/augment 8 s poll in `App.jsx`; unlocks #5 |

> **#3 note:** This is the single highest-leverage item because it directly addresses the **documented Dimmer V2 RTOS limitation** — a device that can't store firmware rules can still be scheduled by Dibby's own service, which already exists. The work is UI + sunrise/sunset offsets, not a new engine.

### Tier 2 — Headline features (visible user wins)

| # | Feature | Idea source | Value | Effort | Depends on | Files / area |
|---|---------|-------------|-------|--------|-----------|--------------|
| 5 | **Long-press actions** (2 s hold on switch/dimmer → fire a rule) | Home Assistant | Med-High | M | #4 (subscriptions) | `wemo.js` eventing, new rule type in `RuleEditor.jsx`, reuse `Trigger` action path in `scheduler-standalone.js` |
| 6 | **New rule types: Restart (power-cycle), Motion, Auto-off** | SwitchPilot | Med-High | M | — | new editors under `components/rules/editors/`, handlers in `scheduler-standalone.js`; `Auto-off` ≈ generalize existing Countdown |
| 7 | **Energy usage alerts** (on / standby / on-for-N) | Insight app, SwitchPilot | Med | S-M | #1 | new "Energy Alert" rule type driven by Insight wattage; same rules framework |
| 8 | **Standby threshold + $/kWh settings** | Insight app, Homebridge | Med | S | #1 | per-device setting in `store.js`, `DeviceInfoTab.jsx` |
| 9 | **Config backup / export-import** (one file; optional daily rotation) | SwitchPilot | Med (resilience) | S | — | `store.js` (serialize devices/groups/order/aliases/DWM rules/energy), `system.ipc.js`, settings UI |

### Tier 3 — UX polish & reach

| # | Feature | Idea source | Value | Effort | Depends on | Files / area |
|---|---------|-------------|-------|--------|-----------|--------------|
| 10 | **"All Off" / group scene buttons** | WSwitch, SwitchPilot | Med | S | — | `Sidebar.jsx` / main view, existing groups |
| 11 | **System-tray quick toggles** (desktop analog of iOS widgets) | SwitchPilot/WSwitch | Med | S-M | — | Electron `Tray` in `src/main/index.js`, favorites in `store.js` |
| 12 | **Offline-tolerant mobile web app + QR** | Wemo Ops Center | Med | M | — | `web-server.js` → PWA with last-seen state + queued changes |
| 13 | **Dimmer brightness + step control** | Homebridge, pywemo | Med (hardware-gated) | M | — | `wemo.js` (`SetBinaryState` + brightness), `DeviceCard.jsx`, `PowerButton.jsx` |
| 14 | **Manual add-by-IP** (SSDP fallback for VLANs) | Bit Switch, SwitchPilot | Med | S | — | discovery flow, `devices.ipc.js` |
| 15 | **Broader device classes** (Maker sensor, CoffeeMaker, CrockPot, Humidifier, bulbs) | pywemo | Low-Med (hardware-gated) | L | — | device-type map in `wemo.js:75`, `DeviceCard.jsx` icons |
| 16 | **Per-device poll interval / UPnP-vs-HTTP toggle** | Homebridge | Low-Med | S | #4 | settings, `store.js` |
| 17 | **UI scaling (up to 200%) + accessibility** | Wemo Ops Center | Low-Med | S | — | renderer CSS / zoom |

## Suggested sequencing

1. **#1 Insight energy** — self-contained, high visible payoff, `sql.js` already present. Pulls in #7 and #8 cheaply.
2. **#4 UPnP subscriptions** — platform upgrade that makes the UI instant and unlocks #5.
3. **#3 run-here-vs-device** — small, and it closes the Dimmer V2 gap you've already documented.
4. **#2 MCP server** — strategic, do once core actions are stable.
5. Polish tier opportunistically (#10, #11, #9 are near-free).

## Open questions / decisions needed

- **Hardware for testing**: energy (#1, #7, #8) needs a real **Insight plug (F7C029)**; brightness (#13) needs a **dimmer**; the current test device is a LightSwitch. What's actually on the network?
- **Scope of multi-brand** (#15 and beyond): stay Wemo-only, or follow SwitchPilot/Wemo Ops toward Kasa etc.? Big strategic fork.
- **MCP placement** (#2): new workspace in this monorepo vs. a separate repo like the `apiarya/wemo-mcp-server` precedent.

## Appendix — Insight protocol notes (for #1)

- Service `urn:Belkin:service:insight:1` at `/upnp/control/insight1`, action **`GetInsightParams`**.
- Returns one pipe-delimited string, roughly:
  `state | lastChange(epoch) | onFor(s) | onToday(s) | onTotal(s) | timePeriod | <reserved> | currentPower(mW) | todayEnergy | totalEnergy | powerThreshold(mW)`
- `currentPower` is milliwatts → divide by 1000 for watts.
- **Energy fields are the fiddly part**: the cumulative values are in **mW·minutes**, not Wh/kWh. Validate the conversion against a real plug (or a known-good reference like node-red-node-wemo, which reports `energyToday`/`energyTotal` in Wh) before trusting the kWh/cost figure.
- `state` vs `standby` depends on the configured `powerThreshold` (#8).

## Sources

- SwitchPilot — https://switchpilot.app
- Wemo Ops Center — https://github.com/qrussell/wemo-ops-center
- wemo-mcp-server — https://github.com/apiarya/wemo-mcp-server
- pywemo — https://pywemo.github.io/pywemo/pywemo.html
- Home Assistant Wemo (long-press) — https://www.home-assistant.io/integrations/wemo/
- bwp91 homebridge-wemo — https://github.com/bwp91/homebridge-wemo/wiki
- node-red-node-wemo — https://flows.nodered.org/node/node-red-node-wemo
- Belkin Insight usage/cost — https://www.howtogeek.com/250182/how-to-use-the-belkin-wemo-insight-switch-to-monitor-power-usage/
