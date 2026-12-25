# JivanSathi Project Handoff

This document is a context handoff for continuing development in a terminal with another coding assistant. It describes the repository as inspected on 2026-12-25. Treat the working tree as the source of truth if anything here differs from the code.

## Project summary

JivanSathi is a mobile-first, single-page social networking Progressive Web App (PWA). The frontend is React and TypeScript, built with Vite. Firebase Authentication and Cloud Firestore provide account and real-time app data. Media can use URL links, optional Cloudinary unsigned uploads, or Firebase Storage where that service is enabled.

Main product areas:

- Email/password and Google sign-in; account profiles and usernames.
- Social profiles, follow/friend relationships, privacy and blocking.
- Home feed, posts, likes/comments, stories, and vertical reels.
- Search and profile editing.
- Real-time notifications and one-to-one chat.
- WebRTC audio/video calls using Firestore for call signaling.
- PWA install support and responsive/mobile UI.

## Run and verify on Windows

Open PowerShell in the repository:

```powershell
Set-Location '<repository-root>'
npm install
npm run dev
```

Open `http://localhost:3000`. To exercise two users, use two different browser profiles (for example, a normal and an Incognito window); tabs in the same profile share the persisted Firebase login.

Useful checks:

```powershell
npm test
npm run lint
npx eslint firestore.rules
npm run build
git status --short
git diff --check
```

`npm run lint` is the TypeScript compiler check (`tsc --noEmit`), not a general ESLint run. `npm test` currently runs the focused Daily Prompt tests. The root `firestore.rules.test.ts` is a verification matrix, not a complete executable emulator test suite.

Most recent validation: all of the commands above passed. The production build still emits Vite warnings about `__dirname` in `vite.config.ts` and a JavaScript bundle larger than 500 KB; they were not addressed because they are unrelated to the requested feature work.

## Architecture map

- `src/App.tsx` — app shell, navigation/view selection, authentication state integration, notification listeners, and incoming-call overlay coordination.
- `src/pages/` — main screens: `AuthPage`, `HomePage`, `SearchPage`, `CreatePage`, `ReelsPage`, `ProfilePage`, `MessagesPage`, and `NotificationsPage`.
- `src/components/` — shared UI such as post/story views, call overlay, dialogs, PWA install prompt, error boundary, and `DailyPromptPanel`.
- `src/services/firebase.ts` — Firebase app/Auth/Firestore/Storage initialization and Firestore error reporting.
- `src/services/authService.ts` — registration, login, Google sign-in, profile initialization, and presence.
- `src/services/feedService.ts` and `socialService.ts` — feed/post and social relationship data operations.
- `src/services/storageService.ts` — media upload selection, file-size checks, Cloudinary and Firebase Storage paths.
- `src/services/chatService.ts` — chat threads, messages, message read state, and delete-for-everyone.
- `src/services/chatFeatureService.ts` — Snap lifecycle and Daily Mutual Prompt response operations.
- `src/services/callService.ts` — WebRTC call setup and Firestore signaling.
- `src/services/notificationService.ts` — private notification preference, Firestore notification listener, browser notifications, and optional Apps Script email request.
- `src/types/models.ts` — shared Firestore and UI types/limits.
- `src/utils/dailyPrompt.ts` — deterministic prompt selection and UTC day ID.
- `firestore.rules` and `storage.rules` — Firebase authorization rules. Firestore rule changes must be deployed separately from the frontend.
- `email-backend/apps-script/` — optional Google Apps Script email sender scaffold.
- `README.md` — local setup, feature notes, email setup, and Cloudflare Pages deployment.
- `firebase-applet-config.json` — Firebase web configuration used by the app. Do not paste config files or `.env.local` contents into chats; use local setup instructions and keep private values out of commits.

## Recent work in the current working tree

These are local changes and have not been committed or deployed. Do not discard them when starting another task.

### Notifications

- Notification preference is on by default and stored in a private Firestore document; the Activity/Notifications page lets a user disable it.
- While signed in with the app open, Firestore listeners can show new message and incoming-call alerts. Browser notifications are attempted only when permission has already been granted.
- The optional email path submits an authenticated request to a configured Google Apps Script URL. The backend is only a scaffold until the user deploys/configures it.
- This is not push notification delivery. If the app/browser is closed, or the recipient is not signed in, reliable native push delivery is not implemented. Do not promise background calls or alerts.

### Chat improvements

- A sender can delete their own sent chat message for everyone. The Firestore transaction deletes the message, adjusts the recipient unread count when appropriate, and updates the conversation preview if the removed message was the latest one.
- Friend chats can send image/video Snaps. The recipient can open a Snap once; an unopened Snap expires after 24 hours. Expired Firestore Snap records are cleaned up when the chat listener runs.
- Daily Mutual Prompt selects a consistent prompt for a chat and UTC date. Each answer is private until both people have submitted.
- The app UI hides these friend-only features when the relationship is not eligible. Firestore rules also enforce friend membership for Snap reads/opens and Daily Prompt access, and reject prompt-response changes after creation.

### Known Snap limitation

Snap expiry is best-effort at the app/Firestore level. It clears the stored media URL and removes the Firestore record, but does not delete the actual uploaded Cloudinary asset. A copied media URL may continue to work. Screenshots and screen recordings cannot be prevented. Do not use this feature for sensitive media.

## Configuration and external services

- Firebase configuration is read from `firebase-applet-config.json`, with Vite environment fallbacks. The app uses Firebase Authentication and Firestore; some upload paths use Firebase Storage.
- Email/password and Google sign-in must be enabled/configured in Firebase Authentication. Deployed hostnames must be listed in Firebase Authentication's authorized domains.
- Cloudinary upload support requires an unsigned upload preset and the `VITE_CLOUDINARY_CLOUD_NAME` and `VITE_CLOUDINARY_UPLOAD_PRESET` build variables. Without it, “Use URL” is the immediate option; Firebase Storage upload may require a paid Firebase plan depending on project setup.
- Gmail notifications require following the Apps Script instructions in `README.md` and setting `VITE_GOOGLE_APPS_SCRIPT_EMAIL_URL`. It is optional, not presently configured as a live delivery service.
- Calls use publicly available STUN servers in `callService.ts`; there is no configured TURN relay. Some restrictive networks may therefore prevent peer-to-peer calls.
- Do not copy `.env.local`, Firebase service-account credentials, OAuth secrets, or deployment tokens into ChatGPT or commit them. Vite `VITE_` variables are embedded in frontend builds, so never put server-side secrets in them.

## Deploying

The frontend is a static Vite build. The README documents Cloudflare Pages deployment (`npm run build`, output directory `dist`). Deploy Firestore rules separately in the Firebase project before relying on the new chat features. Confirm the Firebase auth authorized domains for the deployed URL.

No deployment was performed as part of the recent work. Gmail Apps Script deployment is also still a user setup step.

## Current verification gaps / sensible next steps

1. Use two separate test accounts to manually verify notifications, message deletion/unread counts, Snap one-view/expiry behavior, and the prompt reveal flow.
2. Add behavior-level Firestore rules tests using Firebase Emulator Suite / `@firebase/rules-unit-testing`; current rule checks include linting and a prior emulator load/compile, but the verification matrix is not a full behavior suite.
3. Confirm the live Firebase rules have been deployed before testing the new features against the hosted app.
4. If background notifications are required, decide on a proper push architecture (for example, Firebase Cloud Messaging plus a service worker and trusted server-side notification sender); the current live-listener approach cannot deliver while the app is closed.
5. Revisit Snap asset deletion and secure upload authorization if the feature is expected to provide actual deletion or privacy guarantees.
6. Build and deploy only after inspecting the current diff and confirming local config/secrets are not included.

## Prompt to resume work with another ChatGPT coding session

> I am continuing development on the JivanSathi repository. Read `PROJECT_HANDOFF.md` and `README.md` first, then inspect the current git status and relevant source files before changing anything. Preserve existing uncommitted work and do not overwrite or expose local configuration or secrets. Implement the specific task I give you, run the smallest relevant tests plus `npm run lint` and `npm run build` when appropriate, and tell me exactly what changed, what checks passed/failed, and whether anything still needs deployment.
