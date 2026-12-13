# Debate Card Cutter

[Open the public app](https://debate-card-cutter-byok.fondcricket8.chatgpt.site)

A browser-based Public Forum workspace for cutting evidence, building cases, organizing blocks, and assembling timed rebuttals.

## Run locally

Run `node server.js` (Node.js 22 or newer) and open http://localhost:8080. That serves `dist` and the small `/api/fetch` service that link import uses. Serving `dist` with any static server (for example `python3 -m http.server 8000 --bind 127.0.0.1 --directory dist`) still works for everything except importing from a link.

## Deploy

On Vercel, import the repository as is: `vercel.json` publishes `dist`, and `api/fetch.js` becomes the link-import function. On a static-only host, link import shows a message and *Open saved page* still works.

## Workflow

1. Paste an article link and press **Get article**, or choose **Open saved page** for an article you saved from your browser (Ctrl+S), or paste the text. Links fill in the article and source details and cut a card right away. Paywalled or bot-protected pages are reported, never bypassed; dead links use the Wayback Machine. Cut with Quick cut, a prompt for any chatbot (ChatGPT, Claude, Gemini), or your own Gemini, OpenAI or Anthropic key.
2. Review the selection with **Adjust**: select words and press H (highlight), U (underline) or X (context); Ctrl+Z undoes. The checks under the card flag skipped negations, overclaiming tags, numbers the evidence lacks, unread qualifiers and source details left from another article. Then send it to Case Builder, Blockfiles, or Library.
3. To paste multiple cards, put the tag on line one, the citation on line two, then the evidence. Separate cards with three dashes on a line by themselves.
4. Arrange cards by contention and section. Check the spoken text and estimated time before exporting to Word.
5. Save responses by folder, side, and type. Round mode lets you select and order blocks for a rebuttal.
6. Mark each card **Reading** or **Skipped** in a contention, a block, or a round. Skipped cards stay in place but are left out of timers, copies and Word files. The cutter's read time uses your own speaking speed (WPM next to the time).

## Privacy

Saved prep is local to the browser profile and site origin. Backups contain prep data, exclude provider settings, and should stay private. API keys are stored unencrypted in browser storage. Use only a trusted profile. Never put a real key in source control. Optional API actions send selected data to the configured provider. Review the prompt before sharing it.

## Google Drive in the app

Everyone who uses the app can connect **their own** Google Drive (the **Google Drive** button next to Backups) to back up prep automatically, move it between devices, import auto-cut cards, and save Word files there. The app asks only for the `drive.file` permission, so it sees nothing in a person's Drive except the **Debate Card Cutter** folder it creates. Sign-ins stay in the browser tab (about an hour) and never touch the server.

Whoever hosts the app sets this up once:

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the **Google Drive API**.
2. **Google Auth Platform → Branding:** app name, support email, your app's address as the home page, and `https://YOUR-APP/privacy.html` as the privacy policy (this page is included).
3. **Data access:** add the scope `https://www.googleapis.com/auth/drive.file`.
4. **Clients → Create client → Web application.** Authorized JavaScript origin: `https://YOUR-APP`. Authorized redirect URI: `https://YOUR-APP/oauth.html`. For local testing, also add `http://localhost:8080` and `http://localhost:8080/oauth.html`.
5. Paste the client ID into `dist/drive-config.js` and deploy.
6. **Audience:** while the app is in "Testing", only test users you add can connect, and their sign-ins expire after 7 days. Choose **Publish app** so anyone can connect. Google may ask for the branding details from step 2 first.

If `drive-config.js` has no client ID, the Drive button explains that Drive isn't set up on that copy.

Scheduled runs (`automation/`) can upload to Drive too. Use the same Google Cloud project for both, so the app's **Restore or import** list can find the automation's files. If they don't appear, download the import file from the run and use Backups → Import.

## Scheduled card cutting

`automation/` finds new sources for your arguments every day (news search, open-access papers, think-tank feeds and your own links), cuts and checks cards with the app's own code, and delivers a Word backfile plus a Library import file, as a download from the GitHub run or into a Google Drive folder. See [automation/README.md](automation/README.md).

## Development

Run `node tests-prep.cjs`, `node tests-cutter.cjs`, `node tests-fetch.cjs` and (after `npm install --prefix automation`) `node tests-auto.cjs` with Node.js 22 or newer. After editing the inline script in `dist/index.html`, run `node update-csp-hash.cjs` so the Content-Security-Policy hash matches (the page won't run otherwise). Pass an existing output directory as an argument to generate sample Word files. The tests check the inline script hash, evidence handling, timing, organization, backups, AI reply validation, and document creation.

The deployable files are in `dist`, plus `api/` and `server/` for link import. Word exports use Verbatim-style names (heading 4 tags, Emphasis, Style Underline, Cite). `dist/readability.js` is Mozilla Readability 0.6.0 (Apache-2.0). Publishing a copy of the code elsewhere does not automatically change the original live site.
