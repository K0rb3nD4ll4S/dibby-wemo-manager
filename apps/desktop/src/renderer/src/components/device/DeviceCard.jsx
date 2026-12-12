import React, { useState, useEffect } from 'react';
import PowerButton from './PowerButton';
import useDeviceStore from '../../store/devices';

const WATTS_POLL_MS = 20000;   // light glanceable refresh for the card

function udnType(udn = '') {
  return udn.replace(/^uuid:/i, '').split('-')[0].toLowerCase();
}

const ICONS = {
  lightswitch: '💡',
  dimmer: '🔆',
  insight: '⚡',
  socket: '🔌',
  sensor: '👁',
  bridge: '🌉',
  default: '🔌',
};

function deviceIcon(udn = '') {
  return ICONS[udnType(udn)] ?? ICONS.default;
}

export default function DeviceCard({ device }) {
  const { selectedUdn, selectDevice, updateDevice } = useDeviceStore();
  const isSelected = selectedUdn === device.udn;
  const isInsight  = udnType(device.udn) === 'insight';

  // Live power for Insight plugs — a glanceable watts readout on the card.
  // Display-only; the detail panel's Energy card owns history recording.
  const [watts, setWatts] = useState(null);
  useEffect(() => {
    if (!isInsight) return undefined;
    let cancelled = false;
    const tick = async () => {
      try {
        const r = await window.wemoAPI.getInsightParams({ host: device.host, port: device.port });
        if (!cancelled) setWatts(r && Number.isFinite(r.currentPowerW) ? r.currentPowerW : null);
      } catch {
        if (!cancelled) setWatts(null);
      }
    };
    tick();
    const id = setInterval(tick, WATTS_POLL_MS);
    return () => { cancelled = true; clearInterval(id); };
  }, [isInsight, device.host, device.port]);

  const handleToggle = async (on) => {
    await window.wemoAPI.setDeviceState({ host: device.host, port: device.port, on });
    updateDevice(device.udn, { on });
  };

  const onlineBadge = device.online === true
    ? <span className="badge badge-online">● Online</span>
    : device.online === false
    ? <span className="badge badge-offline">● Offline</span>
    : null;

  return (
    <div
      className={`device-card${isSelected ? ' selected' : ''}`}
      onClick={() => selectDevice(device.udn)}
      style={{
        display: 'flex', alignItems: 'center', gap: 10,
        padding: '10px 12px', cursor: 'pointer', borderRadius: 8,
        border: '1px solid ' + (isSelected ? 'var(--accent)' : 'transparent'),
        background: isSelected ? 'rgba(0,169,213,.08)' : 'transparent',
        transition: 'all .15s',
        marginBottom: 2,
      }}
    >
      <span style={{ fontSize: 22, flexShrink: 0 }}>{deviceIcon(device.udn)}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {device.friendlyName || 'Unknown Device'}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 2 }}>
          {device.host}:{device.port}
          {isInsight && watts != null && (
            <span style={{ marginLeft: 6, color: 'var(--accent)', fontWeight: 600 }}>
              ⚡ {watts.toFixed(1)} W
            </span>
          )}
          {onlineBadge && <span style={{ marginLeft: 6 }}>{onlineBadge}</span>}
        </div>
      </div>
      <PowerButton device={device} onToggle={handleToggle} />
    </div>
  );
}
