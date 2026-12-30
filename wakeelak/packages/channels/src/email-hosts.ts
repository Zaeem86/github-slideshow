/**
 * Owners type their mail server's name, and our server connects to it: only public addresses on the mail
 * ports are accepted, so the field can't be used to reach the database or anything else inside.
 * EMAIL_ALLOW_LOCAL=1 (tests only) allows local servers without TLS.
 */
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

export const IMAP_PORTS = [993];
export const SMTP_PORTS = [465, 587];
export const allowLocal = () => process.env.EMAIL_ALLOW_LOCAL === "1";

// one list per family: in a shared list the IPv4-mapped IPv6 rule would match every IPv4 address
const blocked4 = new BlockList(), blocked6 = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const) blocked4.addSubnet(net, bits, "ipv4");
// ::ffff:0:0/96 and 64:ff9b::/96 carry IPv4 addresses inside them
for (const [net, bits] of [["::", 128], ["::1", 128], ["::ffff:0:0", 96], ["64:ff9b::", 96], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) blocked6.addSubnet(net, bits, "ipv6");

export function publicAddress(address: string): boolean {
  const family = isIP(address);
  if (!family) return false;
  return family === 4 ? !blocked4.check(address, "ipv4") : !blocked6.check(address, "ipv6");
}

export class MailHostError extends Error {}

/** The address to connect to, checked now, and the name for the TLS certificate (no second DNS answer is trusted). */
export async function safeHost(host: string, port: number, ports: number[]): Promise<{ address: string; servername: string }> {
  if (allowLocal()) return { address: host, servername: host };
  if (!ports.includes(port) || isIP(host) || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) throw new MailHostError("not a mail server");
  const found = await lookup(host, { all: true }).catch(() => []);
  if (!found.length || !found.every((a) => publicAddress(a.address))) throw new MailHostError("not a public mail server");
  return { address: found[0].address, servername: host };
}
