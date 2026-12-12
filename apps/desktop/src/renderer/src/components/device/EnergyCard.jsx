import React, { useState, useEffect, useRef } from 'react';
import useSettingsStore from '../../store/settings';

const POLL_MS    = 15000;   // how often to read the plug while this view is open
const CHART_PTS  = 120;     // samples shown in the sparkline (~30 min at POLL_MS)

function fmtDuration(sec) {
  if (sec == null || !Number.isFinite(sec)) return '—';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function fmtKwh(wh) {
  if (wh == null || !Number.isFinite(wh)) return '—';
  const kwh = wh / 1000;
  if (kwh >= 10)  return `${kwh.toFixed(1)} kWh`;
  if (kwh >= 0.1) return `${kwh.toFixed(2)} kWh`;
  return `${wh.toFixed(0)} Wh`;
}

function fmtCost(wh, costPerKwh, currency) {
  if (wh == null || !Number.isFinite(costPerKwh) || costPerKwh <= 0) return null;
  return `${currency}${((wh / 1000) * costPerKwh).toFixed(2)}`;
}

// Inline SVG sparkline of recent power (watts).
function PowerSparkline({ points }) {
  if (!points || points.length < 2) {
    return <div style={{ fontSize: 12, color: 'var(--text3)', padding: '12px 0' }}>Collecting readings…</div>;
  }
  const W = 320, H = 64, pad = 2;
  const max = Math.max(...points.map((p) => p.w), 1);
  const stepX = (W - pad * 2) / (points.length - 1);
  const coords = points.map((p, i) => {
    const x = pad + i * stepX;
    const y = H - pad - (p.w / max) * (H - pad * 2);
    return [x, y];
  });
  const line = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${coords[coords.length - 1][0].toFixed(1)},${H - pad} L${coords[0][0].toFixed(1)},${H - pad} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" style={{ display: 'block' }}>
      <path d={area} fill="var(--accent)" opacity="0.15" />
      <path d={line} fill="none" stroke="var(--accent)" strokeWidth="1.5" />
    </svg>
  );
}

function localDateKey(d) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

// Per-day energy: 7-day bar chart + rolling week / calendar month / year totals.
function DailyHistory({ daily, costNum, currency }) {
  if (!daily || daily.length === 0) return null;

  const byDate = Object.fromEntries(daily.map((d) => [d.date, d.wh]));
  const now = new Date();
  const todayKey = localDateKey(now);
  const monthPrefix = todayKey.slice(0, 7);
  const yearPrefix  = todayKey.slice(0, 4);

  // Last 7 calendar days, oldest → newest.
  const last7 = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = localDateKey(d);
    last7.push({ key, label: d.toLocaleDateString(undefined, { weekday: 'short' }), wh: byDate[key] || 0 });
  }

  const sum = (pred) => daily.reduce((a, d) => a + (pred(d.date) ? d.wh : 0), 0);
  const weekWh  = last7.reduce((a, d) => a + d.wh, 0);
  const monthWh = sum((date) => date.startsWith(monthPrefix));
  const yearWh  = sum((date) => date.startsWith(yearPrefix));
  const maxWh   = Math.max(...last7.map((d) => d.wh), 1);

  const kwh = (wh) => (wh >= 100 ? `${(wh / 1000).toFixed(1)} kWh` : wh >= 1 ? `${(wh / 1000).toFixed(2)} kWh` : '—');
  const cost = (wh) => (Number.isFinite(costNum) && costNum > 0 && wh > 0 ? ` · ${currency}${((wh / 1000) * costNum).toFixed(2)}` : '');

  return (
    <div style={{ marginTop: 4, marginBottom: 14 }}>
      <div style={{ fontSize: 11, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 8 }}>
        Last 7 days
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 56, marginBottom: 10 }}>
        {last7.map((d) => (
          <div key={d.key} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}
               title={`${d.key}: ${kwh(d.wh)}`}>
            <div style={{ width: '100%', display: 'flex', alignItems: 'flex-end', height: 40 }}>
              <div style={{
                width: '100%',
                height: `${Math.max((d.wh / maxWh) * 100, d.wh > 0 ? 6 : 0)}%`,
                background: d.key === todayKey ? 'var(--accent)' : 'var(--accent2)',
                borderRadius: '3px 3px 0 0',
                transition: 'height .2s',
              }} />
            </div>
            <span style={{ fontSize: 9, color: d.key === todayKey ? 'var(--text2)' : 'var(--text3)' }}>{d.label}</span>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
        {[['7 days', weekWh], ['This month', monthWh], ['This year', yearWh]].map(([label, wh]) => (
          <div key={label} style={{ flex: '1 1 90px', minWidth: 90 }}>
            <div style={{ fontSize: 11, color: 'var(--text3)' }}>{label}</div>
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text)' }}>{kwh(wh)}</div>
            {cost(wh) && <div style={{ fontSize: 11, color: 'var(--text2)' }}>≈{cost(wh).replace(' · ', ' ')}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function EnergyCard({ device }) {
  const addToast = useSettingsStore((s) => s.addToast);

  const [reading, setReading]   = useState(null);
  const [error, setError]       = useState(null);
  const [history, setHistory]   = useState([]);     // [{ t, w }]  live power samples
  const [daily, setDaily]       = useState([]);     // [{ date, wh }] per-day rollup
  const [cost, setCost]         = useState('');      // $/kWh as a string (input)
  const [currency, setCurrency] = useState('$');
  const timerRef = useRef(null);

  // Load persisted settings + history when the device changes.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [settings, hist, days] = await Promise.all([
        window.wemoAPI.getEnergySettings({ udn: device.udn }),
        window.wemoAPI.getEnergyHistory({ udn: device.udn }),
        window.wemoAPI.getEnergyDaily({ udn: device.udn }),
      ]);
      if (cancelled) return;
      if (settings?.costPerKwh != null) setCost(String(settings.costPerKwh));
      if (settings?.currency) setCurrency(settings.currency);
      setHistory(Array.isArray(hist) ? hist.slice(-CHART_PTS) : []);
      setDaily(Array.isArray(days) ? days : []);
    })();
    return () => { cancelled = true; };
  }, [device.udn]);

  // Poll the plug while mounted.
  useEffect(() => {
    let cancelled = false;

    const tick = async () => {
      try {
        const r = await window.wemoAPI.getInsightParams({ host: device.host, port: device.port });
        if (cancelled) return;
        setReading(r);
        setError(null);
        if (r && Number.isFinite(r.currentPowerW)) {
          const sample = { t: Date.now(), w: r.currentPowerW };
          setHistory((h) => [...h, sample].slice(-CHART_PTS));
          await window.wemoAPI.recordEnergyReading({ udn: device.udn, w: r.currentPowerW, todayWh: r.todayWh, t: sample.t });
          window.wemoAPI.getEnergyDaily({ udn: device.udn }).then((d) => { if (!cancelled) setDaily(Array.isArray(d) ? d : []); });
        }
      } catch (e) {
        if (!cancelled) setError(e.message || 'Failed to read plug');
      }
    };

    tick();
    timerRef.current = setInterval(tick, POLL_MS);
    return () => { cancelled = true; clearInterval(timerRef.current); };
  }, [device.udn, device.host, device.port]);

  const saveCost = async () => {
    const n = parseFloat(cost);
    const costPerKwh = Number.isFinite(n) && n >= 0 ? n : null;
    await window.wemoAPI.setEnergySettings({ udn: device.udn, settings: { costPerKwh, currency } });
    addToast('Energy rate saved', 'success');
  };

  const clearHistory = async () => {
    await window.wemoAPI.clearEnergyHistory({ udn: device.udn });
    setHistory([]);
    setDaily([]);
    addToast('Energy history cleared', 'info');
  };

  const costNum   = parseFloat(cost);
  const isStandby = reading && reading.isOn && reading.thresholdW != null
    && reading.currentPowerW != null && reading.currentPowerW < reading.thresholdW;

  const Stat = ({ label, value, sub }) => (
    <div style={{ flex: '1 1 120px', minWidth: 110 }}>
      <div style={{ fontSize: 11, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: 0.4 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 600, color: 'var(--text)' }}>{value}</div>
      {sub != null && <div style={{ fontSize: 11, color: 'var(--text2)' }}>{sub}</div>}
    </div>
  );

  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <div className="section-header" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        ⚡ Energy
        {reading && (
          reading.state === 0
            ? <span className="badge badge-offline" style={{ fontWeight: 500 }}>Off</span>
            : isStandby
              ? <span className="badge" style={{ background: 'var(--card2)', color: 'var(--text2)' }}>Standby</span>
              : <span className="badge badge-online" style={{ fontWeight: 500 }}>On</span>
        )}
      </div>

      {error && !reading && (
        <div className="notice notice-warn" style={{ marginBottom: 10 }}>
          Couldn't read power data: {error}
        </div>
      )}

      {/* Live reading */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, margin: '4px 0 2px' }}>
        <span style={{ fontSize: 40, fontWeight: 700, color: 'var(--accent)', lineHeight: 1 }}>
          {reading?.currentPowerW != null ? reading.currentPowerW.toFixed(1) : '—'}
        </span>
        <span style={{ fontSize: 16, color: 'var(--text2)' }}>W</span>
      </div>
      {reading?.thresholdW != null && (
        <div style={{ fontSize: 11, color: 'var(--text3)', marginBottom: 14 }}>
          Standby threshold: {reading.thresholdW} W{isStandby ? ' · currently below (standby)' : ''}
        </div>
      )}
      {reading?.thresholdW == null && <div style={{ marginBottom: 14 }} />}

      {/* Sparkline */}
      <div style={{ marginBottom: 14 }}>
        <PowerSparkline points={history} />
      </div>

      {/* Totals */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginBottom: 14 }}>
        <Stat label="Today"  value={fmtKwh(reading?.todayWh)} sub={fmtCost(reading?.todayWh, costNum, currency) && `≈ ${fmtCost(reading?.todayWh, costNum, currency)}`} />
        <Stat label="Total"  value={fmtKwh(reading?.totalWh)} sub={fmtCost(reading?.totalWh, costNum, currency) && `≈ ${fmtCost(reading?.totalWh, costNum, currency)}`} />
        <Stat label="On today" value={fmtDuration(reading?.onTodaySec)} />
        <Stat label="On total" value={fmtDuration(reading?.onTotalSec)} />
      </div>

      {/* Daily history (accrues while the app is open) */}
      <DailyHistory daily={daily} costNum={costNum} currency={currency} />

      {/* Cost rate */}
      <div className="info-row" style={{ alignItems: 'center' }}>
        <span className="info-label">Cost rate</span>
        <span className="info-value" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input
            value={currency}
            onChange={(e) => setCurrency(e.target.value.slice(0, 3))}
            style={{ width: 34, textAlign: 'center' }}
            title="Currency symbol"
          />
          <input
            type="number" min="0" step="0.01" placeholder="0.00"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') saveCost(); }}
            style={{ width: 90 }}
          />
          <span style={{ fontSize: 12, color: 'var(--text3)' }}>per kWh</span>
          <button className="btn btn-secondary btn-sm" onClick={saveCost}>Save</button>
        </span>
      </div>

      <p style={{ fontSize: 11, color: 'var(--text3)', marginTop: 10, lineHeight: 1.5 }}>
        Today/Total energy and on-time come straight from the plug's own counters. The chart is sampled
        every {POLL_MS / 1000}s while this view is open, so it has gaps for times the app wasn't watching.
        {history.length > 1 && (
          <> &nbsp;<button className="btn btn-ghost btn-sm" onClick={clearHistory}>Clear recorded history</button></>
        )}
      </p>
    </div>
  );
}
