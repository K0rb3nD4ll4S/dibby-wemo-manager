'use strict';

// Pure evaluation logic for Insight "energy usage alert" rules, shared by both
// the in-process scheduler and the standalone service so the two can never
// drift. No I/O here — callers fetch the reading and deliver the notification.
//
// EnergyAlert rule shape (a DWM rule):
//   { id, name, type:'EnergyAlert', enabled,
//     targetDevices: [{ udn, host, port, name }],
//     condition: 'power_above' | 'power_below' | 'on_for',
//     thresholdW:   number,   // for power_above / power_below
//     onForMinutes: number,   // for on_for
//     thenAction:  'notify' | 'notify_off' }   // optional device action
//
// A reading is the object returned by wemo.getInsightParams():
//   { isOn, currentPowerW, onForSec, ... }

function describe(rule, reading) {
  const w = reading.currentPowerW != null ? `${reading.currentPowerW.toFixed(1)} W` : 'unknown power';
  switch (rule.condition) {
    case 'power_above': return `drawing ${w} (above ${rule.thresholdW} W)`;
    case 'power_below': return `dropped to ${w} (below ${rule.thresholdW} W)`;
    case 'on_for':      return `has been on for ${Math.round((reading.onForSec || 0) / 60)} min (≥ ${rule.onForMinutes} min)`;
    default:            return 'met its alert condition';
  }
}

// Is the reading currently in the rule's alert condition?
function isAlerting(rule, reading) {
  if (!reading) return false;
  switch (rule.condition) {
    case 'power_above':
      return Number.isFinite(reading.currentPowerW)
        && Number.isFinite(rule.thresholdW)
        && reading.currentPowerW >= rule.thresholdW;
    case 'power_below':
      // Only meaningful while the plug is on — an off plug trivially draws ~0.
      return reading.isOn
        && Number.isFinite(reading.currentPowerW)
        && Number.isFinite(rule.thresholdW)
        && reading.currentPowerW < rule.thresholdW;
    case 'on_for':
      return reading.isOn
        && Number.isFinite(reading.onForSec)
        && Number.isFinite(rule.onForMinutes)
        && reading.onForSec >= rule.onForMinutes * 60;
    default:
      return false;
  }
}

// Decide what to do this poll. `prevAlerting` is the rule's last alerting state
// for this device (so we fire once on the rising edge, not every poll).
// Returns { alerting, fire, message, turnOff }.
function evaluate(rule, reading, prevAlerting) {
  const alerting = isAlerting(rule, reading);
  const fire = alerting && !prevAlerting;         // rising edge only
  return {
    alerting,
    fire,
    message: fire ? `"${rule.name}": ${rule.targetName || 'Insight plug'} ${describe(rule, reading)}` : null,
    turnOff: fire && rule.thenAction === 'notify_off',
  };
}

module.exports = { evaluate, isAlerting, describe };
