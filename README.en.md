# Workspace manager

[中文](README.md)

Adds a data folder, cross-session memory, linked folders, recent-first ordering, named workspace creation, bulk archiving and safe cleanup to native DSH workspaces — without creating a separate workspace system.

![Workspace manager page: workspace list, bulk actions and filters](docs/preview.png)

## Features

- **Data folder**: a `.dsh/` directory inside each workspace holds its configuration, linked-folder records, workspace memory, history and session index.
- **Workspace memory**: one `MEMORY.md` shared by every session in the workspace. Optional auto-load (first 16,000 characters); optional curation after each completed turn (one extra model call); custom extraction prompt, conflict detection, reload from disk and undo of the last automatic update.
- **Linked folders**: **Link folder…** opens the folder picker directly, then a confirmation row grants the chosen external folder read/write access to the workspace's live sessions. Link several; unlinking never modifies, moves or deletes the original files.
- **Recent-first ordering**: workspaces are ordered by the newest message time among their sessions, and sessions inside a workspace are ordered by time as well. Turning the setting off restores the original order.
- **Create workspace by name**: set a workspace root folder and turn the switch on; DSH's native **Add workspace** then asks for a name and creates a matching folder under the root, registers it and opens the new workspace.
- **Per-workspace configuration**: **Enhanced configuration…** in a workspace's `···` menu opens a panel with Overview, Linked folders, Workspace memory, Sessions and Delete workspace.
- **Session management**: list every session in the workspace and select several for official DSH archiving; running sessions are reported and must be stopped first.
- **Delete workspace**: **Remove from DSH** keeps every file on disk; **Permanently delete workspace folder** first stops and archives sessions, then removes the folder (linked folders are only unlinked). Bulk deletion requires typing a confirmation phrase.
- **Bulk management**: the sidebar **Workspace manager** page supports search, filters, multi-select, bulk data-folder initialization, bulk archiving and bulk permanent deletion.

Automatic memory curation makes one extra model call after each completed turn and uses additional quota. It is off by default; every update keeps a history snapshot that can be reviewed and undone.

## Settings

| Setting | Effect |
| --- | --- |
| Data folder name | Defaults to `.dsh`, inside each workspace |
| Auto-initialize new workspaces | Prepare the data folder as soon as a workspace appears |
| Recently messaged workspaces and sessions first | Order by latest message time; can be turned off |
| Create workspace by name | **Add workspace** asks for a name; requires a workspace root folder |
| Workspace root folder | Parent folder for newly created workspace folders |
| Load workspace memory automatically | New sessions automatically reference the workspace `MEMORY.md` |
| Curate workspace memory automatically | One extra model call per turn to fold conclusions into memory |

## Data folder

```text
<workspace>/
└── .dsh/
    ├── workspace.json       # linked folders, configuration, version
    ├── memory/
    │   ├── MEMORY.md        # workspace memory
    │   └── history/         # automatic memory updates (undoable)
    └── sessions/
        └── index.json       # session membership index
```

DSH's original session logs stay in DSH's own session storage; `sessions/index.json` is only a plugin-maintained index. Disabling the plugin leaves `.dsh/` untouched.

## Install

```sh
dsh plugin --profile <profile> add github:Piean/dsh-workspace-tools
```

Use the actual profile name (`desktop` for DSH Desktop, `web` for the Web host).

In DSH Desktop (Windows / macOS), open **Plugins → Add plugin**, enter `github:Piean/dsh-workspace-tools`; once listed in the market, search `dsh-workspace-tools` for one-click install.

## Requirements

DeepSeek Harness `0.3.0-rc.3` or `0.4.0-rc.1` and compatible versions (Windows / macOS / Linux). Supports the 0.4 workspace environment model by using the default environment's main directory as the workspace root. Pure JavaScript, no runtime dependencies, no build scripts, no platform-native modules.
