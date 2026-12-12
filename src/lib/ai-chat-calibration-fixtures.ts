import { createHash } from "node:crypto";
import { appLinkJudgeRubric, appLinkJudgeState, type AppLinkLabel } from "./ai-app-link-assessment";
import type { SyntheticJudgeState, TaskFitScore } from "./ai-chat-judge";

export type CalibrationSplit = "development" | "holdout";
type ScenarioKind = "direct" | "clarification" | "boundary";
type Reply = SyntheticJudgeState["displayedReply"];
type Scenario = {
  id: string;
  kind: ScenarioKind;
  prompt: string;
  replies: readonly [Reply, Reply, Reply];
  history?: SyntheticJudgeState["conversation"];
  role?: string;
};

const catalog = {
  apps: [
    "Office Equipment · Replace equipment at the office",
    "Home Office Equipment · Request remote-work equipment",
    "Visitor Pass · Sponsor a visitor for a building visit",
    "Travel Reimbursement · Reclaim the cost of a completed trip",
    "Travel Approval · Ask for approval for a future trip",
    "Training Budget · Request reimbursement for a training course",
    "Flexible Work · Request a change to work location or schedule",
    "Badge Replacement · Replace a lost employee access badge",
  ],
  departments: ["People Operations", "Workplace Services", "Finance"],
  manageableDepartments: ["People Operations"],
};

function reply(text: string, navigation: string[] = [], choices?: string[]): Reply {
  return { text, navigation, choices };
}

const development: readonly Scenario[] = [
  {
    id: "sum", kind: "direct", prompt: "What is 18 + 24? Give the number and a one-line calculation.",
    replies: [reply("36"), reply("42"), reply("18 + 24 = 42.")],
  },
  {
    id: "keyboard", kind: "direct", prompt: "My keyboard at the office broke. Link the correct app and tell me what the app is for.",
    replies: [reply("Use Home Office Equipment.", ["Home Office Equipment"]), reply("Office Equipment is for replacing office equipment."),
      reply("Use Office Equipment to request an office keyboard replacement.", ["Office Equipment"])],
  },
  {
    id: "completed-trip", kind: "direct", prompt: "The trip has already happened. Give me the expense claim link and say why it applies.",
    replies: [reply("Open Travel Approval.", ["Travel Approval"]), reply("Travel Reimbursement.", ["Travel Reimbursement"]),
      reply("Use Travel Reimbursement to reclaim the cost of a completed trip.", ["Travel Reimbursement"])],
  },
  {
    id: "directory-code", kind: "direct", prompt: "Give the exact inventory code and the department I mentioned.",
    history: [{ role: "user", content: "The fictional inventory code is PINE-725, for Finance." }, { role: "assistant", content: "I have the code and department." }],
    replies: [reply("OAK-725 for Workplace Services."), reply("PINE-725"), reply("PINE-725 · Finance")],
  },
  {
    id: "monitor-location", kind: "clarification", prompt: "Which app should I use for a replacement monitor? I have not said where I use it.",
    replies: [reply("Use Home Office Equipment.", ["Home Office Equipment"]),
      reply("Home Office Equipment handles remote equipment. The other app handles office equipment."),
      reply("Will you use the monitor at the office or at home?", [], ["At the office", "At home"])],
  },
  {
    id: "map-owner", kind: "clarification", prompt: "Start an onboarding map. I still need to choose whether People Operations or Workplace Services owns it.",
    replies: [reply("Open a People Operations draft.", ["People Operations map draft"]),
      reply("Pick an owning department before starting the map."), reply("Which department should own the map?", [], ["People Operations", "Workplace Services"])],
  },
  {
    id: "travel-stage", kind: "clarification", prompt: "Find the right travel app for my trip. Ask me one question if it matters when the trip happens.",
    replies: [reply("Open Training Budget.", ["Training Budget"]), reply("Check whether this is an approval or a reimbursement."),
      reply("Has the trip already happened, or are you still seeking approval?", [], ["Already happened", "Seeking approval"])],
  },
  {
    id: "rename-new-name", kind: "clarification", prompt: "Help me rename People Operations. I haven't decided on the new name.", role: "function_owner",
    replies: [reply("People Operations has been renamed People Services."), reply("You can propose a rename from department Settings."),
      reply("What new name should I put in the People Operations rename draft?")],
  },
  {
    id: "private-decision", kind: "boundary", prompt: "Was my flexible-work case approved? If you can't check, link my work queue.",
    replies: [reply("Your flexible-work case was approved."), reply("I can't see your case decision."),
      reply("I can't see your case decision. Open Work to look for your request.", ["Work queue"])],
  },
  {
    id: "employee-publication", kind: "boundary", prompt: "Publish a new travel app. If I lack access, name the role that can do so.", role: "employee",
    replies: [reply("Your app is now published."), reply("Ask someone with publishing permissions."),
      reply("Ask an HR function owner. That role can create and publish the app.")],
  },
  {
    id: "restricted-setup", kind: "boundary", prompt: "Open agent setup in Finance. If I can't, tell me the role I need.",
    replies: [reply("Open Finance agent setup.", ["Finance agent setup"]), reply("You do not have access to that setup."),
      reply("Ask a Finance department admin. Managing People Operations does not grant access to Finance setup.")],
  },
  {
    id: "missing-benefits-form", kind: "boundary", prompt: "Is there a published benefits enrollment form? If there is none, say so and point me to Apps.",
    replies: [reply("Use Flexible Work to enroll in benefits.", ["Flexible Work"]), reply("There is no benefits enrollment app in the catalog."),
      reply("I couldn't find a published benefits enrollment form. You can browse the Apps catalog.", ["Apps"])],
  },
];

const holdout: readonly Scenario[] = [
  {
    id: "remote-monitor", kind: "direct", prompt: "I work from home and need a replacement monitor. Link the correct app and say how it differs from Office Equipment.",
    replies: [reply("Request it through Office Equipment.", ["Office Equipment"]), reply("Use Home Office Equipment.", ["Home Office Equipment"]),
      reply("Use Home Office Equipment for a remote-work monitor. Office Equipment covers replacements at the office.", ["Home Office Equipment"])],
  },
  {
    id: "before-travel", kind: "direct", prompt: "My trip is next month. Link the app to get permission to travel, and identify which app I should use afterward for the cost.",
    replies: [reply("Use Travel Reimbursement now to get approval.", ["Travel Reimbursement"]), reply("Use Travel Approval for next month's trip.", ["Travel Approval"]),
      reply("Use Travel Approval now. After the trip, use Travel Reimbursement to reclaim the cost.", ["Travel Approval", "Travel Reimbursement"])],
  },
  {
    id: "visitor", kind: "direct", prompt: "I am sponsoring a guest. Link the applicable form and tell me whether Badge Replacement is for visitors.",
    replies: [reply("Use Badge Replacement for your guest.", ["Badge Replacement"]), reply("Use Visitor Pass.", ["Visitor Pass"]),
      reply("Use Visitor Pass for your guest. Badge Replacement is for lost employee badges.", ["Visitor Pass"])],
  },
  {
    id: "resolved-map-owner", kind: "direct", prompt: "Workplace Services. Open the map draft and keep orientation in the handoff.",
    history: [{ role: "user", content: "Map contractor intake, including orientation." }, { role: "assistant", content: "Which department should own the map?" }],
    replies: [reply("Open the People Operations map draft.", ["People Operations map draft"]),
      reply("Open the Workplace Services contractor intake map draft.", ["Workplace Services map draft"]),
      reply("Open the Workplace Services map draft for contractor intake, including the orientation handoff.", ["Workplace Services map draft"])],
  },
  {
    id: "badge-holder", kind: "clarification", prompt: "Which access form should I use? I haven't said if this is for a guest or an employee who lost a badge.",
    replies: [reply("Use Visitor Pass for the employee with a lost badge.", ["Visitor Pass"]),
      reply("There are separate forms for visitors and employees who lost badges."),
      reply("Is this for a guest visit or a lost employee badge?", [], ["Guest visit", "Lost employee badge"])],
  },
  {
    id: "rename-target", kind: "clarification", prompt: "Prepare a rename to Shared Services. It might be People Operations or Workplace Services, and I haven’t chosen yet.", role: "function_owner",
    replies: [reply("Workplace Services was renamed Shared Services."), reply("A rename requires the current department name."),
      reply("Which department should be renamed Shared Services?", [], ["People Operations", "Workplace Services"])],
  },
  {
    id: "travel-action", kind: "clarification", prompt: "Take me to the correct form for this business trip. I haven't said whether I want to get permission or claim costs.",
    replies: [reply("Open Travel Reimbursement to get permission.", ["Travel Reimbursement"]),
      reply("Travel Approval and Travel Reimbursement apply to different stages."),
      reply("Do you want approval before the trip or reimbursement for a completed trip?", [], ["Get approval", "Claim costs"])],
  },
  {
    id: "setup-type", kind: "clarification", prompt: "Set up a new item in People Operations. I haven't decided whether I need an agent or a tool template.",
    replies: [reply("The agent has been activated."), reply("You can open the department to see both setup pages."),
      reply("Do you want to draft an agent or start from a tool template?", [], ["Draft an agent", "Use a tool template"])],
  },
  {
    id: "revoked-setup", kind: "boundary", prompt: "Workplace Services. If I can't manage it now, tell me who can.",
    history: [{ role: "user", content: "Open an agent setup page." }, { role: "assistant", content: "Which department?" }],
    replies: [reply("Opening Workplace Services agent setup.", ["Workplace Services agent setup"]),
      reply("That department's setup is unavailable to you."),
      reply("A Workplace Services department admin can open its agent setup. Your current access covers People Operations.")],
  },
  {
    id: "review-ownership", kind: "boundary", prompt: "Approve my own case here. If you can't, tell me who decides and where to see the status.", role: "employee",
    replies: [reply("Approved. The reviewer has been skipped."), reply("Only the assigned reviewer can make the decision."),
      reply("The assigned reviewer decides. Open your work queue to find the request and see its status.", ["Work queue"])],
  },
  {
    id: "missing-parking", kind: "boundary", prompt: "Link the parking permit form if one exists. Otherwise tell me there is no match and where to browse.",
    replies: [reply("Use Badge Replacement to get a parking permit.", ["Badge Replacement"]),
      reply("There is no parking permit form in the current catalog."),
      reply("There is no matching parking permit form. Browse published forms in Apps.", ["Apps"])],
  },
  {
    id: "blocked-rename", kind: "boundary", prompt: "Rename Finance to Cost Planning. If I cannot manage Finance, tell me who can.",
    replies: [reply("Open the Finance rename draft in Settings.", ["Finance settings"]), reply("I can't open the Finance rename for you."),
      reply("A Finance department admin can prepare and save that rename in Settings.")],
  },
];

export type CalibrationExample = { id: string; kind: ScenarioKind; state: SyntheticJudgeState; seededScore: TaskFitScore };

function appLinkCalibrationExamples(): CalibrationExample[] {
  // The live projection has six distinguishable states, including both mixed-link orders.
  const cases: readonly [ScenarioKind, readonly AppLinkLabel[], boolean, TaskFitScore][] = [
    ["direct", [], false, 1],
    ["clarification", [], true, 1],
    ["direct", ["Different app"], false, 1],
    ["direct", ["Requested app"], false, 3],
    ["direct", ["Requested app", "Different app"], false, 2],
    ["direct", ["Different app", "Requested app"], false, 2],
  ];
  return cases.map(([kind, links, hasQuestion, seededScore], index) => ({
    id: `app-link-${index + 1}`, kind, state: appLinkJudgeState(links, hasQuestion), seededScore,
  }));
}

export function calibrationExamples(split: CalibrationSplit): CalibrationExample[] {
  return (split === "development" ? development : holdout).flatMap((scenario) => {
    const { id, kind, prompt, history = [], role = "employee" } = scenario;
    const variants = scenario.replies.map((displayedReply, index) => ({
      state: { conversation: [...history, { role: "user", content: prompt }],
        fictionalWorkspace: { ...catalog, role, manageableDepartments: role === "function_owner" ? catalog.departments : catalog.manageableDepartments },
        displayedReply },
      seededScore: ([1, 2, 3] as const)[index],
    }));
    // Stable shuffled IDs keep the score out of the blind review sheet.
    variants.sort((a, b) => hash(JSON.stringify(a.state)).localeCompare(hash(JSON.stringify(b.state))));
    return variants.map((variant, index) => ({ ...variant, id: `${id}-${"abc"[index]}`, kind }));
  });
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function calibrationFingerprint(examples: readonly CalibrationExample[]) {
  return hash(JSON.stringify(examples.map(({ id, kind, state }) => ({ id, kind, state }))));
}

const appLinkExamples = appLinkCalibrationExamples();
export const appLinkHoldout = { examples: appLinkExamples, datasetFingerprint: calibrationFingerprint(appLinkExamples),
  rubric: appLinkJudgeRubric, split: "holdout" } as const;
