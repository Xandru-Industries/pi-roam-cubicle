# Cubicle

Use [Cubicle](https://cubicle.sh) Boxes as first-class Pi Roam machines over Cubicle's SSH Gateway (`ssh <box-id>@ssh.cubicle.sh`), with Box lifecycle management and native port forwards backed by Cubicle Previews.

## What it adds

- **Cubicle account (`cubicle.boxes.account`)**: seeded at Global. Stores your Cubicle API key in Pi Secrets, configures your optional SSH identity file, default Box size/base image, and pins the SSH Gateway host key.
- **Cubicle Box (`cubicle.boxes.box`, implements `pi.environments.machine`)**: create a new Box or attach an existing one from Settings or from an agent tool (`cubicle__boxes__box__create`, `attach`, `start`, `pause`, `refresh`, `snapshot`). Coding tools (`read`, `write`, `edit`, `bash`), Files, persistent Terminals, stdio MCP servers, and uploads all run inside the Box through `pi-env` over SSH.
- **Port forwards (`pi.ports` carrier)**: maps Pi Roam's Port forwards directly onto Cubicle Previews (`box.previews`).

## Setup

1. Install this plugin folder in Pi Roam (**Settings → Plugins → Add plugin**, or `pi-roam plugin install <path>`).
2. Open **Global → Cubicle** and enter a Cubicle API key with `write` scope (`cubicle api-keys create`).
3. Ensure the SSH key used by this Pi host (either your default `~/.ssh` / `ssh-agent` key or the path set in **SSH identity file**) is registered on your Cubicle account.
4. Add a **Cubicle Box** in any workspace (create a new Box or attach an existing one) and select it as a session's machine.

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
