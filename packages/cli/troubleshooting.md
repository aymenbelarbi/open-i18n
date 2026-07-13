## Troubleshooting

### Error: Dynamic require of "module_name" is not supported

If you encounter this error when running the cli, it typically means that a dependency is trying to dynamically `require()` a Node.js built-in module or another dependency in a way that's incompatible with the ESM bundle format (`.mjs`).

The solution is to identify the problematic dependency mentioned in the error stack trace and exclude it from the bundle by adding it to the `external` array in `tsup.config.ts`.

For example, we encountered this issue with the `debug` package (a dependency of `@babel/traverse`) trying to dynamically require `"tty"`. We resolved it by adding `@babel/*` to the `external` array in `tsup.config.ts`.

### Translations hang or fail behind a corporate proxy / restricted network

Open-i18n talks to `openrouter.ai` through the AI SDK, which uses Node's
built-in `fetch`. Node's `fetch` **ignores** the `HTTPS_PROXY` environment
variable by default, so on a network that only allows outbound traffic through
a proxy the requests never reach OpenRouter — you'll see timeouts, `fetch
failed`, or (if the proxy denies the host) a connection error, rather than a
clear message.

Fixes:

- **Enable proxy support in Node** (Node ≥ 22.21): run with
  `NODE_USE_ENV_PROXY=1` so `fetch` honors `HTTPS_PROXY`/`HTTP_PROXY`:

  ```bash
  NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://your-proxy:port open-i18n run
  ```

- **Allowlist the host.** If your egress policy blocks unknown hosts, add
  `openrouter.ai` (and, for the JSON schema, `raw.githubusercontent.com`) to the
  allowlist. A `403`/`407` from the proxy means the host is denied by policy —
  that's an infrastructure decision, not a CLI bug.

- **Custom base URL.** If you route OpenRouter through an internal gateway, set
  `provider.baseUrl` in `i18n.json` to that endpoint.

To confirm connectivity independently of the CLI:

```bash
curl -sS https://openrouter.ai/api/v1/models -H "Authorization: Bearer $OPENROUTER_API_KEY" | head
```
