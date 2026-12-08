# Trish Creative Studio
Private mobile-first Node.js application. No npm dependencies. The application is not a GPU host; it calls real cloud services. No provider credentials are bundled.

## 1. Supabase (free plan)
1. Create a project at https://supabase.com/dashboard and stay on Free.
2. Open SQL Editor, paste and run schema.sql once. This creates the project table, private media bucket and per-user access policies.
3. Authentication > Users: create your own user with email and a strong password, auto-confirm it. Disable new user signups in Authentication settings. This app has no registration page.
4. Copy the project URL and publishable (or legacy anon) key from your project API settings. Never use a service-role key.
5. Set OWNER_EMAIL to that exact email address. Keep your password private.

## 2. Image and cartoon engine
1. Create a Cloudflare account at https://dash.cloudflare.com/ and stay on Workers Free; do not enable paid billing or prepaid credits.
2. Get your account ID, then create a scoped API token with Workers AI access for that account (Workers AI Read/Edit as required).
3. Enter CF_ACCOUNT_ID and CF_AI_TOKEN as server environment variables.
4. Uses FLUX.1 schnell to generate a real JPEG. Cartoon mode adds an illustration style instruction; it does not animate characters.
5. Free Workers AI allowance is currently 10,000 neurons/day, reset at midnight UTC; image counts depend on model and size. Requests may fail due to capacity or quota. Never upgrade just to bypass this.
Docs: https://developers.cloudflare.com/workers-ai/platform/pricing/
Model: https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/

## 3. Local check on Windows
Install Node.js 22+ from https://nodejs.org/. Unzip, open the folder in VS Code, copy .env.example to .env, and fill the values (leave VIDEO_* blank). In the terminal:
    npm test
    npm start
Visit http://localhost:3000. Login is only possible once Supabase is configured. Test generation with a short prompt and check the saved image and download. No fake demo results.

## 4. Put it online (phone access without laptop)
Create a PRIVATE GitHub repository, upload all files including hidden .gitignore but NEVER .env. Import that repository into https://vercel.com/new using the Hobby plan (personal noncommercial use). Use Other preset, no build command, public output directory. Add all environment variables from .env.example to Project Settings > Environment Variables; use real values and leave video settings blank until available. Deploy. Open the resulting HTTPS URL on your phone and sign in.
Vercel hosts the website and API; Supabase stores results; Cloudflare handles image compute. Laptop can be switched off. No domain purchase necessary. Free plan limits and inactivity policies may change.
Do not use Vercel Hobby for commercial work if its terms prohibit that. https://vercel.com/docs/plans/hobby

## 5. Video integration
AI video requires a separate actual generation engine. There is no guaranteed unlimited zero-cost hosted GPU. Video is explicitly disabled until VIDEO_ENDPOINT is set.
The supported endpoint contract: HTTPS POST with JSON {"prompt":"..."} and Authorization: Bearer VIDEO_TOKEN. Return actual generated MP4 or WebM binary body, with Content-Type video/mp4 or video/webm. The engine must complete in under 85 seconds and return <=25 MB. Use an endpoint you own or trust, and confirm its costs. This is a synchronous integration for short clips; long jobs need an asynchronous queue/worker and are not supported in this version. No engine is bundled and no video generation is claimed without one.
A temporary free GPU notebook may be available but not reliably or permanently accessible from a phone; it must be running and expose a compatible authorized endpoint. Do not use paid API tokens if no cost is acceptable.

## 6. Download and delete
Preview a project, then tap Download. Android usually saves to Downloads; iPhone may ask where to save in Files. Verify the file opens on your phone before tapping Delete. Delete removes both the media object and database record; the downloaded phone copy is unaffected. Files do not automatically delete because the browser cannot reliably verify a completed phone download. Media is delivered via five-minute signed links directly from private storage, not through Vercel's small response limit.
Supabase Free storage quota is currently 1 GB; bandwidth and database quotas also apply. App caps each file at 25 MB. Failed storage or quota requests show an error.

## Privacy and scope
Owner-only server authorization plus database/storage RLS. Provider tokens remain server-side. Sessions are in memory; reloading means sign in again. Prompts are sent to the configured AI provider. Do not send confidential material unless its privacy terms are acceptable.
No movies, voiceover, lip-sync, background jobs or guaranteed unlimited AI video are included. This is an initial functional studio source package. No live deployment or external account configuration was performed. Automated tests simulate service responses; a real end-to-end test requires your own accounts and keys.
