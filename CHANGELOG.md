# Changelog

## [Unreleased]

- Give each chat its own Box. A Box-per-chat project builds a project snapshot from its repo and `.agents/setup`, and a chat's first message makes its Box from that snapshot and moves the chat into `/home/cubicle/repo`. The composer shows each step, refuses tool calls with the reason when the Box fails, and offers **Try again**.
- Rebuild from the project page with **Check branch**. **Setup failed** shows the setup log and keeps the last good snapshot, and the slot count names what holds each of the organization's snapshots. A Pi restart carries a build on without running setup twice.
- Pause the Boxes the plugin made 5 minutes after the agent's last work and 20 minutes after the person's last message. Running tool calls hold a Box awake. Only a person or an agent wakes a Box; background reconnects leave it paused.
- Pause a deleted chat's Box, list it under **Boxes of deleted chats**, and delete any made Box 7 days after its last use unless it's kept.
- Run `.amp/services.yaml` as systemd units that restart after any exit, with a private preview per port, health and logs on the Box page, and service tools for agents. Run `.agents/resume` at every boot.
- Clone private repos with a project's GitHub App, through one-hour tokens git reads from memory on the Box.
- Add Restart, Stop, Try it, Change size, Reset and a two-step Delete to the Box page, with the Box's snapshots, Restore and **New Box from this**.
- Give a project's Boxes plain variables, and show its network allow-list, which nothing enforces yet.
- List Cubicle's own sizes and images, without prices.
- Give agents only a preview's bare address. People can share a preview publicly for 1 hour to 7 days, and ending the share rotates its token.
- Limit agents to 3 Boxes per chat, up to Default size, and leave attaching and deleting Boxes to people.
- Let other plugins wake Boxes, hold them awake with leases, add services, secrets, setup steps, cleanup paths and allow-list hosts, hear Box events, keep per-Box data, and make pool Boxes and forks, through `@cubicle-hq/pi-roam-cubicle/contract.server`.
- Ask for Box deletion at sign-in, never for commands. A sign-in runs the plugin's own jobs over the SSH gateway, and chat workers reach their Box through a relay on the Pi server instead of holding the SSH key.
- Require Pi Roam 1.11, installed from npm. `npm run test:live` checks the plugin against real Cubicle Boxes.

## [1.1.1] - 2026-12-22

- Expand the installation and first-preview walkthrough. Add rounded light and dark screenshots for the README and guide.

## [1.1.0] - 2026-12-22

- Create or select a Box from the chat location picker. The prompt shows the active Box and new Boxes can take their name from the thread.
- Manage Boxes in Global Settings with project, status, CPU and memory allocations and per-minute pricing. Rename, start or pause a Box from its actions menu.
- Open detected HTTP ports from the tab menu. Preview tabs show the port and page title, with zoom and local history for paths entered in the toolbar.
- Stream supported Linux desktops through Pi Roam using your Cubicle connection. No separate CLI login is required.

- Create shared proxy projects, import selected .env keys and rotate credentials from Pi Roam with a separate writer approval. Compatible plugins can offer keys through the server-only ProxySources registry.
- Connect with Environment access, review proxy rules and attach proxied secrets to new or existing Boxes. Settings refresh automatically and no longer request permanent Box deletion.

## [1.0.1] - 2026-12-22

- Highlight live previews in the installer and put a first-preview walkthrough immediately after setup.
- Render all six screenshots as Markdown in Pi Roam, npm and GitHub. Limit the new image policy to the release screenshots.

## [1.0.0] - 2026-12-22

- Install Cubicle from npm with `pi-roam plugin install npm:@cubicle-hq/pi-roam-cubicle`.
- Connect through browser approval with a dedicated SSH key per Pi. Existing manual accounts keep their saved settings.
- Open live app previews beside chat and navigate between paths without leaving Pi Roam.
- Manage connection status, credentials, SSH keys and Box defaults in Global Settings. The Box list shows Boxes labeled `pi-roam=true`.

## [0.1.0]

- Initial release: Cubicle account configuration (`pi.secrets`), `CubicleBox` machine kind over Cubicle SSH Gateway + `pi-env`, agent lifecycle tools, and `pi.ports` carrier backed by Cubicle Previews.
