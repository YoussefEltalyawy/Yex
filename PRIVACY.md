# Privacy Policy

YEX is a local-first personal dashboard. It is designed so your data stays under your control.

## Data stored on your device

The Windows app stores its SQLite database and attachments locally in the app's application-data directory. The iOS app stores its data locally on the device. YEX does not require an account.

The in-browser development build uses mock data in browser `localStorage`; it is not the production storage path.

## Telemetry and analytics

YEX does not include third-party analytics, advertising trackers, crash-reporting services, or usage telemetry.

## Optional sync

Sync is optional and disabled unless you configure it. When enabled:

- Records and attachments are encrypted on the device before they leave it.
- The sync relay stores encrypted blobs and metadata needed for synchronization.
- The relay operator cannot decrypt record contents with the relay token alone; the end-to-end encryption key is required.
- If you deploy your own relay, you control that infrastructure and its logs.

Cloudflare or another hosting provider may process standard network metadata, such as IP addresses and request logs, according to that provider's own privacy terms.

## AI agents and MCP

YEX can expose local data to AI agents through a local Model Context Protocol server when you configure one. Anything an agent reads or writes is controlled by that agent and its own provider/privacy policy. Only connect agents you trust.

## Your choices

Because the app is local-first, you can back up, move, inspect, or delete the database and attachment files yourself. If you enable sync, you can also disable it, rotate tokens/keys, reset sync state, or delete relay data.

## Contact

Questions about privacy can be opened as a GitHub issue. Do not post private databases, encryption keys, tokens, or sensitive personal content in public issues.
