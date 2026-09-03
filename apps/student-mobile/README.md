# FlameLink Student Mobile

This is a bundled Capacitor application. It consumes the standalone student screens directly, so student UI and Convex behavior remain single-source.

## Configuration

Copy `.env.example` to `.env.local` and configure a separate WorkOS AuthKit application plus the Convex deployment URL. The mobile application shares users with the web application while keeping its own client ID and session settings.

Register these values as redirect and logout URIs on the WorkOS mobile application:

- Native callback: `app.flamelink.student://auth/callback`
- Local browser development: `http://localhost:5173`

Register the origins below as allowed web origins:

- iOS WebView: `capacitor://localhost`
- Android WebView: `https://localhost`
- Local browser development: `http://localhost:5173`

Native authentication opens in the system browser and returns through the app-specific callback. Browser development stores its test session locally. Native builds use WorkOS's cookie-backed session mode instead of storing refresh tokens in localStorage.

The staging application is named `FlameLink Student Mobile`. Production will need an HTTPS callback associated with the signed mobile application before release; Capacitor's private origins are suitable only for staging.

## Session persistence

Native sessions use `@aparajita/capacitor-secure-storage`: the iOS Keychain or
Android Keystore-backed encrypted storage. Only the refresh token is persisted;
access tokens stay in memory. Sessions are restored and rotated through WorkOS,
not inferred from cached user data. Explicit sign-out removes the saved token.
iCloud synchronization and migration to another iOS device are disabled.

The pinned AuthKit SDKs have small pnpm patches in `patches/` to add an optional
asynchronous `refreshTokenStorage` adapter and forward it through the React
provider. Without that option, their browser behavior is unchanged. Do not
replace this with `devMode: true` on native: that stores tokens in localStorage.
When upgrading either SDK, rebase/remove the patches and run the mobile session
tests (`pnpm exec vitest run apps/student-mobile/tests`). Both source and bundled
SDK entry points are patched; published source maps are not used for those bundles.

After installing the persistence fix, sign in once, force-close the app, and
relaunch it. Reinstallation with the same bundle ID should also preserve the
session; deleting the app may behave differently between iOS and Android.

## Browser development

### Real-auth development backend

Mobile development uses `dev/auth-dev` (`https://fabulous-peccary-560.convex.cloud`),
with `DEMO_MODE=false` and the existing WorkOS staging environment. This backend
is also available for real-auth standalone web development; it is not mobile-only.
It was populated from a production snapshot. Its data is independent afterward.

The public demo's `effervescent-lyrebird-276` deployment must remain in demo mode.
The root `.env.local` still targets that deployment. Do not turn off its demo mode
or import real-account data into it.

To deploy backend changes to auth-dev, run from the repository root:

```bash
pnpm convex:deploy:auth-dev
```

This uses the ignored `.env.auth-dev.local`, containing a deployment-scoped key,
so this deploy command cannot target production and does not change the root
deployment selection. Avoid `convex dev --env-file` here: the CLI still rewrites
the root `.env.local` during setup. Keep the scoped environment file private and
never put its deploy key into a frontend `VITE_*` or `NEXT_PUBLIC_*` variable.
On another development machine, an authorized team member can create their own key:

```bash
pnpm dlx convex@latest deployment token create local-auth-dev --deployment fabulous-peccary-560 --save-env .env.auth-dev.local
```

Set `VITE_CONVEX_URL=https://fabulous-peccary-560.convex.cloud` in the mobile
`.env.local` and rebuild/sync the native bundle after changing the URL.

### Vite server

```bash
pnpm dev:mobile
```

## Native development

Start the Vite server in one terminal, then launch a live-reload build in another:

```bash
pnpm dev:mobile
pnpm --filter @flamelink/student-mobile ios:live
```

Create a bundled local build with:

```bash
pnpm --filter @flamelink/student-mobile ios
```

Use `pnpm sync:mobile` when you only need to refresh both native projects without launching either one.

Editable launcher and splash artwork lives in `assets`. After regenerating the PNG sources, run `pnpm --filter @flamelink/student-mobile native:assets` to update both native projects.

There is no production OTA configuration. Release builds always use the web assets copied into the native binary by `cap sync`.
