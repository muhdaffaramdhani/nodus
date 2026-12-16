# Security Policy

## Supported Versions

Security fixes are applied to the latest code on the `main` branch.

| Version / Branch | Supported |
| ---------------- | --------- |
| `main`           | Yes       |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately through GitHub's **Private Vulnerability Reporting** feature under the repository's **Security** tab (_Report a vulnerability_).

When submitting a report, please include:

- A clear description of the vulnerability and its potential impact.
- Step-by-step reproduction instructions or a minimal proof of concept.
- Affected files, endpoints, or configuration (`APP_MODE=local`, etc.).

## Scope & Security Expectations

Issues considered in scope include:

- Leakage of server secrets (`LLM_API_KEY`, service keys) into frontend bundles, API responses, or logs.
- Cross-user data access or authorization bypasses (`user_id` isolation across sessions, documents, nodes, links, quizzes, or history snapshots).
- File upload validation bypasses (magic bytes, zip bomb decompression limits, path traversal).
- Cross-site scripting (XSS) or unsafe markup injection in the UI or SVG exports.
