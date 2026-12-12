import { z } from "zod";
import { availableTables, createOwnTableRow, readTableRows, updateTableCell } from "@/lib/dbt-tables";
import { currentActor } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";
import { WorkflowError } from "@/lib/workflow";

const updateSchema = z.object({ action: z.literal("update"), model: z.string(), rowId: z.string(),
  column: z.string(), value: z.string(), rowRevision: z.number().int() });
const createSchema = z.object({ action: z.literal("create"), model: z.string() });

export async function GET(request: Request) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in to view tables." }, { status: 401 });
  try {
    const params = new URL(request.url).searchParams;
    const name = params.get("model");
    return Response.json(name ? await readTableRows(actor, name, {
      q: params.get("q") ?? undefined, sort: params.get("sort") ?? undefined,
      direction: params.get("direction") ?? undefined, page: params.get("page") ?? undefined,
      size: params.get("size") ?? undefined, rowId: params.get("row") ?? undefined,
    }) : { tables: availableTables(actor) },
      { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}

export async function POST(request: Request) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in to change tables." }, { status: 401 });
  if (!allowsWebMutation(request)) return new Response(null, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > 4096) return new Response(null, { status: 413 });
  const body = await request.json().catch(() => null);
  try {
    const update = updateSchema.safeParse(body);
    if (update.success) return Response.json(await updateTableCell(actor, update.data));
    const create = createSchema.safeParse(body);
    if (create.success) return Response.json(await createOwnTableRow(actor, create.data.model));
    return Response.json({ error: "Choose a valid table action." }, { status: 400 });
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
