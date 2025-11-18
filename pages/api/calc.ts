import type { NextApiRequest, NextApiResponse } from "next";
import { estimateStaffing, EventFeatures, HistoricalRecord } from "../../lib/estimator";

export default function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const body = req.body || {};
    const features = body.features as EventFeatures;
    const history = (body.history as HistoricalRecord[]) || [];
    const result = estimateStaffing(features, history);
    res.status(200).json(result);
  } catch (e: any) {
    res.status(400).json({ error: e?.message || "Bad request" });
  }
}
