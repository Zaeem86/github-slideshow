import type { en as base } from "./en";
import { access } from "./ar/access";
import { agent } from "./ar/agent";
import { analytics } from "./ar/analytics";
import { billing } from "./ar/billing";
import { business } from "./ar/business";
import { calendar } from "./ar/calendar";
import { common } from "./ar/common";
import { home } from "./ar/home";
import { inbox } from "./ar/inbox";
import { invoices } from "./ar/invoices";
import { labels } from "./ar/labels";
import { legal } from "./ar/legal";
import { platform } from "./ar/platform";
import { settings } from "./ar/settings";
import { validation } from "./ar/validation";
import { widget } from "./ar/widget";

export const ar: Record<keyof typeof base, string> = { ...access, ...agent, ...analytics, ...billing, ...business, ...calendar, ...common, ...home, ...inbox, ...invoices, ...labels, ...legal, ...platform, ...settings, ...validation, ...widget };
