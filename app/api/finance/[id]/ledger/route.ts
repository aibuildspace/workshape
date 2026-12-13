import { analyzeFinanceLedger } from "@/lib/ai-finance-ledger";
import { financeLedgerPostings, financeLedgerPostingsSchema } from "@/lib/finance";
import { currentActor } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";
import { WorkflowError } from "@/lib/workflow";

const headers = { "Cache-Control": "no-store" };

function failure(error: unknown, message: string, status: number) {
  if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status, headers });
  return Response.json({ error: message }, { status, headers });
}

export async function GET(request: Request, { params }: RouteContext<"/api/finance/[id]/ledger">) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to view ledger postings." }, { status: 401, headers });
  const query = financeLedgerPostingsSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return Response.json({ error: "Check the period, filters and page before viewing postings." }, { status: 400, headers });
  const { id } = await params;
  try {
    return Response.json(financeLedgerPostings(actor, id, query.data), { headers });
  } catch (error) {
    return failure(error, "The ledger postings could not be loaded. Try again.", 500);
  }
}

async function readQuestion(request: Request) {
  if (!request.body || !/^application\/json\b/i.test(request.headers.get("content-type") ?? ""))
    throw new WorkflowError("Enter a ledger question.", 400);
  const limit = 8192;
  const tooLarge = () => new WorkflowError("Keep the question to 600 characters.", 413);
  if (Number(request.headers.get("content-length")) > limit) throw tooLarge();
  let bytes = 0;
  const bounded = request.body.pipeThrough(new TransformStream<Uint8Array>({
    transform(chunk, stream) {
      bytes += chunk.byteLength;
      if (bytes > limit) throw tooLarge();
      stream.enqueue(chunk);
    },
  }));
  try { return await new Response(bounded).json() as unknown; }
  catch (error) {
    if (error instanceof WorkflowError) throw error;
    throw new WorkflowError("The ledger question could not be read.", 400);
  }
}

export async function POST(request: Request, { params }: RouteContext<"/api/finance/[id]/ledger">) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to ask Finance." }, { status: 401, headers });
  if (!allowsWebMutation(request)) return new Response(null, { status: 403, headers });
  const { id } = await params;
  try {
    const input = await readQuestion(request);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]);
    return Response.json(await analyzeFinanceLedger(actor, id, input, signal), { headers });
  } catch (error) {
    return failure(error, "AI could not complete the ledger analysis. Try again or view the ledger postings.", 502);
  }
}
