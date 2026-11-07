<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- The app's screens use `@/lib/router-compat` (react-router-style API on top of TanStack Router) rendered client-only from `src/routes/index.tsx` and `src/routes/$.tsx`; keeps the imported route table intact without react-router-dom.
- Pure business rules shared with the original edge functions live in `src/shared/`; the original edge functions, migrations and docs are kept under `reference/` for reference only.
- Keep branch-only import SQL and Edge Function snapshots under `reference/branch-*` until branch-targeted tooling is available; never apply a requested branch deployment to the connected production project as a substitute.
