/**
 * Stands in for a speech-to-text service: whatever is recorded, it "hears" the same sentence.
 *
 *   node scripts/fake-stt-server.mjs                 (listens on port 4060)
 *   STT_URL=http://localhost:4060/v1 npm run dev
 */
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 4060);
const TEXT = process.env.STT_TEXT ?? "اكتب لسامي أن موعده انتقل إلى يوم الخميس";

createServer(async (req, res) => {
  let size = 0;
  for await (const chunk of req) size += chunk.length;
  console.log(`[fake-stt] ${req.url} ${size} bytes`);
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ text: TEXT }));
}).listen(PORT, () => console.log(`fake speech-to-text on http://localhost:${PORT}/v1`));
