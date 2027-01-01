---
title: HomeBrain for Reachy Mini Wireless
description: Secure voice, motion, perception, and managed-update bridge between Reachy Mini Wireless and HomeBrain.
tags:
  - reachy_mini
  - reachy_mini_python_app
---

# HomeBrain for Reachy Mini Wireless

`reachy-homebrain-app` turns a Reachy Mini Wireless into a managed HomeBrain endpoint. The
app runs on the Wireless model's CM4 under the official Reachy Mini app daemon, uses the
auto-detected daemon-owned local camera/audio backend, and maintains one authenticated WebSocket to
HomeBrain. It does not expose an additional web server.

## What the companion implements

- Authenticated voice-device WebSocket with reconnect, heartbeat, status, state, and
  capability reports.
- Local wake-word detection using checksum-verified HomeBrain assets. OpenWakeWord is an
  optional dependency; health reports `unavailable` instead of silently claiming support.
- Reachy microphone audio converted to 16 kHz mono PCM16 with a bounded pre-roll buffer.
- HomeBrain TTS downloaded with the robot device token and played through Reachy's public
  media API. Stop commands invalidate queued or in-flight TTS.
- Allowlisted semantic robot commands: wake, sleep, neutral, stop, look, antennas, body
  yaw, motor mode, emotions, deterministic gestures, face tracking, volume, snapshot, and
  app release. Values are clamped and command IDs are idempotent.
- Camera snapshots captured as transient SDK JPEGs and uploaded directly to HomeBrain
  (maximum 2 MiB). No snapshot is retained locally.
- Debounced presence detection using one low-weight tracker owner. A shared coordinator
  arbitrates presence, configured default tracking, and explicit face tracking.
- Immutable source-only companion updates with content-addressed releases, one-shot boot,
  correlated confirmation, automatic fallback, and durable last-known-good state.

## Sleep and wake

In the conversation app, say “Hey Anna, go to sleep” or “Hey Henry, go to sleep.”
After confirming the name, Reachy checks the full command locally at the end of
speech, so a missing final transcript doesn't prevent sleep.
Use the full phrase even just after a reply to enable this local check.
Reachy plays its native sleep animation, snores for two seconds, and pauses face
tracking, idle movement, and conversation. Outside quiet hours, after the snore, say **“Hey Anna”**
or **“Hey Henry”** and pause. Reachy wakes when the trained detector and local
speech recognizer agree on the same complete greeting. Wait for the robot
to respond before giving a request.

If the short greeting is missed, say **“Hey Anna, wake up”** or
**“Hey Henry, wake up.”** The local speech recognizer can confirm the full
command even if the trained detector missed the name. You can pause for up to
four seconds between the greeting and “wake up.” Saying “wake up” by itself
doesn't select a voice. Sleep checks stay on the robot.

During Personality quiet hours, say **“Hey Anna, wake up”** or **“Hey Henry, wake up”**
to wake a sleeping robot. Both local detectors must agree on the name. Once awake,
use the name for each new request, including follow-ups. The manual Wake button still works.

If the app restarts while Reachy is in the sleep pose with its motors disabled,
it resumes listening locally without repeating the animation or snore.

Reachy prepares the short greeting in the selected voice during the wake movement
and plays it once the motion succeeds and the full clip is ready. Other replies
continue to stream. Tracking and idle motion resume according to the current settings.
Voice wake requires microphone and wake-word access. The **Wake** button on the
HomeBrain Reachy Mini page also works with the microphone off.

## Security and privacy defaults

Configuration is stored at `~/.config/homebrain-reachy/config.json`. The directory is mode
`0700` and the file is mode `0600`. A registration code or claim token is exchanged once at
`POST /api/reachy-mini/activate`; only the resulting device ID/token are retained. Activation,
package, model, TTS, and snapshot requests reject redirects where credentials or payloads
could be forwarded.

The app also reads Reachy's opaque 16-hex-character hardware ID only from the official
loopback daemon endpoint (`GET /api/daemon/hardware-id`). Activation and every authenticated
session bind to that `unitId`. A stored ID mismatch fails closed, preventing a copied config
and device token from silently controlling a different robot.

Status reports also sample the official loopback `GET /api/daemon/status` endpoint without
redirects. Only bounded `daemonVersion`, `wireless`, `simulation`, and `state` fields leave
the robot; local names, IP addresses, daemon errors, and the duplicate hardware ID do not.

Microphone, wake word, camera, snapshots, presence, speech direction, and face tracking are
fail-closed until authenticated HomeBrain settings arrive. Turning the microphone off stops
capture and clears pre-roll. Turning the camera off clears every integration-owned tracker.
Snapshots are rejected before `get_frame_jpeg()` unless both `cameraEnabled` and
`snapshotEnabled` are true. Explicit face tracking requires `cameraEnabled`; stop always
remains available. A physical privacy-disable error latches a reported `privacyFault`, clears
all software capture gates, disconnects without acknowledging the failed config, and rejects
every operation except stop until a later physical OFF retry succeeds.

## Install on Reachy Mini Wireless

Prerequisites:

- The bundled installer pins the stock Reachy Mini SDK to 1.15.1. If a paired
  robot already runs SDK 1.16.0, use the managed companion update in HomeBrain.
  It keeps the robot's existing SDK and audio dependencies in place.
- The official shared app interpreter at `/venvs/apps_venv/bin/python3` (the default).
- A reachable HTTPS HomeBrain URL and one temporary registration or claim credential.

From a checked-out release on Reachy:

```bash
./install.sh \
  --hub-url https://homebrain.example.com \
  --device-id YOUR_DEVICE_ID \
  --claim-token YOUR_ONE_TIME_CLAIM
```

For registration-code onboarding, use `--registration-code` instead of `--claim-token`.
The script is noninteractive and idempotent. It installs the base app first, then attempts
the optional `wakeword` extra; a wake-word dependency failure is reported without removing
the working base integration. Credentials are never printed. Use `./install.sh --help` for
developer `--python`/`--venv`, insecure-development, and update-only options.

The managed app entry-point key is exactly `reachy-homebrain-app`. Start and stop it with the
official Reachy Mini app manager. For a local configuration check that does not contact the
robot:

```bash
/venvs/apps_venv/bin/homebrain-reachy --check-config
```

## Configuration

See `config.example.json`. Required fields are `hub_url` and either a persisted
`device_id`/`device_token` pair or one short-lived bootstrap credential. Plain HTTP/WS is
rejected unless `allow_insecure_http` is explicitly enabled for a trusted development LAN.
`unit_id` is discovered from the loopback Reachy daemon and persisted automatically; do not
copy or hand-edit it.

HomeBrain sends saved robot settings on every authentication and later changes through
`robot_config_update`. The companion applies microphone/camera gates immediately, applies
speaker and microphone volume locally, honors the telemetry interval, stores the configured
default emotion/vision mode, and enables or disables idle wobbling.

## Household profiles

In **HomeBrain → Reachy Mini → Household profiles**, enable face and voice recognition
after the microphone and wake word are enabled. Turn on the camera for enrollment
and door verification. Recognition starts off.
The companion downloads checksum-pinned YuNet, SFace, Silero VAD, and ECAPA models
once and runs them on the robot's existing ONNX Runtime. The stock SDK supplies
the camera frames and microphone audio. For more on the media interface and the
model choices, see the [Reachy Mini SDK](https://huggingface.co/docs/reachy_mini/v1.15.0/SDK/media-architecture)
and [Cheta](https://github.com/Ransom070400/cheta).

1. Create an enrollment code in Household profiles. Choose **Household member** or
   **Administrator linked to my account** and whether to remember conversation preferences.
2. Say the wake phrase followed by “Let me introduce you to [name].” Have the
   person being introduced stand alone in view and give consent by reading the
   six digits after the chime. Once Reachy confirms the code, face the camera
   and talk normally for a couple of sentences after the next chime. If Reachy
   needs a clearer sample, follow its prompt after the next chime.
3. Ask “Who am I?” to check recognition. Stand in good light close enough for a
   clear view of your face and speak naturally.

Reachy identifies each new speaker. It uses a confident voice match first and falls
back to a single visible face. The configured conversation model receives that
speaker’s name and relevant preferences on each turn. One wake phrase opens
the conversation. After each reply, anyone can speak within the 20-second
follow-up window to take a new turn.

HomeBrain
stores encrypted biometric templates and up to 40 short notes per person when
memory is enabled. Notes can come from statements such as “I like birdwatching,”
“Please remember that I prefer short answers,” and “Tell me about the planets.”
Raw enrollment and verification samples stay in memory on the robot. The
companion decodes verification phrases locally using its existing Vosk model.
The normal conversation and speech providers remain configured separately.

Say “Clear my conversation history” to erase your saved notes after a fresh identity check
and a randomly generated spoken phrase. A face-only check also requests
a fresh head movement. Your enrollment stays
available. A HomeBrain admin can remove the entire profile from Household
profiles. Prior HomeBrain backups can still contain older encrypted records.

The Household profiles list shows every identity enrolled on the selected Reachy.
Use **Permissions** beside a person to assign their role, choose the HomeBrain
administrator who approves their requests, and allow locking and unlocking
independently. Saving permissions cancels that person’s pending door request.

A recognized Reachy administrator with the relevant permission can ask to lock
or unlock a named HomeBrain lock. Reachy requires matching face and voice
samples from the same person, asks for a fresh phrase, and presents the exact request in Household profiles for the
linked administrator to approve while signed in. Requests expire after one
minute and cannot be reused. Face and voice models running on the stock camera
and microphones have replay and impersonation limitations. See the
[NIST discussion of biometric authentication and presentation attacks](https://pages.nist.gov/800-63-4/sp800-63b.html#biometrics).

## Wire protocol

The app connects to `/ws/voice-device?deviceId=<id>` and authenticates with its device token.
Canonical robot commands use a nested version-1 envelope:

```json
{
  "type": "robot_command",
  "protocolVersion": 1,
  "command": {
    "id": "command-id",
    "action": "look",
    "parameters": { "direction": "left", "durationMs": 400 },
    "issuedAt": "2026-07-17T12:00:00Z",
    "ttlMs": 5000
  }
}
```

The result has one terminal status (`completed`, `failed`, `cancelled`, or `rejected`). Motion
events are `motion_completed`, `motion_failed`, or `motion_stopped`; non-motion commands do
not emit misleading motion events. Voice and presence events use unprefixed snake case.

A local wake detection does not itself authorize room-audio upload. HomeBrain returns a
short-lived unguessable `captureGrantId` in `wake_word_ack`; the companion uses that exact
value as the audio `sessionId`, echoes it on the start frame, and consumes it once. Missing,
mismatched, replayed, expired, cancelled, or cross-connection grants cannot start capture.

Emergency stop is dispatched independently of long operations. Every HomeBrain motion uses
the official daemon task API (`/api/move/*`), retains its UUID, and is cancelled through
`POST /api/move/stop`; the app waits for daemon confirmation before reporting stop success.
It also calls Reachy's `cancel_move()` for uploaded SDK moves and public
`media.stop_playing()`, cancels queued motions from an older generation, and prevents
downloaded/queued TTS from beginning afterward. Any WebSocket/event failure after a daemon
motion is admitted triggers exact-UUID cancellation; an unconfirmed cancellation preserves
the UUID for another emergency-stop attempt.

## Managed source updates and recovery

The stable launcher is installed through the official app environment. HomeBrain-delivered
updates are source-only and must declare exact compatibility with launcher API 1 and the
stable dependency and launcher-file fingerprints. The launcher fingerprint is derived from
the actual installed stable-file inventory—including the package initializer Python executes
before entry-point selection—so those files cannot be source-updated. Runtime
updates cannot add Python dependencies; such a release reports
`manual_reinstall_required` and must be installed while the app is stopped.

1. `package_stage` downloads an authenticated manifest and every allowlisted file, rejects
   redirects, verifies file size/SHA-256 and the aggregate digest, and commits an immutable
   release under `~/.local/share/homebrain-reachy/releases/<aggregate-sha256>`.
2. Staging records the request but does not change active or pending boot state.
3. `prepare_update` must repeat the same request ID, version, and digest. It durably records a
   pending but not-yet-launchable release, quiesces the robot off the WebSocket event loop,
   and acknowledges only after the configured physical safe policy completes.
4. A separate correlated `release` repeats the prepared identity. The launcher durably marks
   it launchable, acknowledges release, and only then exits for the daemon restart. An abort
   sends exact, idempotent `rollback`/disarm; an expired unreleased prepare is garbage-collected.
5. The launcher marks the attempt before importing any new source, isolates the package
   import path to that release, and re-verifies its complete inventory and owner-only modes.
6. After HomeBrain observes the expected authenticated version/digest, it sends the exact
   correlated `confirm_update`. Only then is the release promoted. Confirmation is
   idempotent so a lost acknowledgement can be retried.
7. A second launch before confirmation automatically abandons pending and returns to the
   last-known-good release (or bundled runtime). `rollback` also clears pending or swaps to
   the previous confirmed release. The verified install receipt represents the bundled
   runtime explicitly, so even the first external update can roll back to the bundle.

Release state changes and commits use an exclusive lock, fsync, and same-filesystem atomic
rename. Stages may reside on another filesystem because they are copied and verified inside
the release filesystem before the final rename. Extra files, symlinks, unsafe modes, altered
files, and incomplete manifests are rejected at every launch.

Every package/status report includes bounded durable reconciliation receipts: the latest
confirmed identity, latest authorized identity and current `launchReady` truth, latest staged
identity, and at most 64 staged request identities. HomeBrain can therefore reconcile lost
stage, release, or confirmation acknowledgements after either side restarts.

## Development and verification

```bash
uv venv .venv --python 3.12
uv pip install --python .venv/bin/python -e '.[test]'
.venv/bin/ruff format --check src tests
.venv/bin/ruff check src tests
.venv/bin/pytest --cov=reachy_homebrain --cov-branch
.venv/bin/python -m build
.venv/bin/reachy-mini-app-assistant check .
```

The unit suite uses SDK-shaped fakes for audio, TTS, camera, tracking, motion cancellation,
update crashes, corruption, concurrency, and import isolation. Hardware acceptance testing
still requires the physical Reachy Mini Wireless: verify microphone channel layout, acoustic
wake thresholds, camera latency, movement limits, speaker volume, and safe stop behavior in
clear space before unattended use.

## Troubleshooting

- **App cannot start:** verify the stock SDK and the official app environment are available and
  `homebrain-reachy --check-config` succeeds.
- **Authentication fails:** reissue onboarding in HomeBrain and rerun `install.sh` with the
  new one-time credential. Never place a device token on the command line.
- **Wake word unavailable:** inspect the reported wake-detector health. Reinstall the
  `wakeword` extra and confirm HomeBrain asset URLs/checksums are valid.
- **No microphone/camera activity:** check the saved robot privacy switches in HomeBrain;
  disabled capture is intentional and local.
- **Update falls back:** inspect HomeBrain update status and the owner-only
  `~/.local/share/homebrain-reachy/release-state.json`; do not edit immutable release files.
  Dependency fingerprint changes require a stopped/manual reinstall.

## Personality and arrival greetings (0.1.28)

In HomeBrain, open Reachy Mini and enable Personality & behavior. Save Reachy settings.
The eight traits guide the local model alongside the existing instructions for each wake phrase.
Expressive idle motion must also be on for head and antenna animation. Short idle movements yield
to conversation, manual motion and stop. Quiet hours suppress idle movements and greetings.
Use a time zone like America/Denver or leave it empty for the robot clock. Equal hours disable quiet time.

The hub keeps only a temporary mood and timestamp per robot, enrollment and voice in memory.
Try “great job”, “act natural” or “who’s the best robot?” after a wake phrase.

Automatic greetings require the conversation app, an active voice, microphone, wake detection,
household recognition, camera and presence detection. Enable Greet familiar faces and choose a
default for each person in Household profiles. A new presence can send a single face embedding
and pose to the paired hub over HTTPS. No frame is uploaded by this feature. A strict single-face
match with a current assignment can receive a short greeting. A continuous presence does not
retrigger it. The per-person cooldown resets when the hub restarts. The greeting does not start
a listening session or authorize any actions. An explicit wake always selects the spoken persona.

## Mirroring, landmarks and reports (0.1.29)

- Enable Mirror yes and no with expressive idle motion, camera and presence detection.
  While visible alone, make a clear nod and return to center, or shake from one side to
  the other. This uses local landmarks without enrollment, face embeddings or video upload.
  Quiet hours, sleep, speaking, thinking, multiple faces and camera privacy suppress mirroring.
  The robot ignores gestures during its response and for three seconds afterward.
  A gesture can never approve a request.
- Add a landmark, set its base angle between −45° and 45°, test it, and save settings.
  Say “Look at the kitchen” or copy the angle into a Rotate body action in Workflow Studio.
  Workflow angles are fixed at edit time. Recalibrate after moving the robot.
- Enable Household reports to ask for a morning or evening briefing, an energy report,
  or device diagnostics. Workflow Studio can schedule the same reports and combine
  gestures, positions, delays and speech with existing triggers and cooldowns. Schedule
  workflows explicitly during desired hours. Personality quiet hours cover autonomous
  behavior, not manually created workflows.
- In the updated iOS and watchOS apps, Reachy Mini lists paired robots. Administrators
  can send spoken text, look and movement requests, or stop robot motion.

## Behavior Studio, reminders and drafts (0.1.30)

Reachy Mini → Behavior Studio saves ordered movement, expression, speech and delay
steps as a manual workflow. Run it or assign triggers in Workflow Studio.

When enabled, “Remind me to order batteries” replaces the recognized speaker's
one encrypted reminder. After at least 30 seconds it is included in the next
ordinary model answer for that voice, excluding control and camera requests.
It is consumed when the hub prepares the answer. Audio delivery is best effort.
“Cancel my reminder” and verified memory clearing remove the reminder.

With voice drafts enabled, a linked administrator can say “Draft a workflow that
turns on the office lights at sunset.” A face and voice match places that text
in Household profiles for the linked administrator for up to ten minutes.
Opening it in Workflow Studio fills in a prompt for review. Only submit after
reading it, as the existing generator can run direct commands.

Explicit enabled names during follow-up listening select their own voice and prompt.

### Live calls

Calls default to off. An administrator can enable **Live calls** on the Reachy Mini
page over HTTPS. The conversation companion must be awake with a configured speech
voice, camera, snapshots, microphone and wake words enabled.

Choose **Call Reachy** to request a session. Reachy announces that the camera and
microphone will be shared, reads four fresh digits using the configured speech
service, then plays a tone. A person within earshot must say “answer” followed by
the digits. The robot checks the response locally. Anyone nearby can answer.
A nod, wake word or previous answer cannot authorize a new session. Say “decline”
or ignore the prompt to refuse.

After acceptance, the browser shows low-frame-rate camera images and plays
room audio. Choose **Unmute my mic** to speak back. Reachy sounds a reminder
every 15 seconds. Say “hang up” near Reachy or use **Hang up** in HomeBrain.
Leaving the tab, changing robot settings, losing the connection or reaching two
minutes ends the session. A new request needs another local answer.

HomeBrain relays the call over HTTPS. Its in-memory buffer holds the latest
JPEG and up to one second of PCM per direction. It does not save a recording.
The call is separate from read-once snapshots and household recognition.
