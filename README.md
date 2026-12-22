# Cubicle

![Pi Roam in dark mode with a Cubicle Box health check in chat and the live Ridgeline Next.js app on port 3000 beside it](docs/live-preview.webp)

*Live preview lets you interact with the app running on your Cubicle Box right beside the chat, so you can test changes as Pi makes them.*

Create a [Cubicle](https://cubicle.sh) Box or attach one you already use. Select it as your Pi Roam session’s machine to work in the same remote folder from your editor, terminal and coding agent.

## Install

With Pi Roam 1.10.0 or later running, open **Settings → Plugins → Add plugin** and enter `npm:@cubicle-hq/pi-roam-cubicle`. Or use the CLI.

```sh
pi-roam plugin install npm:@cubicle-hq/pi-roam-cubicle
```

## What it adds

![Cubicle for Pi Roam. Run commands and edit files over SSH, take snapshots and pause a remote Linux Box.](docs/remote.webp)

- **Cubicle account (`cubicle.boxes.account`)**: seeded at Global. Stores the Cubicle token in Pi Secrets, manages an SSH key for this Pi, pins the gateway host key and sets Box defaults.
- **Cubicle Box (`cubicle.boxes.box`, implements `pi.environments.machine`)**: create a new Box or attach an existing one from Settings or from an agent tool (`cubicle__boxes__box__create`, `attach`, `start`, `pause`, `refresh`, `snapshot`). Coding tools (`read`, `write`, `edit`, `bash`), Files, persistent Terminals, stdio MCP servers, and uploads all run inside the Box through `pi-env` over SSH.
- **Port forwards (`pi.ports` carrier)**: maps Pi Roam's Port forwards directly onto Cubicle Previews (`box.previews`).

## Setup

Use managed sign-in or [connect with an API key](#manual-setup).

1. In **Global → Cubicle**, choose **Connect Cubicle**. If you already use manual credentials, disconnect them first.
2. Open Cubicle, match the code and approve an organization you administer. Pi Roam verifies the SSH gateway, creates a key on this Pi and registers its public key.
3. In workspace settings, choose **New here → Machines → Cubicle Box**. Create a Box or attach an existing one, then select it as your session’s machine.

| Authorize Pi Roam | Create or attach a Box |
| --- | --- |
| <img src="docs/auth.webp" width="300" alt="Cubicle approval page showing the selected organization, Box permissions and confirmation code"> | <img src="docs/box.png" width="490" alt="Create dev-workspace with auto-pause after 1,800 idle seconds"> |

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

<details>
<summary>Show connected account settings</summary>

<img src="docs/account.png" width="704" alt="Connected Cubicle account with Check connection and Disconnect together, collapsed credentials and SSH keys, and defaults for new Boxes">

</details>

## Box list

Workspace editors can attach any Box accessible to this account. Global → Cubicle lists only Boxes labeled `pi-roam=true`. Creating a Box sets this label. Attaching by ID or name also sets it and preserves other labels. Existing Boxes are unchanged until you attach them or set the label yourself. Removing the label hides a Box from this list without removing an existing workspace machine.

## Previews

### Live preview beside chat

Start your app on the Box and ask Pi to open it beside the conversation.

> Check that my app is running on port 3000 of the Cubicle Box and open the live preview beside this chat.

You can also choose **Add a view (+) → New… → Cubicle preview**, select the Box, enter the port and click **Make**. Opening a new preview replaces the existing link for that port. If your dev server checks origins, allow the exact preview hostname.

### Port forwards

![Forward port 3000 from dev-workspace to a protected HTTPS preview in Pi Roam](docs/preview.webp)

1. Start a server in the Box. Bind it to `0.0.0.0` so Cubicle can reach it.
2. Go to **Global Settings → Agent tools → Port forwards**. Under your Box, select **Forward a port** and enter the port your server listens on.
3. Select the forward and click **Open**. If your server checks browser origins, add the exact preview hostname to its allowed origins.

Treat the browser link as a credential. Anyone who has it can access the preview. Pi Roam keeps it in memory. Reopening the port after a restart generates a fresh link. Switching a shared forward back to private rotates its token. Close the forward to end existing browser sessions as well.

## Development

Use Node.js 26.15.1 and the Pi Roam 1.10.0 release tarballs. That release is unavailable on the public npm registry. Link the directory containing the nine Earendil tarballs before installing dependencies.

```sh
ln -s "$HOME/pi-roam-release/tarballs" .pi-roam-tarballs
npm ci
npm run check
npm test
npm run test:page
```

The integration tests use a local Cubicle API fixture and require no live credentials.

## Releases

Run the checks above, then use `npm run pack:release` to prepare the npm archive. This removes local development dependencies from the published manifest. The **Stage npm release** workflow runs manually on main, tests the archive and stages it for npm approval through trusted publishing.
