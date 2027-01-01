import { tooManyAttempts } from "./rate-limit";

const MINUTE = 60_000;
/**
 * What the public chat window accepts. Each reply costs money, and each new visitor counts towards the
 * business's conversations for the month; the visitor id is chosen by the browser, so it limits nothing alone.
 */
export const WIDGET_LIMITS = {
  /** messages from one visitor */
  visitor: { max: 20, ms: 5 * MINUTE },
  /** messages from one address to one business, whatever visitor it says it is */
  address: { max: 60, ms: 5 * MINUTE },
  /** new conversations from one address */
  newFromAddress: { max: 10, ms: 60 * MINUTE },
  /** new conversations for one business from everywhere: the last line against many addresses */
  newForBusiness: { max: 200, ms: 60 * MINUTE },
} as const;

/** The address the reverse proxy saw: the last one in the header, as earlier ones are the client's word. */
export const clientAddress = (forwardedFor: string | null) => forwardedFor?.split(",").at(-1)?.trim() || "local";

const over = (key: string, l: { max: number; ms: number }) => tooManyAttempts(`widget:${key}`, l.max, l.ms);

/** `isNew` is asked only once the sender is within the message limits. */
export async function admitWidgetMessage(from: { address: string; businessId: string; visitorId: string }, isNew: () => Promise<boolean>) {
  const here = `${from.businessId}:${from.address}`;
  // refused messages count for nothing further down, so one sender can't use up the business's allowance
  if (over(`a:${here}`, WIDGET_LIMITS.address) || over(`v:${here}:${from.visitorId}`, WIDGET_LIMITS.visitor)) return false;
  if (!(await isNew())) return true;
  return !over(`na:${here}`, WIDGET_LIMITS.newFromAddress) && !over(`nb:${from.businessId}`, WIDGET_LIMITS.newForBusiness);
}
