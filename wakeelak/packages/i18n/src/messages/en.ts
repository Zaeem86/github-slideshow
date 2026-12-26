import { access } from "./en/access";
import { agent } from "./en/agent";
import { analytics } from "./en/analytics";
import { billing } from "./en/billing";
import { brief } from "./en/brief";
import { business } from "./en/business";
import { calendar } from "./en/calendar";
import { common } from "./en/common";
import { home } from "./en/home";
import { inbox } from "./en/inbox";
import { invoices } from "./en/invoices";
import { labels } from "./en/labels";
import { legal } from "./en/legal";
import { platform } from "./en/platform";
import { settings } from "./en/settings";
import { validation } from "./en/validation";
import { widget } from "./en/widget";

export const en = { ...access, ...agent, ...analytics, ...billing, ...brief, ...business, ...calendar, ...common, ...home, ...inbox, ...invoices, ...labels, ...legal, ...platform, ...settings, ...validation, ...widget } as const;
