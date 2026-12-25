#!/bin/sh
# Git runs this, and not pre-commit, for a merge without conflicts. Two branches that are each right can
# be wrong together, so the types are checked on the joined code (R-94). No tests
# here (Isak, 2026-12-24): `npm run test:safety` runs once a few branches are joined.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
npm run typecheck:all || exit 1
