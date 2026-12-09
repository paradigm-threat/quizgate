/**
 * Device care playbooks — copy aligned to Parent Admin Design Kit (page 10).
 */
export const DEVICE_PLAYBOOKS = {
  "Samsung SM-X210": {
    id: "samsung-sm-x210",
    label: "Samsung Galaxy Tab A9+",
    family: "samsung-tab",
    blurb: "SM-X210 / selected family — tips for keeping Hard locks consistent.",
    tips: [
      {
        title: "Morning restart",
        body:
          "If the battery died overnight, power on the tablet and open QuizGate.",
      },
      {
        title: "Charge overnight",
        body:
          "Prefer overnight charging with a suitable charger in a ventilated place.",
      },
      {
        title: "Never Force stop",
        body:
          "One UI may interrupt or clear QuizGate Accessibility. Open QuizGate and check the service if this happens.",
      },
      {
        title: "Keep Accessibility on",
        body:
          "Check the QuizGate service in tablet Settings after a restart.",
      },
    ],
  },
  "samsung-tab": {
    id: "samsung-tab",
    label: "Samsung tablet (One UI)",
    family: "samsung-tab",
    blurb: "Samsung One UI can clear Accessibility when QuizGate is force-stopped.",
    tips: [
      {
        title: "Never Force stop",
        body:
          "One UI may interrupt or clear QuizGate Accessibility. Prefer Back / unlock paths, then reopen the app.",
      },
      {
        title: "Keep Accessibility on",
        body:
          "Check the QuizGate service in tablet Settings after a restart.",
      },
      {
        title: "Morning restart",
        body:
          "If the battery died overnight, power on the tablet and open QuizGate.",
      },
    ],
  },
  generic: {
    id: "generic",
    label: "Android device",
    family: "generic",
    blurb: "General QuizGate care while we learn more device-specific quirks.",
    tips: [
      {
        title: "Keep Accessibility on",
        body:
          "Hard locks need QuizGate Accessibility. If quizzes stop on schedule, re-enable the service, then open the app once.",
      },
      {
        title: "Charge overnight",
        body:
          "A charged device in the morning re-arms cleanly when the child starts using the tablet.",
      },
    ],
  },
};

/** Ops seed: known tablets (UUID → coarse model). Not a directory. */
export const KNOWN_UUID_MODELS = {
  "2fa33c7a-0c45-436c-8a2a-bf5d48328c12": "Samsung SM-X210",
  /** Synthetic tip fixture for admin/auth QA (not a physical tablet). */
  "c0ffee00-5e11-4a11-9abc-def012345678": "Generic Android",
};

export function resolvePlaybook(modelOrFamily) {
  if (!modelOrFamily) return DEVICE_PLAYBOOKS.generic;
  if (DEVICE_PLAYBOOKS[modelOrFamily]) return DEVICE_PLAYBOOKS[modelOrFamily];
  const lower = String(modelOrFamily).toLowerCase();
  if (lower.includes("samsung") || lower.includes("sm-x")) {
    return DEVICE_PLAYBOOKS["Samsung SM-X210"] || DEVICE_PLAYBOOKS["samsung-tab"];
  }
  return DEVICE_PLAYBOOKS.generic;
}

export function latestDeviceModel(days) {
  if (!Array.isArray(days)) return null;
  for (let i = days.length - 1; i >= 0; i--) {
    const m = days[i]?.device?.model;
    if (m) return m;
  }
  return null;
}
