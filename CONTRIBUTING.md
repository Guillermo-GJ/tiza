# Contributing

## Conventions

- Code, comments, commits and documentation are in **English**. The README is also kept in Spanish.
- Every text of the interface goes in `tiza/web/js/i18n.js`, in English and Spanish.
- Commit messages are in the imperative ("Add…", "Fix…") and explain why when it is not obvious.

## Branches

The project follows [Git flow](https://nvie.com/posts/a-successful-git-branching-model/):

1. Work happens in `feature/…`, `fix/…` or `docs/…`, branched from `develop`.
2. They are merged into `develop` with `--no-ff`, once these pass:

```bash
python3 -m unittest && ruff check . && ruff format --check .
```

```bash
npm run lint && npm test && npm run test:e2e
```

3. For a release, branch `release/x.y.z` from `develop`, update `tiza/__init__.py` and the
   [changelog](CHANGELOG.md), merge it into `main` and back into `develop`, and publish the GitHub
   release `vx.y.z` with the notes of the changelog.

Versions follow [Semantic Versioning](https://semver.org/).

## Design

- **Speed comes first.** The cost of an action has to depend on what changes, not on how much is
  written. Try anything that touches painting or saving on a board with 20,000 strokes.
- **Nothing the user writes can be lost.** Changes to the storage need a test that simulates a power
  cut, and boards saved by earlier versions must keep opening.
- **Animations** are short, use only `transform` and `opacity`, and respect the setting to reduce
  motion.
- It is a desktop app that never needs the internet, and new dependencies are avoided.
