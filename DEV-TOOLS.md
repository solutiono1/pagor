# DEV TOOLS

## Source of truth

`API.md` defines endpoints, request shapes, and responses. The SDK and CLI wrap that API. If the API changes, update `API.md` first, then the tools.

## JavaScript SDK

Package: `sdk/js`
Browser copy: `web/static/sdk/pagor.js`

Both files contain the same `PagorClient` source. Methods:

| Method | Endpoint |
|---|---|
| `createLink` | `POST /api/links` |
| `getLink` | `GET /api/links/{id}` |
| `submitPayroll` | `POST /api/payroll/upload` |
| `getPayroll` | `GET /api/payroll/{id}` |
| `createProof` | `POST /api/disclose` |
| `getProof` | `GET /api/proofs/{id}` |
| `me` | `GET /api/me` |
| `portfolio` | `GET /api/portfolio` |
| `logout` | `POST /api/logout` |

The client accepts a `baseUrl` and a session token. Errors carry `status` and `code` from the API response.

To use the package from another local project:

```bash
npm install /absolute/path/to/pagor/sdk/js
```

## CLI

Path: `tools/cli/pagor.mjs`

Environment:

| Variable | Default | Meaning |
|---|---|---|
| `PAGOR_URL` | `http://localhost:8080` | API base URL |
| `PAGOR_TOKEN` | none | Session token, required |

Commands:

```bash
PAGOR_TOKEN=<token> node tools/cli/pagor.mjs me
PAGOR_TOKEN=<token> node tools/cli/pagor.mjs portfolio
PAGOR_TOKEN=<token> node tools/cli/pagor.mjs links create 5000 - 'Invoice 42'
PAGOR_TOKEN=<token> node tools/cli/pagor.mjs payroll upload web/static/example-payroll.csv
PAGOR_TOKEN=<token> node tools/cli/pagor.mjs proofs create 'Lender review' 100000 30
```

All commands were tested against the running server with a seeded session. The seed and its data were removed after the test.

## Contract tools

Path: `tools/contract`

```bash
cd tools/contract
npm install
npm test
```

`npm test` compiles `PrivatePayroll.cash` and evaluates the covenant with a mock network provider. The design, limits, chipnet checklist, and audit scope are in `SMART-CONTRACT.md`.

## MCP server

Implemented at `mcp/server.mjs`. Exposes a narrow set of tools over the same API:

| Tool | Input | API call |
|---|---|---|
| `createLink` | amount, token, note | `POST /api/links` |
| `submitPayroll` | rows, passphrase | `POST /api/private-payroll` (rows are encrypted on the device; only ciphertext is sent) |
| `createProof` | subject, threshold, expiresInDays, anchor | `POST /api/disclose` |
| `getLink` | id | `GET /api/links/{id}` |
| `getProof` | id | `GET /api/proofs/{id}` |

Rules enforced by the MCP server:

- `createLink`'s amount is capped by `PAGOR_MCP_MAX_AMOUNT` (default 100000 sats), checked server-side and not raisable by the agent.
- Never exposes logout or raw session creation.
- Does not claim anonymity or ZK behavior.

See [MCP.md](MCP.md) for the full protocol details.
