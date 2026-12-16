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
  `package.json` and `CHANGELOG.md`, run checks, open a PR into `main`, tag
  `v<version>` after the merge, then open a back-merge PR from `main` into
  `develop`.
- `hotfix/<short-name>` — branch from `main`, open a PR into `main` (patch
  release), then open a back-merge PR into `develop`.

`main` and `develop` are protected: direct pushes are rejected even for the
owner, the required `check` status must pass, branches must be up to date
before merge, and force-push/deletion are disabled. Push tags only after the
release merge lands on `main`.

Keep branches short-lived. Never rewrite shared history or force-push `main`
and `develop`.

### Release checklist

```bash
git switch develop
git switch -c release/X.Y.Z

# bump package.json version and CHANGELOG.md, run checks

git push -u origin release/X.Y.Z
gh pr create --base main --head release/X.Y.Z --fill
# wait for the required check, then merge the PR with a merge commit
gh pr merge --merge --delete-branch

git switch main
git pull --ff-only origin main
git tag -a vX.Y.Z -m "Release X.Y.Z"
git push origin vX.Y.Z

# back-merge main into develop through a pull request
git switch develop
git pull --ff-only origin develop
git switch -c chore/back-merge-X.Y.Z
git merge --no-ff origin/main -m "chore(release): back-merge X.Y.Z into develop"
git push -u origin chore/back-merge-X.Y.Z
gh pr create --base develop --head chore/back-merge-X.Y.Z --fill
gh pr merge --merge --delete-branch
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

All checks must pass before a pull request is merged. `typecheck.mjs` resolves Pi
types from a locally installed Pi (`~/.pi/agent`); CI installs Pi `1.10.0` itself.
Add tests for behavior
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
