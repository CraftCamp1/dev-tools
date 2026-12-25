# Changelog

## Unreleased

- Fixed: CSV to JSON kept only the last of several columns with the same name. They now become `phone`, `phone_2` and so on (#1).
- Fixed: the JSON formatter rounded long numbers, changed values such as `1.10`, dropped repeated keys and moved keys such as `"2"` to the front. It now changes only the whitespace, and the order when "Sort keys" is ticked (#2).

## 0.1.0 (2026-12-01)

First release at https://devtools.vivekbhange.tech.

- 14 tools: JSON formatter and validator, JSON to CSV, CSV to JSON, JWT decoder and verifier, Base64, URL encoding, hash generator, regex tester, diff checker, case converter, lorem ipsum, cron expression explainer, Unix timestamp converter and UUID generator (v4 and v7).
- Everything runs in the browser; a Content-Security-Policy and Connection-Allowlist keep the page on its own origin.
- JSON errors show the exact line and column with a plain-English reason.
- JWT signatures verified with Web Crypto (HS, RS, PS and ES algorithms).
- Regexes run in a Web Worker with a 2-second timeout.
