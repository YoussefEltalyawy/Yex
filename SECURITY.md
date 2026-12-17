# Security Policy

## Supported versions

Security fixes are applied to the `main` branch and future releases. Older commits and pre-release builds are not separately supported.

## Reporting a vulnerability

Please do not open a public issue for a security vulnerability.

Use GitHub's private vulnerability reporting for this repository if it is enabled, or contact the maintainer at `yousefeltalyawy@gmail.com`. Include:

- affected version/commit and platform;
- steps to reproduce;
- impact and attack scenario;
- relevant logs or proof of concept, with secrets removed.

You should receive an acknowledgement within a few days. Please allow reasonable time for investigation and a fix before public disclosure.

## Sensitive areas

Reports are especially important for issues involving:

- sync authentication tokens or end-to-end encryption keys;
- encrypted record or attachment handling;
- MCP command exposure and local agent access;
- arbitrary file access through attachments or the asset protocol;
- dependency or supply-chain vulnerabilities.

## Security model notes

YEX is local-first. The MCP server is powerful by design: any local agent you configure may read and modify the same data the app can access. Treat MCP configuration like granting application-level access to your database.

Sync is optional. The relay is designed around encrypted payloads, but device compromise, leaked keys/tokens, malicious AI agents, or an untrusted relay deployment can still compromise data.
