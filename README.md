# VoraPod

VoraPod is a single-user studio for making a podcast episode in the browser. You record test takes, turn them into a script, generate music and sound effects, arrange everything on a timeline, export one master, and publish a still-image video to YouTube.

The interface is React, TypeScript, and Vite. The API is PHP. Episodes and files are stored with SQLite plus a media folder on disk. There are no user accounts: one password unlocks the app on a device for 14 days, and every device shares the same database for that installation.

Your laptop and the public site do not share data. Recordings you make locally stay local. Recordings you make online stay on the server. A deploy updates the code and leaves the server database where it is.

## Requirements

- Node.js 20 or newer, only on the machine where you develop and deploy
- PHP 8.1 or newer, with PDO SQLite and curl, both locally and on the host
- A PHP host that can write files, if you want to test online. If the host still runs PHP 7.x, API calls return empty HTTP 500 responses. On Netsons/cPanel, set the domain (or this folder) to `ea-php81` or newer in MultiPHP Manager, then redeploy so `.htaccess` can pin PHP 8.1 for this directory.
- An [ElevenLabs](https://elevenlabs.io/) API key for transcription, music, and sound effects
- A YouTube channel and Google OAuth client, only if you publish from the app

The host does not need Node. `npm run bad` runs CI locally, builds the site on your computer, and uploads the result over FTP.

## Install

```bash
npm install
cp .env.example .env
```

`.env` is gitignored. Fill it in before the first run. Generate a long random `APP_SECRET` (for example `openssl rand -hex 32`) and choose an `APP_PASSWORD`. Anyone who knows that password can use the installation.

## Environment variables

Paths such as `data/vorapod.sqlite` are relative to the directory that contains `.env`.

### App

| Variable | Required | Purpose |
|---|---|---|
| `APP_PASSWORD` | Yes | Password shown on the lock screen. |
| `APP_SECRET` | Yes | Signs the 14-day unlock cookie. Keep it private and stable. Changing it logs every device out. |
| `SESSION_TTL_DAYS` | No | How long a device stays unlocked. Default `14`. |
| `APP_BASE_PATH` | For deploy | Public URL path the PHP app and cookie use. `/vorapod/` for `https://example.com/vorapod/`. `/` if the app is the whole domain. |
| `VITE_BASE_PATH` | For deploy | Same path, baked into the static build. Keep it identical to `APP_BASE_PATH`. |
| `DB_PATH` | No | SQLite file. Default `data/vorapod.sqlite`. |
| `MEDIA_PATH` | No | Audio and images. Default `data/media`. |

`npm run dev` forces the base path to `/`, so locally you always open `http://127.0.0.1:5173/` even if `.env` says `/vorapod/`. The values in `.env` are used when you build and deploy.

### FTP (`.env.deploy`)

Used only by `npm run bad`, `npm run deploy`, and `npm run deploy:env`. Copy `.env.deploy.example` to `.env.deploy` if you deploy; leave it out if you only work locally.

| Variable | Purpose |
|---|---|
| `FTP_HOST` | FTP hostname. |
| `FTP_USER` | FTP username. |
| `FTP_PASSWORD` | FTP password. |
| `FTP_REMOTE_DIR` | Directory on the server, such as `/public_html/vorapod` or `/www/studio`. |
| `FTP_PORT` | Usually `21`. |
| `FTP_SECURE` | `true` for FTPS. Set `false` if the host only allows plain FTP. |
| `FTP_TLS_REJECT_UNAUTHORIZED` | Optional. Set `false` when the FTP host is a custom domain but the TLS certificate belongs to the hosting provider. Default `true`. |
| `FTP_PARALLEL` | Optional. Parallel uploads from `1` to `8`. Default `4`. |

The public URL is the domain of that hosting account plus `APP_BASE_PATH`. Example: host files in `/public_html/vorapod`, set both base paths to `/vorapod/`, and the site is `https://example.com/vorapod/`. Another person cloning this repo puts their own host, directory, and path here. Nothing in the code is tied to one domain.

### ElevenLabs

| Variable | Purpose |
|---|---|
| `ELEVENLABS_API_KEY` | Server-side key. The browser never sees it. |

Without this key, recording still saves audio, but transcription and music or sound-effect generation fail with a clear error. The app uses Scribe v3 for speech to text, `music_v2_5` for music, and `eleven_text_to_sound_v3` for sound effects.

### YouTube

| Variable | Purpose |
|---|---|
| `YOUTUBE_CLIENT_ID` | OAuth client id. |
| `YOUTUBE_CLIENT_SECRET` | OAuth client secret. |
| `YOUTUBE_REFRESH_TOKEN` | Refresh token for the channel that should receive uploads. |
| `YOUTUBE_DEFAULT_PRIVACY` | `public`, `unlisted`, or `private`. Default `unlisted`. |
| `YOUTUBE_CATEGORY_ID` | YouTube category. `22` is People & Blogs. |

How to create the token:

1. In Google Cloud, create or choose a project and enable **YouTube Data API v3**.
2. Configure the OAuth consent screen. While the app is unverified, add the Google account that owns the channel as a test user.
3. Create an OAuth client (Desktop or Web) and copy the client id and secret into `.env`.
4. Open the [OAuth Playground](https://developers.google.com/oauthplayground/).
5. Open the gear icon and enable **Use your own OAuth credentials**. Paste the client id and secret. This matters: without it, the playground refresh token expires after a day.
6. Enter the scope `https://www.googleapis.com/auth/youtube.upload`, authorize it, and pick the correct channel if the account has more than one.
7. Exchange the authorization code and copy the refresh token into `YOUTUBE_REFRESH_TOKEN`.

Publishing builds an MP4 of the cover image lasting exactly as long as the master, then uploads that file. A separate thumbnail is attempted and skipped if the channel cannot set one. The default YouTube upload quota is about 100 videos per day. Deleting an episode in VoraPod does not delete the YouTube video.

## Run it locally

```bash
npm run dev
```

Open `http://127.0.0.1:5173/`, enter `APP_PASSWORD`, and create an episode. The first save creates:

- `data/vorapod.sqlite` for episodes, the script, the timeline, and file metadata
- `data/media/` for audio, covers, masters, and videos

Those files stay on disk between sessions. Close the app and open it the next day and the same episodes are there. They are listed in `.gitignore`, so they are not committed and they are not visible on GitHub. Each clone starts empty and creates its own `data/` the first time that person runs the app.

If an older install still has `data/fairpod.sqlite` and the configured `DB_PATH` (default `data/vorapod.sqlite`) is missing, the API renames the old file on first open so existing episodes stay available. Deploy and `deploy:env` also rename a remote `FairPod/` folder to `VoraPod/` when the new path is missing, so online `data/` moves with the site.

`npm run reset:local` deletes only that local `data/` folder. The next launch creates a new empty database. It does not touch a deployed site.

Other local checks:

```bash
npm run ci
npm run typecheck
npm run lint
npm run preview
```

`npm run ci` runs typecheck and lint (same checks as the pre-commit hook and GitHub Actions). `npm run preview` serves the production build at `http://127.0.0.1:4173/` and still uses the local `data/` directory.

## Use the studio

1. **Home.** Open a draft or create an episode. Delete removes that episode and its files from this installation only.
2. **Script.** Record a take. Stopping saves the audio and appends the transcript after two blank lines. You can edit the script by hand. Record a performance while reading the script. Performances are timeline clips and are not transcribed into the script.
3. **Library.** Play or delete takes, performances, music, and sound effects. Add any of them to the timeline.
4. **Generate.** Write a prompt, or record one and let transcription fill the field. Generate music or a sound effect. It shows up in the library.
5. **Timeline.** Reorder clips, trim the start and end, set a level, and pick one equalizer for the whole mix: Flat, Voice boost, Low-cut, or Podcast.
6. **Master.** Export renders the timeline into the single master, downloads a WAV, and stores that master. Exporting again replaces it. Mark ready only after a current master exists.
7. **Publish.** Add a title and a cover. If this episode has no cover, VoraPod copies the cover from the latest ready or published episode. Back to editing returns the episode to draft. Publish to YouTube uploads the still-image video.
8. **Published.** The script and every audio file stay playable. Nothing can be edited.

A refresh while you are not recording or waiting on transcription restores the last saved state. The script, timeline, and equalizer save automatically in the background.

Choose the microphone from the menu on the episode page. Safari on iPhone and iPad only shows device names after you allow microphone access.

## Deploy and test online

1. In `.env`, set `APP_BASE_PATH` and `VITE_BASE_PATH` to the public path.
2. Copy `.env.deploy.example` to `.env.deploy` and fill in the `FTP_*` variables for that host. `.env.deploy` stays on your machine and is not committed.
3. Upload secrets once. This copies `.env` and does not belong in later code deploys:

```bash
npm run deploy:env
```

4. Run CI checks, then build and upload the site:

```bash
npm run bad
```

That command runs `npm run ci`, builds `dist/` with the base path from `.env`, and uploads it over FTP. The upload overwrites application files and leaves the remote `data/` directory and `.env` in place. Later deploys do not erase episodes recorded online. Use `npm run deploy` only if you want to skip the CI gate.

5. Open the public URL, for example `https://example.com/vorapod/`. Enter the same `APP_PASSWORD`. The first online save creates the server database. From then on, that server keeps its own episodes across deploys and across days.

If you move the site to another folder or domain, change `FTP_REMOTE_DIR` in `.env.deploy` and both base path variables in `.env`, run `npm run deploy:env` if the server `.env` should change, then `npm run bad` again.

The PHP process on the host must be allowed to create `data/` next to the site. The build includes a `.user.ini` that requests 512 MB uploads. Some hosts ignore that file. If a long recording fails to save, raise `upload_max_filesize`, `post_max_size`, and `max_execution_time` in the hosting panel.

Local episodes never appear online, and online episodes never appear in local `data/`. To try the real transcription and YouTube flow against production, create the episode on the deployed site.
