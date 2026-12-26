# Windows commands

Run these commands from the repository root in PowerShell, or open a command file in this folder. For installation, use [Install Capri.cmd](<../../Install Capri.cmd>). To open the desktop app, use [capri.cmd](../../capri.cmd). A Windows Setup installation also provides shortcuts in `Support`.

| Task                             | Command                                              |
| -------------------------------- | ---------------------------------------------------- |
| Configure the local runtime      | [setup.cmd](setup.cmd)                               |
| Start the local core             | [start.cmd](start.cmd)                               |
| Check running services           | [status.cmd](status.cmd)                             |
| Open a terminal chat             | [chat.cmd](chat.cmd)                                 |
| Stop the core and release models | [stop.cmd](stop.cmd)                                 |
| Prepare speech recognition       | [setup-streaming-asr.cmd](setup-streaming-asr.cmd)   |
| Prepare multilingual speech      | [setup-multilingual.cmd](setup-multilingual.cmd)     |
| Install the request classifier   | [setup-request-router.cmd](setup-request-router.cmd) |
| Prepare voice training           | [setup-voice-training.cmd](setup-voice-training.cmd) |
| Run a voice training command     | [voice.cmd](voice.cmd)                               |
| Configure Spotify                | [setup-spotify.cmd](setup-spotify.cmd)               |
| Control Spotify                  | [spotify.cmd](spotify.cmd)                           |
| Open Character Studio            | [Character Studio 3D.cmd](<Character Studio 3D.cmd>) |
| Export Setup diagnostics         | [Save setup report.cmd](<Save setup report.cmd>)     |

For example, check the status from PowerShell with `.\scripts\windows\status.cmd`. The [installation guide](../../docs/installation.md) covers prerequisites and repair. See [voice training](../../docs/voice-training.md) for voice commands and arguments.
