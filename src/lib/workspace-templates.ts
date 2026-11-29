// Templates describe supported Workshape resources. They never contain executable UI or permissions.
export const workspaceTemplates = [{
  id: "organisation-chart",
  title: "Organisation chart",
  description: "Add the Organisation chart tool with its linked Employee list object to a department.",
  toolId: "organisation-chart",
  objectId: "employees",
  toolIds: ["organisation-chart"],
  objectIds: ["employees"],
  toolNames: "Organisation chart",
  objectNames: "Employee list",
  suggestedModuleName: "People",
}, {
  id: "finance-suite",
  title: "Finance tools",
  description: "Add Budget vs actuals, Budget planner, Reforecast, Spend requests, and Month-end review with their linked Finance objects.",
  toolId: "finance-actuals",
  objectId: "finance-ledger",
  toolIds: ["finance-actuals", "finance-planner", "finance-forecast", "finance-spend-tool", "finance-close"],
  objectIds: ["finance-ledger", "finance-budgets", "finance-spend", "finance-reviews"],
  toolNames: "Five Finance tools",
  objectNames: "General ledger, budgets, spend, and review records",
  suggestedModuleName: "Finance",
}, {
  id: "action-tracker",
  title: "Action tracker",
  description: "Assign, complete, and reopen shared actions with a recorded history.",
  toolId: "action-tracker",
  objectId: "team-actions",
  toolIds: ["action-tracker"],
  objectIds: ["team-actions"],
  toolNames: "Action tracker",
  objectNames: "Actions",
  suggestedModuleName: "Operations",
}, {
  id: "document-review",
  title: "Document review",
  description: "Upload versions, compare extracted text, comment, and record a review decision.",
  toolId: "document-review",
  objectId: "review-documents",
  toolIds: ["document-review"],
  objectIds: ["review-documents"],
  toolNames: "Document review",
  objectNames: "Documents",
  suggestedModuleName: "Operations",
}, {
  id: "document-registry",
  title: "Document registry",
  description: "Keep a searchable register of documents, owners, review dates, and version history.",
  toolId: "document-registry",
  objectId: "review-documents",
  toolIds: ["document-registry"],
  objectIds: ["review-documents"],
  toolNames: "Document registry",
  objectNames: "Documents",
  suggestedModuleName: "Operations",
}] as const;

export type WorkspaceTemplateId = (typeof workspaceTemplates)[number]["id"];

export function workspaceTemplate(id: string) {
  return workspaceTemplates.find((item) => item.id === id);
}
