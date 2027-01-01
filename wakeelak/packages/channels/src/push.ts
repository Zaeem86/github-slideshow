/**
 * Notifications on the team's phones and computers (Web Push). The browser gives an address at its maker's push
 * service; the message is encrypted for that browser. The platform makes its own signing keys on first use.
 * PUSH_SEND=log prints messages instead of sending them (development and tests).
 */
import { and, asc, eq, gt, inArray, isNull, lt } from "drizzle-orm";
import { generateVAPIDKeys, sendNotification } from "web-push";
import { appSecrets, businesses, db, notifications, pushSubscriptions, users } from "@wakeelak/db";
import { dirOf, toLocale, translateMsg, translator, type Locale } from "@wakeelak/i18n";
import { decryptSecret, encryptSecret } from "./crypto";

/** Only browsers' own push services: a member must not be able to point the server at any address they like. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
export function isPushEndpoint(value: string) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.port && !u.username && !u.password && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}

/** The keys are kept encrypted, so push needs ENCRYPTION_KEY. */
export const pushAvailable = () => !!process.env.ENCRYPTION_KEY;

type Keys = { publicKey: string; privateKey: string };
export async function vapidKeys(): Promise<Keys> {
  const read = async () => (await db.select().from(appSecrets).where(eq(appSecrets.name, "vapid")).limit(1))[0];
  let row = await read();
  if (!row) {
    await db.insert(appSecrets).values({ name: "vapid", value: encryptSecret(JSON.stringify(generateVAPIDKeys())) }).onConflictDoNothing();
    row = (await read())!;
  }
  return JSON.parse(decryptSecret(row.value)) as Keys;
}

export type PushTarget = { endpoint: string; p256dh: string; auth: string };
export type PushSender = (to: PushTarget, payload: string) => Promise<void>;

/** Who the push services can contact about us: the site itself, else the support address. */
function subject() {
  const url = process.env.APP_URL ?? "";
  if (url.startsWith("https://")) return url;
  return `mailto:${process.env.SUPPORT_EMAIL?.trim() || "admin@example.com"}`;
}

const realSender: PushSender = async (to, payload) => {
  if (process.env.PUSH_SEND === "log") return console.log(`[push] ${to.endpoint} ${payload}`);
  const keys = await vapidKeys();
  await sendNotification({ endpoint: to.endpoint, keys: { p256dh: to.p256dh, auth: to.auth } }, payload, {
    vapidDetails: { subject: subject(), ...keys }, TTL: 3600, urgency: "high", timeout: 10_000,
  });
};

const gone = (e: unknown) => [404, 410].includes((e as { statusCode?: number }).statusCode ?? 0);

/** Returns how many arrived. A subscription the push service no longer knows is forgotten. */
async function send(subs: (PushTarget & { id: string })[], payload: object, sender: PushSender) {
  let sent = 0;
  for (const s of subs) {
    try {
      await sender(s, JSON.stringify(payload));
      sent++;
    } catch (e) {
      if (gone(e)) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
      else console.error("[push]", (e as Error).message);
    }
  }
  return sent;
}

/** A notification older than this is no longer news: it stays in the app's list only. */
const FRESH_MS = 3_600_000;
const KEEP_MS = 30 * 86_400_000;

/** Sends what hasn't been sent yet, each message once, in each reader's language. */
export async function deliverNotifications(now = new Date(), sender: PushSender = realSender, businessIds?: string[]) {
  const run = { sent: 0 };
  if (!pushAvailable()) return run;
  // claimed first, so two processes can't both send one
  const due = await db.update(notifications).set({ pushedAt: now })
    .where(and(isNull(notifications.pushedAt), gt(notifications.createdAt, new Date(now.getTime() - FRESH_MS)), businessIds ? inArray(notifications.businessId, businessIds) : undefined))
    .returning();
  for (const n of due.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const [b] = await db.select({ name: businesses.name, locale: businesses.locale, who: businesses.notifyWho }).from(businesses).where(eq(businesses.id, n.businessId)).limit(1);
    if (!b) continue;
    const subs = await db.select({ id: pushSubscriptions.id, endpoint: pushSubscriptions.endpoint, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth, locale: users.locale, role: users.role })
      .from(pushSubscriptions).innerJoin(users, eq(users.id, pushSubscriptions.userId))
      .where(and(eq(users.businessId, n.businessId), b.who === "team" ? undefined : inArray(users.role, ["owner", "admin"])));
    for (const s of subs) {
      const locale = toLocale(s.locale ?? b.locale);
      // the mailbox page is for those who manage it
      const url = n.kind === "email" && s.role === "staff" ? "/dashboard/inbox" : n.link;
      run.sent += await send([s], payloadFor(locale, b.name, translateMsg(translator(locale), n.text), url, n.kind === "booking" ? n.id : n.link), sender);
    }
  }
  return run;
}

export async function cleanNotifications(now = new Date()) {
  await db.delete(notifications).where(lt(notifications.createdAt, new Date(now.getTime() - KEEP_MS)));
}

const payloadFor = (locale: Locale, title: string, body: string, url: string, tag: string) => ({ title, body, url, tag, lang: locale, dir: dirOf(locale) });

/** A few devices per member; the oldest makes way. */
const MAX_DEVICES = 10;

export async function savePushSubscription(userId: string, sessionHash: string, s: PushTarget) {
  const values = { userId, sessionHash, p256dh: s.p256dh, auth: s.auth };
  // the same browser signing in as someone else now belongs to them
  await db.insert(pushSubscriptions).values({ endpoint: s.endpoint, ...values }).onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: values });
  const mine = await db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId)).orderBy(asc(pushSubscriptions.createdAt));
  if (mine.length > MAX_DEVICES) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, mine.slice(0, mine.length - MAX_DEVICES).map((x) => x.id)));
}

export async function removePushSubscription(userId: string, endpoint: string) {
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

/** A trial message to the member's own devices. */
export async function sendTestPush(userId: string, locale: Locale, title: string, sender: PushSender = realSender) {
  const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  return send(subs, payloadFor(locale, title, translator(locale)("ntf.testBody"), "/dashboard/settings#alerts", "test"), sender);
}
