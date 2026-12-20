# UI TypeScript migration

> The production web panel offers Persian and English in epsilon.23; epsilon.24 Beta adds Russian (`ru`) and Simplified Chinese (`zh-Hans`). The language catalog and runtime are under `web/src/shared/language/`; keep placeholders intact and run the Chromium localization checks when changing catalogs.

The UI is being migrated in small slices. Existing HTML and CSS remain in place while browser logic moves into typed modules under `web/src/`. Bundled browser assets are written to `web/assets/` because the panel serves only explicitly allowed asset routes and the installer copies that directory to the server.

## Development commands

Install the development dependencies with `npm ci`, then run:

```sh
npm run typecheck:ui
npm run build:ui
npm run test:ui
```

Run all three UI checks in one command with `npm run check:ui`. The strict typecheck covers shared and language modules, panel theme/navigation/authentication, GitHub, Telegram settings, TLS, MFA, forwarding, tunnel configuration, server rendering/management, and resource reports, plus all Telegram Mini App modules. Smoke tests exercise shared formatters, Telegram snapshot helpers, locale registration, palette data, forwarding behavior, and tunnel peer configuration against bundled JavaScript output.

Commit the generated JavaScript asset together with its TypeScript source. The server installation does not need Node.js or npm.

## Current modules

- `web/src/shared/api.ts`: typed JSON request helper for modules as they are migrated.
- `web/src/shared/html.ts`: typed HTML escaping for API and user-provided values.
- `web/src/shared/format.ts`: typed byte, rate, uptime, traffic, and resource-meter formatting.
- `web/src/shared/locale-digits.ts`: typed digit normalization for rendered UI and user input.
- `web/src/shared/language/registry.ts`: typed locale registry, registration, and interpolation helpers.
- `web/src/shared/language/locales/fa.ts` and `en.ts`: independent language catalogs; add another locale by registering a `LocaleDefinition` in the registry.
- `web/src/shared/language/runtime.ts`: persisted language selection, page direction, and `data-i18n` / `data-i18n-placeholder` rendering.
- `web/src/panel/theme.ts`: panel color palette UI, including its persistence API call.
- `web/src/panel/palette-registry.ts`: palette definitions and legacy palette aliases, separate from selection, rendering, and persistence. Add or remove a theme in this registry.
- `web/src/panel/navigation.ts`: typed page labels, visibility, role gating, and navigation side effects.
- `web/src/panel/auth.ts`: login, MFA challenge, logout, and post-login initialization behind a typed controller.
- `web/src/panel/github.ts`: GitHub connection, sidebar summary, and panel update actions behind a strictly typed feature module.
- `web/src/panel/telegram-settings.ts`: Telegram bot settings, numeric admin ID validation, and restart readiness polling behind a strictly typed feature module.
- `web/src/panel/panel-tls.ts`: panel certificate setup, status rendering, and background readiness polling behind a strictly typed feature module.
- `web/src/panel/mfa.ts`: MFA enrollment, verification, recovery-code rotation, and disable flows behind a strictly typed feature module.
- `web/src/panel/forward-model.ts`: typed tunnel, IPX, Mesh backend, and HAProxy path lookups used by port-forward rendering.
- `web/src/panel/forward-feature.ts`: port-forward rendering, editing, and create/delete handlers behind the typed forwarding model.
- `web/src/panel/accounts.ts`: account creation, listing, password changes, access revocation, and MFA reset actions.
- `web/src/panel/proxy-features.ts`: proxy-line and proxy-forward forms, server selection, and delete actions.
- `web/src/panel/server-update.ts`: remote server install progress, status confirmation, and retry dialog.
- `web/src/panel/tunnel-actions.ts`: start/stop/restart/delete/edit actions and manual tunnel speed checks.
- `web/src/panel/server-management.ts`: server add/edit/delete/test/install controls, GeoIP lookup, and connection validation.
- `web/src/panel/server-rendering.ts`: typed server status and action table rendering.
- `web/src/panel/resource-report.ts`: Telegram resource-report settings dialog and save flow.
- `web/src/panel/tunnel-config.ts`: typed tunnel endpoint paths, peer configuration, health-port selection, and IPv4 validation.
- `web/src/panel/overview-globe.ts`: typed WebGL globe texture, GeoIP markers, tunnel arcs, pointer interaction, and animation lifecycle.
- `web/src/panel/overview-resources.ts`: typed resource cards, latest-sample summary, and server ordering by saved Mesh layout.
- `web/src/panel/app.ts`: the panel application entrypoint is now included in the project strict typecheck and delegates authentication, navigation, tunnel actions, server management, proxy features, resource reports, the globe, and resource cards to focused modules.
- `web/src/telegram/app.ts`: the Telegram Mini App controller is strictly typed and reuses shared HTML escaping and API helpers. It delegates rendering to the separate view module and uses typed Telegram state and snapshot contracts.
- `web/src/telegram/types.ts` and `web/src/telegram/data.ts`: typed snapshot, tunnel, server, resource, and update contracts plus pure lookup/grouping helpers.
- `web/src/telegram/presenters.ts` and `web/src/telegram/views.ts`: typed status/traffic presentation and Mini App screen rendering, separate from API and action handling.

Both browser apps load external bundles. Telegram's controller and rendering are covered by strict TypeScript checks. The panel and Telegram application controllers, their feature modules, and their shared contracts are all included in the strict project typecheck.

The language selector currently translates the panel navigation and theme controls. Other panel strings remain Persian until they are moved to locale keys. New UI text can opt into translation with `data-i18n="key"` or `window.avatunLanguage.t('key')`.
