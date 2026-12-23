# Bingo deployments

The [preview workflow](../.github/workflows/preview.yml) follows Alchemy’s
[CI guide](https://alchemy.run/environments/ci/) and
[Cloudflare tutorial](https://alchemy.run/cloudflare/tutorial/part-5/).
It uses the locked Alchemy 2.0.0-beta.88 CLI through pnpm.

## Production

[Production](../.github/workflows/production.yml) runs after a push to `main`, including a merged PR. To retry, dispatch the workflow on `main`. Runs serialize, check the current branch head before deployment, run the test suite and build the client. Alchemy updates the existing `prod` stage. The final check loads the board and verifies that anonymous visitors need an invite.

Restrict the GitHub **production** environment to the `main` branch. Store the existing `BINGO_CALLER_PIN`, `BINGO_INVITE_CODE` and `BINGO_SESSION_SECRET` there to preserve credentials and sessions. Set `CLOUDFLARE_ACCOUNT_ID` and a dedicated `CLOUDFLARE_API_TOKEN` with Workers Scripts Write, Secrets Store Write and Zone Read for the production zone. Keep deployment credentials out of build and test steps.

Both environments currently use separate tokens in the same account. Workers Scripts Write applies across that account. Keep push access limited to trusted contributors.

To enable `/admin`, generate a separate random key with `openssl rand -hex 32`. Save it in your password manager and set the GitHub **production** environment secret `BINGO_ADMIN_KEY` before deployment. Use the same value for manual production deployments. Removing the secret disables admin access on the next deploy. Each preview derives its own admin key and the local preview access command prints it alongside the caller PIN.

## PR preview setup

1. Use a dedicated Cloudflare preview account with a workers.dev subdomain.
   The stack uses `Cloudflare.state()` for remote state. A separate account
   keeps the CI token away from production Workers and state. Stages alone
   cannot restrict an account token.
2. Create the GitHub environment **preview** under Settings → Environments.
   Allow pull request runs. Only trusted contributors should be able to push
   branches here. If that is not the case, require a reviewer before granting
   access to the environment, including on cleanup.
3. Set these environment secrets. Follow the CI guide’s scoped token example
   with the preview account. Keep the admin credential local.

| Secret | Value |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Preview account ID |
| `CLOUDFLARE_API_TOKEN` | Preview account token with Workers Scripts Write and Secrets Store Write for remote state access. No production or zone permissions. |
| `BINGO_PREVIEW_SECRET` | Generate with `openssl rand -hex 32` and retain a private local copy for the maintainer. |

4. Enable GitHub Actions and allow `actions/checkout`, `actions/setup-node`
   and `pnpm/action-setup`. The workflow requests contents read and pull
   requests write for the built-in GitHub token. It uses the GitHub CLI to
   update one comment per PR. No personal GitHub token is needed.

## Test a PR

Opening, reopening or pushing to a same-repository PR deploys its current
head to stage `pr-<number>` with Worker name `bingo-pr-<number>`. Fork and Dependabot PRs skip the job, including
cleanup. The PR comment links to the stable workers.dev URL from the stack
output. Each stage has its own Worker, Durable Object, room code, caller PIN
and session key. New pushes preserve the room. Only `prod` can attach the
production custom domain.

With `BINGO_PREVIEW_SECRET` exported locally, run the following from a trusted
checkout in a private terminal for PR 42.

```sh
node scripts/preview.mjs access pr-42
```

Share the room code privately with viewers and the PIN only with the caller.
Keep the preview secret private. Rotating it changes the credentials for each
preview on its next deployment.

## Cleanup and recovery

Closing or merging runs `pnpm exec alchemy destroy --stage pr-42 --yes`
for that PR’s stage and marks its comment as removed. Reopening creates an
empty room. Runs for a PR serialize and check its current state so a retry
after closure also cleans up. Retry a failed run from the Actions tab.

GitHub can skip pull request workflows during a merge conflict. If no close
run starts, use a trusted checkout with the preview account credentials above
and the correct PR number to run the destroy command manually with `CI=true`.
Destroy uses remote state and needs neither the client build nor Bingo secrets.
