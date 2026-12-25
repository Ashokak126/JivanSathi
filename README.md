# JivanSathi

Mobile-first social networking PWA featuring persistent accounts, photo/carousel posts with camera capture and filters, 24-hour stories with direct replies, vertical reels, private circles, real-time 1-to-1 messaging, and peer-to-peer WebRTC audio and video calls.

## Run locally in VS Code

1. Open the extracted folder in VS Code.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the dev server:
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000` in your browser.

## Testing two accounts at once

Because JivanSathi persists your login session across reloads and browser tabs (just like real-world apps), opening two tabs in the same browser profile shares one signed-in account.

To test messaging and audio/video calling between two accounts:
- Use a **Normal window** for Account 1 and an **Incognito / Private window** for Account 2, **or**
- Use two different browsers / devices.

## Chat features

- Delete a message you sent for everyone in that conversation. The app asks for confirmation and
  updates the unread count.
- Send a photo/video Snap to an accepted friend. The recipient can open it once; unopened Snaps
  expire after 24 hours. On the free upload path the app clears the Firestore link after opening,
  but cannot erase the file from Cloudinary. Anyone who saved its direct link may still access it,
  and screenshots/recordings cannot be prevented.
- Open **Daily Mutual Prompt** in a friend chat. Both friends answer privately; neither can read the
  other's response until both have submitted.

These features require the updated `firestore.rules` to be deployed to the Firebase project.

## Optional: Free photo & video uploads (Cloudinary)

Firebase Storage requires the Blaze plan on `privatechat-8b649`. Until then, **Use URL** works immediately everywhere (Posts, Stories, Reels, Profile, and Chat).

To enable direct file uploads for free (no credit card):
1. Create a free account at [cloudinary.com](https://cloudinary.com).
2. Create an **Unsigned Upload Preset** under Settings → Upload.
3. Copy `.env.example` to `.env.local` and fill in:
   ```env
   VITE_CLOUDINARY_CLOUD_NAME="your_cloud_name"
   VITE_CLOUDINARY_UPLOAD_PRESET="your_unsigned_preset"
   ```
4. Restart `npm run dev` (or rebuild with `npm run build`).

## Optional: Gmail message and call notifications

The app can send an email when a conversation first becomes unread and when an audio/video call
starts. Emails contain the sender and event type, not message contents. The recipient's notification
preference is respected. Incoming-call emails are alerts only; the recipient must open JivanSathi
while the call is still ringing to answer.

This optional backend uses Google Apps Script and the deploying account's Gmail quota; it does not
use Firebase Cloud Functions or require Firebase Blaze billing. Google's current quota for consumer
Gmail accounts is 100 email recipients per day, and quotas can change. See
[Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas).

1. Create an Apps Script project at [script.google.com](https://script.google.com/) while signed in
   to the Gmail account that should send the notifications.
2. Copy `email-backend/apps-script/Code.js` into `Code.gs` and set the project's `appsscript.json`
   manifest to the contents of `email-backend/apps-script/appsscript.json`.
3. In **Project Settings → Script properties**, add:
   - `FIREBASE_WEB_API_KEY`: the Firebase web API key from `firebase-applet-config.json`.
   - `FIREBASE_PROJECT_ID`: the Firebase project ID from that file.
   - `FIREBASE_DATABASE_ID`: the Firestore database ID from that file.
4. In Google Cloud Console, enable the Firestore API for the Firebase project and grant the Apps
   Script deploying account the **Cloud Datastore Viewer** role. The script uses that account's
   Google authorization to read the actual message/call, recipient email, and notification setting
   before it sends anything.
5. Deploy the script as a **Web app**, executing as yourself and allowing access to anyone. Review
   and approve the Gmail, external request, and Firestore permissions. The endpoint verifies each
   request's Firebase sign-in token and checks the Firestore event before sending.
6. Copy the deployed web-app URL into `.env.local`:
   ```env
   VITE_GOOGLE_APPS_SCRIPT_EMAIL_URL="https://script.google.com/macros/s/your-deployment-id/exec"
   ```
7. Restart the development server or rebuild/redeploy. For Cloudflare Pages, add the same
   `VITE_GOOGLE_APPS_SCRIPT_EMAIL_URL` as a build environment variable before deploying.

The notification switch on the Activity page turns email notices on/off too. Users who have never
changed the setting are enabled by default.

## Deploy to Cloudflare Pages

This is a static Vite app; Firebase provides its backend. To deploy with automatic builds:

1. Push the project to a GitHub or GitLab repository.
2. In the Cloudflare dashboard, go to **Workers & Pages → Create application → Pages → Connect to Git** and select the repository.
3. Use these build settings:
   - Framework preset: **Vite**
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Root directory: `/`
4. If you use Cloudinary uploads, add `VITE_CLOUDINARY_CLOUD_NAME` and `VITE_CLOUDINARY_UPLOAD_PRESET` under **Settings → Environment variables** for both Production and Preview, then redeploy. These are build-time values, so trigger a new build after changing them.
5. Deploy. Cloudflare will provide a `*.pages.dev` URL and deploy future pushes automatically.

Firebase's web configuration is read from the checked-in `firebase-applet-config.json`; Firebase environment variables are only needed if those values are not provided there. In **Firebase Console → Authentication → Settings → Authorized domains**, add your Pages hostname (and any custom domain) so Google Sign-In works on the deployed site. Use **Custom domains** in Cloudflare Pages to attach your own domain.

The deployed site uses HTTPS, which is required for PWA installation and camera/microphone permissions on phones.

### Deploy from your computer without Git

After installing Wrangler and signing in, create the Pages project once, then build and upload `dist/`:

```bash
npx wrangler login
npx wrangler pages project create jivansathi
npm run build
npx wrangler pages deploy dist --project-name jivansathi
```

If the Pages project already exists, skip the create command. For Cloudinary uploads with this method, put the `VITE_CLOUDINARY_CLOUD_NAME` and `VITE_CLOUDINARY_UPLOAD_PRESET` values in `.env.local` before building; Vite embeds `VITE_` variables into the generated client assets.
