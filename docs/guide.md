# Cubicle for Pi Roam guide

[Boxes](#work-on-a-box) · [Box per chat](#give-each-chat-its-own-box) · [Box page](#the-box-page) · [Previews](#open-a-preview) · [Desktop](#view-a-box-desktop) · [Account](#account-and-access) · [Secrets](#proxied-secrets) · [Other plugins](#for-other-plugins) · [Known limits](#known-limits) · [Development](#development)

## Install from the command line

The Pi host needs Git, OpenSSH and `ssh-keygen`. For a new installation, run

```sh
pi-roam plugin install https://github.com/cubicle-hq/pi-roam-cubicle
```

If you installed from npm or the desktop branch, use Pi Roam’s update button to keep your current source.

## Work on a Box

Run commands in a remote terminal, edit files and upload assets to the same folder Pi uses. Take a snapshot before a big change, pause a Box when you finish, or set it to pause automatically when idle.

In **Global → Cubicle → Pi Roam Boxes**, open the **…** menu on a row to rename, pause or start a Box. Choose **Open in Cubicle** to see it in the dashboard.

<picture><source media="(prefers-color-scheme: dark)" srcset="actions-dark.webp">![Actions for website-dev with status, name, resources and project](actions.webp)</picture>

### Box list

Workspace editors can attach any Box accessible to this account. Global → Cubicle lists only Boxes labeled `pi-roam=true`. Creating a Box sets this label. Attaching by ID or name also sets it and preserves other labels. Existing Boxes are unchanged until you attach them or set the label yourself. Removing the label hides a Box from this list without removing an existing workspace machine.

### Agents' Boxes

An agent may make up to 3 Boxes per chat, up to Default size, with its `create` tool. A rerun of the same tool call returns the same Box instead of making another. Agents can't attach or delete Boxes. Their Boxes pause and expire like chat Boxes.

## Give each chat its own Box

A Box-per-chat project gives every chat in a place its own Box, made from a project snapshot on the chat's first message. The chat's tools run on that Box, in `/home/cubicle/repo`, and never on the Pi.

### Set up the project

1. In a project's **Settings**, choose **+ New here → Box-per-chat project**. A place holds one, and every chat below it uses it.
2. Open it, set **Repository** (`owner/repo` on GitHub) and **Branch**, pick a size and base image, and turn on **Give each chat its own Box**.
3. Choose **Build**. A builder Box clones the repo, runs `.agents/setup` if the repo has one, and is snapshotted without memory, then deleted.

Setup runs as `cubicle` in its own systemd unit, for up to 30 minutes. Settings survive a Pi restart, and so does a build: it carries on from its last step, and reads a setup still running on the builder instead of running it twice.

- **Setup failed** shows the setup log. New chat Boxes keep the last good snapshot.
- **Check branch** asks GitHub for the branch head and rebuilds in the background if it moved since the last build.
- **Missing** means the snapshot was deleted at Cubicle. Choose **Rebuild**.
- **Snapshot slots** counts the organization's snapshots and names what holds each one. A rebuild briefly holds two, so it needs a free slot.

Deleting the Box-per-chat project deletes its snapshot, then its Environment once no Box made for it remains.

### Private repositories and git

Without a GitHub App, the build clones over HTTPS with no credentials. Public repos clone. A private repo fails with **Setup failed** and git's own message.

For a private repo, fill in **GitHub App** on the project page: **App ID**, **Installation ID** and the App's **Private key**, which Pi keeps in Pi Secrets. Install the App on the repo with read and write access to its contents. The plugin makes one-hour tokens that reach only the project's repo. It hands one to the builder before the clone and to each Box made from the snapshot. The pause loop hands a fresh one every 45 minutes and whenever it sees a Box come back. **Check branch** reads the branch head with it too.

On the Box, git gets the token from `/run/cubicle-pi/git-token` through a credential helper in `/etc/gitconfig`. `/run` lives in memory, so the token never reaches the disk, and a snapshot without memory, such as the project snapshot, leaves it out.

### A chat's first message

The composer's Box badge reads **Making this chat's Box…**, then **Moving to the Box…**, then the Box's name. The agent's prompt names its Box, and its Box tools act on that Box when no other is named.

If making the Box fails, the badge reads **The chat's Box failed**, with the reason on hover. Every tool call is refused with that reason, so nothing runs on the Pi. Fix the cause and press **Try again**.

Making a Box is safe to repeat: a retry finds the Box it already made, and a failed step deletes what that attempt made. Each Box made from the project snapshot gets the project's variables and Environment, and a private preview for each service port.

### When a Box pauses

The plugin pauses a made Box, keeping its memory, 5 minutes after the agent's last work and 20 minutes after the person's last message, whichever ends later. It checks every 30 seconds.

| Agent's work (5 minutes) | Person's use (20 minutes) | Doesn't count |
| --- | --- | --- |
| A model request or tool call, the Box being made, the Pi server starting, another plugin's wake or lease | A sent message, **Try it**, **Wake** or **Start**, a wake from outside such as a preview visit | A dev server left running, Pi Roam's reconnects and file watches, reading the chat |

- **A running tool call holds the Box awake**, however long it runs. While a Box is held awake, the plugin runs a no-op command once Cubicle's last activity is 10 minutes old, so Cubicle's own 30-minute idle pause doesn't fire. That pause stays as the backstop when the Pi is down.
- **Only a person or an agent wakes a Box**: a message, **Wake**, **Start**, **Try it**, **Try again** or another plugin's wake. Opening a chat or its Box page doesn't; the composer shows **Wake** instead. Background reconnects leave a paused Box paused.
- **Background work freezes** while the Box is paused, and carries on with its memory after the next wake.

### Deleting a chat

Deleting a chat pauses its Box within seconds. **Global → Cubicle** lists the Box under **Boxes of deleted chats** with its **Deleted on** date. **Delete now** deletes it at once.

Any Box the plugin made is deleted 7 days after its last use, and only if both its `pi-roam-made` label and the plugin's own record say this Pi made it. The Box page shows the date. **Keep this Box** turns the delete off. Boxes the plugin didn't make are never deleted. A new message in a chat whose Box was deleted gets a new Box, without the old one's unpushed work.

### Services

List the repo's services in `.amp/services.yaml`, as for Amp:

```yaml
services:
  web:
    command: npm run dev -- --port $PORT
    cwd: web
    port: 3000
    env:
      NODE_ENV: development
```

The build installs each service as a systemd unit, `cubicle-svc-<name>`, and every Box made from the snapshot starts them at boot. Each command runs from its own script, in a login shell, as `cubicle`, from its folder in the repo, so `%` and `;` mean what they mean in a shell. `PORT` holds the service's port. A service that exits restarts within a second, with a delay that doubles up to a minute while it keeps exiting.

The plugin reads `command`, `cwd`, `port`, `env` and `platforms`. It reads but doesn't use `health`, `portal` and `portals` yet. The build log names what it skips: services only for `darwin`, `env` values that name another service's URL, and `health` or `portal` on a service without a port.

The Box page lists each service with its state and restart count, marks it unhealthy after 5 restarts in 10 minutes, and offers **Restart** and **Logs**, the last 100 lines. Agents have the `services`, `restart-service` and `service-logs` tools.

`.agents/resume` runs at every boot of a Box made from the snapshot, as `cubicle` in the repo, so a Stop or a wake from outside doesn't skip it.

### Variables and the allow-list

**Variables** takes one `NAME=value` per line. Every shell and service on Boxes made afterwards gets them, from `/etc/cubicle-pi/env`. They aren't secret; keep secrets in a proxied Environment. The values reach the Box on stdin or through Cubicle's files API, never on a command line.

**Network allow-list** shows 24 default hosts (package registries, GitHub and GitLab), the hosts added for the project, and hosts other plugins add, under each plugin's title. Nothing enforces it yet: Cubicle has no egress rules, and the agent has sudo on its Box.

## The Box page

A Box's **Settings** page offers these beside **Start** and **Pause**:

- **Restart** boots the Box again with its services. **Stop** shuts it down. Both drop its memory.
- **Try it** runs a command in a login shell on the Box, for up to 30 seconds.
- **Change size** restarts the Box at the new size and drops its memory. Its ID, disk and links stay.
- **Reset…**, on a Box made from a project snapshot, makes a new Box from that snapshot and deletes this one. The new Box has a new ID, preview links and SSH address.
- **Delete…** asks for the Box's name, then deletes the Box at Cubicle and removes its machine from Pi Roam.
- **Snapshots** lists the organization's snapshots under the slot count. On this Box's own, **Restore** puts it back onto this Box, **New Box from this** makes a Box beside it at the snapshot's size with its Environment, and **Delete** deletes it.
- **Kept awake by** names each plugin or tool call holding the Box awake, and until when.

Only people can Restore, Reset, Delete, delete snapshots or make a Box from one.

## Open a preview

Start your app on the Box and bind it to `0.0.0.0`. Choose a detected port from **Add a view (+)**. To enter a port manually, choose **New… → Cubicle preview**, select your Box and port, then click **Make**.

<picture><source media="(prefers-color-scheme: dark)" srcset="ports-dark.webp">![The preview picker with port 3000 selected on website-dev](ports.webp)</picture>

Click the magnifier to zoom. Click the percentage to reset. Back and Forward remember paths entered in the toolbar. Links clicked inside the website do not update this history yet.

Agents see a preview's address without its token. The pane beside the chat still opens the app for people.

### Share a preview publicly

In the preview pane, choose **Share publicly**, pick 1 hour, 1 day or 7 days under **Share for**, and copy the **Public link**. Anyone with it opens the app without signing in. When the time ends, or you choose **Stop sharing**, the plugin rotates the preview's token: the link and its open sessions stop working, and the address stays the same.

### Port forwards

1. Start a server in the Box. Bind it to `0.0.0.0` so Cubicle can reach it.
2. Go to **Global Settings → Agent tools → Port forwards**. Under your Box, select **Forward a port** and enter the port your server listens on.
3. Select the forward and click **Open**. If your server checks browser origins, add the exact preview hostname to its allowed origins.

Treat the browser link as a credential. Anyone who has it can access the preview. Pi Roam keeps it in memory. Reopening the port after a restart generates a fresh link. Switching a shared forward back to private rotates its token. Close the forward to end existing browser sessions as well. Only a person can make a forward public.

## View a Box desktop

Choose a running Debian Desktop or Omarchy Box as the chat location, then select **Add a view (+) → Desktop → Connect desktop**. The VNC viewer uses the existing Pi Roam connection. No CLI, separate login or forwarded VNC port is required. Choose **Disconnect** or close the tab to end the stream. The Box keeps running.

## Account and access

<picture><source media="(prefers-color-scheme: dark)" srcset="auth-dark.webp">![Cubicle sign-in with the verified Pi Roam app and an example organization](auth.webp)</picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="account-dark.webp">![Connected Cubicle account with running and paused Boxes and default Box settings](account.webp)</picture>

Pi Roam requests access to read, change, connect to and delete Boxes, and to read and attach Environments. A connection approved before this version keeps working and shows **Reconnect**, since Cubicle needs a person to approve added permissions. Approvals for the same administrator, application and organization share permissions across installations. Renewing a connection updates those permissions for all of them. Use a dedicated organization for shared Pis. Anyone who can work on a Box has shell access to it.

### Commands the plugin runs on a Box

The plugin runs its own work on a Box, such as setup, services, **Try it**, variables and the keep-awake command, through Cubicle's commands API with a manual connection's write-scope API key. Cubicle doesn't let a person's sign-in run commands, so a managed connection runs the same work over the SSH gateway with the Pi's key, and Cubicle's command history doesn't list it. Either way, a job in the background never wakes a paused Box.

Chat workers reach their Box through the Pi server. Each gets a ticket for a socket the server holds, never the SSH key. A ticket ends 2 minutes after the chat's worker closes, and within 30 seconds of the chat losing access to the Box.

### Managing access

Keep the Pi data directory private. Managed SSH uses only the generated key, bypassing personal SSH configuration and agents. The private key is unencrypted for unattended use and stored under `cubicle/identities` with owner-only permissions (0600).

- Opening Cubicle settings or returning focus refreshes the Box list and checks API access. Managed connections also verify the gateway and SSH key without starting a Box.
- **Renew connection** issues a fresh 90-day API token and replaces the SSH key. Renew before the displayed expiry date.
- **Disconnect** removes this installation’s key and token. If the token has already expired, review the connection in Cubicle for remaining keys. Revoking the shared connection in Cubicle affects all its installations.

The Cubicle deployment supplies the Controller with the environment’s verified gateway public key. Self-hosted operators can set `CB_CONTROLLER_SSH_GATEWAY_PUBLIC_KEY` to the Ed25519 host public key. Managed setup stops if the key is absent or mismatched.

### Manual setup

Choose **Use an API key instead** to connect, or **API key and SSH identity** to edit a manual connection. Enter a Cubicle API key with write scope and a registered SSH identity file, or leave the identity blank to use the Pi host’s SSH defaults. Manual setup trusts the first gateway key it sees. Check the displayed fingerprint with the operator. If the gateway key changes, confirm the change with the operator before choosing **Clear saved gateway key**. Pi Roam trusts the key it receives on the next SSH connection. Manual credentials remain your responsibility when you disconnect.

## Proxied secrets

1. In **Global → Cubicle**, connect or renew your connection. Cubicle requests `environments:read` and `environments:use` for the shared connection. Workspace editors can create Boxes using eligible Environments by name. Use a separate organization if different teams need different access.
2. To create keys from Pi, the Pi owner turns on **Manage keys** under **Proxied secrets** and approves **Pi Roam Secrets** for the same organization. Choose **New project** and enter a short name. Pi prefixes it with `pi-`. Choose **Add key** or **Import .env**, select the keys to send, verify the HTTPS hosts and header, and select **Create project**. Known provider names suggest defaults. If you already have a proxy Environment in Cubicle, skip this step.
3. When creating a Box, click **Browse Environments** and review the rules. For an existing Box, refresh its settings, open **Proxied secrets**, choose an Environment and click **Apply Environment**. This replaces the whole Environment. **Detach Environment** removes the binding. Start a fresh login shell or restart affected processes after changes.

<picture><source media="(prefers-color-scheme: dark)" srcset="projects-dark.webp">![Project keys and their allowed hosts in Proxied secrets](projects.webp)</picture>

**Rotation and removal.** Find the project under **Proxied secrets** and choose **Edit** or **Remove**. Replacement requires a new value. Check the project column in the Box list before confirming. Cubicle distributes changes to every attached Box. A project is one shared Environment. Use separate projects for different sets of keys. Turning off **Manage keys** revokes this Pi’s writer token while leaving existing bindings and credentials in Cubicle intact.

**Access and import.** Only a managed connection can request the separate writer grant. The controller accepts proxy-only projects created by that writer connection and refuses direct values and whole-project deletion. Other Pis approved by the same Cubicle administrator for the same organization and writer application share that connection. Both application tokens live in Pi Secrets. The .env picker reads a local file up to 128 KiB. Only selected keys leave the page when you save. Use literal single-line values without expansion, duplicate names or shell commands.

**Offering a key from another Pi plugin.** A server facet can contribute to `ProxySources` from `@cubicle-hq/pi-roam-cubicle/contract`. Each entry supplies a fixed `rule` and a `provide({ endpoint, org, project }, signal)` callback. The source must check its own consent for that destination and return a fresh byte array. Cubicle clears the array after decoding it. Pi displays the source and policy, sends only the source identifier and rule to the server, and rejects policy changes. Select it again to publish a rotation. Built-in providers have no export hook in Pi Roam 1.10. Their API keys and OAuth sessions stay private.

**Reference** mode gives the Box a placeholder. Use it as the Bearer token or `x-api-key` in the normal SDK or HTTPS request. **Automatic** mode adds the credential to every matching request, even without a header. Any process in the Box can exercise the permitted operations. Use scoped keys and trusted endpoints that won't return credentials in responses.

For example, configure `GITHUB_TOKEN` in reference mode with Bearer auth for `GET` on `api.github.com` at `/user`. From a Pi terminal on the Box, verify the request without printing the placeholder or response body. The launcher loads the current Environment even in a non-login shell.

```sh
cubicle-env -- sh -c 'curl --fail --silent --show-error --output /dev/null --write-out "%{http_code}\n" -H "Authorization: Bearer ${GITHUB_TOKEN:?}" https://api.github.com/user'
```

Expect HTTP 200 with a valid user token. Keep TLS verification enabled. The Box needs a proxy-capable node and a client that trusts the Box's system CA bundle.

The picker requires at least one proxied secret and excludes Environments containing direct secrets. Ordinary variables still reach the Box. The plugin checks again before attaching, but Cubicle can change a live Environment independently. Keep direct secrets out of it and rotate any keys previously exposed to the Box. Manual API-key connections retain the original **Enter an Environment name manually** path for ordinary Environments, which can deliver raw secrets.

## For other plugins

Another Pi plugin's server code can use these Boxes through `@cubicle-hq/pi-roam-cubicle/contract.server`, with no code in this plugin.

- **`CubicleBoxHooks`**, a local object whose `caller` is the calling plugin's manifest name. `wake` wakes a Box through the wake gate, counted as the agent's work, and waits for the caller's `BoxReadiness` check. `keepAwake` holds a Box awake with a lease of 30 to 900 seconds, which lapses one length after its last `renewLease` unless `releaseLease` ends it first. `boxView` reads a Box without waking it.
- **Boxes a plugin owns.** `makePoolBox` makes a Box from a project's snapshot that no chat owns. `forkBox` copies a Box with its memory, without its chat, agent and owner labels. `run`, `forkBox` and `deleteBox` act only on Boxes the caller made. `boxData` and `setBoxData` keep the caller's data per Box, deleted with the Box. These checks guard against mistakes, not against other plugins, since Pi Roam trusts all server code.
- **Registries.** `BoxServices` run beside the repo's services. `BoxSecrets` hand those services secrets in `/run/cubicle-pi/secrets`, in memory only, removed before every memory snapshot and handed again after it and after each boot. `BoxSetupSteps` run on the builder after `.agents/setup`. `BoxCleanupPaths` are removed before the project snapshot and from every copy, before that plugin's services restart. `BoxEgressHosts` join the allow-list under the plugin's title. `BoxEvents` listeners hear when a Box is made, made from a snapshot, forked, restored or reset, and a throwing `beforeDelete` stops a delete.

## Known limits

- **The allow-list isn't enforced** until Cubicle adds egress rules.
- **The SSH gateway is tested by hand**, with the steps in `test/live/GATEWAY.md`. Org API keys can't use SSH, and Cubicle's sign-in page refuses automated browsers.
- **Any process on a Box can read its git token**, the agent included, since the agent runs as `cubicle`. The token lasts an hour and reaches only the project's repo.
- **Archived chats pause after 20 minutes**, not at once, and pinning a chat doesn't keep its Box: Pi Roam doesn't tell plugins about either. Use **Keep this Box**.
- **Boxes of deleted chats** offers **Delete now**, but no way to attach the Box to another chat.
- **Secrets removed before a memory snapshot** may still sit in freed memory inside it; that's untested. A Box paused with its memory keeps its secrets in a snapshot taken then, since no command reaches a paused Box.
- **Workers aren't given the SSH key**, but they run as the Pi server's OS user and could read its file. In a Box-per-chat project the agent's tools run only on its Box.

## Plugin reference

- `cubicle.boxes.account` stores the API token in Pi Secrets and manages SSH key registration and gateway trust.
- `cubicle.boxes.box` implements `pi.environments.machine`. Coding tools, Files, Terminals, stdio MCP servers and uploads use `pi-env` over SSH, relayed by the Pi server.
- `cubicle.boxes.project` is the Box-per-chat project. Its settings and build live in the plugin's store.
- `cubicle__boxes__box__create`, `start`, `pause`, `refresh` and `snapshot` manage Boxes, and `services`, `restart-service` and `service-logs` manage a Box's services. Pi Roam port forwards use Cubicle Previews.

## Development

The default branch is the installable release. For changes, check out [develop](https://github.com/cubicle-hq/pi-roam-cubicle/tree/develop) with `git switch develop`. Use Node.js 26.15.1; Pi Roam 1.11.0 installs from npm.

```sh
npm ci
npm run check
npm test
npm run test:page
```

The integration tests use a local Cubicle API fixture and require no live credentials. `npm run test:live` makes and deletes real Boxes with an org API key in `CUBICLE_LIVE_API_KEY`, labelled `pi-roam-live`. Steps an API key can't reach are in `test/live/GATEWAY.md`.

### Local development and staging

Start Pi Roam from the desktop app or a separate CLI installation. Pi Roam refuses to link a repository that contains its own running plugin runtime. Install the checkout as a folder source once per Pi. Remove any existing Cubicle Git or npm source first with `pi-roam plugin remove <source>`. The Pi keeps the plugin data.

```sh
pi-roam plugin install "$PWD" --pi staging-secret-proxy
node scripts/dev.mjs staging-secret-proxy
```

The watcher runs `pi-roam apply` on startup and after edits to `src/` or the manifests. Pass multiple Pi names to reload them together. With no arguments it watches the default Pi. Stop it with Ctrl+C. Dependency changes may require installing packages and restarting the Pi.

Use a separate Pi for staging. Before connecting, set `CUBICLE_API_URL` on the Pi server or put the HTTPS Controller origin on one line in `cubicle/api-url` under that Pi’s data directory (`pi-roam paths --pi staging-secret-proxy`). The environment variable takes priority. Without either override the plugin uses `https://api.cubicle.sh`. Restart the Pi after changing the URL. Confirm **Global → Cubicle → Controller URL** before approving access. Disconnect while still on the original Controller before switching an existing account.

## Releases

Run the checks above on a clean source branch, then build and test the installable commit in a clean Pi.

```sh
git fetch origin
release=$(node scripts/release.mjs --candidate)
git push origin "$release:refs/heads/release/$(node -p "require('./package.json').version")"
```

Open a PR to main and merge with a merge commit to retain the pinned source. A change to the generated `.github/release-version` starts **Stage npm release**. It tests the archive, stages it for npm approval, creates the GitHub release and fast-forwards `desktop`. Verify the tagged screenshots before approving the package on npm.

Manual runs on main default to a dry run. Uncheck **dry_run** to stage the pinned package without creating another GitHub release.
