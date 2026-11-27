# Signing in with the NXI phone app

The launcher side is ready. The phone app still has to be written; this is what it needs to do.
`phone-sim.js` is a working example in about 40 lines.

The phone and the PC must be on the same local network. The first time the launcher shows a code,
Windows Firewall may ask for permission; allow it on **Private networks**.

## 1. Link the phone (once)

On the PC: **Settings → Phone app → Link a phone**, enter the password, and a code appears.
It holds:

```
nxilauncher://pair?v=1&pc=<launcher id>&name=<PC name>&h=<ip>[,<ip>...]&p=<port>
                   &id=<device id>&secret=<key, base64url>&account=<account name>
```

The app saves `pc`, `id`, `secret` (use the phone's secure storage) and `account`, then confirms:

```
POST http://<ip>:<port>/v1/pair
Content-Type: application/json

{ "id": "<device id>", "device": "My phone", "proof": "<proof>" }
```

`proof` = base64url( HMAC-SHA256( base64url_decode(secret), "nxi:pair:1:<pc>:<id>" ) )

The code is valid for 3 minutes.

## 2. Sign in

The sign-in window shows:

```
nxilauncher://login?v=1&pc=<launcher id>&name=<PC name>&h=<ip>[,<ip>...]&p=<port>&c=<challenge>
```

The app looks up the key it saved for `pc`, **asks the person to confirm**
("Sign in to <name> as <account>?"), then sends:

```
POST http://<ip>:<port>/v1/login
Content-Type: application/json

{ "id": "<device id>", "challenge": "<c>", "proof": "<proof>" }
```

`proof` = base64url( HMAC-SHA256( base64url_decode(secret), "nxi:login:1:<pc>:<c>:<id>" ) )

Each code works once and is valid for 2 minutes.

## Answers

| Status | Body | Meaning |
|---|---|---|
| 200 | `{ "ok": true, "account": "Name" }` | Done |
| 400 | `{ "ok": false, "error": "…" }` | The body was not JSON |
| 403 | `{ "ok": false, "error": "…" }` | Unknown phone or wrong proof |
| 410 | `{ "ok": false, "error": "…" }` | The code expired; scan the new one |

`GET /v1/hello` answers `{ "ok": true, "app": "NXILauncher", "v": 1, "pc": "…" }` while a code is
on screen, and can be used to find which of the `h` addresses is reachable. Do not send an
`Origin` header. The port is closed whenever no code is shown.

Changing the account password unlinks all of that account's phones.

This works only at home, between two devices on one network. Signing in over the internet would
need an online NXI account server, which the launcher does not have.
