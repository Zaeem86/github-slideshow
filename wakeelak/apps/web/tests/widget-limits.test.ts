/** What the public chat window accepts. */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { admitWidgetMessage, clientAddress, WIDGET_LIMITS } from "@/lib/widget-limits";

const send = async (n: number, from: () => { address: string; businessId: string; visitorId: string }, isNew: boolean) => {
  let accepted = 0;
  for (let i = 0; i < n; i++) if (await admitWidgetMessage(from(), async () => isNew)) accepted++;
  return accepted;
};

describe("chat window limits", () => {
  it("lets one address start only a few conversations, whatever visitor it claims to be", async () => {
    const businessId = randomUUID();
    expect(await send(60, () => ({ address: "203.0.113.1", businessId, visitorId: randomUUID() }), true)).toBe(WIDGET_LIMITS.newFromAddress.max);
    // someone else still gets through
    expect(await send(1, () => ({ address: "203.0.113.2", businessId, visitorId: randomUUID() }), true)).toBe(1);
  });

  it("limits the messages of one address and of one visitor", async () => {
    const businessId = randomUUID(), visitorId = randomUUID();
    expect(await send(50, () => ({ address: "203.0.113.3", businessId, visitorId }), false)).toBe(WIDGET_LIMITS.visitor.max);
    expect(await send(100, () => ({ address: "203.0.113.4", businessId, visitorId: randomUUID() }), false)).toBe(WIDGET_LIMITS.address.max);
  });

  it("caps a business's new conversations across addresses, and spares those already talking", async () => {
    const businessId = randomUUID();
    let i = 0;
    expect(await send(300, () => ({ address: `10.0.${Math.floor(i / 250)}.${i++ % 250}`, businessId, visitorId: randomUUID() }), true)).toBe(WIDGET_LIMITS.newForBusiness.max);
    expect(await send(1, () => ({ address: "203.0.113.5", businessId, visitorId: randomUUID() }), false)).toBe(1);
  });

  it("trusts only the address the proxy added", () => {
    expect(clientAddress("1.2.3.4, 203.0.113.9")).toBe("203.0.113.9");
    expect(clientAddress(null)).toBe("local");
  });
});
