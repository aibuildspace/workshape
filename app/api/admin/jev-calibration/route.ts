import { z } from "zod";
import { calibrationReviewMaterials } from "@/lib/ai-chat-calibration";
import { appLinkHoldout } from "@/lib/ai-chat-calibration-fixtures";
import { jevCalibrationById } from "@/lib/ai-jev-calibration";
import { jevTuningMaterials, jevTuningRunReport, listJevTuningRuns } from "@/lib/ai-jev-tuning";
import { currentWebSession } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";

const headers = { "Cache-Control": "no-store" };
const { sheet, template } = calibrationReviewMaterials(appLinkHoldout.split, appLinkHoldout.examples, appLinkHoldout.rubric);

function download(value: unknown, filename: string) {
  return new Response(JSON.stringify(value, null, 2) + "\n", { headers: {
    ...headers, "Content-Type": "application/json", "Content-Disposition": `attachment; filename="${filename}"`,
  } });
}

export async function GET(request: Request) {
  const session = await currentWebSession();
  if (!session || session.impersonating || session.signedIn.role !== "function_owner")
    return Response.json({ error: "Jev calibration is unavailable." }, { status: 404, headers });
  const query = new URL(request.url).searchParams;
  if (query.get("view") === "tuning-history") {
    try {
      return Response.json(listJevTuningRuns(session.signedIn, query.get("before") ?? undefined), { headers });
    } catch (error) {
      if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status, headers });
      throw error;
    }
  }
  const artifact = query.get("download");
  switch (artifact) {
    case "sheet":
      return download(sheet, "workshape-jev-app-link-review.json");
    case "labels":
      return download(template, "workshape-jev-app-link-labels.json");
    case "tuning-sheet":
    case "tuning-labels": {
      const split = query.get("split");
      if (split !== "development" && split !== "holdout")
        return Response.json({ error: "Choose the development or holdout examples." }, { status: 400, headers });
      const materials = jevTuningMaterials[split];
      return download(artifact === "tuning-sheet" ? materials.sheet : materials.template, `workshape-jev-${split}-${artifact}.json`);
    }
    case "report": {
      const id = z.uuid().safeParse(query.get("run"));
      const run = id.success ? jevCalibrationById(session.signedIn, id.data) : null;
      if (!run) return Response.json({ error: "Calibration report not found." }, { status: 404, headers });
      return download(run.report, `workshape-jev-report-${run.id}.json`);
    }
    case "tuning-report": {
      const report = jevTuningRunReport(session.signedIn, query.get("run") ?? "");
      if (!report) return Response.json({ error: "Tuning report not found." }, { status: 404, headers });
      return download(report, `workshape-jev-tuning-${report.id}.json`);
    }
    default:
      return Response.json({ error: "Choose a review sheet, label template, or calibration report." }, { status: 400, headers });
  }
}
