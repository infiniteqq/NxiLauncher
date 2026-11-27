# Achievements

Launcher achievements (profile, library and total play time) are built into `achievements.js`.

A game in `catalog.json`, or in a remote catalog, can list its own:

```json
"achievements": [
  { "id": "hour", "name": "Warmed up", "description": "Play for 1 hour.", "type": "playtime", "target": 3600, "points": 20 },
  { "id": "boss", "name": "Giant slayer", "description": "Beat the first boss.", "type": "event", "points": 50 }
]
```

| `type` | `target` | Earned when |
|---|---|---|
| `playtime` | seconds | the account has played that long |
| `launches` | count | the account has started the game that many times |
| `days` | count | the account has played on that many different days |
| `event` | not used | the game reports the ID (see below) |

IDs use letters, numbers, dashes and underscores. A game without a list gets four general ones.

## Triggering one from the launcher's code

In `main.js`, call `unlockAchievement(id, gameId)`. It saves the unlock and shows the notification.

```js
unlockAchievement('shortcut');            // a launcher achievement
unlockAchievement('boss', 'my-game');     // an achievement listed by a game
```

In the window's code (`renderer.js` and friends), use `api.unlockAchievement('boss', 'my-game')`.

It returns the achievement, or `null` if nobody is signed in or it is already unlocked. An unknown ID
or game throws an error. A working example is in the `shortcut` handler in `main.js`.

To add a new launcher achievement, add a `manual` line to the `LAUNCHER` list in `achievements.js`,
then call `unlockAchievement` with its ID where it should be earned:

```js
define('first-search', 'Detective', 'Search the store.', 'manual', 1, 10),
```

## Reporting from inside a game

The launcher starts each game with the environment variable `GAME_LAUNCHER_ACHIEVEMENTS`, the path of
a text file for that account and game. To unlock an `event` achievement, append its ID on its own line:

```js
// JavaScript
require('fs').appendFileSync(process.env.GAME_LAUNCHER_ACHIEVEMENTS, 'boss\n');
```

```python
# Python
import os
with open(os.environ['GAME_LAUNCHER_ACHIEVEMENTS'], 'a') as f: f.write('boss\n')
```

```csharp
// C#
File.AppendAllText(Environment.GetEnvironmentVariable("GAME_LAUNCHER_ACHIEVEMENTS"), "boss\n");
```

The launcher reads the file every second while the game runs, and again when it closes. This only
works for games written or modified to do it. The built-in games do not.

Achievements are stored on this PC and can be edited by anyone with access to its files.
