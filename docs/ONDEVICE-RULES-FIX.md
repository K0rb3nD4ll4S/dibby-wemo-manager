# On-device rules: why they don't run, and the exact fix

_Compiled 2026-12-12. Diagnosis of Dibby's long-standing "rules save but the plug never switches"
problem, with the authoritative runnable layout. Evidence: pywemo's `schedule.py` (PR 1021, merged
2026-12-05) and Wemo Ops Center's `device_rules.py`, both derived from the **Wemo Android app 1.30.2**
and verified on real hardware. SwitchPilot (closed source) reaches the same result; this is the open
proof of the method it uses._

## The diagnosis

A Wemo plug **accepts and stores** almost any rules DB you upload — `StoreRules` returns success, the
`ruleDbVersion` advances, and reading the DB back shows your rule. **But the firmware only *executes*
rules whose rows exactly match the layout the Wemo Android app writes. Anything else is kept and
silently ignored.** pywemo states this directly:

> "The rows match what the Wemo Android app (1.30.2) writes for a schedule; **the device ignores rules
> that use other values.**"

Dibby was reverse-engineered from the **iOS** app, whose schedules use a **"Time Interval"** rule with a
real `EndTime`. The firmware accepts that shape but does not run it — exactly the failure we saw. (Wemo
Ops hit the identical wall: their v5.6.0 wrote an interval layout that a Wemo Mini stored but never
fired; v5.6.1 switched to the layout below and it ran.)

**Independent corroboration (web).** pywemo PR #1021's own description: _"Every on or off moment is its
own 'Simple Switch' rule. **A 'Time Interval' rule with a duration turned the plug on and off again
within a second.**"_ So on some firmware the Time-Interval layout isn't merely ignored — the duration
makes the plug flip on→off within a second (a second, distinct wrong behavior). pywemo **issue #1025** is
a third party hitting this independently: a "Time Interval" rule, XML-escaped CDATA, `processDb` toggled,
multiple versions — `StoreRules` still failed on a **WSP080 RTOS 4.00.x** plug (`Store rules fail!`),
re-confirming both that Time-Interval is the wrong path and that RTOS plugs refuse `StoreRules` outright
(our known limitation). Belkin's own support article lists the Wemo app's schedule actions separately as
*on*, *off*, and *on until time* — consistent with per-action rules.

## The runnable layout (authoritative)

A schedule is **one `"Simple Switch"` rule per action** (an ON rule and/or an OFF rule — never one rule
carrying both), each with **one `RULEDEVICES` row per day**. Two ON+OFF times become two rules, named
`X (ON)` and `X (OFF)`; a single time is just `X`.

**RULES row (one per action):**

| Column | Value |
|---|---|
| `Name` | `X`, or `X (ON)` / `X (OFF)` when both times are set |
| `Type` | **`Simple Switch`** ← the fix |
| `RuleOrder` | `2` |
| `StartDate` | **`12201983`** |
| `EndDate` | **`12201983`** (same as StartDate) |
| `State` | `1` (enabled) |
| `Sync` | `NOSYNC` |

**RULEDEVICES row (one per selected day):**

| Column | Value |
|---|---|
| `DeviceID` | the target device UDN |
| `GroupID` | `0` |
| `DayID` | **Sunday-first: 1=Sun, 2=Mon … 7=Sat** |
| `StartTime` | seconds after local midnight |
| `RuleDuration` | `0` |
| `StartAction` | `1.0` (ON) or `0.0` (OFF) |
| `EndAction` | **equal to `StartAction`** ← the fix (not `-1`, not the opposite) |
| `SensorDuration` | `2` |
| `Type` | `-1` |
| `Value` | `-1` |
| `Level` | `-1` |
| `ZBCapabilityStart` / `ZBCapabilityEnd` | `""` |
| `OnModeOffset` / `OffModeOffset` | `0` |
| `CountdownTime` | `-1` |
| `EndTime` | **`-1`** ← the fix (no real end time) |

Clock: schedules run on the device's own clock, so **`TimeSync` before saving** and again when the UTC
offset changes (DST). TimeSync args: `UTC` (unix seconds), `TimeZone` (UTC offset in hours, `.5` for
half-hour zones), `dst` (`1`/`0`), `DstSupported` (`1`/`0`).

## Dibby vs. the runnable layout — what to change

Grounded in the current code:

| Field | Dibby now | Must be | Where |
|---|---|---|---|
| Rule `Type` for a schedule | `"Time Interval"` | **`"Simple Switch"`**, one rule per action | [wemo.js:42](apps/desktop/src/main/wemo.js:42), [:1249](apps/desktop/src/main/wemo.js:1249) |
| `EndTime` | a real time (`86340` / the OFF time) | **`-1`** | [wemo.js:1239](apps/desktop/src/main/wemo.js:1239), [:1320](apps/desktop/src/main/wemo.js:1320) |
| `EndAction` | `-1.0` | **= `StartAction`** | [wemo.js:1013](apps/desktop/src/main/wemo.js:1013), the inserts |
| `StartDate` / `EndDate` | `12201982` / `07301982` | **`12201983` / `12201983`** | [wemo.js:1007](apps/desktop/src/main/wemo.js:1007), [:1250](apps/desktop/src/main/wemo.js:1250) |
| One rule per schedule (ON+OFF together) | yes (interval) | **split into per-action rules** | `createRule` / `updateRule` |
| `DayID` Sunday-first | ✅ already correct | keep | `types.js`, translation sites |
| `processDb=1` | ✅ already correct | keep | [wemo.js:1067](apps/desktop/src/main/wemo.js:1067) |

So two things are already right (the painful DayID and `processDb` fixes). The remaining, decisive change
is the **rule *shape*: Simple-Switch-per-action with `EndAction=StartAction` and `EndTime=-1`**, not a
single Time-Interval rule.

## Implementation plan (surgical)

1. **Writer** (`createRule` in `wemo.js`, and the `updateRule` path): for a Schedule, build **one
   `Simple Switch` RULES row per action** (ON and/or OFF), name them `… (ON)` / `… (OFF)`, set
   `EndAction = StartAction`, `EndTime = -1`, `StartDate = EndDate = 12201983`; one RULEDEVICES row per
   day in Sunday-first `DayID`. Drop the "real EndTime (86340)" logic for schedules.
2. **Reader** (`dumpRules`/list): group the two `… (ON)`/`… (OFF)` Simple-Switch rules back into one
   UI schedule, reading the action from `StartAction` and the time from `StartTime`. Keep showing
   foreign rules read-only.
3. **Editor/model:** a UI schedule maps to 1–2 device rules; edit/delete operate on the pair.
4. **Keep the guards** (already present / from the peers): back up the DB before writing; never upload a
   DB you failed to read; read back after writing and confirm; TimeSync before saving.
5. **Scope:** on-device Schedule only. Countdown/Away/sensor rules are separate `Type`s — don't convert
   them to Simple Switch.

## Verification — mandatory, and only on real hardware

Both reference projects are explicit that **a passing round-trip does not prove a rule runs** — that is
the precise trap Dibby fell into. The fix can only be confirmed by watching a real plug switch:

1. On a real Wemo (a Mini/plug that exposes the Rules service), create a Simple-Switch schedule a few
   minutes ahead and **watch it physically switch**.
2. Confirm the Wemo **Android** app reads it back as the right day/time (round-trip).
3. Note model + firmware in the result (e.g. `2.00.11565`). RTOS firmware (`4.00.x`, e.g. WSP080) has no
   Rules service — unchanged limitation; use a service-run rule there instead.

Until that hardware check passes, ship it behind the existing "experimental" labeling, and keep the
service-run (DWM) scheduler as the reliable path.
