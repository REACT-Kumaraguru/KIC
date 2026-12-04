# Kovai Impact Challenge 2027

Website, submission API and admin portal for the KIC 2027 Waste Management Hackathon.

- `public/`: the website (`index.html`) and the admin portal (`admin.html`, served at `/admin`)
- `server.js` and `src/`: the Node.js (Express) server, the API and the database layer
- `scripts/create-admin.js`: creates or resets an administrator

## Admin portal (`/admin`)

- **Submissions**: search and filter by category, problem area and status. Open a team to see every detail, set a status (New, Under review, Shortlisted, Not selected) and add internal notes. You can also download the filtered list as an Excel file.
- **Email teams**: select teams and send each one a personal email using `{lead_name}`, `{team_name}`, `{ref}`, `{category}`, `{problem_area}`, `{institution}`, `{city}` and `{status}`. Members can be added in CC. The tab shows a log of every send, with a retry for failures.
- **Users**: the roles are Administrator (manages everyone), Admin (manages Users) and User (view and email only). New accounts and resets get a one-time password.
- **My account**: change your name, your email (where test emails go) and your password.

## Run locally

```bash
npm install
cp .env.example .env    # then set DB_CLIENT=sqlite, NODE_ENV=development and ADMIN_PASSWORD
npm run dev             # http://localhost:3000 and http://localhost:3000/admin
```

Local SQLite mode needs Node 22.13 or later. Production uses MySQL.

## Deploy on Hostinger (Node.js app)

1. **Database**: in hPanel go to Databases → MySQL. Create a database and a user, and note the database name, user and password. The tables are created automatically on first start.
2. **App**: in hPanel go to Websites → Add website → Node.js app → Import from GitHub, and pick this repo and branch.
   - Build command: `npm install`
   - Start file: `server.js`
   - Node version: 20 or later
3. **Environment variables**: add the variables from `.env.example`. At minimum set `NODE_ENV=production`, `DB_CLIENT=mysql`, `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `ADMIN_USERNAME` and `ADMIN_PASSWORD` (10 or more characters). Add the `SMTP_*` and `MAIL_FROM` variables to turn on email. A Hostinger mailbox such as `noreply@riact.in` works with `smtp.hostinger.com`, port 465.
4. **Domain**: attach `kic.riact.in` to the app in hPanel and turn on SSL.
5. Sign in at `https://kic.riact.in/admin`. Then remove `ADMIN_PASSWORD` from the environment and redeploy.

If you ever lose the administrator login, run `npm run create-admin <username>` on the server. It prints a new temporary password.
