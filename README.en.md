# Workspace manager

[中文](README.md)

Adds a data folder, durable memory, linked folders, recent-first ordering and named workspace creation to native DSH workspaces — without creating a separate workspace system.

![Workspace manager page: workspace list, bulk actions and filters](docs/preview.png)

## Features

- **Per-workspace configuration**: the workspace `···` menu's **Enhanced configuration…** opens a panel for the data folder, linked folders, memory, sessions and deletion.
- **Recent-first ordering**: when enabled, workspaces and their sessions are ordered by the latest session time; turning it off restores the original order.
- **Create workspace by name**: choose a workspace root folder and turn the switch on; clicking DSH's native **Add workspace** now asks for a name and creates a matching folder under that root as a workspace.
- **Bulk management**: the sidebar **Workspace manager** supports search, filters, multi-select, bulk initialization, archiving and permanent deletion.
- **Settings**: data folder name, auto-initialization, memory loading and curation, recent-first ordering, and create workspace by name.

Automatic memory curation makes one extra model call after each completed turn and uses additional quota. Every update keeps a history snapshot that can be reviewed and undone.

## Data folder

The data folder lives inside the workspace and contains:

```text
<workspace>/
└── .dsh/
    ├── workspace.json
    ├── memory/
    │   ├── MEMORY.md
    │   └── history/
    └── sessions/
        └── index.json
```

DSH's original session logs stay in DSH's own session storage. `sessions/index.json` is a plugin-maintained member index.

## Archive and deletion

- **Archive** uses DSH's official archive. It hides sessions only and leaves the workspace, data folder, memory and links unchanged.
- **Remove from DSH** only unregisters the workspace. The folder, data folder, memory and linked folders are kept, and the folder can be added again later.
- **Permanent deletion** first stops and archives sessions, then deletes the workspace folder and everything inside it. Linked user folders are only unlinked; their files are never deleted. Bulk deletion requires a confirmation phrase.

## Install

```sh
dsh plugin --profile web add dsh-workspace-tools
```

Or install straight from this repository:

```sh
dsh plugin --profile web add github:Piean/dsh-workspace-tools
```

In the desktop app, open **Plugins → Add plugin**, enter `dsh-workspace-tools` and install.

## Requirements

DeepSeek Harness `0.3.0-rc.3` or a compatible version. No runtime dependencies and no build scripts.
