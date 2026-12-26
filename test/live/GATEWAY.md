# Gateway checklist

Org API keys can't use Cubicle's SSH gateway, so these steps need a person's sign-in and run by hand on a real Pi with Pi Roam 1.11, before each release and before merging the slice that adds the step. Each step names its slice, what to do, and what to see.

Run `npm run test:live` with `CUBICLE_LIVE_API_KEY` set as well; it covers everything an org API key can reach.

## Slice 2: the sign-in asks for deletion, never for commands

1. On a Pi with no Cubicle connection, choose **Connect Cubicle**. Cubicle opens the approval instead of refusing it with `invalid_scope`; approve it. **Global → Cubicle** reads **Connected** with no Reconnect banner.
2. With the new token, `GET https://api.cubicle.sh/v1/me` lists `boxes:delete` and not `boxes:exec` under `apiKey.connection.permissions`.
3. On a Pi signed in with the 761511e build, install this build and open **Global → Cubicle**. See **Connected** and **Reconnect to allow deleting Boxes. This connection lacks boxes:delete.** A chat on an existing Box still runs `hostname` there. Choose **Reconnect** and approve; the banner goes away.

## Slice 4: a Box-per-chat project survives a restart

1. In a project's **Settings**, choose **+ New here → Box-per-chat project**. It shows under Things, and **+ New here** no longer offers a second one there.
2. Restart the Pi (`pi-roam restart`). The project still has its Box-per-chat project. Its repo and branch get fields in slice 5; until then `test/store.test.ts` saves them and restarts.
