import { NextResponse } from "next/server";
import { clearReport, confirmReport } from "@/lib/store";

export const dynamic = "force-dynamic";

// POST /api/reports/:id  { action: "confirm" | "clear" }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let action: unknown;
  try {
    action = (await req.json()).action;
  } catch {
    return NextResponse.json({ error: "Send the action as JSON." }, { status: 400 });
  }

  try {
    if (action === "confirm") {
      const report = await confirmReport(id);
      if (!report) return NextResponse.json({ error: "This report has already expired." }, { status: 404 });
      return NextResponse.json({ report });
    }
    if (action === "clear") {
      return NextResponse.json(await clearReport(id));
    }
    return NextResponse.json({ error: "Action must be confirm or clear." }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "Couldn't update the report. Try again." }, { status: 502 });
  }
}
