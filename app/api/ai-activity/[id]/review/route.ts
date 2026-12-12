import { z } from "zod";
import { aiReviewSchema, chatReplyRatingSchema, getAiActivity, rateChatReply, reviewAiActivity } from "@/lib/ai-activity";
import { currentActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";

const reviewInput = z.union([chatReplyRatingSchema, aiReviewSchema]);

export async function GET(_request: Request, { params }: RouteContext<"/api/ai-activity/[id]/review">) {
  const actor = await currentActor();
  const headers = { "Cache-Control": "no-store" };
  if (!actor) return Response.json({ error: "Sign in again to review AI activity." }, { status: 401, headers });
  const { id } = await params;
  const activity = z.uuid().safeParse(id).success ? getAiActivity(actor, id) : null;
  if (!activity || activity.status !== "succeeded")
    return Response.json({ error: "This AI activity is unavailable for review." }, { status: 404, headers });
  return Response.json({ initialScore: activity.reviewScore, initialOutcome: activity.reviewOutcome,
    initialReason: activity.reviewReason, initialCriteria: activity.reviewCriteria }, { headers });
}

export async function POST(request: Request, { params }: RouteContext<"/api/ai-activity/[id]/review">) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to review AI activity." }, { status: 401 });
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  const { id } = await params;
  const body = reviewInput.safeParse(await request.json().catch(() => null));
  if (!z.uuid().safeParse(id).success || !body.success)
    return Response.json({ error: "Choose a score and valid review options." }, { status: 400 });
  try {
    if ("vote" in body.data) return Response.json(rateChatReply(actor, id, body.data));
    reviewAiActivity(actor, id, body.data);
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
  return Response.json({ saved: true });
}
