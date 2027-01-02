# Changelog

## 0.26.0

- A chat loads its newest messages only, and more as you scroll up. Messages far from where you are reading are put away again, so a long chat opens as fast as a short one.
- Jumping to an old message or a search result goes straight there. The arrow brings you back to the newest message.

## 0.25.2

- Messages show up sooner after their notification: a dead connection is noticed in seconds.
- Firefox has the slim blue scrollbars too.
- The voice note is no longer in the attach drawer: it is the round button in the message box.

## 0.25.1

- The emoji, GIF, sticker and attach drawers slide up and down, have rounded corners and dim the chat, as in the other apps. Pull one down to close it.
- The nudge is no longer in the attach drawer too, unless you took its button out of the message box.
- The menu beside the search box is the same as in the other apps.
- The scrollbars are the slim blue ones of the desktop app.
- A chat with a link preview near the end opens at the last message.

## 0.25.0

- A sticker or GIF you pick shows large first. Send sends it, Back returns to the list where you were.
- The green "In a call" in the chat list is easier to read.
- A tidy-up so every screen matches the Android, Windows and Linux apps: chat and group details, menus, search fields, check boxes, notice strips, settings rows and the sign-in screen.
- The paperclip opens a drawer above the message box instead of a small menu.
- Fixed: the pinned message strip could sit on top of the name at the top of a chat.

## 0.24.0

- The icon is the dark one everywhere, in light mode too, and the butterfly sits in the middle of it.
- In the light theme the Hearth picture on the sign-in screen has a day sky, so it blends in.
- The light, dark and black themes have the colours of the new icon. The accents match its wings, and orange is new.
- A photo or video you take with the camera in a chat is saved to your device's downloads before it is sent.

## 0.23.1

- Fixed: missing notifications. An open Hearth page kept them away even while it sat behind other windows. Now they only stay away while you are looking at Hearth.
- You stay signed in until you sign out. It used to end after 30 days (needs the new server).

## 0.23.0

- Calls are end-to-end encrypted in every chat, with a key of their own for each call. This needs a server that knows call keys, and everyone in the chat on a recent version.
- Fixed: after an encrypted call a helper of the browser kept running until the page was closed.

## 0.22.2

- Fixed: someone on a slow connection got no picture of a shared screen. Now they get a smaller one.

## 0.22.1

- While someone sends a file, photo, video or voice note, or records one, the others in the chat see it where "is typing…" shows.
- The icon has Hearth's sky behind the butterfly instead of white, and turns dark in dark mode.
- Call settings have a Noise cancelling switch. It was always on before, and still is unless you turn it off.
- Call settings have "Keep on top" in Chrome and Edge on a computer: the call goes on in a small window above your other windows.
- The butterfly sits in the middle of its icon.
- Fixed: people's cameras went off and on by themselves in calls. When your camera has to be sent another way, the new picture now runs before the old one stops. When someone's connection moves to another network or is repaired, their last picture and their place stay until it is back.
- Fixed: in a call with one other person your camera could switch the way it is sent again and again, and they lost your picture for a second or two each time.
- Picking another screen sharing quality in the call settings works right away, also while you are sharing. Before, it only counted from the next share.

## 0.22.0

- A file dropped beside a chat no longer makes the browser leave Hearth and open it. Dropped on a chat it is added to your message, as before.
- New icon: a butterfly with four coloured wings, in the browser tab, on the home screen and when you sign in.
- While you share your screen, the share button lets you pick something else without ending the share.
- Voice notes can be turned off in Settings, under Chats. It counts for your account, on every device: the button stays Send, and nobody can send you a voice note. Needs server 1.10.0.
- Tap the microphone in a chat with somebody who has them off and the chat says so. In a group the voice note goes to the others.
- Signing in again no longer puts older settings back. Doodles, HD and the rest stay as you left them in this browser.
- Photos look better: Standard sends them larger (2048 pixels) and with less compression, and an edited photo is compressed once instead of twice.
- Screenshots stay sharp: with HD on they go as they are instead of being turned into a JPEG, and Standard does the same when a JPEG would be no smaller.
- Calls come back quickly when you go from wifi to mobile data or the other way, with a sharp picture. If the line is gone for longer, the call says Reconnecting and keeps trying for ten minutes, where before it ended.
- On a slow connection your camera sends one clearer picture, where before it dropped to a small, blocky one.
- Text on a screen you share stays sharp on a slow connection. Before, it could stay small and blurry long after you stopped scrolling.
- In a call each person's picture has a button that mutes them for you only. With a mouse it shows when you point at the picture; before it was only in that person's menu.

## 0.21.0

- Music and other sound files are no longer shown as voice messages. They have a player with the file's name, a bar you can drag, and Save. In the shared list they are under Files.
- Sound files sent without a type, and .m4a files marked as video, are recognised by their name.
- Playlists, MIDI, Photoshop, TIFF and SVG files, and TypeScript files taken for videos, are shown as files.
- A picture your browser can't draw, such as an iPhone's HEIC, is shown as a file you can save.
- Send files up to 2 GB. Big ones go in pieces, so a connection that drops for a moment no longer loses the file, and you see how far it is. Encrypted chats stay at 200 MB.
- Videos are made smaller in your browser before they are sent: 720p, or 1080p with HD on. A video that wouldn't get smaller goes as it is, and one you cut is made smaller in the same go.

## 0.20.1

- Web links open in your browser again in the first desktop app (Ember 0.5), where a click on one did nothing.
- Sound that is cut off while a call starts or ends no longer counts as a crash.
- When your camera or microphone changes during a call and the new one can't be used, the app says so.

## 0.20.0

- Nudge as often and as fast as you like: no more pause between two of them, and every one counts. A flood no longer slows the page down.
- Two people nudging at the same time keep one line each.
- The nudge button in the message box is just the face, without a circle around it.

## 0.19.1

- The message box matches the other apps: the emoji button has its space, its face smiles with a closed mouth, and the nudge sits in its round button.
- Videos show their first picture in Firefox, in the chat and among the shared things. A click opens them in the viewer.
- A trimmed video plays in Firefox too.
- On a computer, popups open in the middle of the page.

## 0.19.0

- The web app has the Hearth look of the Android and desktop apps: the same colours, icon, sign-in page, chat list, chat, settings and call page. Light, dark and black.
- On a computer each chat opens as a window inside the page. Drag, resize, maximise or put them away. Phones show one screen at a time. Comfortable and compact sizes, and full screen.
- New address: https://hearth.cdsrv.com.
- Message formatting, pinned messages with their history, and search inside a chat.
- Sticker packs and favourites are the ones on your account. GIF search goes through the server.
- One emoji set in every Hearth app: Noto.
- Photo editor (crop, draw, text, hide) and video trimming before sending.
- Everything shared in a chat, by month, with a viewer for photos, videos, PDFs and text.
- Calls: background blur or removal, call settings, a people list, focus or grid, fit or fill.
- Your backup comes back when you sign in, and stays in sync with your other devices.
- Automatic Away, invites, clearing the pinned history, and notifications without the message text.

- A device whose sound will not start no longer counts as a crash of the app. The next tap or key tries the sound again.

## 0.18.25

- The web app is now called Hearth Live Messenger, on every page, in notifications and on the installed icon. Your settings, sign-in and saved stickers stay.

## 0.18.18

- Reading aloud has a voice choice now. Sam is still the default for its nostalgia, but Mary and Mike are one click away in Settings, and they are only used where the device has no voice of its own — a browser with system voices still speaks with those.
- The next sentence is fetched while the current one is playing, so the server voice keeps up with a conversation instead of pausing between every message.

## 0.18.17

- Reading messages aloud now works on Linux desktops as well. Where the system has no speech engine — WebKitGTK can report one, accept a sentence, and never finish it — each sentence falls back to the server's voice instead of stalling the queue, so the next message still follows the current one.

## 0.18.16

- A chat can be read aloud: turn it on in Settings, and incoming messages are spoken in order, each one introduced by who sent it. A message that arrives mid-sentence waits its turn rather than cutting in.

## 0.18.15

- A nudge now scrolls the chat down when you are reading at the bottom, the same way a new message does. It arrives on its own event rather than as a message, so the follow rule never saw it and the nudge sat below the fold. Scrolled up, nothing moves — same rule as everything else.

## 0.18.14

- A name replacement that belongs to exactly one account: no setting, no toggle, nothing stored. It applies to the text you read and to the notice you get, and never to what is stored or sent. Everyone else's client contains the same code and does nothing with it, which is what makes it an easter egg rather than a feature.

## 0.18.13

- The name-replacement toggle is gone. It was a personal joke that should never have been a setting in a shipped client, and removing it is cheaper than explaining it to the next person who finds it in production.

## 0.18.12

- The microphone comes back on its own after another app or the phone dialer takes it. A call that lost the device track while LiveKit still reported the mic as on now republishes it once, after connect and after a reconnect — the same thing the mute/unmute tap was doing by hand. It re-publishes only if the mic was meant to be on, so a deliberate mute stays muted.
- A rename toggle in Settings → Chats, off by default, applied to your own view only: bubbles, quotes, list previews and desktop notices. Stored messages are never rewritten.
- Nudges keep their order when several arrive at once.

## 0.18.11

- A chat can be set to notify you about everything, only when someone names you, or nothing at all — a standing choice, unlike a mute, which is a duration that ends by itself. It applies to the chime, the system notice and the nudge, and it sits under the mute control in chat details.

## 0.18.10

- A chat can be muted until you turn it off, as well as for an hour, eight hours or a week. Older builds read that as unmuted and keep notifying; the strict mute starts here, and a nudge in a muted chat no longer shakes the window or chimes.

## 0.18.9

- A chat can be muted for an hour, eight hours or a week, and unmuted from the same place. A muted chat sends no push and makes no sound or system notice, while its unread count still counts; the row shows a speaker-off icon.
- A group's maker can hand the group to another member. Whoever holds the group is the one who can remove people; leaving still hands it on to the longest-standing member automatically.

## 0.18.8

- The composer no longer paints a horizontal scrollbar in its text field at fractional display scaling. WebKitGTK reports an empty field's width in device pixels there, so the styled scrollbar appeared with nothing to scroll; the field hides horizontal overflow and text wraps instead.
- A clean clone builds again. `npm run build` typechecks the Vite and Playwright configs in their own project with Node types, instead of failing with TS2591 before Vite runs.

## 0.18.7

- A nudge shakes the chat whatever the system's reduced motion setting says, as the desktop app's window shake always did. On Linux WebKitGTK reports reduced motion whenever GTK animations are off (KDE setups), which hid the shake.

## 0.18.6

- The nudge plays the same recording everywhere again, Linux included. It is now a plain .wav that the page reads itself and plays through Web Audio, like the built-in tones, instead of an mp3 handed to the browser's media decoder (on Linux that is GStreamer, the suspected cause of the crash on a nudge). The Linux-only tones from 0.18.5 are gone.
- The chat shakes the same way on every platform again (the Linux-only variant from 0.18.5 is gone). The desktop app moves the whole window wherever the system allows it.

## 0.18.5

- Desktop app on Linux: a nudge crashed the app of both people. The nudge was the only sound played from a file (an mp3, decoded by GStreamer in the Linux webview); on Linux the nudge now uses the built-in tones. The chat shakes again on Linux, moved by position instead of a graphics-card transform.

## 0.18.4

- Nudges in a chat are one line with a count again ("Alex sent a nudge ×5") when the same person nudges within a minute, as in the Android app. Before, every nudge added a line.
- Desktop app: only Windows moves the whole window for a nudge. On Linux that move froze the chat window of the person who nudged and crashed the app of the person nudged; there the chat itself shakes.

## 0.18.3

- A chat in a window of its own (desktop app) no longer stays on "This chat is not available". The window starts empty and its first ask for the chat list could fail or be slow, and nothing asked again. It now shows "Opening this chat…", asks again every few seconds, and after a while offers Try again.

## 0.18.2

- Add an explicit notification permission button and iOS recovery help instead of a disabled blocked-state switch. Refresh permission status after returning from system settings.
- Verify server registration before showing notifications as enabled, provide reconnection for missing registrations, and bound service-worker readiness waits.

## 0.18.1

- Anchor decoded call video to its tile bounds to prevent Safari grid sizing from squeezing the picture into a strip. Cover focus, minimize, restore and landscape with actual video playback tests.
- Fit the whole picture by default, including floating calls. Keep minimized cards within short viewports and prioritize screen shares.

## 0.18.0

- Optional first-launch appearance chooser with theme, accent colours and live preview. Skip restores the default look; existing installations keep their preferences.

## 0.17.1

- Add bounded receiver-only repair when remote speech continues but received audio bytes stop advancing. Silence and local mute choices do not trigger repair; cleanup stops pending recovery after leaving.

## 0.17.0

- Remote microphone and shared-screen audio now have call-owned playback elements, cleaned up when tracks leave and retained while video is minimized. Playback resumes on interaction/return.
- Cancelled connections cannot overwrite a newer call. Server-provided ICE routes are preserved.
- Screen shares and presenter cameras have separate tiles; Focus and Back to grid select the stage. Group tiles are larger. Applies to web, PWA and Hearth Live Messenger desktop.

## 0.16.1

- The chat list beside a chat is narrower: 320 pixels, down from 380, so the chat gets the room.

## 0.16.0

- Screen sharing is much smoother. Sharing used the call library's default, a still-picture mode at 15 frames a second. Share screen now asks how to send it: Gaming (60 frames a second, the frame rate is kept and sharpness gives way on a short line), Everyday (30) or Sharp text (15, keeps the picture sharp), and whether to share sound. The choice is remembered. Measured in the desktop app: 1920 by 1080 at 55 to 57 frames a second in Gaming.
- While you share, a bar at the top says so and has a Stop button. Other people's shared screen has a Full screen button.
- Desktop app: it shares the main screen and says so (the webview has no screen picker).
- Source: the About page links to the web app's own repository, github.com/modnite/ember-web, now public.

## 0.15.1

- Joining or answering a call starts with the camera the way you left it last time (on or off). A video call still starts with it on.

## 0.15.0

- About Hearth Live Messenger (Settings, About): the app and server versions, a check for updates, and links to the source of the Android app, the desktop app and the server. In the desktop app it also shows the app's own version, looks for a newer app on GitHub, and downloads and starts the installer (Windows) or opens the download (Mac and Linux).

## 0.14.1

- Scrollbars look the same everywhere: thin, a rounded thumb in the theme's colour, no track and no arrows, in the desktop app on Windows, Mac and Linux and in browsers. The thumb brightens on hover.

## 0.14.0

- Calls: every other person's tile has a Mute for me button (top left). It silences them for you only and the others still hear them, as in the Android app. Press it again to hear them.

## 0.13.0

- Servers with mirrors: when the server this page came from stops answering, the page moves to a mirror that has taken over, keeping you signed in, and moves back once the main server is serving again. It only moves to a server that also serves this web app.

## 0.12.1

- The New messages button floats over the list again. It sat inside the scrolling list and scrolled away with it, so there was no way back down. A round down button now shows whenever you are scrolled up, and New messages shows when something new arrived.
- The list stays at the newest message while pictures load, instead of ending up short of the bottom.
- Desktop app: nudges shake the window, and switching Chats in their own windows merges or splits the open chat windows.

## 0.12.0

- Desktop app: with chats in their own windows the main window is only the chat list, kept thin, with no empty pane beside it. The sign-in page is narrower.
- Desktop app: the window tells the shell when it has drawn itself, so windows open without a blank flash.

## 0.11.0

* In the Hearth Live Messenger desktop app each chat now opens in a window of its own, so each chat has its own taskbar button. A switch in Settings, Chats in their own windows, turns it off for the one-window look. Right click a chat in the list for Open in its own window. A chat window shows only that chat, takes its name from the chat, and leaves sounds, notices and the unread count to the main window. Nothing changes in a browser.

## 0.10.1

* In the Hearth Live Messenger desktop app, Settings has a Server row and the sign-in page has a Change server link, so the server can be changed without finding the tray menu. Nothing changes in a browser.

## 0.10.0

* Ready for the Hearth Live Messenger desktop app: inside it, new messages, nudges and calls show system notices and flash the taskbar, the unread count goes to the tray icon, and Settings has a Desktop alerts switch in place of the browser push row. In a browser nothing changes.
* The switches have the same measurements as the Android ones: the knob is centred when off, and has equal gaps at the top, bottom and right when on.

## 0.9.0

* Mentions, as in the Android app: typing @ in a group lists its members, narrows as you type, and puts in the name when you pick one. An @ inside an email address does not open the list. A name after @ in a message is highlighted, and yours stands out more. Arrow keys, Enter, Tab and Escape work in the list.
* Shared pictures, files and voice: the chat details have a list of everything shared in the chat, newest first. Pictures and videos in a grid by month, files and voice messages in a list, older ones on request. Sealed pictures open once encryption is set up in this browser.
* Archive from the chat list, as in the Android app: right click a chat, or press and hold on a phone, and choose Archive or Unarchive. No need to open the chat first.
* The picture viewer plays videos, and Escape in it closes only the viewer, not the sheet underneath.
* The sign-in page shows the Hearth Live Messenger speech bubble and flame on its own in the accent colour, no circle or tile around it, as in the Android app.

## 0.8.3

* Nudge answers at once and every time, as in the Android app: your own chat shakes, the phone buzzes and the sound plays when you nudge, with no cool-down that made taps seem to do nothing. The sound is the real nudge recording the Hearth web app and the Android app use, not a beep.
* Message times take the colour of the message text at 60 percent, ticks keep their own colours, and a picture or video sent alone shows its time in a small dark pill on the picture, all as in the Android app.

## 0.8.2

* Nudge lines (and other room notices) sit among the messages by time, as in the Android app. New messages arrive below them instead of above.

## 0.8.1

* The Nudge button is in the top bar on every screen size, for everyone. Voice and video calls share one Call button that opens a small menu, as in the Android app, so the chat name has room.
* Signing in from an installed iPhone app: the sign-in is checked again for a moment if the cookie is slow to arrive, and requests now send cookies the same way the Hearth web app does.

## 0.8.0

* Spacing now matches the Android app: section headings, rows, icon gaps and the profile row use the same sizes in both.
* Version numbers follow the Android app: the last number for small fixes, the middle number for features, improvements and major fixes, the same release for both where they ship together.

## 0.7.0

* Wallpapers work like the big messengers: a flat colour that follows the theme and accent, a switch for doodles, and a dimming slider. Accent colour washes the flat colour. A photo can still be used.
* The doodles are now 84 large icons and 28 small shapes, placed off any grid, with no icon near a copy of itself. The Android app draws the same picture.
* The nudge button uses the same waving hand as the Android app, in the accent colour, instead of an emoji.
* Settings are regrouped: Calls sits next to Chats, GIFs and stickers after it, account and security together, About at the end. Shorter wording. Two columns when the screen is wide and short.

## 0.6.0

* The default wallpaper is a dense scatter in the way of the big messengers: 34 larger outline icons (camera, cup, headphones, umbrella, paw, gift and more) with small dots, rings and sparkles filling every gap. The same picture as in the Android app.

## 0.5.2

* The default wallpaper is jumbled and full: shapes sit off any grid, at different sizes, turned every way, with no empty patches. It repeats only every 1100 pixels.

## 0.5.1

* If a browser signs you in but does not keep the sign-in (iPhone: Block All Cookies, a private tab, or another app's built-in browser), Hearth Live Messenger now says so and says what to change. Before, it showed only "Unauthorized".
* The wallpaper shapes are drawn as clean single strokes: no overlapping petals, no crossing lines.

## 0.5.0

* Signal sticker packs in the Stickers tab: search the public directory by what a pack is about, open a pack, tap a sticker to send it. The pictures come straight from Signal's servers.

## 0.4.1

* The doodle wallpaper has sixteen different shapes (stars, bolts, flowers, moons, notes, bubbles, leaves and more) in a wider repeat.

## 0.4.0

* Messages: a tap or click opens the actions. A long press picks several, with a bar for reply, copy, pin, edit, forward and delete. Swipe right to reply. Pictures and stickers have a forward button beside them.
* Search finds message text as well as chat names, in chats the server can read and, on this device, in sealed chats. A result opens at the message.
* Nudge button (in the attach menu on narrow screens), HD or Standard photo quality, and the six reactions you use most.
* Choose the message sound and the ringtone, or use a file of your own.
* Before a call: choose the microphone, camera and speaker, with a live microphone level.
* More room between bubbles, bolder and closer doodles on the default wallpaper.

## 0.3.0

* Appearance: Black theme for OLED screens, accent colours (nine presets or your own hex) and chat wallpapers (doodles, gradient, dots, plain or your own photo, with dimming), the same as the Android app.
* The GIF and sticker panel says so when the pictures of a service are blocked, and offers to try again.

## 0.2.0

* Emoji are the Apple pictures Hearth uses, in messages, reactions and the picker. Single emoji show large.
* Emoji, GIF and sticker panel under the message box. Favourites are kept in the browser. A sticker can be made from any picture or saved from a chat.
* Online GIFs and stickers from animated emoji, Reactions, Wikimedia, Giphy and Imgur.
* Calls: fit or fill per tile and for all, a scrolling grid for three or more people, tiles with clipped rounded corners, and a minimized call window so chats and people stay reachable.
* Fixed stickers being cropped inside their frame.

## 0.1.0

First release.

* Chats, groups, people, settings.
* Encrypted chats, attachments, voice notes.
* Calls with lobby, ring, screen share, battery warnings.
* Mirror and front camera flip options.
* PWA with push, offline shell and update prompt.
* Crash reports.
