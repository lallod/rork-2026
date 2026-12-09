export type LaunchQaChecklistItem = {
  title: string;
  detail: string;
};

export const isLaunchQaModeEnabled = (process.env.EXPO_PUBLIC_LAUNCH_QA_MODE ?? "").toLowerCase() === "true";

const ONBOARDING_QA_CHECKLIST: LaunchQaChecklistItem[][] = [
  [
    { title: "Use a real person", detail: "Complete name, birthday, current city, and 3+ interests." },
    { title: "Location must work", detail: "Allow location and confirm city/country is saved before continuing." },
  ],
  [
    { title: "Culture fields", detail: "Pick all relevant dialects, Kurdish level, optional tribe/family identity, languages, traditions, and music styles." },
    { title: "Optional homeland field", detail: "Choose a fixed homeland connection only when the tester wants to share it." },
  ],
  [
    { title: "Dating intent", detail: "Choose looking-for, relationship status, height, body type, religion, children, love language, and standards." },
    { title: "Consent boundary", detail: "Only test swipes, matches, and messages with people who agreed to the launch test." },
  ],
  [
    { title: "Real device photos", detail: "Upload at least one real photo from the device gallery; admin must approve public visibility." },
    { title: "Finish the profile", detail: "Add the short bio and About me at the end, save, then complete the assigned QA action." },
  ],
];

export function getLaunchQaOnboardingChecklist(step: number) {
  return ONBOARDING_QA_CHECKLIST[step] ?? [];
}
