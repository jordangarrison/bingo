# Bingo

One person opens **Caller**, enters the PIN and draws balls or marks numbers from a physical cage. Everyone else follows the **Live board** from a phone or TV. **Print cards** makes shuffled paper cards in batches of 2 to 12.

Pine Felt is the default theme. Choose a theme on each device, including High Contrast, Snow Day or Christmas Eve. Callers can pick classic or seasonal patterns, or tap the grid to draw a custom pattern.

## Run simultaneous games

Unlock **Caller**, then select **Rooms → Create room**. Save the new room code and caller PIN before hiding them. Use **Copy player link** for viewers and **Open room in a new tab** to call that game. Each tab keeps its own board. Changing the pattern keeps the called numbers. **New round** clears only the current room.

Callers can set a room name in **Rooms**. The live board and **TV mode** show the name to everyone in that room. To share a newly created room, let players scan the QR code or download it before hiding the codes. The QR code contains only the player link.

## Invite someone to host

In the main room, unlock **Caller** and open **Rooms → Create host link**. Copy the link and send it privately. Anyone who has it can claim it once within 24 hours. Hiding the link does not revoke it.

The recipient selects **Create my room**, saves the new caller PIN and player link, then selects **Start calling**. They can manage that room and share its player QR code. They cannot use its credentials to create more rooms or access the main room. Opening the link alone does not claim it. If the claim is interrupted after redemption, issue a fresh link.

## Admin dashboard

Open `/admin` or select **Rooms → Admin dashboard** in the main room. Sign in with the separate admin key. The app keeps the key in memory until you sign out or reload the page.

Select **Refresh** to see the latest pattern, call count and last change for each room. Older Cloudflare rooms appear after someone opens them again. The SQLite server lists existing rooms immediately.

- Save the player link and caller PIN when creating a room. A PIN reset signs out callers for that room and persists across deployments, including for the main room.
- Deleting a room permanently removes its board and invalidates its invite. The main room cannot be deleted.
- Copy each new host link immediately. Use the short ID to revoke an unused link. Redeemed links leave the list and their rooms remain independent.

## Deploy to Cloudflare

GitHub Actions deploys production on pushes to `main`. See [deployment setup](docs/ci.md) for environment secrets, PR previews and cleanup. The steps below also support a manual deployment.

The game runs on a Worker with static assets and one SQLite-backed Durable Object per room. Each object stores the round and broadcasts calls to viewers. It starts with an empty board on first deployment. The Node server and its database can stay offline.

1. Run `nix develop` and `pnpm install --frozen-lockfile`.
2. Run `pnpm exec alchemy profile edit --profile default --add Cloudflare` and connect the account that will own the game.
3. Set the variables below in your shell or a private environment file. Alchemy reads `.env` by default. To use the private deployment file outside this repository, run `set -a; source "$HOME/.config/arrington-bingo/prod.env"; set +a` in your deployment shell. Keep secrets out of Git.
4. Run `pnpm run plan` to review the production stack, then `pnpm run deploy`. Share the Worker URL from the stack output.

| Variable | Purpose |
| --- | --- |
| `BINGO_ADMIN_KEY` | Generate separately with `openssl rand -hex 32`. Admin access stays disabled if absent or shorter than 32 characters. |
| `BINGO_CALLER_PIN` | Required for Cloudflare. Give this only to the caller. |
| `BINGO_SESSION_SECRET` | Required for Cloudflare. Generate once with `openssl rand -hex 32`. Reuse it across deploys. Changing it signs everyone out. |
| `BINGO_INVITE_CODE` | Required for production. Give viewers this room code. Local games without a code allow anyone with the URL to watch. |

Alchemy attaches `bingo.garrisonsbygrace.com` as the production Worker’s custom domain. Cloudflare manages DNS and HTTPS for this hostname. Keep the hostname out of the home tunnel configuration. Preview stages use workers.dev and leave production DNS alone.

The production stage uses Alchemy’s Cloudflare state store. Keep the stage and room name stable to reuse the same resources. Use `pnpm run dev:worker` for a local Wrangler simulation with the same variables in a private `.dev.vars` file. Local state is separate from production. Use Alchemy for deployments.

## Run on Node

With Node 24 and pnpm installed, run `pnpm run build` and `pnpm start`. Open http://127.0.0.1:4173. The server generates a PIN at startup if none is configured and stores the round in `bingo.db`. For frontend development, keep the server running and run `pnpm dev` in another terminal. Vite proxies API traffic to Node.

For Nix, run `nix build .#bingo` and `./result/bin/bingo-server`, or import `nixosModules.default` and enable `services.bingo`.

## Workspace

- `apps/web` contains the Effect UI component, update logic, commands and live subscription.
- `apps/server` shares PIN and invite handling, game RPC and server-sent events across Node and Cloudflare.
- `packages/domain` contains the 75-ball rules, game schemas, patterns and card generator.
- `packages/contracts` defines the typed Effect RPC procedures at `/api/rpc`.

Run `pnpm run check` for type checking, lint, formatting, structural checks and tests.

The workspace and RPC split follow [Backpine’s example](https://github.com/backpine/effect-worker-mono). The deployment uses the [rat-stack](https://github.com/joelhooks/rat-stack) approach to Alchemy and Cloudflare.
