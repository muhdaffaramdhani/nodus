# Contributing to Nodus

Thank you for your interest in contributing to Nodus!

## Local Setup

1. Ensure you have **Node.js >= 22 LTS** and **pnpm >= 12** installed.
2. Install dependencies and create your local environment file:

   ```bash
   pnpm install
   cp .env.example .env
   ```

3. Keep `LLM_MODE=mock` in `.env` during development so you can run and test all flows locally without an external LLM API key.
4. Start the development servers:

   ```bash
   pnpm dev
   ```

## Verification Checks

All pull requests must pass the following checks before review:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm format:check
```

## Branch & Commit Guidelines

- **One logical change per PR:** Keep pull requests focused on a single bug fix, documentation update, or feature.
- **Conventional Commits:** Format commit messages as:
  `<type>(<scope>): <imperative summary>`
  Common types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`.
  Common scopes: `web`, `server`, `shared`, `docs`, `ci`.
- **Never commit secrets or private files:** Do not stage `.env`, API keys, user data (`./data`), or personal test documents.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
