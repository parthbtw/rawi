export type AppRoute = {
  href: string;
  label: string;
  purpose: string;
};

// The screens of the app. Every entry has a placeholder page under app/.
// /story/[id] is listed with a sample id so the link resolves.
export const APP_ROUTES: AppRoute[] = [
  {
    href: "/listen",
    label: "Listen",
    purpose: "Live captions from the microphone.",
  },
  {
    href: "/clip",
    label: "Clip",
    purpose: "Captions for a recorded or uploaded clip.",
  },
  {
    href: "/story/example",
    label: "Story",
    purpose: "A saved story under the speaker's name.",
  },
  {
    href: "/stage",
    label: "Stage",
    purpose: "Large captions for a live audience.",
  },
  {
    href: "/study",
    label: "Study",
    purpose: "The comprehension test run with real people.",
  },
  {
    href: "/results",
    label: "Results",
    purpose: "Benchmark and comprehension study results.",
  },
];
