import type { NextApiRequest, NextApiResponse } from "next";

export default function handler(_req: NextApiRequest, res: NextApiResponse) {
  // An importable n8n workflow. It exposes a webhook, fetches historical CSV (URL param),
  // computes staffing in a Function node, and posts a summary to Slack (replace with your webhook URL).
  const workflow = {
    name: "Event Staffing Estimator",
    nodes: [
      {
        parameters: {
          httpMethod: "POST",
          path: "event-staffing",
          responseMode: "onReceived",
          options: {
            responseData: { values: { message: "Received" } },
          },
        },
        id: "Webhook",
        name: "Webhook",
        type: "n8n-nodes-base.webhook",
        typeVersion: 1,
        position: [260, 300],
      },
      {
        parameters: {
          url: "={{$json[\"historyUrl\"]}}",
          options: { responseFormat: "string" },
        },
        id: "Fetch History CSV",
        name: "Fetch History CSV",
        type: "n8n-nodes-base.httpRequest",
        typeVersion: 4,
        position: [520, 220],
      },
      {
        parameters: {
          functionCode:
            "const input = items[0].json;\n\n// Expect JSON body with event features. Optionally provide historyUrl or history array.\n// input example:\n// { attendees, venueAreaSqm, durationHours, eventType, entrances, bars, kitchens, riskLevel, vipCount, layoutComplexity, historyUrl? }\n\nfunction clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }\nfunction roundUp(v){ return Math.ceil(v); }\nconst EVENT_TYPE_MULTIPLIERS = { conference:1.0, concert:1.25, festival:1.4, wedding:0.9, sports:1.2, expo:1.1, other:1.0 };\n\nfunction computeBaseline(f){\n  const typeFactor = EVENT_TYPE_MULTIPLIERS[f.eventType] || 1;\n  const vipFactor = 1 + clamp((f.vipCount||0)/Math.max(f.attendees||1,1), 0, 0.2);\n  const riskFactor = 1 + ((f.riskLevel||3) - 3) * 0.08;\n  const complexityFactor = 1 + ((f.layoutComplexity||3) - 3) * 0.07;\n  const attendeeScale = Math.sqrt(f.attendees||0);\n  const areaScale = Math.sqrt(f.venueAreaSqm||0);\n  const common = typeFactor * vipFactor;\n  const security = ((f.attendees||0)/80 + (f.entrances||0)*2 + (f.durationHours||0)*0.6) * riskFactor;\n  const ushers = ((f.attendees||0)/110 + (f.entrances||0)*1 + complexityFactor*2) * common;\n  const cleaning = ((f.venueAreaSqm||0)/300 + (f.durationHours||0)/2 + attendeeScale/25);\n  const catering = ((f.attendees||0)/45 + (f.kitchens||0)*2 + (f.durationHours||0)*0.5) * common;\n  const bar = ((f.attendees||0)/55 + (f.bars||0)*3 + (f.durationHours||0)*0.3) * ((f.bars||0)>0?common:0);\n  const avBaseByType = f.eventType==='conference'?6: f.eventType==='concert'?10: f.eventType==='expo'?8: f.eventType==='festival'?12: 4;\n  const av = avBaseByType + areaScale/80 + (f.durationHours||0)*0.2;\n  const logistics = (areaScale/15 + attendeeScale/10 + complexityFactor*1.5) * common;\n  const registration = ((f.attendees||0)/150 + (f.durationHours||0)*0.3 + (f.entrances||0)*0.5) * common;\n  const management = 3 + attendeeScale/40 + complexityFactor;\n  const r = {\n    security: roundUp(security), ushers: roundUp(ushers), cleaning: roundUp(cleaning), catering: roundUp(catering), bar: roundUp(bar), av: roundUp(av), logistics: roundUp(logistics), registration: roundUp(registration), management: roundUp(management)\n  };\n  r.security = Math.max(r.security,4); r.ushers=Math.max(r.ushers,3); r.cleaning=Math.max(r.cleaning,2); r.catering=Math.max(r.catering,2); if((f.bars||0)>0) r.bar=Math.max(r.bar, Math.min((f.bars||0)*2,8)); r.av=Math.max(r.av,2); r.logistics=Math.max(r.logistics,2); r.registration=Math.max(r.registration,2); r.management=Math.max(r.management,2);\n  return r;\n}\n\nfunction parseCsv(text){\n  const lines = text.split(/\r?\n/).filter(Boolean);\n  const header = lines.shift().split(',');\n  return lines.map(l=>{\n    const cols = l.split(',');\n    const row = {};\n    header.forEach((h,i)=>{ row[h.trim()] = cols[i] ? cols[i].trim() : ''; });\n    return row;\n  });\n}\n\nfunction toHist(rows){\n  function N(v){ const n = Number(v); return isNaN(n)?0:n; }\n  function T(v){ const s = String(v||'other').toLowerCase(); return ['conference','concert','festival','wedding','sports','expo'].includes(s)?s:'other'; }\n  function C(v){ const c = Math.max(1, Math.min(5, Math.round(Number(v||3)))); return c; }\n  return rows.map(r=>({\n    attendees: N(r.attendees), venueAreaSqm: N(r.venueAreaSqm||r.venue_area_sqm||r.venue_area), durationHours: N(r.durationHours||r.duration_hours), eventType: T(r.eventType||r.event_type), entrances: N(r.entrances), bars: N(r.bars), kitchens: N(r.kitchens), riskLevel: C(r.riskLevel||r.risk_level), vipCount: N(r.vipCount||r.vip_count), layoutComplexity: C(r.layoutComplexity||r.layout_complexity), staffing: { security:N(r.security), ushers:N(r.ushers), cleaning:N(r.cleaning), catering:N(r.catering), bar:N(r.bar), av:N(r.av), logistics:N(r.logistics), registration:N(r.registration), management:N(r.management) }\n  })).filter(o=>o.attendees>0 && o.venueAreaSqm>0);\n}\n\nfunction knnEstimate(f, hist, k=5){\n  if(!hist || hist.length===0){ return { estimate: computeBaseline(f), neighborsUsed: 0 }; }\n  const keys=['attendees','venueAreaSqm','durationHours','entrances','bars','kitchens','riskLevel','vipCount','layoutComplexity'];\n  const stats={};\n  for(const key of keys){ const vals = hist.map(h=>h[key]); const mean = vals.reduce((a,b)=>a+b,0)/Math.max(vals.length,1); const variance = vals.reduce((a,b)=>a+(b-mean)*(b-mean),0)/Math.max(vals.length,1); const std = Math.sqrt(variance)||1; stats[key]={mean,std}; }\n  function toVec(e){ const x = keys.map(k=> ((e[k]||0)-stats[k].mean)/stats[k].std); x.push((EVENT_TYPE_MULTIPLIERS[e.eventType]||1)-1); return x; }\n  function dist(a,b){ let s=0; for(let i=0;i<Math.max(a.length,b.length);i++){ const d=(a[i]||0)-(b[i]||0); s+=d*d; } return Math.sqrt(s); }\n  const q = toVec(f);\n  const neigh = hist.map(h=>({ d: dist(q, toVec(h)), rec: h })).sort((a,b)=>a.d-b.d).slice(0, Math.min(k, hist.length));\n  const eps=1e-6; const ws = neigh.map(n=>1/(n.d+eps)); const sumW = ws.reduce((a,b)=>a+b,0)||1;\n  const depts=['security','ushers','cleaning','catering','bar','av','logistics','registration','management'];\n  const weighted={};\n  for(const dept of depts){ let s=0; for(let i=0;i<neigh.length;i++){ s += neigh[i].rec.staffing[dept]* (ws[i]/sumW); } weighted[dept]=s; }\n  const base = computeBaseline(f);\n  const est = {};\n  for(const dept of depts){ est[dept] = Math.ceil(0.6*base[dept] + 0.4*weighted[dept]); }\n  return { estimate: est, neighborsUsed: neigh.length }\n}\n\nasync function main(){\n  const f = { attendees: Number(input.attendees||0), venueAreaSqm: Number(input.venueAreaSqm||0), durationHours: Number(input.durationHours||0), eventType: String(input.eventType||'other'), entrances: Number(input.entrances||0), bars: Number(input.bars||0), kitchens: Number(input.kitchens||0), riskLevel: Number(input.riskLevel||3), vipCount: Number(input.vipCount||0), layoutComplexity: Number(input.layoutComplexity||3) };\n  let history = [];\n  if (this.getNodeParameter('historyCsv', 0, null)) {\n    const csv = this.getNodeParameter('historyCsv', 0, '') || '';\n    history = toHist(parseCsv(csv));\n  } else if (items[1] && items[1].json && items[1].json.body) {\n    // HTTP response node passes string in body\n    history = toHist(parseCsv(String(items[1].json.body||'')));\n  } else if (Array.isArray(input.history)) {\n    history = input.history;\n  }\n  const { estimate, neighborsUsed } = knnEstimate(f, history, 5);\n  const total = Object.values(estimate).reduce((a,b)=>a+Number(b||0),0);\n  return [{ json: { features: f, estimate, total, neighborsUsed } }];\n}\nreturn main();",
          additionalFields: {
            // Optional property to paste CSV directly in node
            parameters: {
              historyCsv: "",
            },
          },
        },
        id: "Compute",
        name: "Compute",
        type: "n8n-nodes-base.function",
        typeVersion: 1,
        position: [780, 300],
      },
      {
        parameters: {
          url: "={{$json[\"slackWebhookUrl\"]}}",
          method: "POST",
          sendBody: true,
          jsonParameters: true,
          options: {},
          bodyParametersJson: '{"text":"Event staffing total: {{$json.total}}\\nSecurity: {{$json.estimate.security}}, Ushers: {{$json.estimate.ushers}}, Cleaning: {{$json.estimate.cleaning}}, Catering: {{$json.estimate.catering}}, Bar: {{$json.estimate.bar}}, AV: {{$json.estimate.av}}, Logistics: {{$json.estimate.logistics}}, Registration: {{$json.estimate.registration}}, Management: {{$json.estimate.management}}"}'
        },
        id: "Slack",
        name: "Slack (Incoming Webhook)",
        type: "n8n-nodes-base.httpRequest",
        typeVersion: 4,
        position: [1040, 300],
      }
    ],
    connections: {
      Webhook: {
        main: [[{ node: "Fetch History CSV", type: "main", index: 0 }, { node: "Compute", type: "main", index: 0 }]],
      },
      "Fetch History CSV": { main: [[{ node: "Compute", type: "main", index: 0 }]] },
      Compute: { main: [[{ node: "Slack (Incoming Webhook)", type: "main", index: 0 }]] },
    },
  };

  res.setHeader("Content-Type", "application/json");
  res.status(200).send(JSON.stringify(workflow, null, 2));
}
