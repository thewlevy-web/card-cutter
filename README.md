# Debate Card Cutter

[Open the public app](https://debate-card-cutter-byok.fondcricket8.chatgpt.site)

A browser-based Public Forum workspace for cutting evidence, building cases, organizing blocks, and assembling timed rebuttals.

## Run locally

Serve the dist directory with a static server. With Python installed, run `python3 -m http.server 8000 --bind 127.0.0.1 --directory dist` and open [localhost](http://127.0.0.1:8000/). There is no build step.

## Workflow

1. Paste an article in Card Cutter. Use Quick cut locally, copy a prompt into ChatGPT, or supply your own provider key.
2. Review the selection with **Adjust**: select words and press H (highlight), U (underline) or X (context); Ctrl+Z undoes. The checks under the card flag skipped negations, overclaiming tags, numbers the evidence lacks, unread qualifiers and source details left from another article. Then send it to Case Builder, Blockfiles, or Library.
3. To paste multiple cards, put the tag on line one, the citation on line two, then the evidence. Separate cards with three dashes on a line by themselves.
4. Arrange cards by contention and section. Check the spoken text and estimated time before exporting to Word.
5. Save responses by folder, side, and type. Round mode lets you select and order blocks for a rebuttal.

## Privacy

Saved prep is local to the browser profile and site origin. Backups contain prep data, exclude provider settings, and should stay private. API keys are stored unencrypted in browser storage. Use only a trusted profile. Never put a real key in source control. Optional API actions send selected data to the configured provider. Review the prompt before sharing it.

## Development

Run `node tests-prep.cjs` and `node tests-cutter.cjs` with Node.js 22 or newer. After editing the inline script in `dist/index.html`, run `node update-csp-hash.cjs` so the Content-Security-Policy hash matches (the page won't run otherwise). Pass an existing output directory as an argument to generate sample Word files. The tests check the inline script hash, evidence handling, timing, organization, backups, AI reply validation, and document creation.

The deployable files are in dist. Publishing a copy of the code elsewhere does not automatically change the original live site.
