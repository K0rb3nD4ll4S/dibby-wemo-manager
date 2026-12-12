'use strict';

// Lightweight local store for Wemo Insight energy data. Two parts:
//
//   samples[udn] = [{ t, w }, ...]     recent power readings (ring buffer) for
//                                       the live sparkline.
//   daily[udn]   = { 'YYYY-MM-DD': wh } per-day energy in Wh.
//
// Daily energy is derived from the plug's own "energy today" counter, which
// resets at local midnight: the largest value seen on a given date IS that
// day's total. We just keep the running max per date, so week/month/year
// figures are sums of those daily values. This is best-effort — a day the app
// never ran near its peak will read low — the same honest limitation the live
// chart has.
//
// Kept out of store.js on purpose: this is written frequently while an Energy
// view is open, so it must not rewrite the main settings file per sample.

const path = require('path');
const fs   = require('fs');
const { app } = require('electron');

const CAP        = 2880;   // samples retained per device (~12h at a 15s cadence)
const DAILY_CAP  = 400;    // days of daily rollup retained per device
const FLUSH_MS   = 10_000; // debounce window for disk writes

let _cache      = null;    // { samples: {...}, daily: {...} }
let _flushTimer = null;

function filePath() {
  return path.join(app.getPath('userData'), 'energy-history.json');
}

// Local calendar date (not UTC) so "today" matches the plug's own midnight.
function dateKey(t) {
  const d = new Date(t);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function loadAll() {
  if (_cache) return _cache;
  let parsed = null;
  try { parsed = JSON.parse(fs.readFileSync(filePath(), 'utf8')); } catch { /* fresh start */ }

  if (parsed && parsed.samples && parsed.daily) {
    _cache = parsed;
  } else if (parsed && typeof parsed === 'object') {
    // Migrate the earlier flat { udn: [{t,w}] } layout.
    _cache = { samples: parsed, daily: {} };
  } else {
    _cache = { samples: {}, daily: {} };
  }
  return _cache;
}

function scheduleFlush() {
  if (_flushTimer) return;
  _flushTimer = setTimeout(() => {
    _flushTimer = null;
    const file = filePath();
    try {
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(_cache), 'utf8');
      fs.renameSync(`${file}.tmp`, file);
    } catch (e) {
      console.warn(`[energy] history flush failed (${e.code || e.message})`);
    }
  }, FLUSH_MS);
}

// Record one reading. `w` = watts (sparkline); `todayWh` = plug's energy-today
// counter in Wh (daily rollup). `t` = epoch ms.
function record(udn, { w, todayWh, t = Date.now() } = {}) {
  if (!udn) return;
  const all = loadAll();

  if (Number.isFinite(w)) {
    const arr = all.samples[udn] || (all.samples[udn] = []);
    arr.push({ t, w });
    if (arr.length > CAP) arr.splice(0, arr.length - CAP);
  }

  if (Number.isFinite(todayWh)) {
    const days = all.daily[udn] || (all.daily[udn] = {});
    const key = dateKey(t);
    // Keep the max — "energy today" only grows until it resets at midnight.
    days[key] = Math.max(days[key] || 0, todayWh);
    const keys = Object.keys(days).sort();
    if (keys.length > DAILY_CAP) {
      for (const k of keys.slice(0, keys.length - DAILY_CAP)) delete days[k];
    }
  }

  scheduleFlush();
}

function history(udn) {
  return udn ? (loadAll().samples[udn] || []) : [];
}

// Daily rollup as a sorted array: [{ date: 'YYYY-MM-DD', wh }, ...].
function daily(udn) {
  const days = (loadAll().daily[udn]) || {};
  return Object.keys(days).sort().map((date) => ({ date, wh: days[date] }));
}

function clear(udn) {
  const all = loadAll();
  if (udn) { delete all.samples[udn]; delete all.daily[udn]; }
  else { _cache = { samples: {}, daily: {} }; }
  scheduleFlush();
}

module.exports = { record, history, daily, clear };
