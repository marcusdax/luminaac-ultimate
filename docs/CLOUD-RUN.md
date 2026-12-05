# Running LuminAAC on Cloud Run (and from Google AI Studio)

One Node process serves everything at luminaac.app: My Voice, the Bridge, their files and the family server's `/api`. Data lives in Firestore as a snapshot of the server's JSON files (see `backend/firestore-mirror.js`).

## How it works

- `npm start` runs `backend/start.js`.
- With `LUMINAAC_STORE=firestore`, it restores every data file from Firestore before it starts, saves changed files within about 2 seconds, and saves once more when Cloud Run stops the instance.
- It must run as **exactly one instance**. One writer means no lost updates; it also keeps the live alert stream, the quiet-device check and the weekly summary timer working.

## One-time setup

1. **Firestore:** create the `(default)` database in Native mode. Recommended location: `us-south1` (Dallas). The location can't be changed later.
2. **Service account:** give the Cloud Run service's account the **Cloud Datastore User** role (`roles/datastore.user`).
3. **Secrets** (Secret Manager, mounted as environment variables): `CRON_SECRET`, `UNSUB_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and the mail key (`RESEND_API_KEY` or `POSTMARK_TOKEN`).
4. **Plain environment variables:** `LUMINAAC_STORE=firestore`, `APP_URL=https://luminaac.app`, `MAIL_FROM`, `VAPID_SUBJECT=mailto:<your address>`.

## Cloud Run settings

| Setting | Value | Why |
| --- | --- | --- |
| Maximum instances | 1 | One writer; required |
| Minimum instances | 1 | Timers keep running and there is no cold start |
| CPU | Always allocated | The quiet-device check runs between requests |
| Request timeout | 3600 s | The live alert stream stays open |
| Region | Same as Firestore | Lower latency |

## Importing into Google AI Studio

1. Import the `ai-studio-ready` branch (not `main`) with **Import from GitHub**.
2. Tell the agent: keep this as a plain Node.js app with no build step, no framework conversion and no new dependencies; it starts with `npm start`.
3. Deploy to Cloud Run, then apply the settings above in the Cloud Run console. AI Studio does not set the instance limits for you.

## Moving the data from Vercel

```bash
KV_REST_API_URL=… KV_REST_API_TOKEN=… \
GOOGLE_CLOUD_PROJECT=… GOOGLE_OAUTH_ACCESS_TOKEN="$(gcloud auth print-access-token)" \
node tools/migrate-upstash-to-firestore.mjs --dry-run   # then again without --dry-run
```

Run it last thing before pointing luminaac.app at Cloud Run, so no change made on Vercel is left behind. Copy the VAPID keys from `_vapid.json` into Secret Manager first, so families' existing notifications keep working.

## Local testing

`FIRESTORE_EMULATOR_HOST=localhost:8080 GOOGLE_CLOUD_PROJECT=demo LUMINAAC_STORE=firestore npm start` uses the Firestore emulator. Without `LUMINAAC_STORE`, `npm start` uses a local `data/` folder.

## Limits

- One instance holds every family in memory. That is fine at family scale. When it isn't, move to Firestore documents per family with transactions.
- During a deploy, the old and new instances overlap for a few seconds. A change made to the same file on both in that window can be lost. Deploy at a quiet hour.
