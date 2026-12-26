# Time Tracker

A calm, offline-first time tracker for phones, tablets, and desktop browsers — zero login, zero ads, unlimited projects, and 100% local storage.

Live site (pending initial GitHub Pages publication): `https://peterkuo.github.io/time-tracker/` · [Public Web App Directory](https://peterkuo.github.io/webApps/)

## Core Features

- **One-tap live timer** — Tracks elapsed time from a persisted `startMs` timestamp, so locking your phone, switching tabs, or reloading never loses running time.
- **Unlimited projects & billing rates** — Color-coded projects with optional client name, hourly rate, default billable toggle, and archive/restore.
- **Grouped timeline log** — Daily subtotals, search & project filtering, one-tap resume, manual entry editor, and delete with **5-second Undo**.
- **Reports, CSV & printable timesheet** — Filter by Today / This Week / This Month / All / Custom dates, project, or billable status; view project share bars; export **UTF-8 BOM CSV** (with spreadsheet formula-injection protection) or print/save a clean **PDF timesheet**.
- **Sample data out of the box** — Launches with editable sample projects and entries so you can explore immediately or clear them in one tap.
- **One-click JSON backup & restore** — Export and validate/import full JSON backups anytime directly from **? → Backup & data**.
- **18-language interface** — Automatic primary-language detection (falling back to English) with manual selection inside **? → Preferences** and full RTL support for Arabic.

## Privacy & Page Views

All time entries, projects, and settings are stored strictly in your browser's local storage — nothing is uploaded to any server.

On the official GitHub Pages site, [GoatCounter](https://www.goatcounter.com/help/privacy) counts online page visits under the fixed path `/time-tracker/` with a fixed title and random cache buster. URL parameters, fragments, entries, and actions are excluded. Local previews, offline launches, and downloaded HTML files skip counting.

## Updates and Offline Use

- **Browser tabs** check for a new release when opened or reloaded.
- **Installed Home Screen apps** keep a separate copy and only update when you choose **? → Check for updates and install** (never interrupting a running timer).
- **Offline HTML download**: Use `Ctrl+S`, `⌘S`, or **? → Download offline HTML** to save a fixed standalone HTML file (`time-tracker.html`). Downloaded files never auto-update.

### Add to Home Screen

- **iPhone / iPad**: Open in Safari → tap **Share** → **Add to Home Screen** → **Add**. Each Home Screen icon keeps separate local data.
- **Android**: Open in Chrome → **⋮ menu** → **Install** or **Add to Home screen**.

## Version History

Open **?** and expand **Version history** while online to open or download earlier published releases with isolated local storage.

## Development

Requires Node.js 22.15+ (or 24+) and Git. Run from the project root:

```sh
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

Open `http://127.0.0.1:4173/`. All 18 localized directory names are maintained in `tools/directory-names.json`.

## Author and License

I write under the pen name **TaiOne**, which sounds like Taiwan. If these little tools make your day a bit easier, I hope they’ll bring Taiwan a little closer to your heart.

[MIT License](LICENSE) · [Handoff](docs/HANDOFF.md)
