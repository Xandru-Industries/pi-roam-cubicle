# Changelog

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
