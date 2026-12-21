# Workspace manager · detailed guide

This plugin does not create a second workspace system or change DSH's session storage. It adds a fixed **data folder**, durable **workspace memory**, **linked user folders** and **recent-first ordering**; session archiving and workspace deletion still use DSH's own capabilities.

![Single-workspace dialog: overview, linked folders, workspace memory, sessions and delete workspace](preview-workspace.png)

## Getting started

1. Click **Workspace manager** in the left sidebar to see every DSH workspace.
2. Click **Manage…** on any workspace, or choose **Enhanced configuration…** from the workspace `···` menu, to open the single-workspace dialog.
3. The data folder (`.dsh/`) is prepared automatically the first time you open the dialog. All five tabs are then ready to use.

## The single-workspace dialog

### Overview

See the whole workspace at a glance: workspace folder, data folder, memory size, linked-folder count and grant status, total and running sessions, and the last automatic memory curation. Every path can be copied with one click.

### Linked folders

Link user folders outside the workspace — shared-drive material, documentation from another repository — and active sessions in this workspace receive read/write grants for them.

- **Link folder…** opens the folder picker directly; the selected folder then appears in a prefilled confirmation row where the display name can be edited before confirming.
- Linking grants access only; files are never copied or moved.
- Unlinking only revokes the grant. Files in the original folder are never modified or deleted.
- Folders inside the workspace, and folders that contain the workspace, are rejected so grant scopes cannot overlap.

### Workspace memory

Workspace memory is a Markdown block in `MEMORY.md`, shared by every session in the workspace. Once saved, new conversations automatically reference the first 16,000 characters; longer content stays in the file and is never lost.

- **Edit and save** directly in the dialog. Saving performs conflict detection, so a change made elsewhere is reported instead of silently overwritten.
- **Reload from disk** when the file was edited outside the dialog.
- **Undo** the last automatic update, as long as memory has not been changed since.
- **Extraction prompt**: decide how automatic memory curation summarizes, and restore the default rule at any time.

### Sessions

Every session in the workspace is listed with title, creation time, update time and a marker for running sessions. Select several sessions and archive them through **official DSH archiving** in one go, instead of working through the sidebar.

Running sessions must be stopped before archiving; the dialog says so and lets you decide whether to stop them.

### Delete workspace

Two very different removal modes:

| Mode | Workspace folder | Data folder & memory | Linked folders | Session records |
| --- | --- | --- | --- | --- |
| Remove from DSH | kept | kept | kept | kept |
| Permanently delete workspace folder | deleted | deleted | unlinked only | archived first |

Permanent deletion requires typing a confirmation phrase (`DELETE` in English, `永久删除` in Chinese), and bulk deletion first runs a safety check that lists exactly what will be removed.

## Global entry

The **Workspace manager** page puts every workspace in one table: search, filter by initialization state, multi-select, then bulk-initialize data folders, bulk-archive, or bulk-delete permanently. With recent-message ordering enabled, workspaces and sessions with the newest user message appear first.

## Create workspace by name

Choose a **Workspace root folder** in Settings and turn on **Create workspace by name from “Add workspace”**. Clicking DSH's native **Add workspace** (the sidebar ＋ or a workspace picker) then opens a naming dialog instead of the folder chooser. After confirming a name, the plugin creates a matching folder under the root; DSH registers it as a workspace and opens it right away.

- An existing folder with the same name is reported and never overwritten or reused.
- A name cannot contain `\ / : * ? " < > |`, and cannot end with a dot or space.
- Turning the switch off restores DSH's native folder picker.

## Settings

| Setting | Effect |
| --- | --- |
| Data folder name | Defaults to `.dsh`, inside each workspace |
| Auto-initialize new workspaces | Prepare the data folder as soon as a workspace appears |
| Recently messaged workspaces and sessions first | Order both lists by the latest user-message time |
| Create workspace by name | “Add workspace” asks for a name and creates the folder under the root |
| Workspace root folder | Parent folder for newly created workspace folders |
| Load workspace memory automatically | New sessions automatically reference the workspace `MEMORY.md` |
| Curate workspace memory automatically | One extra model call per turn to fold conclusions into memory |

Automatic memory curation consumes model quota and is off by default. When enabled, every update keeps a history entry that can be inspected and undone.

## Where the data lives

```text
<workspace>/
└── .dsh/
    ├── workspace.json      # linked folders, configuration, version
    ├── memory/
    │   ├── MEMORY.md       # workspace memory
    │   └── history/        # automatic memory updates (undoable)
    └── sessions/
        └── index.json      # session membership index kept by the plugin
```

The data folder lives inside the workspace, so it is backed up and moved together with it. DSH's own session logs stay in DSH's session storage; the plugin only indexes and calls into it.

## Safety boundaries

- Linked folders are granted access only; their files are never deleted.
- Archiving uses official DSH archiving and only hides sessions.
- "Remove from DSH" touches nothing on disk.
- Permanent deletion stops and archives sessions first, then deletes the workspace folder; linked external folders are only unlinked.
- A safety check runs before deletion. Workspaces that are busy or in an unusual state are reported with a reason instead of being force-deleted.

## FAQ

**Will it overwrite my existing workspace configuration?**
No. The plugin writes only inside its own data folder. DSH's workspace registry and session storage are untouched.

**Does memory still apply outside the dialog?**
Yes. With "Load workspace memory automatically" enabled, sessions in that workspace start with the contents of `MEMORY.md`.

**What happens to `.dsh/` if I disable the plugin?**
It stays as it is. It is an ordinary folder: delete it, or keep it for other tools.

**Which DSH versions are supported?**
DSH `0.3.0-rc.3` and compatible versions.
