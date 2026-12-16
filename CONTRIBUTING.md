# Contributing

Thanks for improving `pi-confluence-rest`. Please open an issue or discussion before
starting a large change, and keep pull requests focused.

## Branching model (Gitflow)

- `main` — stable releases only. Every commit on `main` is released and tagged
  `vX.Y.Z`.
- `develop` — integration branch for the next release. Pull requests target
  `develop` unless they are urgent production hotfixes.
- `feature/<short-name>` — branch from `develop`, merge back into `develop` via
  pull request.
- `release/<version>` — branch from `develop` for release preparation. Update
  `package.json` and `CHANGELOG.md`, run checks, merge with `--no-ff` into
  `main`, tag `v<version>`, then merge `main` back into `develop`.
- `hotfix/<short-name>` — branch from `main`, merge with `--no-ff` into `main`
  (patch release) and back into `develop`.

Keep branches short-lived. Never rewrite shared history or force-push `main`
and `develop`.

### Release checklist

```bash
git switch develop
git switch -c release/X.Y.Z

# bump package.json version and CHANGELOG.md, run checks

git switch main
git merge --no-ff release/X.Y.Z -m "chore(release): merge release/X.Y.Z"
git tag -a vX.Y.Z -m "Release X.Y.Z"

git switch develop
git merge --no-ff main -m "chore(release): back-merge X.Y.Z into develop"
git branch -d release/X.Y.Z

git push origin main develop vX.Y.Z
```

Pushing a `v*` tag triggers `.github/workflows/release.yml`, which verifies the
release, publishes the package to npm via OIDC Trusted Publishing with
provenance (`id-token: write`, no `NPM_TOKEN` secret), and creates GitHub
Release notes.

One-time npm setup for a new repository or workflow rename:

```bash
npm trust github pi-confluence-rest \
  --repo mucklorna/pi-confluence-rest \
  --file release.yml \
  --allow-publish \
  -y
```

The command asks for 2FA in the browser. Verify with
`npm trust list pi-confluence-rest`. Once configured, never publish the same
version twice: the workflow skips `npm publish` when the version already exists.

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org/):

- `feat(scope): ...` — user-visible feature
- `fix(scope): ...` — bug or security fix
- `refactor(scope): ...` — behavior-preserving restructuring
- `test(scope): ...` — test-only changes
- `docs(scope): ...` — documentation and repository metadata
- `chore(scope): ...` — tooling, dependencies, release preparation

Write the subject in the imperative mood. Explain **why** in the body when the
change is not obvious. Mark breaking changes with `!` or a `BREAKING CHANGE:`
footer.

## Checks

```bash
bun install --frozen-lockfile
bun run check      # bun test + node tests/typecheck.mjs
bun run coverage   # bun test --coverage
```

All checks must pass before a pull request is merged. Add tests for behavior
changes; never include real tokens, private instance URLs or page content in
tests, logs or issues.

## Pull requests

- Keep one logical change per PR.
- Fill in the PR template and link the related issue.
- Update `README.md`, `CHANGELOG.md` and `docs/ARCHITECTURE.md` when public
  behavior, packaging or architecture changes.
- Reports of security vulnerabilities must follow [SECURITY.md](SECURITY.md)
  instead of opening a public issue.

By participating, you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
