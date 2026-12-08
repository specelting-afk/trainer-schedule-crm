# Trainer CRM v6 installation

## 1. Upgrade Supabase

Open **Supabase → SQL Editor**, paste everything from
`supabase_trainer_management_v6.sql`, and click **Run**.

## 2. Replace the Edge Function

Open **Edge Functions → admin-reset-password → Code**.

Replace the complete contents of `index.ts` with
`admin-reset-password-index-v6.ts`, then click **Deploy updates**.

Keep JWT verification enabled. Never place the service-role key inside GitHub
or the browser files.

## 3. Update GitHub Pages

In the `trainer-schedule-crm` repository, replace:

- `index.html`
- `app.js`

Wait about one minute, then open the website and press **Ctrl + F5**.

## 4. Create a trainer

Log in as the administrator and open **Manage trainers → Add new trainer**.
Enter a Trainer ID, name, colour, training types and temporary password.

The system creates and links the Supabase login automatically. The trainer
logs in using the Trainer ID and temporary password. No manual UUID or SQL
assignment is needed.
