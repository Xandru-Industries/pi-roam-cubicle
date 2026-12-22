# Cubicle

Give your Pi Roam agent a Linux sandbox and try the app it builds right beside your chat.

![Pi Roam showing a live Next.js app on port 3000 beside the conversation](https://raw.githubusercontent.com/cubicle-hq/pi-roam-cubicle/v1.0.1/docs/live-preview.webp)

- **Create a sandbox.** Start a new [Cubicle](https://cubicle.sh) Box or attach an existing one.
- **Connect with your browser.** Approve access and Pi sets up a dedicated SSH key.
- **Work on the same files.** Pi, your editor and the terminal share a project folder on the Box.
- **Test changes as you go.** Open your app in a live pane and use its controls without leaving Pi Roam.

## Install

In Pi Roam 1.10.0 or later, open **Settings → Plugins → Add plugin**. Paste this into **Source**, then choose **Look up → Install**.

```text
https://github.com/cubicle-hq/pi-roam-cubicle
```

The machine running Pi needs Git. The plugin includes the Cubicle SDK and works without npm. From the command line, run

```sh
pi-roam plugin install https://github.com/cubicle-hq/pi-roam-cubicle
```

Already installed from npm or the desktop branch? Keep your existing source and use Pi Roam’s update button.

## Setup

Use managed sign-in or [connect with an API key](#manual-setup).

1. In **Global → Cubicle**, choose **Connect Cubicle**. If you already use manual credentials, disconnect them first.
2. Open Cubicle, match the code and approve an organization you administer. Pi Roam verifies the SSH gateway, creates a key on this Pi and registers its public key.
3. In workspace settings, choose **New here → Machines → Cubicle Box**. Create a Box or attach an existing one, then select it as your session’s machine.

## Open your first live preview

Start your app on the Box and bind the server to `0.0.0.0`. Then ask Pi to open the port your app uses.

> Check that my app is running on port 3000 of the Cubicle Box and open the live preview beside this chat.

You can also choose **Add a view (+) → New… → Cubicle preview**, select the Box, enter the port and click **Make**. Opening a new preview replaces the existing link for that port. If your dev server checks origins, allow the exact preview hostname.

Keep the preview link private. Anyone with the link can open your app.

## Work on a Box

Run commands in a remote terminal, edit files and upload assets to the same folder Pi uses. Take a snapshot before a big change, pause a Box when you finish, or set it to pause automatically when idle.

![Remote project files and terminal in Pi Roam](https://raw.githubusercontent.com/cubicle-hq/pi-roam-cubicle/v1.0.1/docs/remote.webp)

## Account and access

![Approve an organization and permissions for Pi Roam in Cubicle](https://raw.githubusercontent.com/cubicle-hq/pi-roam-cubicle/v1.0.1/docs/auth.webp)

By default Pi Roam can read, change and connect to Boxes. Permanent deletion requires explicit approval. Approvals for the same administrator, application and organization share permissions across installations. Renewing a connection updates those permissions for all of them. Use a dedicated organization for shared Pis. Anyone who can work on a Box has shell access to it.

### Managing access

The Pi host needs OpenSSH and `ssh-keygen`. Keep its data directory private. Managed SSH uses only the generated key, bypassing personal SSH configuration and agents. The private key is unencrypted for unattended use and stored under `cubicle/identities` with owner-only permissions (0600).

- **Check connection** verifies API access, gateway identity and key registration without starting a Box.
- **Rotate SSH key** registers and verifies a replacement before retiring the old key.
- **Renew connection** issues a fresh 90-day API token and replaces the SSH key. Renew before the displayed expiry date.
- **Disconnect** removes this installation’s key and token. If the token has already expired, review the connection in Cubicle for remaining keys. Revoking the shared connection in Cubicle affects all its installations.

The Cubicle deployment supplies the Controller with the environment’s verified gateway public key. Self-hosted operators can set `CB_CONTROLLER_SSH_GATEWAY_PUBLIC_KEY` to the Ed25519 host public key. Managed setup stops if the key is absent or mismatched.

### Manual setup

Choose **Use an API key instead** to connect, or **API key and SSH identity** to edit a manual connection. Enter a Cubicle API key with write scope and a registered SSH identity file, or leave the identity blank to use the Pi host’s SSH defaults. Manual setup trusts the first gateway key it sees. Check the displayed fingerprint with the operator. Manual credentials remain your responsibility when you disconnect.

![Connected Cubicle account with SSH settings and defaults for new Boxes](https://raw.githubusercontent.com/cubicle-hq/pi-roam-cubicle/v1.0.1/docs/account.png)

## Box list

![Create a Box with a base image, size and idle timeout](https://raw.githubusercontent.com/cubicle-hq/pi-roam-cubicle/v1.0.1/docs/box.png)

Workspace editors can attach any Box accessible to this account. Global → Cubicle lists only Boxes labeled `pi-roam=true`. Creating a Box sets this label. Attaching by ID or name also sets it and preserves other labels. Existing Boxes are unchanged until you attach them or set the label yourself. Removing the label hides a Box from this list without removing an existing workspace machine.

## Port forwards

![Forward port 3000 from dev-workspace to a protected HTTPS preview in Pi Roam](https://raw.githubusercontent.com/cubicle-hq/pi-roam-cubicle/v1.0.1/docs/preview.webp)

1. Start a server in the Box. Bind it to `0.0.0.0` so Cubicle can reach it.
2. Go to **Global Settings → Agent tools → Port forwards**. Under your Box, select **Forward a port** and enter the port your server listens on.
3. Select the forward and click **Open**. If your server checks browser origins, add the exact preview hostname to its allowed origins.

Treat the browser link as a credential. Anyone who has it can access the preview. Pi Roam keeps it in memory. Reopening the port after a restart generates a fresh link. Switching a shared forward back to private rotates its token. Close the forward to end existing browser sessions as well.

## Plugin reference

- `cubicle.boxes.account` stores the API token in Pi Secrets and manages SSH key registration and gateway trust.
- `cubicle.boxes.box` implements `pi.environments.machine`. Coding tools, Files, Terminals, stdio MCP servers and uploads use `pi-env` over SSH.
- `cubicle__boxes__box__create`, `attach`, `start`, `pause`, `refresh` and `snapshot` manage Boxes. Pi Roam port forwards use Cubicle Previews.

## Development

The default branch is the installable release. For changes, check out [develop](https://github.com/cubicle-hq/pi-roam-cubicle/tree/develop) with `git switch develop`. Use Node.js 26.15.1 and the Pi Roam 1.10.0 release tarballs. That release is unavailable on the public npm registry. Link the directory containing the nine Earendil tarballs before installing dependencies.

```sh
ln -s "$HOME/pi-roam-release/tarballs" .pi-roam-tarballs
npm ci
npm run check
npm test
npm run test:page
```

The integration tests use a local Cubicle API fixture and require no live credentials.

## Releases

On a clean, committed `develop`, run the checks above and fetch the latest branches. Build the release commit locally, then test it in a clean Pi without npm before pushing. The same commit serves the default URL and the original desktop branch.

```sh
git fetch origin
release=$(node scripts/release.mjs)
# After testing the candidate, publish both refs together.
git push --atomic origin develop "${release}:refs/heads/main" "${release}:refs/heads/desktop"
```

Tag the tested release commit for versioned screenshots. Run **Stage npm release** on main. The default dry run tests packaging, installation and npm authentication without staging. Uncheck **dry_run** to stage a new npm version. It packs the exact development revision recorded in the release workflow and stages it for npm approval.
