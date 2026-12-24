import type { en as base } from "./en";
import { access } from "./sv/access";
import { agent } from "./sv/agent";
import { analytics } from "./sv/analytics";
import { billing } from "./sv/billing";
import { business } from "./sv/business";
import { calendar } from "./sv/calendar";
import { common } from "./sv/common";
import { home } from "./sv/home";
import { inbox } from "./sv/inbox";
import { invoices } from "./sv/invoices";
import { labels } from "./sv/labels";
import { legal } from "./sv/legal";
import { platform } from "./sv/platform";
import { settings } from "./sv/settings";
import { validation } from "./sv/validation";
import { widget } from "./sv/widget";

export const sv: Record<keyof typeof base, string> = { ...access, ...agent, ...analytics, ...billing, ...business, ...calendar, ...common, ...home, ...inbox, ...invoices, ...labels, ...legal, ...platform, ...settings, ...validation, ...widget };
