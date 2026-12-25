# online-clients Worker: deploy steps (for the captain)

This is a small Cloudflare Worker plus one D1 table, `online_clients`. It saves sign-ups from the waitlist forms
(`broman-os/try/` and `broman-os/join/`). Nothing here has been deployed. Run the steps below yourself, from the repo root.

What it stores per email: `use_for`, `country`, `city`, `device_type`, `os`, `browser`, `screen_size`, `language`,
`time_zone`, `referrer`, `page_url`, `created_at`. It stores no IP address, sets no cookie, keeps no raw user agent,
and drops query strings from the two URLs. It accepts posts only from `https://codeami.github.io`, ignores a repeat email
(the first row and its `created_at` stay), and answers 429 after 30 new sign-ups in one minute across all visitors.

## Deploy

1. Log in to Cloudflare (opens a browser):

   ```
   npx wrangler login
   ```

2. Create the D1 database. It prints a `database_id`; paste it over `PLACEHOLDER-D1-DATABASE-ID` in `worker/wrangler.toml`:

   ```
   npx wrangler d1 create online-clients
   ```

3. Create the table in the real database:

   ```
   npx wrangler d1 execute online-clients --remote --config worker/wrangler.toml --file worker/schema.sql
   ```

4. Deploy the Worker. It prints its URL, like `https://online-clients.<your-subdomain>.workers.dev`:

   ```
   npx wrangler deploy --config worker/wrangler.toml
   ```

5. The allowed origin is `ALLOWED_ORIGIN` under `[vars]` in `worker/wrangler.toml`. It is already
   `https://codeami.github.io`. To change it, edit that line and run step 4 again.

6. Put the Worker URL in `broman-os/waitlist.config.js` as `endpoint` (replace the whole placeholder value, keep the
   trailing slash). Commit it and push through a PR. Until you do this, the buttons keep saying "Opening soon".

7. Check it from a terminal. Expect `{"ok":true}`, then `403` for the wrong origin:

   ```
   curl -s -X POST -H 'Origin: https://codeami.github.io' -d '{"email":"test@example.com"}' <worker-url>
   curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Origin: https://example.com' -d '{"email":"test@example.com"}' <worker-url>
   ```

   Then delete the test row:

   ```
   npx wrangler d1 execute online-clients --remote --config worker/wrangler.toml --command "DELETE FROM online_clients WHERE email='test@example.com'"
   ```

## Get the list as a CSV

```
npm run export:online-clients -- --remote
```

This writes `online-clients.csv` in the repo root. Git ignores it. Drop `--remote` to read the local test database instead.

## Run it locally (no Cloudflare account needed)

```
npm run test:worker
```

This starts `wrangler dev --local` with a throwaway local D1, posts sign-ups, then runs the export and reads the CSV.
