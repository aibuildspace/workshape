import { chatFileBytes, chatFileError } from "./chat-file-limits";
import { extractDocument } from "./document-input";
import { WorkflowError } from "./workflow";

const textLimit = 24_000;
export type ChatFileContext = { filename: string; text: string };

export async function readChatFileUpload(request: Request, contentType: string, messageBytes = 48 * 1024) {
  const requestLimit = chatFileBytes + messageBytes;
  const tooLarge = () => new WorkflowError("Attachments must be 4 MB or less in total.", 413);
  if (Number(request.headers.get("content-length")) > requestLimit) throw tooLarge();
  if (!request.body) throw new WorkflowError("Choose a file to attach.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let data: FormData;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > requestLimit) {
        void reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
    data = await new Response(Buffer.concat(chunks, bytes), { headers: { "content-type": contentType } }).formData();
  } catch (error) {
    if (error instanceof WorkflowError) throw error;
    throw new WorkflowError("Could not read the attachments. Choose the files again.");
  } finally {
    reader.releaseLock();
  }
  const files = data.getAll("file").filter((entry): entry is File => entry instanceof File);
  const message = data.get("message");
  if (typeof message !== "string" || data.getAll("message").length !== 1 || !files.length || files.length !== data.getAll("file").length)
    throw new WorkflowError("Choose a file and send it with your message.");
  const error = chatFileError(files);
  if (error) throw new WorkflowError(error, files.reduce((total, file) => total + file.size, 0) > chatFileBytes ? 413 : 400);
  let input: unknown;
  try { input = JSON.parse(message); }
  catch { throw new WorkflowError("Could not read the message that goes with these files."); }
  return { files, input };
}

export async function extractChatFiles(files: readonly File[], signal: AbortSignal): Promise<ChatFileContext[]> {
  let characters = 0;
  const extracted: ChatFileContext[] = [];
  for (const file of files) {
    signal.throwIfAborted();
    try {
      const { filename, text } = await extractDocument(file.name, Buffer.from(await file.arrayBuffer()));
      characters += text.length;
      if (characters > textLimit) throw new WorkflowError("The attachments contain too much text. Try smaller files or fewer pages.");
      extracted.push({ filename, text });
    } catch (error) {
      if (!(error instanceof WorkflowError)) throw error;
      const filename = file.name.replace(/[\u0000-\u001f]/g, "").slice(0, 180);
      throw new WorkflowError(`${filename} · ${error.message}`, error.status);
    }
  }
  signal.throwIfAborted();
  return extracted;
}
