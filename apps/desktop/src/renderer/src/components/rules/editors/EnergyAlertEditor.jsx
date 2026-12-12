import React from 'react';

// Editor for an EnergyAlert DWM rule (Insight plugs). The scheduler polls the
// selected plug(s) and fires on the rising edge of the chosen condition.
export default function EnergyAlertEditor({ form, onChange }) {
  const condition  = form.condition  ?? 'power_above';
  const thresholdW = form.thresholdW ?? 1000;
  const onForMins  = form.onForMinutes ?? 60;
  const thenAction = form.thenAction ?? 'notify';

  const set = (patch) => onChange({ ...form, ...patch });

  return (
    <>
      <div className="notice notice-info" style={{ marginBottom: 12, fontSize: 12 }}>
        📊 Energy Alerts only work on <strong>Wemo Insight</strong> plugs, which report live power.
        The alert fires once when the condition becomes true (not repeatedly while it stays true).
      </div>

      {/* Condition */}
      <div className="form-group">
        <label>Condition</label>
        <select value={condition} onChange={(e) => set({ condition: e.target.value })}>
          <option value="power_above">Power rises above a threshold</option>
          <option value="power_below">Power drops below a threshold (while on)</option>
          <option value="on_for">Device has been on for too long</option>
        </select>
        <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>
          {condition === 'power_above' && 'Useful to catch a heater or appliance that spikes.'}
          {condition === 'power_below' && 'Useful to detect a washer/dryer/charger that has finished (drawn-down to standby).'}
          {condition === 'on_for' && 'Useful to catch something left running — an iron, a space heater.'}
        </div>
      </div>

      {/* Threshold or duration */}
      {(condition === 'power_above' || condition === 'power_below') ? (
        <div className="form-group">
          <label>Power threshold (watts)</label>
          <input
            type="number" min="0" step="1"
            value={thresholdW}
            onChange={(e) => set({ thresholdW: parseInt(e.target.value, 10) || 0 })}
          />
        </div>
      ) : (
        <div className="form-group">
          <label>On for at least (minutes)</label>
          <input
            type="number" min="1" step="1"
            value={onForMins}
            onChange={(e) => set({ onForMinutes: parseInt(e.target.value, 10) || 0 })}
          />
          <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>
            {onForMins >= 60
              ? `${Math.floor(onForMins / 60)}h${onForMins % 60 ? ` ${onForMins % 60}m` : ''} of continuous on-time`
              : `${onForMins} minutes of continuous on-time`}
          </div>
        </div>
      )}

      {/* Action */}
      <div className="form-group">
        <label>When it fires</label>
        <select value={thenAction} onChange={(e) => set({ thenAction: e.target.value })}>
          <option value="notify">Notify only</option>
          <option value="notify_off">Notify and turn the plug OFF</option>
        </select>
        <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>
          Notifications appear in the app while it (or the scheduler service) is running; the event
          is always written to the scheduler log.
        </div>
      </div>
    </>
  );
}
