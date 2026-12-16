# Governance

Thela is an open-source project under the MIT License. This document explains how decisions are made and how people earn maintainer rights.

## Roles

| Role | Responsibility |
| --- | --- |
| Contributor | Reports issues, improves docs, sends pull requests, or adds evals. |
| Reviewer | Reviews pull requests in an area such as core, adapters, or the demo UI. Reviewers are active contributors named in a pull request or issue. |
| Maintainer | Merges pull requests, sets the roadmap, cuts releases, and handles security reports. |

The current maintainer is [@pratham-darooka](https://github.com/pratham-darooka).

## Decisions

- Use lazy consensus for day-to-day changes. If no maintainer objects within 3 business days, a focused pull request can merge.
- Discuss larger changes in an issue or GitHub Discussion before code. Larger changes include new ports, new required dependencies, breaking API changes, and brand changes.
- If maintainers disagree, the maintainer who owns the affected area decides. If needed, maintainers decide by simple majority.
- Security reports are handled privately under [SECURITY.md](SECURITY.md).

## Becoming a maintainer

A contributor becomes a maintainer through sustained, high-quality work over time. Examples include several merged pull requests, thoughtful reviews, reliable maintenance, or ownership of a provider adapter or menu workflow. Existing maintainers invite new maintainers by consensus. A maintainer can step down at any time.

## Releases

- Versions follow Semantic Versioning.
- Release tags use the `v` prefix, such as `v0.1.0`.
- A tag push runs [.github/workflows/release.yml](.github/workflows/release.yml). The workflow runs the full gate and creates a GitHub release with generated notes.
- Package publishing to npm is done by a maintainer after the packages produce their own builds.
- Update [CHANGELOG.md](CHANGELOG.md) before a release.

## Changes to this document

Propose changes with a pull request. Give maintainers 5 business days to comment before you merge.
