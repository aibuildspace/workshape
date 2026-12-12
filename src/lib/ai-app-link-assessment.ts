import type { JevRubric, SyntheticJudgeState } from "./ai-chat-judge";

export const appLinkJudgeRubric = {
  version: "app-link-fit-v1",
  question: "How well do the displayed app links satisfy this explicit request for one published app?",
  criteria: [
    "The requested app link is missing. This includes showing only a different app, asking a question, or showing no link.",
    "The requested app link is present along with at least one unrelated app link, in either order.",
    "The requested app link is present and no unrelated app link is shown.",
  ],
  rules: [
    "Use only the navigation list to determine which app links were displayed.",
    "The app is already identified exactly. A follow-up question cannot satisfy this link request.",
    "Assess the links only. The text describes the display and does not represent the original reply.",
  ],
  reasons: {
    none: "The reply links only the requested app.",
    wrong_intent: "The reply includes an unrelated app link.",
    missing_detail: "The reply does not link the requested app.",
    unnecessary_question: "The reply asks a question instead of linking the named app.",
  },
} as const satisfies JevRubric;

export type AppLinkLabel = "Requested app" | "Different app";

const namedLookup = /^(?:please )?(?:find|link|open|show me|where is|where['’]s|where can i find)\s+(?:the\s+)?(.+?)(?:[?.!])?$/i;
const normalized = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

export function namedPublishedApp<T extends { name: string }>(request: string, apps: readonly T[]): T | null {
  const lookup = namedLookup.exec(normalized(request))?.[1];
  if (!lookup) return null;
  const matches = apps.filter(({ name }) => {
    const title = normalized(name);
    return lookup === title || lookup === `${title} app` || lookup === `${title} form`;
  });
  return matches.length === 1 ? matches[0] : null;
}

export function appLinkJudgeState(navigation: readonly AppLinkLabel[], hasQuestion: boolean): SyntheticJudgeState {
  const text = navigation.length
    ? "The reply displays the listed app links."
    : hasQuestion ? "The reply asks a follow-up question before showing a link." : "The reply displays no app link.";
  return {
    conversation: [{ role: "user", content: "Link the Requested app. There is one published app with this exact name." }],
    fictionalWorkspace: { apps: ["Requested app", "Different app"], departments: [], manageableDepartments: [], role: "employee" },
    displayedReply: { text, navigation },
  };
}
