import type { MessageKey } from "@wakeelak/i18n";

/**
 * Version of the terms, privacy policy and cookie policy (their "last updated" date). Bump it when the texts
 * change materially: each business stores the version its owner accepted at sign-up.
 */
export const LEGAL_VERSION = "2026-12-30";

export type LegalDocName = "privacy" | "terms" | "cookies";

/** A section: heading, then paragraphs and lists, in order. */
type Block = MessageKey | { ul: MessageKey[] };
export type LegalSection = { h?: MessageKey; blocks: Block[] };

const ul = (...keys: MessageKey[]) => ({ ul: keys });

export const LEGAL_DOCS: Record<LegalDocName, { title: MessageKey; sections: LegalSection[] }> = {
  privacy: {
    title: "legal.privacy",
    sections: [
      { blocks: ["pp.intro"] },
      { h: "pp.roles.h", blocks: ["pp.roles.p1", "pp.roles.p2"] },
      { h: "pp.data.h", blocks: ["pp.data.p1", ul("pp.data.l1", "pp.data.l2", "pp.data.l3", "pp.data.l4", "pp.data.l10"), "pp.data.p2", ul("pp.data.l5", "pp.data.l6", "pp.data.l7", "pp.data.l8", "pp.data.l9", "pp.data.l11"), "pp.data.p3"] },
      { h: "pp.purposes.h", blocks: [ul("pp.purposes.l1", "pp.purposes.l2", "pp.purposes.l3", "pp.purposes.l4"), "pp.purposes.p1"] },
      { h: "pp.ai.h", blocks: ["pp.ai.p1", "pp.ai.p2"] },
      { h: "pp.recipients.h", blocks: ["pp.recipients.p1", ul("pp.recipients.l1", "pp.recipients.l2", "pp.recipients.l3", "pp.recipients.l4", "pp.recipients.l5", "pp.recipients.l6", "pp.recipients.l7", "pp.recipients.l8", "pp.recipients.l10"), "pp.recipients.p3", "pp.recipients.p2"] },
      { h: "pp.retention.h", blocks: ["pp.retention.p1"] },
      { h: "pp.security.h", blocks: ["pp.security.p1", "pp.security.p2"] },
      { h: "pp.rights.h", blocks: ["pp.rights.p1", "pp.rights.p2"] },
      { h: "pp.changes.h", blocks: ["pp.changes.p1"] },
    ],
  },
  terms: {
    title: "legal.terms",
    sections: [
      { blocks: ["tos.intro"] },
      { h: "tos.service.h", blocks: ["tos.service.p1"] },
      { h: "tos.account.h", blocks: ["tos.account.p1"] },
      { h: "tos.trial.h", blocks: ["tos.trial.p1", "tos.trial.p2"] },
      { h: "tos.duties.h", blocks: [ul("tos.duties.l1", "tos.duties.l2", "tos.duties.l3", "tos.duties.l4", "tos.duties.l5")] },
      { h: "tos.ai.h", blocks: ["tos.ai.p1"] },
      { h: "tos.data.h", blocks: ["tos.data.p1"] },
      { h: "tos.availability.h", blocks: ["tos.availability.p1"] },
      { h: "tos.liability.h", blocks: ["tos.liability.p1"] },
      { h: "tos.end.h", blocks: ["tos.end.p1"] },
      { h: "tos.law.h", blocks: ["tos.law.p1"] },
      { h: "dpa.h", blocks: ["dpa.p1", ul("dpa.l1", "dpa.l2", "dpa.l3", "dpa.l4", "dpa.l5", "dpa.l6", "dpa.l7", "dpa.l8", "dpa.l9")] },
    ],
  },
  cookies: {
    title: "legal.cookies",
    sections: [
      { blocks: ["ck.intro"] },
      { h: "ck.list.h", blocks: [ul("ck.l1", "ck.l2", "ck.l3")] },
      { h: "ck.third.h", blocks: ["ck.third.p1"] },
      { h: "ck.control.h", blocks: ["ck.control.p1"] },
    ],
  },
};

const ENV = {
  operator: "LEGAL_OPERATOR",
  businessId: "LEGAL_BUSINESS_ID",
  address: "LEGAL_ADDRESS",
  email: "LEGAL_EMAIL",
  host: "LEGAL_HOST",
  mailer: "LEGAL_MAILER",
} as const;

/**
 * The service provider's details, from the LEGAL_* settings. A missing one shows as "[LEGAL_…]" in the texts,
 * so a gap is visible rather than silently filled with something invented.
 */
export function legalVars(env: Record<string, string | undefined> = process.env) {
  const vars = Object.fromEntries(
    Object.entries(ENV).map(([k, name]) => [k, env[name]?.trim() || `[${name}]`]),
  ) as Record<keyof typeof ENV, string>;
  const missing: string[] = Object.values(ENV).filter((name) => !env[name]?.trim());
  // the transcription service has to be named only where one is used
  if (env.STT_URL && !env.LEGAL_STT?.trim()) missing.push("LEGAL_STT");
  return { vars: { ...vars, stt: env.LEGAL_STT?.trim() || "[LEGAL_STT]" }, missing };
}

/** Voice typing goes to the browser's recognition, or to the service set up with STT_URL: say which. */
export const voiceRecipient = (key: MessageKey, env: Record<string, string | undefined> = process.env): MessageKey =>
  key === "pp.recipients.l8" && env.STT_URL ? "pp.recipients.l9" : key;
