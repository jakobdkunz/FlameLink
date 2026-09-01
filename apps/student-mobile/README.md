# FlameLink Student Mobile

This is a bundled Capacitor application. It consumes the standalone student screens directly, so student UI and Convex behavior remain single-source.

## Configuration

Copy `.env.example` to `.env.local` and configure a WorkOS mobile application plus the Convex deployment URL. Register both Capacitor origins as WorkOS redirect URIs and allowed origins:

- iOS: `capacitor://localhost`
- Android: `https://localhost`

Use a custom WorkOS authentication API domain in production. Keep `VITE_WORKOS_DEV_MODE=false` for native builds so tokens are not stored in localStorage.

## Browser development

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
