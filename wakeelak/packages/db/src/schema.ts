/**
 * مخطط قاعدة بيانات «وكيلك».
 * كل جدول يخص محلاً يحمل business_id، وكل استعلام في التطبيق يجب أن يُقيَّد به.
 * المبالغ تُخزَّن بأصغر وحدة للعملة (هللة/سنت) كأعداد صحيحة.
 */
import { sql } from "drizzle-orm";
import {
  boolean, index, integer, jsonb, pgEnum, pgTable, smallint, text, time, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const businessId = () => uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" });

export const roleEnum = pgEnum("role", ["owner", "admin", "staff"]);
export const toneEnum = pgEnum("tone", ["friendly", "formal"]);
export const channelKindEnum = pgEnum("channel_kind", ["whatsapp", "instagram", "web_widget", "sms", "email"]);
export const conversationStatusEnum = pgEnum("conversation_status", ["bot", "needs_human", "human", "closed"]);
export const messageRoleEnum = pgEnum("message_role", ["customer", "agent", "staff", "system"]);
export const appointmentStatusEnum = pgEnum("appointment_status", ["pending", "confirmed", "cancelled", "completed", "no_show"]);
export const invoiceStatusEnum = pgEnum("invoice_status", ["draft", "open", "payment_claimed", "paid", "void"]);
export const reminderStatusEnum = pgEnum("reminder_status", ["pending", "sent", "cancelled", "failed"]);
export const reminderTargetEnum = pgEnum("reminder_target", ["appointment", "invoice"]);
export const handoffReasonEnum = pgEnum("handoff_reason", ["complaint", "refund", "payment_claim", "unknown", "customer_request", "refusal", "plan_limit"]);

export const businesses = pgTable("businesses", {
  id: id(),
  name: text("name").notNull(),
  type: text("type").notNull(),
  timezone: text("timezone").notNull().default("Europe/Helsinki"),
  currency: text("currency").notNull().default("EUR"),
  /** Language customers are served in (widget, invoice page, reminders): fi | sv | en | ar */
  locale: text("locale").notNull().default("fi"),
  phone: text("phone"),
  tone: toneEnum("tone").notNull().default("friendly"),
  agentInstructions: text("agent_instructions"),
  /** The platform team's own workspace, where assistants' accounts live: not a customer, never listed */
  internal: boolean("internal").notNull().default(false),
  /** Colours of the dashboard: blue | teal | bluegray | purple | gray */
  palette: text("palette").notNull().default("blue"),
  /** trial | starter | growth | business */
  plan: text("plan").notNull().default("trial"),
  /** trialing | active | past_due | canceled */
  subscriptionStatus: text("subscription_status").notNull().default("trialing"),
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }).notNull().default(sql`now() + interval '14 days'`),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  remindersEnabled: boolean("reminders_enabled").notNull().default(true),
  invoiceRemindersEnabled: boolean("invoice_reminders_enabled").notNull().default(true),
  /** The assistant's replies wait for a member of the team to approve them before the customer sees them */
  approvalMode: boolean("approval_mode").notNull().default(false),
  /** When the owner was last emailed about a waiting reply (at most one email per half hour) */
  draftNoticeAt: timestamp("draft_notice_at", { withTimezone: true }),
  /** Morning summary emailed to the owner, at this local hour. lastBriefOn (YYYY-MM-DD, local) stops a second one the same day. */
  dailyBriefEnabled: boolean("daily_brief_enabled").notNull().default(true),
  /** Who is emailed when a conversation needs a person: "off", "managers" (owner and admins) or "team" */
  handoffAlerts: text("handoff_alerts").notNull().default("managers"),
  handoffNoticeAt: timestamp("handoff_notice_at", { withTimezone: true }),
  /** What the assistant tells the team about, in the app and on their devices */
  notifyEvents: text("notify_events").array().notNull().default(sql`'{handoff,draft,booking,email}'::text[]`),
  /** Whose devices are notified: "managers" (owner and admins) or "team" */
  notifyWho: text("notify_who").notNull().default("managers"),
  /** What the owner calls the AI assistant; null = no name */
  assistantName: text("assistant_name"),
  /** Color of the hologram behind the dashboard, or "off" */
  backdrop: text("backdrop").notNull().default("cyan"),
  dailyBriefHour: smallint("daily_brief_hour").notNull().default(7),
  lastBriefOn: text("last_brief_on"),
  /** Ask the customer for a review (at reviewUrl) after an appointment is marked completed */
  reviewRequestsEnabled: boolean("review_requests_enabled").notNull().default(false),
  reviewUrl: text("review_url"),
  /** تعليمات الدفع التي تظهر في صفحة الفاتورة (الحساب البنكي، الآيبان…) */
  paymentInstructions: text("payment_instructions"),
  /** رمز سري لرابط الاشتراك في التقويم (ICS). 64 حرفاً عشوائياً. */
  calendarToken: text("calendar_token").notNull()
    .default(sql`replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')`),
  /** Version (date) of the terms and privacy policy the owner accepted at sign-up, and when. Null for accounts made before. */
  termsVersion: text("terms_version"),
  termsAcceptedAt: timestamp("terms_accepted_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("businesses_calendar_token_uq").on(t.calendarToken)]);

export const users = pgTable("users", {
  id: id(),
  businessId: businessId(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: roleEnum("role").notNull().default("staff"),
  /** Dashboard language chosen by this user; null = the business's language */
  locale: text("locale"),
  /** When this member last opened the notifications page */
  notificationsSeenAt: timestamp("notifications_seen_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("users_email_uq").on(sql`lower(${t.email})`)]);

export const sessions = pgTable("sessions", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("sessions_token_uq").on(t.tokenHash)]);

/**
 * Invitations to join a business's team, sent by email. Only a hash of the link's token is stored.
 * Pending invitations count against the plan's member limit.
 */
export const invitations = pgTable("invitations", {
  id: id(),
  businessId: businessId(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  role: roleEnum("role").notNull().default("staff"),
  /** Language of the email and of the new member's dashboard */
  locale: text("locale").notNull().default("fi"),
  tokenHash: text("token_hash").notNull(),
  invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("invitations_token_uq").on(t.tokenHash),
  // one open invitation per email per business (re-inviting replaces it)
  uniqueIndex("invitations_business_email_open_uq").on(t.businessId, sql`lower(${t.email})`).where(sql`${t.acceptedAt} is null`),
]);

/** One-time links to choose a new password ("forgot password"). Only a hash of the token is stored. */
export const passwordResets = pgTable("password_resets", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("password_resets_token_uq").on(t.tokenHash)]);

/** A new sign-in email waiting for the link sent to it. One per user; only a hash of the link's token is stored. */
export const emailChanges = pgTable("email_changes", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("email_changes_token_uq").on(t.tokenHash), uniqueIndex("email_changes_user_uq").on(t.userId)]);

/**
 * Who runs the platform. The first account to sign up is its owner (only one, never changed by the app);
 * the owner adds assistants and chooses what each may do.
 */
export const platformStaff = pgTable("platform_staff", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  owner: boolean("owner").notNull().default(false),
  permissions: text("permissions").array().notNull().default(sql`'{}'::text[]`),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("platform_staff_one_owner_uq").on(t.owner).where(sql`${t.owner}`)]);

/** An assistant invited by the owner who hasn't set a password yet. Only a hash of the link's token is stored. */
export const platformInvites = pgTable("platform_invites", {
  id: id(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  locale: text("locale").notNull(),
  permissions: text("permissions").array().notNull().default(sql`'{}'::text[]`),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("platform_invites_token_uq").on(t.tokenHash), uniqueIndex("platform_invites_email_uq").on(t.email)]);

/** What the assistant told a business's team. `text` is a translatable message, without customers' names or words. */
export const notifications = pgTable("notifications", {
  id: id(),
  businessId: businessId(),
  /** handoff | draft | booking | email */
  kind: text("kind").notNull(),
  text: text("text").notNull(),
  link: text("link").notNull(),
  createdAt: createdAt(),
  /** When it was sent to devices (or found to have none to go to) */
  pushedAt: timestamp("pushed_at", { withTimezone: true }),
}, (t) => [index("notifications_business_idx").on(t.businessId, t.createdAt), index("notifications_unpushed_idx").on(t.createdAt).where(sql`${t.pushedAt} is null`)]);

/** A browser or phone that asked to be notified. Tied to the sign-in it was made in, so signing out ends it. */
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  sessionHash: text("session_hash").notNull(),
  endpoint: text("endpoint").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("push_subscriptions_endpoint_uq").on(t.endpoint), index("push_subscriptions_user_idx").on(t.userId)]);

/** Keys the platform makes for itself, stored encrypted with ENCRYPTION_KEY. */
export const appSecrets = pgTable("app_secrets", {
  name: text("name").primaryKey(),
  value: text("value").notNull(),
});

export const channels = pgTable("channels", {
  id: id(),
  businessId: businessId(),
  kind: channelKindEnum("kind").notNull(),
  externalId: text("external_id").notNull(), // phone_number_id في واتساب، أو معرف الصفحة
  tokenEncrypted: text("token_encrypted"),
  /** رقم العرض في واتساب مثلاً، وإعدادات القوالب */
  displayName: text("display_name"),
  config: jsonb("config").$type<ChannelConfig>(),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("channels_kind_external_uq").on(t.kind, t.externalId)]);

export const customers = pgTable("customers", {
  id: id(),
  businessId: businessId(),
  name: text("name"),
  phone: text("phone"),
  email: text("email"),
  /** معرف عشوائي لزائر ودجت الموقع (يُحفظ في متصفحه) */
  visitorId: text("visitor_id"),
  optOut: boolean("opt_out").notNull().default(false),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("customers_business_phone_uq").on(t.businessId, t.phone),
  uniqueIndex("customers_business_visitor_uq").on(t.businessId, t.visitorId),
]);

export const conversations = pgTable("conversations", {
  id: id(),
  businessId: businessId(),
  customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  channelId: uuid("channel_id").references(() => channels.id, { onDelete: "set null" }),
  status: conversationStatusEnum("status").notNull().default("bot"),
  assignedTo: uuid("assigned_to").references(() => users.id, { onDelete: "set null" }),
  /** Already counted in the month's conversations (a drafted reply counts even if it is never sent) */
  agentCounted: boolean("agent_counted").notNull().default(false),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: createdAt(),
}, (t) => [index("conversations_business_idx").on(t.businessId, t.lastMessageAt)]);

export const messages = pgTable("messages", {
  id: id(),
  businessId: businessId(),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  role: messageRoleEnum("role").notNull(),
  body: text("body").notNull(),
  toolCalls: jsonb("tool_calls"),
  /** معرف الرسالة في القناة الخارجية (wamid في واتساب) لمنع التكرار وتتبع التسليم */
  externalId: text("external_id"),
  /** sent | delivered | read | failed — للرسائل الصادرة عبر قناة خارجية */
  deliveryStatus: text("delivery_status"),
  deliveryError: text("delivery_error"),
  createdAt: createdAt(),
}, (t) => [
  index("messages_conversation_idx").on(t.conversationId, t.createdAt),
  uniqueIndex("messages_external_uq").on(t.externalId),
]);

/** A change to the calendar the assistant prepared; it happens only when the reply is approved. */
export type DraftAction = {
  name: "book_appointment" | "reschedule_appointment" | "cancel_appointment";
  input: Record<string, unknown>;
  /** For showing to the team: values read from the database or validated, not the model's free text */
  info: { service?: string; date?: string; time?: string; fromDate?: string; fromTime?: string };
};

/**
 * A reply waiting for approval (approval mode). Kept out of `messages`, so nothing that shows or sends
 * messages can pick it up by mistake. At most one per conversation; a new one replaces it.
 */
export const replyDrafts = pgTable("reply_drafts", {
  id: id(),
  businessId: businessId(),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  toolCalls: jsonb("tool_calls"),
  actions: jsonb("actions").$type<DraftAction[]>().notNull().default([]),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("reply_drafts_conversation_uq").on(t.conversationId), index("reply_drafts_business_idx").on(t.businessId)]);

export const services = pgTable("services", {
  id: id(),
  businessId: businessId(),
  name: text("name").notNull(),
  description: text("description"),
  priceMinor: integer("price_minor").notNull(),
  durationMin: integer("duration_min").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [index("services_business_idx").on(t.businessId)]);

/** ساعات العمل: سطر لكل يوم عمل. staff_id فارغ = ساعات المحل العامة. weekday: 0 = الأحد. */
export const businessHours = pgTable("business_hours", {
  id: id(),
  businessId: businessId(),
  staffId: uuid("staff_id").references(() => users.id, { onDelete: "cascade" }),
  weekday: smallint("weekday").notNull(),
  opens: time("opens").notNull(),
  closes: time("closes").notNull(),
});

export const appointments = pgTable("appointments", {
  id: id(),
  businessId: businessId(),
  customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
  staffId: uuid("staff_id").references(() => users.id, { onDelete: "set null" }),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  status: appointmentStatusEnum("status").notNull().default("confirmed"),
  /** agent = حجزه الوكيل، staff = حجز يدوي */
  source: text("source").notNull().default("staff"),
  conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
  notes: text("notes"),
  externalCalendarId: text("external_calendar_id"),
  createdAt: createdAt(),
}, (t) => [index("appointments_business_start_idx").on(t.businessId, t.startsAt)]);

/**
 * A team member's Google or Outlook calendar, synced both ways. Tokens are encrypted.
 * Whose time it blocks: the member's, if they take appointments themselves; otherwise the whole business's.
 */
export const calendarConnections = pgTable("calendar_connections", {
  id: id(),
  businessId: businessId(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  provider: text("provider").$type<"google" | "microsoft">().notNull(),
  /** The calendar account's email, shown in the dashboard */
  account: text("account"),
  refreshToken: text("refresh_token").notNull(),
  accessToken: text("access_token"),
  accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }),
  /** reconnect = access was withdrawn or expired; only the member can fix it */
  status: text("status").$type<"ok" | "error" | "reconnect">().notNull().default("ok"),
  /** Message key of something the member should know about the last sync */
  notice: text("notice"),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("calendar_connections_user_uq").on(t.userId), index("calendar_connections_business_idx").on(t.businessId)]);

/** Times taken by other events in a connected calendar. Only start and end are kept, never titles or guests. */
export const calendarBusy = pgTable("calendar_busy", {
  id: id(),
  businessId: businessId(),
  connectionId: uuid("connection_id").notNull().references(() => calendarConnections.id, { onDelete: "cascade" }),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
}, (t) => [index("calendar_busy_business_start_idx").on(t.businessId, t.startsAt), index("calendar_busy_connection_idx").on(t.connectionId)]);

/** An appointment's event in a connected calendar, with the times both sides last agreed on. */
export const calendarLinks = pgTable("calendar_links", {
  id: id(),
  businessId: businessId(),
  connectionId: uuid("connection_id").notNull().references(() => calendarConnections.id, { onDelete: "cascade" }),
  appointmentId: uuid("appointment_id").notNull().references(() => appointments.id, { onDelete: "cascade" }),
  externalId: text("external_id").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  /** No longer synced in either direction (many events disappeared at once) */
  detached: boolean("detached").notNull().default(false),
}, (t) => [uniqueIndex("calendar_links_appointment_uq").on(t.connectionId, t.appointmentId)]);

export const invoices = pgTable("invoices", {
  id: id(),
  businessId: businessId(),
  customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  number: text("number").notNull(),
  amountMinor: integer("amount_minor").notNull(),
  dueDate: timestamp("due_date", { withTimezone: true }).notNull(),
  status: invoiceStatusEnum("status").notNull().default("open"),
  /** رابط دفع خارجي اختياري (بوابة المحل: Stripe، Tap، Moyasar…) */
  payUrl: text("pay_url"),
  description: text("description"),
  /** manual | import */
  source: text("source").notNull().default("manual"),
  /** رمز صفحة الفاتورة العامة التي تصل للعميل */
  publicToken: text("public_token").notNull()
    .default(sql`replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')`),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  /** العميل قال إنه دفع: متى وملاحظته */
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  claimNote: text("claim_note"),
  /** بعد 7 أيام من التأخر يتوقف الوكيل ويُنبَّه صاحب المحل */
  escalatedAt: timestamp("escalated_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("invoices_public_token_uq").on(t.publicToken),
  uniqueIndex("invoices_business_number_uq").on(t.businessId, t.number),
  index("invoices_business_due_idx").on(t.businessId, t.dueDate),
]);

export const reminders = pgTable("reminders", {
  id: id(),
  businessId: businessId(),
  targetType: reminderTargetEnum("target_type").notNull(),
  targetId: uuid("target_id").notNull(),
  sendAt: timestamp("send_at", { withTimezone: true }).notNull(),
  template: text("template").notNull(),
  status: reminderStatusEnum("status").notNull().default("pending"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  /** سبب الفشل أو الإلغاء */
  note: text("note"),
  createdAt: createdAt(),
}, (t) => [
  index("reminders_due_idx").on(t.status, t.sendAt),
  uniqueIndex("reminders_target_template_uq").on(t.targetType, t.targetId, t.template),
]);

/**
 * قاعدة المعرفة: سؤال/عنوان + نص. البحث بتشابه الحروف (pg_trgm) على نسخة عربية موحّدة
 * (search_text) لا تفرّق بين أشكال الألف والتاء المربوطة والتشكيل.
 */
export const knowledgeChunks = pgTable("knowledge_chunks", {
  id: id(),
  businessId: businessId(),
  source: text("source").notNull().default("manual"),
  title: text("title"),
  text: text("text").notNull(),
  searchText: text("search_text").notNull().default(""),
  createdAt: createdAt(),
}, (t) => [
  index("knowledge_business_idx").on(t.businessId),
  index("knowledge_search_trgm_idx").using("gin", t.searchText.op("gin_trgm_ops")),
]);

export const handoffs = pgTable("handoffs", {
  id: id(),
  businessId: businessId(),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  reason: handoffReasonEnum("reason").notNull(),
  summary: text("summary").notNull(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  /** When the team was emailed about it, or it no longer needed an email */
  notifiedAt: timestamp("notified_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  index("handoffs_open_idx").on(t.businessId, t.resolvedAt),
  index("handoffs_unnotified_idx").on(t.businessId).where(sql`${t.notifiedAt} is null`),
]);

export const usage = pgTable("usage", {
  id: id(),
  businessId: businessId(),
  month: text("month").notNull(), // YYYY-MM
  conversations: integer("conversations").notNull().default(0),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
}, (t) => [uniqueIndex("usage_business_month_uq").on(t.businessId, t.month)]);

/** تقييم صاحب المحل لرد من ردود الوكيل (لتحسين التعليمات). */
export const messageFeedback = pgTable("message_feedback", {
  id: id(),
  businessId: businessId(),
  messageId: uuid("message_id").notNull().references(() => messages.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  /** 1 = جيد، -1 = سيئ */
  rating: smallint("rating").notNull(),
  note: text("note"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("message_feedback_message_uq").on(t.messageId), index("message_feedback_business_idx").on(t.businessId, t.createdAt)]);

/** ملاحظات أصحاب المحلات لفريق المنصة خلال الإطلاق التجريبي. */
export const platformFeedback = pgTable("platform_feedback", {
  id: id(),
  businessId: businessId(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  /** idea | bug | praise | other */
  kind: text("kind").notNull(),
  body: text("body").notNull(),
  page: text("page"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  /** The platform team's answer, emailed to the author */
  reply: text("reply"),
  repliedAt: timestamp("replied_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("platform_feedback_created_idx").on(t.createdAt)]);

/** The owner lets the platform team look at the business's dashboard (read-only) for a limited time. */
export const supportGrants = pgTable("support_grants", {
  id: id(),
  businessId: businessId(),
  grantedBy: uuid("granted_by").references(() => users.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("support_grants_business_idx").on(t.businessId, t.expiresAt)]);

/** Each time someone from the platform team used a grant: shown to the owner. */
export const supportVisits = pgTable("support_visits", {
  id: id(),
  businessId: businessId(),
  grantId: uuid("grant_id").notNull().references(() => supportGrants.id, { onDelete: "cascade" }),
  adminEmail: text("admin_email").notNull(),
  tokenHash: text("token_hash").notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("support_visits_token_uq").on(t.tokenHash)]);

export type ChannelConfig = {
  /** لغة قوالب واتساب المعتمدة (افتراضياً ar) */
  templateLanguage?: string;
  /** أسماء القوالب المعتمدة في Meta إن اختلفت عن الافتراضية (appointment_24h، appointment_2h) */
  templates?: Record<string, string>;
};

export type Role = (typeof roleEnum.enumValues)[number];
export type Business = typeof businesses.$inferSelect;
export type User = typeof users.$inferSelect;
export type Service = typeof services.$inferSelect;
export type KnowledgeChunk = typeof knowledgeChunks.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Appointment = typeof appointments.$inferSelect;
export type Channel = typeof channels.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Invoice = typeof invoices.$inferSelect;

/**
 * The business's own mailbox (one per business), read and answered by the assistant. "gmail" signs in with
 * Google (OAuth); "imap" is any other provider with an app password. Secrets are encrypted.
 */
export const emailAccounts = pgTable("email_accounts", {
  id: id(),
  businessId: businessId(),
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  provider: text("provider").$type<"gmail" | "imap">().notNull(),
  address: text("address").notNull(),
  /** Gmail: the refresh token. IMAP: the app password. */
  secret: text("secret").notNull(),
  accessToken: text("access_token"),
  accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }),
  imapHost: text("imap_host"),
  imapPort: integer("imap_port"),
  smtpHost: text("smtp_host"),
  smtpPort: integer("smtp_port"),
  /** Send replies without approval (calendar changes still wait for approval) */
  autoReply: boolean("auto_reply").notNull().default(false),
  /** Email the owner about new mail: "all", "customers" or "off" */
  notify: text("notify").$type<"all" | "customers" | "off">().notNull().default("all"),
  notifiedAt: timestamp("notified_at", { withTimezone: true }),
  status: text("status").$type<"ok" | "error" | "reconnect">().notNull().default("ok"),
  /** Where the next sync starts; mail from before connecting is never read */
  cursor: text("cursor").notNull(),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("email_accounts_business_uq").on(t.businessId)]);

export const emails = pgTable("emails", {
  id: id(),
  businessId: businessId(),
  accountId: uuid("account_id").notNull().references(() => emailAccounts.id, { onDelete: "cascade" }),
  /** The message in the mailbox: Gmail's id, or "uidvalidity:uid" over IMAP */
  remoteId: text("remote_id").notNull(),
  threadId: text("thread_id"),
  /** The Message-ID header, to thread the reply */
  messageId: text("message_id"),
  fromAddress: text("from_address").notNull(),
  fromName: text("from_name"),
  replyTo: text("reply_to"),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  /** customer | personal | newsletter | spam | other */
  category: text("category").notNull(),
  summary: text("summary"),
  /** Sent by a machine (list, bulk, no-reply): never answered automatically */
  automated: boolean("automated").notNull().default(false),
  conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
  /** Moved to the mailbox's trash from the dashboard */
  trashedAt: timestamp("trashed_at", { withTimezone: true }),
  /** When the owner was told about it, or it needed no notice */
  notifiedAt: timestamp("notified_at", { withTimezone: true }),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("emails_account_remote_uq").on(t.accountId, t.remoteId),
  index("emails_business_received_idx").on(t.businessId, t.receivedAt),
  index("emails_conversation_idx").on(t.conversationId),
]);
