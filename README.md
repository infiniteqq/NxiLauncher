<p align="center">
  <img src="assets/logo.png" alt="NXILauncher logo" width="160">
</p>

<h1 align="center">NXILauncher</h1>

<p align="center">
  <b>A console-style game launcher for free and open-source games on Windows.</b><br>
  Store, library, achievements, in-game overlay and a Big Picture mode you can run from the couch.
</p>

<p align="center">
  <img alt="Platform: Windows" src="https://img.shields.io/badge/platform-Windows-0078D6">
  <img alt="Built with Electron" src="https://img.shields.io/badge/built%20with-Electron-47848F">
  <img alt="Status: in development" src="https://img.shields.io/badge/status-in%20development-a855f7">
</p>

![The NXILauncher store](docs/images/store.png)

## Why NXILauncher

- **One place for open-source games.** Browse, install and play without hunting for download pages. The built-in games come straight from their projects' official GitHub releases.
- **Feels like a console.** Full-screen Big Picture mode, controller navigation with sound effects, and six start-up animations.
- **Never leave the game.** An overlay gives you achievements, notes, screenshots, downloads and settings while you play.
- **Progress that sticks.** Play time, XP, levels, achievements and a profile you can customise.
- **Works with your controller.** Button icons change to match Xbox or PlayStation pads, and generic pads are supported.
- **Your accounts stay on your PC.** Several people can share one computer, each with their own library and progress. Passwords are stored only as salted scrypt hashes.

## Features

### Store, library and downloads

- Featured games, genres and search
- Download queue with pause, resume, cancel and history
- Live network speed graph
- Desktop shortcuts for installed games
- Add more games with your own catalog

![The downloads page with a speed graph](docs/images/downloads.png)

### Big Picture mode

A full-screen interface for a TV, with an on-screen keyboard. Press **Start / Options** or **F11** to open it.

| Xbox controller | PlayStation controller |
|---|---|
| ![Big Picture with Xbox icons](docs/images/big-picture.png) | ![Big Picture with PlayStation icons](docs/images/big-picture-ps.png) |

### Start-up animations

Choose Orbit, Warp, Synthwave, Glitch, Assemble or Minimal, pick one at random, or turn them off.

![The six start-up animations](docs/images/startup-animations.png)

### In-game overlay

Press **Shift + Tab** while a game is running. If another program already uses that shortcut, **Ctrl + Shift + O** takes over.

- Achievements and session time
- Notes saved for each game
- Screenshots with **Ctrl + Shift + S**
- Downloads, notifications and quick settings

![The in-game overlay](docs/images/overlay.png)

### Controller menu

Press **Home** (the **PS** button on PlayStation pads) to open a menu made for the controller: resume, take a screenshot, change the volume, open Big Picture or close the game.

![The controller menu](docs/images/controller-menu.png)

### Profiles and achievements

- Profile picture and banner upload with cropping
- Bio, favourite game, level and statistics
- Launcher achievements plus achievements for each game
- Games can report their own unlocks; see [ACHIEVEMENTS.md](ACHIEVEMENTS.md)

![A player profile](docs/images/profile.png)

### Notifications

Pop-ups for unlocked achievements, finished downloads and screenshots, with a history under the bell.

<img src="docs/images/notifications.png" alt="Notification cards" width="356">

### Sign in

A small sign-in window opens before the launcher. It also shows a QR code for signing in from a phone on the same network.

> The NXI phone app is **not available yet**. The launcher side is ready, and [PHONE-APP.md](PHONE-APP.md) describes what the app needs to do.

<img src="docs/images/sign-in.png" alt="The sign-in window with a QR code" width="720">

## Games included

| Game | Genre | License |
|---|---|---|
| [SuperTuxKart](https://github.com/supertuxkart/stk-code) | Racing | GPL |
| [Luanti (Minetest)](https://github.com/luanti-org/luanti) | Sandbox | LGPL |
| [Cataclysm: Dark Days Ahead](https://github.com/CleverRaven/Cataclysm-DDA) | Roguelike | CC BY-SA |

The list lives in [`catalog.json`](catalog.json).

## Getting started

You need **Windows** (developed on Windows 11), [Node.js](https://nodejs.org/) and an internet connection.

```bash
git clone https://github.com/infiniteqq/NxiLauncher.git
cd NxiLauncher
npm install
npm start
```

You can also double-click **`Start.cmd`**, which installs what is missing and opens the launcher.

On first start, create an account in the sign-in window.

## Controls

| Action | Xbox | PlayStation | Keyboard |
|---|---|---|---|
| Select | A | Cross | |
| Back | B | Circle | |
| Play or install | X | Square | |
| Search | Y | Triangle | |
| Switch tabs | LB / RB | L1 / R1 | |
| Open Big Picture | Menu | Options | F11 |
| Menu over a game | Home | PS | |
| Overlay | | | Shift + Tab |
| Screenshot | | | Ctrl + Shift + S |

## Good to know

- Games are switched to borderless fullscreen shortly after they start. You can turn this off in **Settings → Games and controller**.
- The overlay and pop-ups work with windowed and borderless games. Games in exclusive full screen can hide them.
- Accounts, settings and installed games are kept in `%APPDATA%\game-launcher-open`.
- Accounts and achievements are local. There is no online service.
- The project is still in development, and not every controller or game has been tried.

## Credits

- Built with [Electron](https://www.electronjs.org/)
- QR codes by [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT)
- Controller brand icons from [Simple Icons](https://simpleicons.org/) (CC0)

NXILauncher is not affiliated with Valve, Steam, Microsoft, Xbox, Sony or PlayStation. Their names and logos are trademarks of their owners. Each game belongs to its own project and keeps its own license.
