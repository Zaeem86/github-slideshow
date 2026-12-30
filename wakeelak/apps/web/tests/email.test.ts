/** Mail server names typed by owners, and reading a message. */
import { describe, expect, it } from "vitest";
import { parseEmail, publicAddress, safeHost, IMAP_PORTS, mailServers, withoutQuotes } from "@wakeelak/channels";

describe("mail server safety", () => {
  it("accepts only public addresses", () => {
    for (const a of ["93.184.216.34", "142.250.150.108", "2a00:1450:4001:829::200d"]) expect(publicAddress(a), a).toBe(true);
    for (const a of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "64:ff9b::a9fe:a9fe", "localhost"]) expect(publicAddress(a), a).toBe(false);
  });

  it("refuses other ports, IP addresses and names that point inside", async () => {
    await expect(safeHost("imap.gmail.com", 5432, IMAP_PORTS)).rejects.toThrow("not a mail server");
    await expect(safeHost("127.0.0.1", 993, IMAP_PORTS)).rejects.toThrow("not a mail server");
    await expect(safeHost("localhost", 993, IMAP_PORTS)).rejects.toThrow("not a mail server");
    await expect(safeHost("nothing.invalid", 993, IMAP_PORTS)).rejects.toThrow("not a public mail server");
  });

  it("knows the usual server names", () => {
    expect(mailServers("a@gmail.com", {})).toMatchObject({ imapHost: "imap.gmail.com", smtpHost: "smtp.gmail.com", smtpPort: 465 });
    expect(mailServers("a@shop.fi", {})).toMatchObject({ imapHost: "imap.shop.fi", smtpHost: "smtp.shop.fi" });
    expect(mailServers("a@shop.fi", { imapHost: "mail.host.fi", smtpPort: 587 })).toMatchObject({ imapHost: "mail.host.fi", imapPort: 993, smtpPort: 587 });
  });
});

describe("reading a message", () => {
  const parse = (headers: string[], body = "Hello") => parseEmail(Buffer.from([...headers, "Content-Type: text/plain; charset=utf-8", "", body].join("\r\n")));

  it("tells people from machines", async () => {
    expect(await parse(["From: Matti <Matti@X.fi>", "Subject: =?utf-8?B?SGVpIPCfkYs=?="])).toMatchObject({ fromAddress: "matti@x.fi", fromName: "Matti", subject: "Hei 👋", automated: false, bulk: false });
    expect(await parse(["From: a@x.fi", "Auto-Submitted: auto-replied"])).toMatchObject({ automated: true });
    expect(await parse(["From: a@x.fi", "Precedence: bulk"])).toMatchObject({ automated: true, bulk: true });
    expect(await parse(["From: noreply@x.fi"])).toMatchObject({ automated: true });
    // a website's contact form: the person is in Reply-To
    expect(await parse(["From: no-reply@web.fi", "Reply-To: liisa@x.fi"])).toMatchObject({ automated: false, replyTo: "liisa@x.fi" });
    expect(await parse(["Subject: no sender"])).toBeNull();
  });

  it("keeps the new text of a reply", () => {
    expect(withoutQuotes("Yes, 10 is fine.\n\nti 5.1. klo 10 Salon kirjoitti:\n> Is 10 ok?")).toBe("Yes, 10 is fine.");
    expect(withoutQuotes("> only quoted")).toBe("> only quoted");
  });
});
