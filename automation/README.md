# Auto-cut cards on a schedule

Once a day (or whenever you press **Run workflow**), GitHub finds new sources for your arguments, cuts cards with the app's own cutter, checks them, and gives you:

- **Auto cards YYYY-MM-DD.docx**: a Word backfile, cards grouped by argument, each followed by review notes.
- **Library import YYYY-MM-DD.json**: in the app, open **Backups → Import** and choose this file. The cards land in your Library tagged `[auto]` so you know to review them.
- **Report YYYY-MM-DD.md**: what was cut, what was skipped and why. It also appears on the run's summary page.

Every card is verbatim from its source (the same exact-text checks as the app). Paywalled or bot-protected pages are reported and skipped, never bypassed. Dead links use the Wayback Machine. Sources already cut are remembered, so each run brings only new cards.

## Set up (about 5 minutes)

1. **List your arguments.** Edit `automation/config.json`. Each argument is the claim you want cards for, plus a few search phrases:
   ```json
   { "claim": "The nuclear ban treaty cannot verify disarmament",
     "queries": ["TPNW verification", "nuclear ban treaty verification problems"] }
   ```
2. **Commit `config.json`**, then open the repo's **Actions** tab and enable workflows if GitHub asks.
3. **Try it:** Actions → **Auto-cut cards** → **Run workflow**. When it finishes, open the run and download **auto-cards-N** at the bottom.

That's it. It now runs every day at 13:17 UTC. To change the time, edit the `cron` line in `.github/workflows/auto-cards.yml`.

## Where sources come from

| Source | Setting in config.json | Notes |
|---|---|---|
| News search | `"sources": {"news": true}` | Bing News search for each phrase in `queries`, last `days` days. No key needed. |
| Academic papers | `"sources": {"academic": true}` | Open-access papers from OpenAlex from the last `scholarDays` days. If a paper is a PDF, the card is cut from its exact abstract. Add your email as `contactEmail` (OpenAlex asks for it). |
| Think tanks you trust | `"feeds": [{"name": "…", "url": "https://…/feed"}]` | Any RSS or Atom feed. Items are filed under the argument they match best; unrelated items are ignored. |
| Your own links | `"links": ["https://…", {"url": "https://…", "argument": "…"}]` | Cut on the next run. |

Other settings: `maxCards` (per run), `length` (`short`, `medium`, `long`), `minRelevance` (how closely the highlighted text must match the claim, 0–1), `minWords`, `pauseMs` (delay between sites).

## Better cards with an AI key (optional)

`"method": "quick"` (the default) uses the app's free Quick cut, with your claim as the tag. For AI-written tags and tighter highlighting, set `"method"` to `"gemini"`, `"openai"` or `"anthropic"` and add the matching repository secret (**Settings → Secrets and variables → Actions → New repository secret**): `GEMINI_API_KEY`, `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`. The AI only chooses text; any reply that changes a word is rejected.

## Send the files to Google Drive (optional)

This puts each run's files in **your** Drive. Everyone who uses the app can also connect their own Drive inside the app (Google Drive button) to import those files; see the main README.

**Personal Google account**
1. In [Google Cloud Console](https://console.cloud.google.com/), create a project, enable the **Google Drive API**, and create an **OAuth client ID** of type **Desktop app**. On the consent screen, add yourself as a test user.
2. On your computer, in this repo: `npm install --prefix automation`, then
   `node automation/drive-auth.cjs YOUR_CLIENT_ID YOUR_CLIENT_SECRET`
   Sign in when asked. It creates a **Debate Card Cutter** folder in your Drive (the same folder the app uses) and prints four values.
3. Add them as repository secrets: `GDRIVE_CLIENT_ID`, `GDRIVE_CLIENT_SECRET`, `GDRIVE_REFRESH_TOKEN`, `GDRIVE_FOLDER_ID`.

The tool can only see files and folders it created, not the rest of your Drive.

**Weekly re-sign-in:** while your Google Cloud app's publishing status is "Testing", Google expires the sign-in (and the refresh token) 7 days after you approve it, so Drive uploads stop until you run `drive-auth.cjs` again and update `GDRIVE_REFRESH_TOKEN`. Switching the app to "In production" avoids this, but Google may first ask for branding details such as a home page and privacy policy for the app. If that's more than you want to set up, use the default download from each run, or a Shared Drive service account (below), which doesn't expire.

**Shared Drive (school or team Google Workspace)**: create a service account, download its JSON key, add the service account to the Shared Drive as a Content manager, and set secrets `GDRIVE_SERVICE_ACCOUNT` (the whole JSON) and `GDRIVE_FOLDER_ID` (a folder in that Shared Drive). Service accounts can't upload to a personal My Drive.

To get Google Docs instead of .docx files in Drive, add a repository **variable** (not secret) `GDRIVE_CONVERT` = `1`.

## Run it on your own computer

```
npm install --prefix automation
node automation/run.cjs automation/config.json
```
Files go to `automation/out/<date>/`. The same environment variables as the workflow apply.

## Limits

- Some sites block automated requests or load their text with scripts. They're listed under **Skipped**; cut those by hand with **Open saved page** in the app.
- Quick cut tags every card with your claim, so read each card before using it. The review notes flag skipped negations, unread qualifiers and claims stronger than the evidence.
- News search and OpenAlex are free services with fair-use limits; keep `perQuery` and `maxCards` modest.
