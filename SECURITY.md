# Security Policy

## Supported versions

The project is at v0.1.0. Security fixes land on the `main` branch until the first stable release.

## Report a vulnerability

Do not open a public issue for a security problem.

Use GitHub private vulnerability reporting: [Report a vulnerability](https://github.com/pratham-darooka/thela/security/advisories/new). Include the affected version, the steps to reproduce, and the impact. Add a suggested fix if you have one. Remove real API keys, private menus, and customer data from the report.

We aim to acknowledge a report within 3 business days. We will keep you updated while we investigate and fix the issue.

## Scope and deployment notes

Thela is a demo and a layer, not a hosted service.

- The demo has no authentication. Do not expose it to the public internet as a storefront or kiosk deployment.
- Sessions and placed orders live in process memory. A restart clears them. The demo uses an in-memory POS stub and takes no payment.
- Provider keys are server-side values. Never add them to client code or commit them. `.env.local` is ignored by git.
- Menu import sends uploaded menu text, PDFs, and images to the LLM endpoint that you configure. Confirm that this matches your data policy before you import a private menu.
- Voice input needs HTTPS or localhost because browsers block microphone access on other origins. The demo sends recorded clips to the configured speech-to-text provider.
- Imported menus are saved to `data/menus` when the server can write to disk. Set `MENU_DIR` to control the location, and protect that directory in production.
- The demo does not parse arbitrary URLs. Menu import accepts pasted text and uploaded files only, which avoids server-side request forgery.

## Disclosure

We credit reporters in the security advisory when they want credit. We ask for reasonable time to ship a fix before public disclosure.
