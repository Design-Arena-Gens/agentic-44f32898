import { useMemo, useState } from "react";
import Papa from "papaparse";
import { estimateStaffing, EventFeatures, HistoricalRecord } from "../lib/estimator";

const defaultFeatures: EventFeatures = {
  attendees: 1500,
  venueAreaSqm: 5000,
  durationHours: 8,
  eventType: "conference",
  entrances: 4,
  bars: 2,
  kitchens: 1,
  riskLevel: 3,
  vipCount: 50,
  layoutComplexity: 3,
};

function NumberField({ name, label, value, onChange, min = 0, step = 1 }: any) {
  return (
    <div>
      <label htmlFor={name}>{label}</label>
      <input
        id={name}
        type="number"
        value={value}
        min={min}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

export default function Home() {
  const [features, setFeatures] = useState<EventFeatures>(defaultFeatures);
  const [history, setHistory] = useState<HistoricalRecord[]>([]);
  const [csvError, setCsvError] = useState<string | null>(null);

  const estimate = useMemo(() => estimateStaffing(features, history), [features, history]);

  function handleCsvFile(file: File) {
    setCsvError(null);
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        try {
          const rows = (res.data as any[]).filter(Boolean);
          const mapped: HistoricalRecord[] = rows.map((r: any) => ({
            attendees: Number(r.attendees || 0),
            venueAreaSqm: Number(r.venueAreaSqm || r.venue_area_sqm || r.venue_area || 0),
            durationHours: Number(r.durationHours || r.duration_hours || 0),
            eventType: (String(r.eventType || r.event_type || "other").toLowerCase() as any),
            entrances: Number(r.entrances || 0),
            bars: Number(r.bars || 0),
            kitchens: Number(r.kitchens || 0),
            riskLevel: Math.max(1, Math.min(5, Math.round(Number(r.riskLevel || r.risk_level || 3)))) as any,
            vipCount: Number(r.vipCount || r.vip_count || 0),
            layoutComplexity: Math.max(1, Math.min(5, Math.round(Number(r.layoutComplexity || r.layout_complexity || 3)))) as any,
            staffing: {
              security: Number(r.security || 0),
              ushers: Number(r.ushers || 0),
              cleaning: Number(r.cleaning || 0),
              catering: Number(r.catering || 0),
              bar: Number(r.bar || 0),
              av: Number(r.av || 0),
              logistics: Number(r.logistics || 0),
              registration: Number(r.registration || 0),
              management: Number(r.management || 0),
            },
          })).filter((o) => o.attendees > 0 && o.venueAreaSqm > 0);
          setHistory(mapped);
        } catch (e: any) {
          setCsvError(e?.message || "Failed to parse CSV");
        }
      },
      error: (err) => setCsvError(err.message),
    });
  }

  const deptEntries = Object.entries(estimate.perDepartment);
  const total = estimate.total;

  return (
    <div className="container">
      <h1 className="h">Event Staffing Estimator</h1>
      <p className="small">Data-driven staffing suggestions per department using heuristics + past events.</p>

      <div className="grid" style={{ marginTop: 16 }}>
        <div className="card" style={{ gridColumn: "span 7 / span 7" }}>
          <h3 className="h">Event Parameters</h3>
          <div className="grid">
            <NumberField name="attendees" label="Attendees" value={features.attendees} onChange={(v: number) => setFeatures({ ...features, attendees: v })} />
            <NumberField name="venueAreaSqm" label="Venue Area (sqm)" value={features.venueAreaSqm} onChange={(v: number) => setFeatures({ ...features, venueAreaSqm: v })} />
            <NumberField name="durationHours" label="Duration (hours)" value={features.durationHours} onChange={(v: number) => setFeatures({ ...features, durationHours: v })} step={0.5} />
            <div>
              <label>Event Type</label>
              <select value={features.eventType} onChange={(e) => setFeatures({ ...features, eventType: e.target.value as any })}>
                <option value="conference">Conference</option>
                <option value="concert">Concert</option>
                <option value="festival">Festival</option>
                <option value="wedding">Wedding</option>
                <option value="sports">Sports</option>
                <option value="expo">Expo</option>
                <option value="other">Other</option>
              </select>
            </div>
            <NumberField name="entrances" label="Entrances" value={features.entrances} onChange={(v: number) => setFeatures({ ...features, entrances: v })} />
            <NumberField name="bars" label="Bars" value={features.bars} onChange={(v: number) => setFeatures({ ...features, bars: v })} />
            <NumberField name="kitchens" label="Kitchens" value={features.kitchens} onChange={(v: number) => setFeatures({ ...features, kitchens: v })} />
            <NumberField name="riskLevel" label="Risk Level (1-5)" value={features.riskLevel} onChange={(v: number) => setFeatures({ ...features, riskLevel: Math.max(1, Math.min(5, Math.round(v))) as any })} />
            <NumberField name="vipCount" label="VIP Count" value={features.vipCount} onChange={(v: number) => setFeatures({ ...features, vipCount: v })} />
            <NumberField name="layoutComplexity" label="Layout Complexity (1-5)" value={features.layoutComplexity} onChange={(v: number) => setFeatures({ ...features, layoutComplexity: Math.max(1, Math.min(5, Math.round(v))) as any })} />
          </div>
        </div>

        <div className="card" style={{ gridColumn: "span 5 / span 5" }}>
          <h3 className="h">Historical Data (CSV)</h3>
          <p className="small">Upload past events with columns: attendees, venueAreaSqm, durationHours, eventType, entrances, bars, kitchens, riskLevel, vipCount, layoutComplexity, security, ushers, cleaning, catering, bar, av, logistics, registration, management</p>
          <div className="row">
            <input type="file" accept=".csv" onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleCsvFile(f);
            }} />
            <button className="secondary" onClick={() => setHistory([])}>Clear</button>
          </div>
          {csvError && <p className="small" style={{ color: "#fca5a5" }}>{csvError}</p>}
          <p className="small">Loaded rows: {history.length}</p>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h3 className="h">Staffing Recommendation</h3>
          <span className="badge">Neighbors used: {estimate.details.neighborsUsed}</span>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>Department</th>
              <th>Baseline</th>
              <th>Adj</th>
              <th>Final</th>
            </tr>
          </thead>
          <tbody>
            {deptEntries.map(([dept, final]) => (
              <tr key={dept}>
                <td style={{ textTransform: "capitalize" }}>{dept}</td>
                <td>{(estimate.details.baseline as any)[dept]}</td>
                <td>{(estimate.details.knnAdjustment as any)[dept]}</td>
                <td><strong>{final}</strong></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={3}><strong>Total</strong></td>
              <td><strong>{total}</strong></td>
            </tr>
          </tfoot>
        </table>

        <div className="row" style={{ marginTop: 12 }}>
          <a href="/api/n8n-workflow" target="_blank" rel="noreferrer">
            <button>Download n8n Workflow JSON</button>
          </a>
        </div>
      </div>

      <footer>
        <span className="small">Tip: refine risk and complexity after a site walk-through; upload actuals to improve future estimates.</span>
      </footer>
    </div>
  );
}
