# Workspace manager

[中文](README.md)

Enhance native DeepSeek Harness workspaces with a data folder, linked user folders and durable workspace memory — without creating a separate workspace system.

![Workspace manager page: workspace list, bulk actions and filters](docs/preview.png)

## Features

- **Native workspace menu**: every workspace's `···` menu gains **Enhanced configuration…**, opening a single-workspace dialog. Its data folder is prepared automatically the first time the dialog opens, so every tab is ready to use.
  - Overview: workspace path, data folder, session count and linked-folder grant status.
  - Linked folders: link several user folders and grant read/write access to the workspace's live sessions. Unlinking leaves the original files untouched.
  - Workspace memory: edit `MEMORY.md` with conflict detection, undo and reload from disk, plus a configurable memory-extraction prompt.
  - Sessions: list every session in the workspace and select several for DSH's official archive.
  - Delete workspace: either remove it from DSH while keeping all files, or permanently delete the workspace folder.
- **Global entry**: the sidebar **Workspace manager** lists all native DSH workspaces, with search, filters, multi-select, bulk data-folder initialization, bulk archive and bulk permanent deletion. With "Show recently messaged workspaces and sessions first" enabled, lists are ordered by the latest user message.
- **Settings**: data folder name (default `.dsh`), automatic initialization of newly created workspaces, a toggle for sorting recently messaged workspaces and sessions first, automatic memory loading and automatic memory curation.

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
