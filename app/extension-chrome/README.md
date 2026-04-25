# Jobright Chrome extension (stub)

Manifest v3 stub. Injects a floating "Tailor & save to Jobright" button on
LinkedIn, Greenhouse, Lever, and Workday job-detail pages. On click the
button POSTs the JD URL + best-effort parsed metadata to
`http://localhost:3000/api/jobright/extension/save`, which kicks off a
tailor-this-job goal on the rova-agent backend and adds a `saved` row to
`application_tracker`.

## Load locally

1. Make sure the Next.js dashboard is running on `localhost:3000`.
2. `chrome://extensions` → enable Developer Mode.
3. "Load unpacked" → select this `app/extension-chrome/` directory.
4. Visit a job page (e.g. `https://www.linkedin.com/jobs/view/...`).
5. Click the floating teal pill.

## Files

- `manifest.json` — MV3 manifest. Hosts permissions cover the supported job
  boards plus `localhost:3000` for the API call.
- `content-script.js` — injects the FAB; auto-reapplies on SPA route changes.
- `popup.html` / `popup.js` — minimal popup with deep-link to the dashboard.

## Production hardening (deferred)

- Replace localhost API host with the deployed origin (driven by an env-baked
  `JOBRIGHT_ENDPOINT`).
- Add icon assets (`icon-16.png`, `icon-48.png`, `icon-128.png`) — currently
  referenced in the manifest but shipped without binaries.
- Auth handshake — pass a Supabase session token (cookie-passthrough is
  fragile across extension contexts).
