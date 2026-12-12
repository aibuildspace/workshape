# Agent builder: contract obligations example

## Model

An agent definition belongs to one existing department (stored in the legacy domains table). It names a supported template, source object, output object, optional department guidance, status, and revision. The template binds a versioned extraction skill and allows specific conversion tools. The first template is **Contract obligations**: a Contracts object stores uploaded sources; an Obligations object stores only approved structured records. This is an example of a repeatable pattern, not a free-form code generator. Later examples can add a validated template and object schema without letting a prompt define executable actions or permissions.

## Human and AI flow

1. A department admin creates a draft agent, chooses its department, reviews the input/output objects and instructions, and activates it.
2. A department member uploads PDF, DOCX, XLSX, CSV, or TXT source material. The conversion tool chosen by file format saves a structured source in the department-scoped Contracts object. Document conversion produces numbered sections. Spreadsheet conversion retains worksheet names, row numbers, and cell text. The original bytes and a transcript remain available for evidence and quote validation. Empty or unreadable files are rejected. Scanned PDFs need OCR before upload.
3. The member can ask the configured provider to propose explicit obligations or enter one manually. AI receives the selected source object, the registered skill instructions, and optional department guidance. For spreadsheets it also receives the transcript used for quote checks. Each new AI proposal records its skill and version. Each proposal includes title, details, optional stated due date and owner, and an exact source quote. Provider failure keeps the source and manual path available.
4. A department admin edits and approves a proposal, or returns or rejects it with a recorded reason. Returned proposals can be revised through a new proposal from the same source. The server verifies each quote occurs in the selected source, then saves obligations and the approval identity in one transaction. A handled proposal cannot be approved or reviewed again. Pending proposals appear in the admin’s Home and Work queue; returned proposals appear for their contributor until a new proposal from the same source addresses the feedback. Department members can read the saved records and download their source files.

## Workspace design

**Settings** exposes the skill instructions, conversion tools, department guidance, and linked resources, with activation required for a new draft. **Run** lets a member choose one contract, inspect its converted object and evidence transcript, and explicitly choose AI extraction or manual entry. **Review** puts one pending proposal alongside its source, highlights exact evidence on demand, and offers edit, approve, return, or reject actions according to the viewer’s role. A contributor can revise the full returned proposal alongside the feedback and resubmit it for review against the same source. **Records** shows approved obligations with their approver and opens a source preview at the matching quote.

The documented scope and manual recovery path follow Microsoft’s human-AI interaction guidance. The predefined workflow and approval before writing records follow the workflow and human-intervention guidance from Anthropic and OpenAI. [Microsoft HAX Toolkit](https://www.microsoft.com/en-us/haxtoolkit/) · [Anthropic workflow patterns](https://www.anthropic.com/research/building-effective-agents) · [OpenAI agent design guide](https://openai.com/business/guides-and-resources/a-practical-guide-to-building-ai-agents/)

## Access and limits

Only a function owner or department member can list and read an agent and its source/output records. Only department admins (including the function owner) create, configure, activate, and approve. Any department member can upload and propose. Object placement in a department does not grant access by itself. Files are limited to 5 MB, extracted text to 60,000 characters, and a proposal to 25 obligations. No document content or model prompt is logged. The selected source is transmitted to the configured AI provider only when a user invokes the skill. Earlier sources remain readable and use their stored text when run again.

## Follow-on examples

Add template-specific input parsers, output schemas, proposal review controls, and permission tests for each new agent type. Candidate examples include policy changes to tasks, invoices to payment review records, and spreadsheet rows to asset records. Keep each output linked to its source and require a human approval step before it becomes an operational record.
