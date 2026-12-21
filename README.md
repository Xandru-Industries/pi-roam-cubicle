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
