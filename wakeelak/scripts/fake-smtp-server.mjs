// A tiny SMTP server for local testing: accepts every message and keeps it in memory.
// Any login works, unless the password contains "wrong".
//   node scripts/fake-smtp-server.mjs     → SMTP on :2525, messages as JSON on http://localhost:4040/messages
//   SMTP_URL=smtp://localhost:2525
import net from "node:net";
import http from "node:http";

const SMTP_PORT = Number(process.env.SMTP_PORT ?? 2525);
const HTTP_PORT = Number(process.env.HTTP_PORT ?? 4040);
const messages = [];

// Decodes quoted-printable bodies well enough to read links in tests
const unQP = (s) => {
  const soft = s.replace(/=\r?\n/g, "");
  const bytes = [];
  for (let i = 0; i < soft.length; i++) {
    const hex = soft[i] === "=" && /^[0-9A-F]{2}$/.test(soft.slice(i + 1, i + 3)) ? soft.slice(i + 1, i + 3) : null;
    if (hex) { bytes.push(parseInt(hex, 16)); i += 2; } else bytes.push(...Buffer.from(soft[i], "utf8"));
  }
  return Buffer.from(bytes).toString("utf8");
};

net.createServer((sock) => {
  let buf = "", inData = false, env = { from: "", to: [] };
  const say = (line) => sock.write(line + "\r\n");
  say("220 fake-smtp ready");
  sock.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    for (;;) {
      if (inData) {
        const end = buf.indexOf("\r\n.\r\n");
        if (end < 0) return;
        const raw = buf.slice(0, end); buf = buf.slice(end + 5); inData = false;
        const subject = /^Subject: (.*)$/mi.exec(raw)?.[1] ?? "";
        messages.push({ ...env, subject, raw, body: unQP(raw), at: new Date().toISOString() });
        console.log(`[fake-smtp] ${env.to.join(",")}: ${subject}`);
        env = { from: "", to: [] };
        say("250 OK queued");
        continue;
      }
      const nl = buf.indexOf("\r\n");
      if (nl < 0) return;
      const line = buf.slice(0, nl); buf = buf.slice(nl + 2);
      const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === "EHLO" || cmd === "HELO") say("250-fake-smtp\r\n250-AUTH PLAIN\r\n250 8BITMIME");
      else if (cmd === "AUTH") say(Buffer.from(line.split(" ")[2] ?? "", "base64").toString().includes("wrong") ? "535 Bad login" : "235 OK");
      else if (cmd === "MAIL") { env.from = line; say("250 OK"); }
      else if (cmd === "RCPT") { env.to.push(/<(.*)>/.exec(line)?.[1] ?? line); say("250 OK"); }
      else if (cmd === "DATA") { inData = true; say("354 End data with <CR><LF>.<CR><LF>"); }
      else if (cmd === "QUIT") { say("221 Bye"); sock.end(); return; }
      else say("250 OK");
    }
  });
}).listen(SMTP_PORT, () => console.log(`fake SMTP on :${SMTP_PORT}`));

http.createServer((req, res) => {
  if (req.method === "DELETE") messages.length = 0;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(messages));
}).listen(HTTP_PORT, () => console.log(`fake SMTP messages on http://localhost:${HTTP_PORT}/messages`));
