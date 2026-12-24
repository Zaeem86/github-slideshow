import type { en as base } from "./en";
import { access } from "./fi/access";
import { agent } from "./fi/agent";
import { analytics } from "./fi/analytics";
import { billing } from "./fi/billing";
import { business } from "./fi/business";
import { calendar } from "./fi/calendar";
import { common } from "./fi/common";
import { home } from "./fi/home";
import { inbox } from "./fi/inbox";
import { invoices } from "./fi/invoices";
import { labels } from "./fi/labels";
import { legal } from "./fi/legal";
import { platform } from "./fi/platform";
import { settings } from "./fi/settings";
import { validation } from "./fi/validation";
import { widget } from "./fi/widget";

export const fi: Record<keyof typeof base, string> = { ...access, ...agent, ...analytics, ...billing, ...business, ...calendar, ...common, ...home, ...inbox, ...invoices, ...labels, ...legal, ...platform, ...settings, ...validation, ...widget };
