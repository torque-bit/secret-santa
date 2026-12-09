# The Gift Draw — Secret Santa wheel

A responsive, plain HTML/CSS/JavaScript frontend with a Node.js HTTP API. No frontend frameworks or build step. Run on Node.js 20 or newer.

## Run locally (no database or npm install required)

```bash
npm start
```

Open http://localhost:3000. Create an event, enter at least two distinct names (one per line), and copy each guest's private invite from the host dashboard. Open those invites in separate browser tabs to try the wheel. Keep the host URL bookmarked; it is the only host credential. Local data is persisted in `data/events.json`. `npm test` runs assignment and API tests.

Localhost links do not work on another person's device. For a home-network test, open the site using the server computer's LAN IP (e.g. `http://192.168.1.10:3000`) **before** creating/copying the links. Devices need to be on the same network and firewall must allow the connection. Use HTTPS on a public deployment.

## Use MongoDB Atlas for a shared deployment

1. Create a MongoDB Atlas database cluster, database user and network access for your server.
2. In this folder, install the MongoDB Node driver: `npm install mongodb`.
3. Set the `MONGODB_URI` environment variable to your Atlas connection string (keep it server-side; never commit it). Optionally set `MONGODB_DB` (default `secret_santa`).
4. Start: `npm start`. The app automatically switches from the JSON adapter to MongoDB. Existing local events are not migrated automatically.

PowerShell example:

```powershell
$env:MONGODB_URI = 'mongodb+srv://USER:PASSWORD@YOUR-CLUSTER/...'
npm start
```

Deploy the Node app to a Node-compatible host, set the MongoDB environment variable in the host's settings and use its HTTPS public URL to create/copy invitations. The server uses `PORT` when supplied. The JSON storage mode is single-process only and not appropriate for ephemeral or multi-instance hosting. The MongoDB adapter uses an event revision check for atomic updates even across server instances.

## How the draw works

A random complete no-self permutation (derangement) is generated on the server when the host creates the event. The wheel is an animated reveal, not an independent random selection. Every participant has exactly one assigned recipient and every recipient is assigned once. When a participant spins, the server atomically records their reveal and returns the current eligible names and the assigned recipient. Already revealed recipients and the current participant are excluded from later wheels. Repeat requests always return the same result. A wheel loaded before someone else spins may briefly show outdated names; Refresh names updates it, and the spin response always includes the authoritative wheel list.

The `events` collection contains one document per event: `_id`, `title`, `hostToken`, `revision`, `createdAt`, and `participants` (each includes `id`, `name`, `token`, `recipientId`, `revealedAt`). The host API returns progress and invite tokens, not assignment IDs. The participant API returns only that person's recipient after a spin, never other assignment mappings.

### API

| Method | Route | Authentication |
| --- | --- | --- |
| POST | `/api/events` | None; body `{title, names: [...]}` |
| GET | `/api/events/:id/host` | Host bearer token |
| GET | `/api/events/:id/player` | Participant bearer token |
| POST | `/api/events/:id/spin` | Participant bearer token |

### MVP limitations

Participants are fixed once an event is created; start a new event for roster changes. Private invite links are bearer credentials, not verified user identities. Anyone who receives a link can use it, and the host can open any participant's link because the host distributes them. People may infer some recipients by watching names disappear (especially in small groups); a fully private version should show a generic wheel rather than remaining real names. Server/database administrators can access stored assignments. For public production use, add login or email verification if required, hashed invite tokens, abuse/rate limits, retention/deletion, monitoring, backups and HTTPS. Do not expose the database directly. MongoDB adapter requires a real cluster for integration testing; included automated tests exercise the local adapter and API.
