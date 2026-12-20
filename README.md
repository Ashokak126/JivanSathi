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
