# Expo HAS CHANGED

Read the exact versioned docs at https://docs.expo.dev/versions/v55.0.0/ before writing any code.

# Project rules and documentation

- Read and follow the project constitution: `.specify/memory/constitution.md`.
- Start from `docs/README.md` and use its reading guide to open only the documents relevant to the task. Do not
  load the whole `docs/` tree.
- Treat `docs/` as a descriptive map. Verify important claims against current source before relying on them, and
  report contradictions.
- For parity or API work, consult the Web Admin and Backend source in the replacement repositories.
  - Recommended locations, relative to this repository's root (not the terminal's working directory):
    `../zapzone-bng-fe` and `../zapzone-bng-be`.
  - A developer may use other folder names. Identify each repository by its `origin` remote, not by its folder
    name:
    - Web Admin: `https://github.com/zzdv2/bng-fe`
    - Backend: `https://github.com/zzdv2/bng-be`

    A trailing `.git` is fine.
- The predecessor repositories, usually `../zappoint` and `../zapzone-backend`, are historical references only. Use
  them only to interpret older citations such as `zappoint@<sha>` or `zapzone-backend@<sha>`, which don't exist in
  the replacement histories. Never execute code from them.
- Treat the replacement and predecessor repositories as read-only unless a developer explicitly authorizes a change.
- Before relying on a replacement repository, confirm that its `origin` remote matches the URL above.
  - If the recommended path doesn't resolve, or its remote doesn't match, ask the developer which folder holds that
    repository, and verify its remote before using it.
  - Don't guess or search for a look-alike.
  - Never fall back silently to a predecessor repository.
- Never commit a developer's absolute path as shared configuration. Per-developer layouts are described in
  `docs/DEVELOPMENT_GUIDELINES.md` §1.
- Distinguish existing behaviour from approved requirements. Do not decide unresolved product questions; ask.
- Pick the workflow track (Full SDD, Lightweight SDD, or direct maintenance) from the constitution, based on the
  task's scope and risk.
