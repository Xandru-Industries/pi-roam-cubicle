# Cubicle

Use [Cubicle](https://cubicle.sh) Boxes as first-class Pi Roam machines over Cubicle's SSH Gateway (`ssh <box-id>@ssh.cubicle.sh`), with Box lifecycle management and native port forwards backed by Cubicle Previews.

## Install

With Pi Roam 1.10.0 running, open **Settings → Plugins → Add plugin** and enter `git:github.com/cubicle-hq/pi-roam-cubicle@v0.1.0`. Or use the CLI.

```sh
pi-roam plugin install git:github.com/cubicle-hq/pi-roam-cubicle@v0.1.0
```

## What it adds

- **Cubicle account (`cubicle.boxes.account`)**: seeded at Global. Stores your Cubicle API key in Pi Secrets, configures your optional SSH identity file, default Box size/base image, and pins the SSH Gateway host key.
- **Cubicle Box (`cubicle.boxes.box`, implements `pi.environments.machine`)**: create a new Box or attach an existing one from Settings or from an agent tool (`cubicle__boxes__box__create`, `attach`, `start`, `pause`, `refresh`, `snapshot`). Coding tools (`read`, `write`, `edit`, `bash`), Files, persistent Terminals, stdio MCP servers, and uploads all run inside the Box through `pi-env` over SSH.
- **Port forwards (`pi.ports` carrier)**: maps Pi Roam's Port forwards directly onto Cubicle Previews (`box.previews`).

## Setup

1. Open **Global → Cubicle** and enter a Cubicle API key with `write` scope (`cubicle api-keys create`).
2. Ensure the SSH key used by this Pi host (either your default `~/.ssh` / `ssh-agent` key or the path set in **SSH identity file**) is registered on your Cubicle account.
3. In workspace settings, choose **New here → Machines → Cubicle Box**. Create a Box or attach an existing one, then select it as your session’s machine.

| Global account settings | Creating a Box |
| --- | --- |
| <img src="https://raw.githubusercontent.com/cubicle-hq/pi-roam-cubicle/main/docs/account.png" width="330" alt="Cubicle account settings in Pi Roam"> | <img src="https://raw.githubusercontent.com/cubicle-hq/pi-roam-cubicle/main/docs/box.png" width="460" alt="Creating a Next.js development Box with auto-pause"> |

Use a dedicated Cubicle organization for shared Pis. Workspace editors can create and attach Boxes accessible to the configured key and can permanently delete a remote Box. The list filter below is for discovery only.

## Box list

Global → Cubicle lists only Boxes labeled `pi-roam=true`. Creating a Box sets this label. Attaching by ID or name also sets it and preserves other labels. Existing Boxes are unchanged until you attach them or set the label yourself. Removing the label hides a Box from this list without removing an existing workspace machine.

## Previews

Bind the app to `0.0.0.0` and forward its port in Pi Roam. Anyone with the browser link can access the preview. Pi Roam keeps that link in memory. Reopening the port after a restart generates a fresh link. Switching a shared forward back to private rotates its token. Close the forward to end existing browser sessions as well.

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
