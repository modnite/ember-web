# Hearth Live Messenger web

Hearth Live Messenger in the browser. It talks to a Hearth server and installs as a PWA. You sign in with your Hearth account. The Android app is not needed.

Live at https://hearth.cdsrv.com.

![Chats on desktop](docs/screenshots/desktop-chat.png)

## Features

| Area | What it does |
|---|---|
| Account | Sign in with a status, two-step code, username, password, invites |
| Chats | List, search, archive, mute, groups, contacts, friend codes, blocked people |
| Messages | Formatting, reply, edit, delete, forward, pin, reactions, mentions, pick several, swipe to reply, read aloud |
| Pictures and files | Photo editor, video trimming, HD or Standard, voice messages, everything shared in a chat with a viewer (photos, videos, PDFs, text) |
| Emoji, GIFs, stickers | Noto emoji, GIF search through the server, sticker packs and favourites of the account, Signal packs |
| Nudges | Counted, with a button in the chat |
| Encryption | End-to-end encrypted chats, and the account's backup shared with the other apps |
| Calls | Video, screen sharing, background blur or removal, focus or grid, low battery notes, a small window |
| Look | Light, dark, black, accent colours, wallpapers, comfortable or compact |
| Notifications | Push, with or without the message text. On iOS only in the installed app |

What a browser can't do: start with the computer, sit in the tray, or save backups to a folder, FTP or cloud drive.

## Layout

On a computer each chat is a window inside the page, next to the chat list. Below 900 px there is one screen at a time.

![Phone](docs/screenshots/phone-list.png)
![A chat on a phone](docs/screenshots/phone-chat.png)
![Dark](docs/screenshots/desktop-dark.png)

## iOS notes

* Push works only after Add to Home Screen.
* Notification permission and audio start from a tap.
* Inputs are 16 px so Safari does not zoom.
* The keyboard height comes from `visualViewport`. Safe areas are respected.
* Voice notes record as `audio/mp4` on WebKit.

## Develop

```bash
npm install
npm run dev
```

The dev server proxies `/api` and `/ws` to a Hearth server. See `vite.config.ts`.

```bash
npm run typecheck
npm test
npm run e2e
```

`npm run e2e` runs iPhone, iPad and desktop WebKit against a local server. With `HEARTH_CHROMIUM=/path/to/chromium` it runs in that Chromium as a phone and a computer.

## Deploy

See [DEPLOY.md](DEPLOY.md).

## Licences

* Emoji pictures: Noto Emoji by Google, Apache 2.0 / SIL OFL 1.1.
* `public/background/person.wasm`: built by `tools/background-wasm` from the desktop app's background code, with the MediaPipe selfie segmentation model by Google, Apache 2.0.
* PDF viewer: PDF.js by Mozilla, Apache 2.0.
* Video trimming: Mediabunny, MPL 2.0.
* Calls: LiveKit client, Apache 2.0.
