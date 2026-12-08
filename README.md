Web Brogue
==========

A web[sockets] server for playing the Brogue over the internet.  Brogue is a game for Mac OS X, Windows, and Linux by Brian Walker.  For more information go https://sites.google.com/site/broguegame/.  The server only can be run on a POSIX environment at the moment.

Build Instructions
-----------------------

### Step 1: Get Dependencies ###
Use **Node.js 24 LTS** and **MongoDB 8.0** (latest patch releases).
The repository's `.nvmrc` selects Node 24:

```sh
nvm install
nvm use
```

Install a C++ compiler, `make`, and Python 3 for the `unix-dgram` native module
(on Ubuntu: `sudo apt-get install build-essential python3`).
For local MongoDB, install MongoDB 8.0 or run `docker compose up -d mongo`.
The Compose database is bound to localhost and persists in a named volume.
Alternatively, after installing server dependencies, run `npm run db` in `server`.
This downloads MongoDB 8.0.34 if needed, listens on localhost:27017, and persists
its data in the ignored `server/db/` directory. Leave it running in a separate
terminal; Ctrl+C stops the database without deleting its data. This development
command requires dev dependencies; production uses a separately managed MongoDB.

### Step 2: Get node packages
Navigate to the `server` directory and run `npm ci`. Lockfiles are committed
for reproducible installs. Also run `npm ci` in `scripts/news` if you use the news utility.

Browser libraries are committed in `client/libs`. To regenerate them from the
client lockfile, run `npm ci && npm run build` inside `client`.
The custom autocomplete view and the small paginator adapter are local application code.

### Step 3: Build Brogue Executables ##
The paths to the binaries is stored in `server/config.js`.
Brogue binaries are stored in the `binaries/` directory. Linux ELF binaries are included in the distribution for all supported brogue versions. If there's a new version of a brogue variant, or a replay-breaking change is added to a brogue version without changing the version, create a new variant and add a new brogue binary. This allows old recordings to still work. (Note that a new variant means separate high scores for now.)

The lineage of each brogue version and build instructions is given below. You shouldn't need to follow these unless you're building for a different platform.

* Brogue (1.7.4): `cd brogue` `make web`
* Brogue (1.7.5): `cd brogue-1.7.5` `make web`
* gBrogue: `cd gbrogue` `make -f Makefile.linux web`
* unBrogue: `cd unBrogue` `make web`
* broguePlus: `cd brogueplus` `make web`
* Brogue CE (1.8): Clone `https://github.com/flend/BrogueCE` and checkout branch `tracking/web-brogue`. `make bin/brogue` then copy binary to `binaries/brogue-ce18`
* Brogue CE (1.9): Clone `https://github.com/flend/BrogueCE` and checkout branch `tracking/web-brogue-v193`. `make bin/brogue` then copy binary to `binaries/brogue-ce19-c813284` (or similar filename)
* Brogue CE (1.10): Clone `https://github.com/flend/BrogueCE` and checkout branch `tracking/web-brogue-v110`. `make bin/brogue` then copy binary to `binaries/brogue-ce110` (or similar filename)
* Brogue CE (1.11+): Clone `https://github.com/flend/BrogueCE` and checkout branch `tracking/web-brogue-v1XX`. `make bin/brogue` then copy binary to `binaries/brogue-ce111` (or similar filename). This binary also includes RapidBrogue from v1.5+
* Brogue CE (1.16): Build `tracking/web-brogue-v116` from `flend/BrogueCE` with `make -j4` and copy `bin/brogue` to `binaries/brogue-ce160`. This one binary also supplies Rapid Brogue 1.8.0 and Bullet Brogue 1.3.0 through `--variant`. Keep the binary unstripped: its `-g` symbols are used to diagnose server core dumps.
* Rapid Brogue (v1.4 and earlier): Clone `https://github.com/flend/rapidbrogue` and checkout branch `tracking/rapid-brogue-vXXX`. `make bin/brogue` then copy binary to `binaries/rapid-brogue-vXXX` (or similar filename)

Starting the Server
----------------------------

Starting the server should be as simple as starting up mongoDB and starting the node process.

1. To start the mongodb daemon type `mongod` (this should be started at system init in most cases)
2. To start the server type `npm start` in the `server` directory.

You will probably want to edit `server/config.js` and `client/config.js` to set the ports and the server secret.

If everything is running correctly it should say "Server listening on port XXXX"

Note that you might need root access if you are running on a privileged port (e.g. 80).

Configuration
--------------------------------
Server global configuration variables are defined in `server/config.js`.
`MONGODB_URI` overrides the default `mongodb://127.0.0.1:27017/brogue`;
`PORT` overrides HTTP port 8080; `SESSION_SECRET` overrides the configured token secret.
Keep your existing session secret during migration to preserve saved login tokens.
Authentication work runs in a bounded pool of two worker threads. `config.auth.rateLimit`
defaults to 30 attempts per IP and 10 per IP/username pair per minute, shared across
connections. `trustedProxyAddresses` defaults to loopback proxies; forwarding headers
from other peers are ignored. Set this list to the actual proxy addresses if needed.
Only trust proxies that append or replace `X-Forwarded-For` with the real client address.
Client configuration variables are defined in `client/config.js`.

In particular, make sure to get the client and server to agree on the websocketPort.

Restarting the server
--------------------------------
Live games remain running when their browser disconnects. `config.gameLifecycle`
retains them for 14 days after the last valid player input, checking hourly.
Spectator refreshes and native output do not extend that deadline. Reaping sends
SIGTERM, escalates to SIGKILL after 5 seconds, and retains ownership until the OS
reports an exit. Final score datagrams get a short drain window on process exit.

Fatal socket errors also terminate an owned child instead of discarding its
handle and leaving it running. Startup failures and unexpected child exits close
their sockets, timers, and registry entries. Reaper and escalation messages in
the server log include the PID for operational diagnosis.

A Node restart is different: detached native games can survive, but JavaScript
child handles do not. An interface attached to a process created by an earlier
Node run cannot prove ownership or terminate it through a ChildProcess handle.
External cleanup of those older processes is still required. Do not use a broad
process-name kill command on a live host without first checking ownership and
which games should be retained.

Cycling the server for a new version
--------------------------------
For a deployment managed by Forever, run the following as the same Unix user
that owns the existing Forever process. Paths, process names, and log filenames
below are examples; use the values from your deployment. Leave MongoDB running.

1. Update the checkout on the intended release branch:

   ```bash
   cd /path/to/web-brogue
   git pull --ff-only
   ```

   Activate the project's required Node version using your usual setup. For
   example, if you use nvm, run `nvm use` from the repository root. Check
   `node --version` before continuing.

2. Load the existing production environment into the shell that will start
   Forever. Environment files are ordinary files: Forever does not automatically
   load them. For example, if your trusted environment file is
   `~/.config/web-brogue/environment` and contains Bash-compatible `NAME=value`
   assignments:

   ```bash
   set -a
   source "$HOME/.config/web-brogue/environment"
   set +a
   ```

   `set -a` exports assignments made while sourcing the file, so the new process
   inherits them. `set +a` disables automatic exporting afterward without clearing
   those settings. Continue only if the file loaded successfully.

   Preserve the existing `SESSION_SECRET` to retain login tokens and the existing
   `MONGODB_URI` to connect to the correct production database. Also preserve any
   `BROGUE_CPU_QUOTA_PERCENT` and systemd user environment settings used by the
   CPU limiter. An unset `PORT` defaults to 8080. An unset `MONGODB_URI` defaults
   to the local `brogue` database, which might not be your migrated production
   database. Do not replace existing values with example settings.

   Check presence without printing secret values:

   ```bash
   for name in SESSION_SECRET MONGODB_URI PORT BROGUE_CPU_QUOTA_PERCENT; do
     if [[ -n "${!name}" ]]; then
       printf '%s is set\n' "$name"
     else
       printf '%s is unset\n' "$name"
     fi
   done
   ```

   Resolve any unexpected missing settings before stopping the old server.

3. Identify and stop only the web-brogue entry. For example, if its UID is
   `web-brogue`:

   ```bash
   cd /path/to/web-brogue/server
   forever list
   forever stop web-brogue
   ```

   If dependency manifests changed with the update, run `npm ci --omit=dev`
   from `server` before starting the new process.

4. Optionally clean up old native game processes before restarting Node. Detached
   games can survive a server restart, but the new Node process cannot recover
   ownership of their child-process handles for termination. First review matching
   processes and ownership, for example:

   ```bash
   ps -u "$(id -un)" -o pid,etimes,comm,args | grep -i '[b]rogue'
   ```

   `etimes` is the process age in seconds. On Linux with psmisc's `killall`, the
   historical cleanup command, restricted to the current Unix user, is:

   ```bash
   killall -u "$(id -un)" --older-than 1M -r '.*brogue.*'
   ```

   This sends SIGTERM to matching processes started more than one month ago.
   It measures process age, not inactivity, and can end an old game that someone
   still plays. Skip cleanup for games you want to preserve, or use `kill -TERM`
   with individually reviewed PIDs instead. This cleanup is optional; do not use
   `forever stopall` or an unrestricted process kill as part of a routine release.

5. Start a fresh Forever process from `server`, in the same shell where you loaded
   the environment. For example:

   ```bash
   forever start --uid web-brogue \
     -c "$(command -v node)" \
     --killSignal=SIGTERM \
     -a \
     -l "$HOME/.forever/web-brogue.log" \
     -o "$HOME/.forever/web-brogue-out.log" \
     -e "$HOME/.forever/web-brogue-error.log" \
     server.js
   ```

   The explicit Node path uses the version selected in this shell. SIGTERM lets
   the server close its HTTP, socket, and database connections on subsequent
   stops. A fresh start inherits this shell's exported settings.

6. Verify the new process and check its logs:

   ```bash
   forever list
   tail -n 30 "$HOME/.forever/web-brogue-out.log"
   tail -n 30 "$HOME/.forever/web-brogue-error.log"
   curl -I "http://127.0.0.1:${PORT:-8080}/"
   ```

   Expect a fresh uptime and a new `Server listening on port ...` message, with
   no startup errors. Refresh the website, test login, start a game on the new
   version, and confirm any previous versions retained for the transition are
   still selectable. If the host uses reboot automation, ensure it loads the
   same environment and Node version too.

7. If appropriate, announce the release using the news utility. From `server`,
   in a shell with the same production `MONGODB_URI` exported, for example:

   ```bash
   node ../scripts/news/news.js save 'The new Brogue release is now available. Previous versions remain available during the transition.'
   node ../scripts/news/news.js list all
   ```

   Replace the example story with the actual versions and transition details.
   `save` writes a dated news entry to the configured database; `list all` checks
   the entries afterward. If the utility's dependencies are missing or changed,
   run `npm ci` in `scripts/news` first.

Per-game CPU limit
----------------------------
On Ubuntu 24.04, set `BROGUE_CPU_QUOTA_PERCENT=20` in the environment used to
start Node (including Forever) to cap each newly launched game or replay at 20%
of one CPU core. Without this variable games launch directly. Invalid values
are rejected. Existing games must exit before the cap can apply to them.

One shared shell launcher, `server/scripts/limit-game-cpu.sh`, runs each binary
in its own systemd user scope. Both launch stages use `exec`, preserving the
PID tracked by the reaper. No native source changes or renamed binaries are
needed. A scope setup failure exits the launcher; it never falls back to an
uncapped game.

The app user needs a running systemd user manager and a delegated CPU
controller. Enable lingering with `sudo loginctl enable-linger APP_USER` on
the new droplet. Ensure the startup environment has
`XDG_RUNTIME_DIR=/run/user/UID` and
`DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/UID/bus`, using the app user's UID.
Verify the wrapper as that user before enabling it in production; a process's
cgroup `cpu.max` should read `20000 100000` for a 20% cap. The web server and
MongoDB are outside these per-game scopes.

Tests
----------------------------
Run `npm test` in `server`. By default it starts a temporary MongoDB 8.0.34
process and removes it afterward. The first run downloads the MongoDB binary;
subsequent runs reuse the cached binary. No running database service is needed.
The suite covers APIs, legacy bcrypt password hashes, new registration,
Socket.IO 4 login/token/chat flows, 64-bit seed output, native Unix datagram
communication, and client initialization in a DOM environment. Full browser
canvas rendering and interactive gameplay still need a real-browser check.

To use an existing disposable test database, set `TEST_MONGODB_URI`.
Its database name must end in `_test`; tests delete their fixtures.

Database migration
----------------------------
The tested MongoDB 3.6 export path uses per-collection legacy Extended JSON.
From `server`, set `MIGRATION_MONGODB_URI` to a new empty database and run
`npm run migrate:json -- /path/to/json-export --check-only`, then repeat without
`--check-only` to import and validate it. Current MongoDB Database Tools must be
installed. See [the migration instructions](doc/database-migration.md) for setup,
reports, and final cutover. The script never overwrites an existing database.

### Brogue CE 1.16 transition

CE 1.16 is the client and server default. Rapid Brogue 1.8.0 and Bullet Brogue
1.3.0 are the highlighted variant choices. The previous CE 1.15.1, Rapid 1.7.1,
and Bullet 1.2.1 entries remain selectable during the transition period.
After a few weeks, they can be hidden from new-game selection by setting
`disabled: true` in `client/variantLookup.js`. Keep their server registrations,
binaries, and client lookup entries for existing games, recordings, and scores.

Run `cd server && npx mocha --no-config test/variant-release-test.js` to check
that the menu, server registrations, and binary versions agree without starting
a database. The regular `npm test` suite also includes these checks.
