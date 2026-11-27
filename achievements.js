// Achievements. Most are earned from what the launcher can see (play time, launches, days played,
// library and profile). A game can also report its own by writing IDs to a text file (see ACHIEVEMENTS.md).
const fs = require('node:fs');
const path = require('node:path');

const define = (id, name, description, type, target, points) => ({ id, name, description, type, target, points });

const LAUNCHER = [
  define('welcome', 'Welcome aboard', 'Create your account.', 'account', 1, 10),
  // 'manual' achievements have no counter: code unlocks them with unlockAchievement().
  define('shortcut', 'Quick access', 'Create a Desktop shortcut from a game menu.', 'manual', 1, 10),
  define('portrait', 'Picture perfect', 'Upload a profile picture.', 'avatar', 1, 10),
  define('first-install', 'Unboxed', 'Install your first game.', 'installs', 1, 10),
  define('first-launch', 'Ready, player one', 'Start a game for the first time.', 'launches', 1, 10),
  define('collector', 'Collector', 'Have 3 games in your library.', 'games', 3, 20),
  define('variety', 'Variety hour', 'Play 3 different games.', 'played', 3, 30),
  define('hour', 'Warmed up', 'Play for 1 hour in total.', 'playtime', 3600, 20),
  define('regular', 'Regular', 'Play on 7 different days.', 'days', 7, 40),
  define('ten-hours', 'Dedicated', 'Play for 10 hours in total.', 'playtime', 36000, 60),
  define('fifty-hours', 'Legend', 'Play for 50 hours in total.', 'playtime', 180000, 120)
];
const GENERIC = [
  define('first-launch', 'First steps', 'Start the game.', 'launches', 1, 10),
  define('half-hour', 'Getting started', 'Play for 30 minutes.', 'playtime', 1800, 15),
  define('five-hours', 'Hooked', 'Play for 5 hours.', 'playtime', 18000, 30),
  define('veteran', 'Veteran', 'Play for 25 hours.', 'playtime', 90000, 60)
];
const GAME_TYPES = ['playtime', 'launches', 'days', 'event'];

// A catalog entry may list its own achievements. Anything malformed is ignored.
function definitions(game) {
  const seen = new Set();
  const own = (Array.isArray(game.achievements) ? game.achievements : []).slice(0, 100).filter(item => {
    const ok = item && /^[a-z0-9_-]{1,64}$/i.test(item.id) && !seen.has(item.id) && typeof item.name === 'string' &&
      GAME_TYPES.includes(item.type) && (item.type === 'event' || (Number.isSafeInteger(item.target) && item.target > 0));
    if (ok) seen.add(item.id);
    return ok;
  });
  if (!own.length) return GENERIC;
  return own.map(item => define(item.id, item.name.slice(0, 80), String(item.description || '').slice(0, 200), item.type,
    item.type === 'event' ? 1 : item.target, Number.isSafeInteger(item.points) ? Math.min(Math.max(item.points, 0), 200) : 10));
}

module.exports = function createAchievements(accounts) {
  const eventsFile = (account, gameId) => path.join(accounts.dir(account), 'events', gameId + '.txt');
  function reported(account, gameId) {
    try {
      const file = eventsFile(account, gameId);
      if (fs.statSync(file).size > 65536) return new Set();
      return new Set(fs.readFileSync(file, 'utf8').split(/\r?\n/).map(line => line.trim()).filter(Boolean));
    } catch { return new Set(); }
  }

  // Compares progress with the definitions, records new unlocks and returns every achievement.
  function evaluate(account, games) {
    const facts = accounts.facts(account);
    if (!facts) return { list: [], fresh: [], points: 0 };
    const library = accounts.library(account);
    const entries = Object.values(library);
    const total = field => entries.reduce((sum, entry) => sum + (entry[field] || 0), 0);
    const stats = {
      account: 1,
      avatar: facts.hasAvatar ? 1 : 0,
      games: entries.length,
      installs: entries.filter(entry => entry.installedOnce).length,
      launches: total('launches'),
      played: entries.filter(entry => entry.launches > 0).length,
      playtime: total('playSeconds'),
      days: new Set(entries.flatMap(entry => entry.days || [])).size
    };
    const unlocked = accounts.read(account, 'achievements.json', {});
    const list = [], fresh = [];

    function consider(definition, game, value) {
      const key = (game ? game.id : 'launcher') + ':' + definition.id;
      const item = { ...definition, key, gameId: game?.id || null, gameTitle: game?.title || null, value: Math.min(value, definition.target) };
      if (!unlocked[key] && value >= definition.target) {
        // Points are stored with the unlock, so they stay earned if the game leaves the catalog.
        unlocked[key] = { at: Date.now(), points: definition.points };
        fresh.push(item);
      }
      item.unlockedAt = unlocked[key]?.at || null;
      if (item.unlockedAt) item.value = item.target;
      list.push(item);
    }

    for (const definition of LAUNCHER) consider(definition, null, stats[definition.type] || 0);
    for (const game of games) {
      const entry = library[game.id];
      const own = definitions(game);
      // Games removed from the library still show what was earned in them.
      if (!entry && !own.some(item => unlocked[game.id + ':' + item.id])) continue;
      const events = reported(account, game.id);
      for (const definition of own) {
        const value = !entry ? 0 : definition.type === 'event' ? Number(events.has(definition.id))
          : definition.type === 'playtime' ? entry.playSeconds || 0
          : definition.type === 'days' ? (entry.days || []).length : entry.launches || 0;
        consider(definition, game, value);
      }
    }
    if (fresh.length) accounts.write(account, 'achievements.json', unlocked);
    const points = Object.values(unlocked).reduce((sum, item) => sum + (item.points || 0), 0);
    return { list, fresh, points };
  }

  // Unlocks one achievement straight away. Returns it, or null if it was already unlocked.
  // Leave game empty for a launcher achievement.
  function unlock(account, game, id) {
    if (!accounts.facts(account)) return null;
    const definition = (game ? definitions(game) : LAUNCHER).find(item => item.id === id);
    if (!definition) throw new Error('Unknown achievement: ' + id);
    const key = (game ? game.id : 'launcher') + ':' + id;
    const unlocked = accounts.read(account, 'achievements.json', {});
    if (unlocked[key]) return null;
    unlocked[key] = { at: Date.now(), points: definition.points };
    accounts.write(account, 'achievements.json', unlocked);
    return { ...definition, key, gameId: game?.id || null, gameTitle: game?.title || null, value: definition.target, unlockedAt: unlocked[key].at };
  }

  return { evaluate, unlock, eventsFile, definitions };
};
module.exports.definitions = definitions;
