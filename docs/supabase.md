# Running on Supabase

## Set up a project

1. **Tables.** In a new project's SQL editor, run the files in `supabase/migrations` in order. With the command line instead: `npx supabase link`, then `npx supabase db push`.
2. **Sign-in addresses.** Under Authentication, URL Configuration, set the Site URL to where the app is hosted and add every other address it runs at, such as `http://localhost:5173/`, to the redirect URLs. Links in emails only return to addresses listed there.
3. **Passwords.** Under the email sign-in settings, set the minimum length to 12 to match the app, and keep email confirmation on.
4. **App settings.** Copy `.env.example` to `.env.local` and fill in the project URL and publishable key. A web host needs the same two values as build settings.
5. **Close sign-ups.** Once your own account exists, turn off new sign-ups until the app is ready for customers.

The publishable key is meant to be public. The access rules, not the key, protect the data. The app never needs a secret key or the database password, and neither belongs in this repository.

## Emails

Supabase's built-in email service sends about two messages an hour, and only to members of the Supabase organization. That covers one owner. Customers need an email provider set up under Authentication first.

## How plans are stored

| Table | Holds |
| --- | --- |
| `households` | One row per customer |
| `household_members` | Who can open which household |
| `plans` | The current plan, whole, in the shape of `Profile` |
| `plan_versions` | Earlier plans |

- Signed-in people can read only their own household's rows and cannot write to any table directly. `open_household` and `save_plan` make every change.
- `save_plan` refuses to replace a plan that was changed on another device since it was opened.
- Changes within ten minutes share one history entry. Restoring a plan or starting over always begins a new one, so the plan before it is kept.
- The free plan has no automatic backups. Use "Download a backup" in the app.
