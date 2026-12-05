// Entry point for one-process hosting (npm start, Cloud Run, Google AI Studio).
//
// LUMINAAC_STORE=firestore: pull every data file from Firestore, start the server,
// save changes back within a couple of seconds, and save once more on shutdown.
// Anything else: start the server on its local data folder, as `node backend/server.js` does.
import { mkdirSync } from "node:fs";
import * as fsm from "./firestore-mirror.js";

const useFirestore = fsm.enabled();
if (useFirestore) {
  process.env.LUMINAAC_DATA ||= "/tmp/luminaac"; // Cloud Run's disk is memory; Firestore is the copy that lasts
  mkdirSync(process.env.LUMINAAC_DATA, { recursive: true });
}
process.env.LUMINAAC_NO_LISTEN = "1"; // we listen ourselves, after the data is in place

let sync = null;
if (useFirestore) {
  const conn = await fsm.connect();
  const state = fsm.newState();
  const n = await fsm.pull(process.env.LUMINAAC_DATA, conn, state); // fail fast: never start on an empty store by mistake
  console.log(`firestore: restored ${n} file${n === 1 ? "" : "s"}`);
  sync = fsm.syncer(process.env.LUMINAAC_DATA, conn, state);
}

const { server } = await import("./server.js");
if (sync) server.on("request", (req, res) => res.on("finish", () => { sync.run().catch(() => {}); }));

const PORT = Number(process.env.PORT || 3001);
server.listen(PORT, () => console.log(`LuminAAC on port ${PORT}${useFirestore ? " (Firestore snapshot, one instance)" : ` (data: ${process.env.LUMINAAC_DATA || "./data"})`}`));

// Cloud Run sends SIGTERM and allows about 10 seconds: stop taking requests, save, exit.
let stopping = false;
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, async () => {
  if (stopping) return; stopping = true;
  server.close();
  if (sync) {
    sync.stop();
    await sync.run({ full: true }).catch(() => {});
    console.log(sync.failures() ? "firestore: save on shutdown FAILED (see the error above)" : "firestore: saved on shutdown");
  }
  process.exit(0);
});
