#!/usr/bin/env sh
# Run once from the repository root AFTER copying the improved src/ over the codebase.
# Deletes the in-browser demo store and everything that only existed to feed it. Nothing in src/ imports these any more
# (src/test/no-demo.test.ts fails the build if anything starts to again).
set -e
rm -f  src/lib/mock-db.ts src/lib/mock-data.ts src/lib/trustDemo.ts src/lib/demo-gazetteer.ts src/lib/app-mode.ts src/app/RolePicker.tsx
rm -rf src/lib/demo
echo "Demo store removed. Next: bun install && bun run test && bun run build"
