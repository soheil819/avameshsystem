# avaclient: remembered administrator and Android outage alerts

> Historical rollout notes for AvaClient (now [AvaRoute](https://github.com/soheil819/avaroute)). Check the matching public app and panel release before relying on these features.

Install the matching panel and Android builds together. On the existing production
fleet the update is not applied until explicitly rolled out. The app can still sign
in to an older panel, but device-session renewal and the outage inbox will not be
available until the panel is updated.

1. Make sure avaclient can reach the central panel using trusted HTTPS. This feature
   does not trust self-signed certificates or follow redirects with credentials.
2. Open **Manager** and sign in once on the updated panel; complete two-factor
   authentication if configured. If an old login is still active, sign out and back in
   once. Only a separate, revocable phone grant is encrypted with Android Keystore
   in app-private, non-backup storage. No panel password or MFA code is persisted.
   The server stores only the grant hash and invalidates authorization on password
   or MFA changes, loss of admin access, or online sign-out. The short web cookie
   can expire or disappear on server restart; native renewal is independent of it.
   Use **Manager → More → Sign out** to remove the remembered key.
   Offline sign-out erases the phone key immediately; server-side revocation is
   confirmed only if the phone can reach the panel. At most 20 remembered phones
   are retained per account.
3. In **Manager → More → Outage alerts**, choose **Enable phone alerts** and allow
   Android notifications. Android shows an ongoing monitoring notification. Alerts
   are fetched directly from the panel without Firebase, Google, or new external
   credentials. When reachable, the app polls about every 30 seconds; existing
   bot monitoring confirmation still applies (currently 60 seconds for an outage).
   No backlog is pushed on first enable. The inbox displays recent events.
4. Force-stopping avaclient, losing network access to the panel, or phone power
   management can interrupt delivery. This is not a second monitoring channel for
   detecting the central panel's own outage if that panel cannot be reached.

The alert feed is created alongside the existing confirmed server/tunnel down/up
observations. Telegram notification behavior is unchanged. The structured feed
does not copy Telegram chat IDs, credentials, resource alerts or free-form messages.
For a nondefault Telegram database path, configure `TUNNELMGR_TELEGRAM_STATE_DB`
in the panel service to match the monitor's `state_path`. The usual installation
uses the shared `/var/lib/tunnelmgr/telegram.sqlite3`.

Verify on a test central panel first: sign in, close and reopen the app, enable
alerts, confirm a simulated dependency outage while the app is backgrounded,
restore the dependency, then sign out and verify alerts stop.
