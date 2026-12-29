window.__ModuleLoader__.load({
  id: 'dsh-workspace-tools',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const NS = 'workspaceManager'
    const PANEL_ID = 'workspace-manager'
    const MAX_MEMORY_BYTES = 128 * 1024
    const DRAFT_CACHE = new Map()
    const DATA_SUBSCRIBERS = new Set()
    let STATE_CACHE = null
    let LAST_SETTINGS = null
    let DATA_EPOCH = 0
    let overlayState = null
    const OVERLAY_SUBSCRIBERS = new Set()

    function emitDataChanged() {
      DATA_EPOCH += 1
      for (const listener of [...DATA_SUBSCRIBERS]) listener(DATA_EPOCH)
    }
    function subscribeData(listener) {
      DATA_SUBSCRIBERS.add(listener)
      return () => { DATA_SUBSCRIBERS.delete(listener) }
    }
    function emitOverlay() { for (const listener of [...OVERLAY_SUBSCRIBERS]) listener(overlayState) }
    function subscribeOverlay(listener) { OVERLAY_SUBSCRIBERS.add(listener); return () => { OVERLAY_SUBSCRIBERS.delete(listener) } }
    function setOverlay(next) { overlayState = next; emitOverlay() }
    function openWorkspaceManager(request) { setOverlay({ kind: 'manager', request }) }
    function returnTarget(tab) {
      return overlayState && overlayState.kind === 'manager'
        ? { kind: 'manager', request: { ...overlayState.request, ...(tab ? { tab } : {}) } }
        : null
    }
    function openDeleteFlow(workspaceIds, onDone, returnTab) { setOverlay({ kind: 'delete', workspaceIds, onDone, returnTo: returnTarget(returnTab) }) }
    function openArchiveFlow(workspaceIds, activeCount, onDone, returnTab) { setOverlay({ kind: 'archive', workspaceIds, activeCount, onDone, returnTo: returnTarget(returnTab) }) }
    function closeOverlay() { setOverlay(null) }

    const en = {
      panel: 'Workspace manager',
      eyebrow: 'Native workspace settings',
      title: 'Workspace manager',
      subtitle: 'Enhance every DSH workspace in place: a configurable data folder, durable memory, linked user folders, official archiving and safe bulk cleanup.',
      refresh: 'Refresh', refreshing: 'Refreshing…', close: 'Close', cancel: 'Cancel', retry: 'Retry', loading: 'Loading…', done: 'Done',
      'tab.workspaces': 'Workspaces', 'tab.settings': 'Settings',
      'menu.open': 'Enhanced configuration…',
      'list.col.workspace': 'Workspace', 'list.col.data': 'Data folder', 'list.col.links': 'Linked folders', 'list.col.sessions': 'Sessions', 'list.col.actions': 'Actions',
      'list.searchPlaceholder': 'Search workspaces by name or path…',
      'filter.all': 'All', 'filter.initialized': 'Initialized', 'filter.uninitialized': 'Not initialized', 'filter.running': 'Running sessions',
      'list.empty': 'No DSH workspaces yet', 'list.emptyHint': 'Create a workspace from the DSH sidebar first, then return here to enhance it.',
      'list.noMatches': 'No workspaces match the current search or filter.',
      'list.selectAll': 'Select all visible workspaces', 'list.select': 'Select {name}',
      'list.manage': 'Manage…', 'list.initialized': 'Initialized', 'list.uninitialized': 'Not initialized',
      'list.linksSummary': '{count}', 'list.linksWarning': '{count} · {missing} unavailable',
      'list.sessionsSummary': '{count}', 'list.activeSessions': '{count} running', 'list.archivedSessions': '{count} archived',
      'list.columnHidden': '—',
      'bulk.selected': '{count} selected', 'bulk.init': 'Initialize data folder', 'bulk.initializing': 'Initializing…',
      'bulk.archive': 'Archive sessions', 'bulk.delete': 'Delete permanently…', 'bulk.clear': 'Clear selection',
      'toast.refreshed': 'Workspaces refreshed.', 'toast.savedSettings': 'Settings saved.', 'toast.inited': 'Data folder initialized for “{name}”.',
      'toast.initResult': 'Initialized {ok} workspace(s){failed}.',
      'toast.linkAdded': 'Linked “{name}”. Live sessions now have access.', 'toast.linkAddedWarning': 'Linked “{name}”, but {count} link permission(s) could not be applied. Check the folder and refresh to retry.', 'toast.linkRemoved': 'Unlinked. The folder and its files were not changed.',
      'toast.initFailedNames': '{count} failed: {names}',
      'toast.memorySaved': 'Workspace memory saved.', 'toast.undoDone': 'The last automatic memory update was undone.',
      'error.network': 'Could not reach the workspace manager service. Check that the plugin is active and try again.',
      'error.request': 'Request failed (HTTP {status}).', 'error.load': 'Could not load workspaces', 'error.pickFailed': 'Could not open the folder picker',
      'error.openFailed': 'Could not open a session for this workspace', 'error.copyFailed': 'Could not copy the path', 'error.operationFailed': 'Operation failed',
      'error.badLinkName': 'The link name is invalid.',
      'error.invalidInfoDir': 'Enter one valid data folder name, such as .dsh.',
      'error.badSettings': 'The settings are invalid.',
      'error.folderRequired': 'Choose a folder first.',
      'error.invalidFolder': 'Enter a complete folder path.',
      'error.folderMissing': 'The folder does not exist. Choose it again.',
      'error.folderUnreadable': 'The folder cannot be accessed. Check the path and permissions.',
      'error.notDirectory': 'The selected path is not a folder.',
      'error.requestTooLarge': 'The request is too large.',
      'error.infoDirConflict': 'The data folder path exists but is not a folder.',
      'error.manifestInvalid': 'The data folder already contains an unrecognized workspace.json. Nothing was changed.',
      'error.workspaceRequired': 'A workspace is required.',
      'error.workspaceNotFound': 'This workspace no longer exists.',
      'error.notInitialized': 'Initialize this workspace’s data folder first.',
      'error.overlappingFolder': 'A linked folder cannot overlap the workspace folder.',
      'error.linkExists': 'This folder is already linked to the workspace.',
      'error.linkNotFound': 'The linked folder was not found.',
      'error.badMemory': 'Workspace memory must be text.',
      'error.memoryConflict': 'Workspace memory changed in another session or window. Reload and review it before saving.',
      'error.noMemoryHistory': 'There is no automatic memory update to undo.',
      'error.memoryUndoConflict': 'Memory changed after the automatic update, so it cannot be undone safely. Review and keep the current content first.',
      'error.selectionRequired': 'Select at least one workspace.',
      'error.sessionRequired': 'Select at least one session.', 'error.sessionNotFound': 'A selected session does not belong to this workspace.', 'error.memoryPromptInvalid': 'The memory extraction prompt must be text of at most 4,000 characters.',
      'error.unknownAction': 'The workspace manager service is not up to date. Restart DSH and try again.',
      'error.deleteConfirmation': 'Type the required confirmation phrase exactly.',
      'error.forbidden': 'Only the workspace owner can perform this action.',
      'error.methodNotAllowed': 'This request method is not allowed.',
      'error.badRequest': 'The request is invalid.',
      'error.archiveFailed': 'Archiving failed.',
      'error.archiveBeforeDeleteFailed': 'Sessions could not be archived, so the workspace folder was not deleted.',
      'error.sessionsActive': 'A session is still running, so it cannot be archived directly.',
      'error.deleteFailed': 'The workspace folder could not be deleted.',
      'error.deleteBlocked': 'A deletion safety check did not pass.',
      'error.unregisterPending': 'The folder was deleted, but DSH could not unregister the workspace. This will be retried.',
      'error.internal': 'The workspace manager encountered an unexpected error.',
      'error.noWorkspaceRoot': 'Choose a workspace root folder in Settings first.',
      'error.workspaceRootMissing': 'The workspace root folder no longer exists. Choose it again in Settings.',
      'error.workspaceRootUnreadable': 'Could not access the workspace root folder. Check its permissions.',
      'error.workspaceRootNotDirectory': 'The workspace root is not a folder. Choose it again in Settings.',
      'error.badWorkspaceName': 'Enter a valid workspace name. It cannot contain \\ / : * ? " < > | or end with a dot or space.',
      'error.workspaceNameExists': 'A folder with that name already exists. Choose another workspace name.',
      'error.workspaceCreateFailed': 'Could not create the workspace folder.',
      'error.invalidWorkspaceRoot': 'Enter a complete workspace root path, or choose a folder.',

      'settings.createTitle': 'Create workspace by name',
      'settings.namedCreateLabel': 'Create workspace by name from “Add workspace”',
      'settings.namedCreateHint': 'When on, clicking DSH’s “Add workspace” opens a naming dialog and creates a matching folder under the workspace root below.',
      'settings.workspaceRootLabel': 'Workspace root folder',
      'settings.workspaceRootHint': 'New workspace folders are created inside this folder. Choose an existing folder.',
      'settings.workspaceRootPick': 'Choose folder…',
      'settings.workspaceRootPicking': 'Choosing…',
      'settings.workspaceRootRequired': 'Choose a workspace root folder before enabling named workspace creation.',
      'settings.workspaceRootInvalid': 'Enter a complete workspace root path.',
      'newWs.title': 'New workspace',
      'newWs.description': 'Enter a workspace name. Its folder will be created under the workspace root and opened right away.',
      'newWs.nameLabel': 'Workspace name',
      'newWs.namePlaceholder': 'e.g. My project',
      'newWs.rootLabel': 'Create inside',
      'newWs.confirm': 'Create workspace',
      'newWs.creating': 'Creating…',
      'newWs.cancel': 'Cancel',
      'newWs.invalidName': 'Enter a valid workspace name.',
      'settings.title': 'Settings', 'settings.subtitle': 'Global defaults for this plugin. Existing initialized workspaces keep their recorded data folder.',
      'settings.storageTitle': 'Workspace data folder', 'settings.storageDesc': 'Each workspace has one data folder inside it. Initialization prepares the items below and keeps any existing files.',
      'settings.infoDirLabel': 'Default folder name', 'settings.infoDirHint': 'A single folder name inside each workspace, for example .dsh. Absolute paths and path separators are not allowed.',
      'settings.infoDirPreview': 'Preview: {path}', 'settings.infoDirNote': 'Changing this name only affects workspaces initialized afterwards. Existing workspaces continue using their recorded folder.',
      'settings.autoInitLabel': 'Initialize newly created workspaces automatically', 'settings.autoInitHint': 'When on, a new workspace gets its data folder right away. When off, the data folder is prepared the first time you open Enhanced configuration for it.',
      'settings.recentTitle': 'Recent activity', 'settings.recentFirstLabel': 'Show recently messaged workspaces and sessions first', 'settings.recentFirstHint': 'When on, workspaces and sessions with the latest user message are moved to the top of their lists.',
      'settings.memoryTitle': 'Workspace memory', 'settings.autoLoadLabel': 'Load workspace memory into sessions',
      'settings.autoLoadHint': 'Lets sessions in this workspace use the first 16,000 characters of memory/MEMORY.md as shared context.',
      'settings.autoBuildLabel': 'Curate workspace memory automatically',
      'settings.autoBuildHint': 'After a completed turn, a background model call condenses durable preferences, facts and decisions into MEMORY.md. Changes are saved under memory/history/ and can be undone.',
      'settings.autoBuildWarning': 'Each completed turn triggers one additional model call and uses your model quota.',
      'settings.unsaved': 'Unsaved changes', 'settings.saved': 'All changes saved', 'settings.save': 'Save settings', 'settings.saving': 'Saving…',
      'settings.unsavedHint': 'Settings changed — click “Save settings” to apply.', 'settings.restartRequired': 'Some settings could not be saved because the running DSH host is still the previous version. Fully quit and reopen DSH, then try again.',
      'settings.invalidName': 'Enter one valid folder name, such as .dsh',
      'modal.tab.overview': 'Overview', 'modal.tab.links': 'Linked folders', 'modal.tab.memory': 'Workspace memory', 'modal.tab.sessions': 'Sessions', 'modal.tab.remove': 'Delete workspace',
      'modal.startSession': 'Start a session', 'modal.opening': 'Opening…',
      'modal.notInitTitle': 'This workspace is not initialized yet', 'modal.notInitDesc': 'Create the data folder below to enable linked folders and workspace memory. Existing files in the workspace stay untouched.',
      'modal.init': 'Initialize data folder', 'modal.initing': 'Initializing…', 'modal.initNote': 'Only these files are created:',
      'overview.workspaceFolder': 'Workspace folder', 'overview.infoDir': 'Data folder', 'overview.copyPath': 'Copy path', 'overview.copied': 'Path copied.',
      'overview.linksSummary': '{count} linked folder(s)', 'overview.sessionsSummary': '{count} session(s)', 'overview.lastAuto': 'Last memory curation: {time}',
      'overview.noAuto': 'No automatic memory curation yet.', 'overview.memorySize': '{bytes} stored', 'overview.openDataFolder': 'Show data folder paths', 'overview.autoMemory': 'Automatic memory curation',
      'dirs.workspaceJson': 'Workspace metadata: linked folders, version and data-folder config', 'dirs.memory': 'Workspace memory: MEMORY.md', 'dirs.history': 'History of automatic memory updates (undoable)', 'dirs.sessions': 'Session index; original session records stay in DSH',
      'detail.granted': 'Linked-folder access is synced for {count} running session(s). Each session’s permission mode still applies.',
      'detail.grantFailed': '{count} link permission(s) could not be applied. Check the folder and refresh to retry.',
      'detail.linkMissing': '{count} linked folder(s) are unavailable. Restore them or unlink them.',
      'detail.notGranted': 'When a session opens in this workspace, all linked folders are granted automatically.',
      'links.title': 'Linked user folders', 'links.description': 'Linked folders stay where they are. Read/write access is granted to every live session of this workspace — add as many as you need.',
      'links.windowsNote': 'Linked-folder write access applies to DSH file actions. Terminal processes keep their own security boundary, and read-only sessions stay read-only.',
      'links.empty': 'No linked folders yet', 'links.emptyHint': 'Link an existing user folder to work with its files without moving them into the workspace folder.',
      'links.available': 'Available', 'links.missing': 'Folder missing', 'links.missingHint': 'Restore the folder at this path, or unlink it. Sessions are not reported as fully granted while it is missing.',
      'links.remove': 'Unlink', 'links.removing': 'Unlinking…', 'links.add': 'Link folder…', 'links.formTitle': 'Link an external folder',
      'links.name': 'Display name (optional)', 'links.namePlaceholder': 'Defaults to the folder name', 'links.path': 'Folder', 'links.pathPlaceholder': 'Choose a folder, or paste its full path',
      'links.pick': 'Choose folder…', 'links.pickBusy': 'Choosing…', 'links.confirm': 'Link folder', 'links.linking': 'Linking…', 'links.cancel': 'Cancel', 'links.pathRequired': 'Choose a folder to link first.',
      'links.notInit': 'Initialize this workspace’s data folder before linking folders.',
      'memory.title': 'Workspace memory', 'memory.description': 'MEMORY.md is shared by every session in this workspace. Saved memory is available to new requests automatically for the first 16,000 characters; longer content stays in the file.',
      'memory.placeholder': 'Record durable preferences, decisions and project facts here…', 'memory.save': 'Save memory', 'memory.saving': 'Saving…',
      'memory.saved': 'Saved', 'memory.unsaved': 'Unsaved changes', 'memory.bytes': '{bytes} / 128 KB', 'memory.autoLimit': 'Auto-load limit: 16,000 characters',
      'memory.discard': 'Discard changes', 'memory.reload': 'Reload from disk', 'memory.reloading': 'Reloading…', 'memory.confirmReload': 'Discard unsaved changes and reload MEMORY.md from disk?',
      'memory.tooLarge': 'Workspace memory cannot exceed 128 KB.', 'memory.loadFailed': 'Could not load workspace memory', 'memory.saveFailed': 'Could not save workspace memory', 'memory.retry': 'Retry loading',
      'memory.undoAuto': 'Undo last automatic update', 'memory.undoing': 'Undoing…', 'memory.confirmUndo': 'Restore MEMORY.md to its content before the last automatic update?',
      'memory.confirmClose': 'You have unsaved workspace memory changes. Discard them and close?', 'memory.closeDiscard': 'Discard and close',
      'memory.autoOn': 'Automatic memory curation is on', 'memory.autoOff': 'Automatic memory curation is off in Settings.', 'memory.autoQueued': 'Memory curation queued…', 'memory.autoRunning': 'Curating workspace memory…',
      'memory.autoFailed': 'Last automatic curation failed: {error}', 'memory.lastAuto': 'Last automatic update: {time} · {session}', 'memory.noAuto': 'No automatic updates recorded yet.',
      'memory.historyNote': 'Automatic updates keep a before-and-after snapshot and can be undone if the memory has not changed since.',
      'memory.promptTitle': 'Memory extraction prompt', 'memory.promptHint': 'Tell the model what is worth remembering long-term in this workspace and what should be left out. Leave empty to use the default rules.', 'memory.promptPlaceholder': 'For example: Keep long-term preferences, project conventions and confirmed decisions. Do not record temporary debugging steps or sensitive information.', 'memory.promptCustom': 'Custom prompt', 'memory.promptDefault': 'Default rules', 'memory.promptUnsaved': 'Unsaved', 'memory.promptSave': 'Save prompt', 'memory.promptSaving': 'Saving…', 'memory.promptSaved': 'Memory extraction prompt saved.', 'memory.promptFailed': 'Could not save the memory extraction prompt', 'memory.promptConfirmClose': 'You have unsaved memory prompt changes. Discard them and close?', 'memory.confirmCloseBoth': 'You have unsaved workspace memory and prompt changes. Discard them and close?',
      'sessions.title': 'Sessions in this workspace', 'sessions.description': 'Choose one or more sessions to archive with DSH’s official archive. Archived sessions remain in DSH and can be restored later.',
      'sessions.selectAll': 'Select all unarchived sessions', 'sessions.select': 'Select {title}', 'sessions.untitled': 'Untitled session', 'sessions.active': 'Running', 'sessions.archived': 'Archived',
      'sessions.archiveSelected': 'Archive selected ({count})', 'sessions.archiving': 'Archiving…', 'sessions.empty': 'No sessions in this workspace yet.', 'sessions.loadFailed': 'Could not load sessions',
      'sessions.archivedDone': 'Archived {count} session(s).', 'sessions.archivedPartial': '{ok} archived, {failed} failed: {details}', 'sessions.noneSelected': 'Select at least one unarchived session.', 'sessions.lastMessage': 'Last message {time}',
      'sessions.activeConfirm': '{count} selected session(s) are still running. Stop and archive them?', 'sessions.archiveTitle': 'Archive selected sessions', 'sessions.noUnarchived': 'All sessions are already archived.', 'sessions.updated': 'Updated {time}', 'sessions.id': 'ID {id}',
      'remove.dshTitle': 'Remove from DSH', 'remove.dshDesc': 'Removes only this workspace from DSH’s workspace list. Its folder, data folder, memory, linked folders and session records are kept.', 'remove.dshButton': 'Remove from DSH…',
      'remove.dshConfirmTitle': 'Remove this workspace from DSH?', 'remove.dshConfirmBody': '“{name}” will leave DSH’s workspace list. Its folder, data folder, memory and linked folders are not deleted, and you can add the folder again later.', 'remove.dshConfirmButton': 'Remove from DSH', 'remove.dshDone': 'Removed “{name}” from DSH. Its folder and files were kept.',
      'remove.permanentTitle': 'Permanently delete workspace folder', 'remove.permanentDesc': 'Deletes the workspace folder and everything inside it. Linked folders are only unlinked; their files are never deleted.', 'remove.permanentButton': 'Permanently delete workspace folder…',
      'archive.title': 'Archive all sessions', 'archive.desc': 'Archive hides sessions in DSH. The workspace, data folder, memory and linked folders stay unchanged.',
      'archive.button': 'Archive all sessions', 'archive.archiving': 'Archiving…', 'archive.activeTitle': 'Running sessions must be stopped first',
      'archive.activeBody': '{count} session(s) in the selected workspace(s) are still running. Archiving can stop them first, then archive them through DSH’s official archive.',
      'archive.stopAndArchive': 'Stop and archive', 'archive.partial': '{ok} workspace(s) succeeded, {failed} failed: {details}',
      'archive.done': 'Archived {sessions} session(s) in {workspaces} workspace(s).', 'archive.failedTitle': 'Archive did not complete', 'archive.none': 'There are no unarchived sessions in the selection.',
      'delete.title': 'Permanently delete workspace folders', 'delete.titleOne': 'Permanently delete this workspace folder?',
      'delete.bulkTitle': 'Permanently delete {count} workspace folders?', 'delete.warning': 'The following workspace folders and everything inside them will be permanently deleted. This cannot be undone.',
      'delete.linksNote': 'Linked user folders are only unlinked. Their files are never deleted.', 'delete.sessionsNote': 'Session records are archived before deletion and are not deleted.',
      'delete.activeNote': '{count} running session(s) will be stopped and archived before deletion.', 'delete.includedLinks': '{count} linked folder(s) will only be unlinked.',
      'delete.confirmLabel': 'Type “{phrase}” to confirm', 'delete.confirmButton': 'Delete permanently', 'delete.deleting': 'Deleting…', 'delete.loading': 'Checking deletion safety…',
      'delete.blockedTitle': 'Some selected workspaces cannot be deleted:', 'delete.blockedHint': 'Close this dialog, deselect the blocked workspaces, and try again.',
      'delete.preflightFailed': 'Could not check deletion safety.', 'delete.summaryDone': 'Deletion finished', 'delete.summarySuccess': '{count} workspace folder(s) permanently deleted and {links} link relation(s) cleared.',
      'delete.summaryPartial': '{ok} deleted, {failed} not completed.', 'delete.failedTitle': 'Not completed',
      'info.autoMemoryStopped': 'Automatic memory curation is disabled', 'info.none': 'None',
    }

    const zh = {
      panel: '工作区管理', eyebrow: '原生工作区配置', title: '增强配置',
      subtitle: '直接配置每一个 DSH 原生工作区：可配置的资料目录、持久记忆、关联用户文件夹、官方归档与安全的批量清理。',
      refresh: '刷新', refreshing: '正在刷新…', close: '关闭', cancel: '取消', retry: '重试', loading: '正在加载…', done: '完成',
      'tab.workspaces': '工作区列表', 'tab.settings': '设置', 'menu.open': '增强配置…',
      'list.col.workspace': '工作区', 'list.col.data': '资料目录', 'list.col.links': '关联文件夹', 'list.col.sessions': '会话', 'list.col.actions': '操作',
      'list.searchPlaceholder': '按工作区名称或路径搜索…', 'filter.all': '全部', 'filter.initialized': '已初始化', 'filter.uninitialized': '未初始化', 'filter.running': '有运行中会话',
      'list.empty': '还没有 DSH 工作区', 'list.emptyHint': '请先在 DSH 侧栏创建工作区，再回到这里进行增强配置。',
      'list.noMatches': '没有符合当前搜索或筛选条件的工作区。', 'list.selectAll': '选择所有可见工作区', 'list.select': '选择 {name}',
      'list.manage': '管理…', 'list.initialized': '已初始化', 'list.uninitialized': '未初始化',
      'list.linksSummary': '{count} 个', 'list.linksWarning': '{count} 个 · {missing} 个不可用', 'list.sessionsSummary': '{count} 个',
      'list.activeSessions': '{count} 个运行中', 'list.archivedSessions': '{count} 个已归档', 'list.columnHidden': '—',
      'bulk.selected': '已选择 {count} 个', 'bulk.init': '初始化资料目录', 'bulk.initializing': '正在初始化…', 'bulk.archive': '归档', 'bulk.delete': '永久删除…', 'bulk.clear': '取消选择',
      'toast.refreshed': '工作区列表已刷新。', 'toast.savedSettings': '设置已保存。', 'toast.inited': '“{name}”的资料目录已初始化。',
      'toast.initResult': '已初始化 {ok} 个工作区{failed}。',
      'toast.initFailedNames': '成功 {ok} 个，失败 {count} 个：{names}',
      'toast.linkAdded': '已关联“{name}”，活动会话现在可以访问该文件夹。', 'toast.linkAddedWarning': '已关联“{name}”，但有 {count} 项关联目录授权未生效，请检查文件夹后刷新重试。', 'toast.linkRemoved': '已取消关联，原文件夹及其中的文件未被修改。',
      'toast.memorySaved': '工作区记忆已保存。', 'toast.undoDone': '已撤销上一次自动记忆更新。',
      'error.network': '无法连接工作区管理服务，请确认插件已启用后重试。', 'error.request': '请求失败（HTTP {status}）。', 'error.load': '无法加载工作区',
      'error.pickFailed': '无法打开文件夹选择器', 'error.openFailed': '无法为该工作区打开会话', 'error.copyFailed': '无法复制路径', 'error.operationFailed': '操作失败',
      'error.badLinkName': '关联名称无效。', 'error.invalidInfoDir': '请输入有效的资料目录名称，例如 .dsh。', 'error.badSettings': '设置格式无效。',
      'error.folderRequired': '请选择一个文件夹。', 'error.invalidFolder': '请输入完整的文件夹路径。', 'error.folderMissing': '文件夹不存在，请重新选择。',
      'error.folderUnreadable': '无法访问该文件夹，请检查路径和权限。', 'error.notDirectory': '所选路径不是文件夹。', 'error.requestTooLarge': '请求内容过大。',
      'error.infoDirConflict': '资料目录路径已存在，但不是文件夹。', 'error.manifestInvalid': '资料目录中已有无法识别的 workspace.json，未做修改。',
      'error.workspaceRequired': '缺少工作区标识。', 'error.workspaceNotFound': '工作区不存在或已移除。', 'error.notInitialized': '请先初始化此工作区的资料目录。',
      'error.overlappingFolder': '关联目录不能位于工作区文件夹内部，也不能包含工作区文件夹。', 'error.linkExists': '该文件夹已经关联到此工作区。',
      'error.linkNotFound': '关联目录不存在。', 'error.badMemory': '工作区记忆内容必须是文本。',
      'error.memoryConflict': '工作区记忆已被其他会话、自动整理或窗口更新。请重新加载并确认内容后再保存。', 'error.noMemoryHistory': '没有可撤销的自动记忆更新。',
      'error.memoryUndoConflict': '自动更新之后记忆又被修改，无法安全撤销。请先查看并保留当前内容。', 'error.selectionRequired': '请至少选择一个工作区。',
      'error.sessionRequired': '请至少选择一个会话。', 'error.sessionNotFound': '所选会话不属于这个工作区。', 'error.memoryPromptInvalid': '记忆抽取提示词必须是文本，且不超过 4,000 个字符。',
      'error.unknownAction': '工作区管理服务尚未加载最新功能，请重启 DSH 后再试。',
      'error.deleteConfirmation': '请输入完全一致的确认文字。', 'error.forbidden': '仅工作区所有者可以执行此操作。', 'error.methodNotAllowed': '不支持此请求方法。',
      'error.badRequest': '请求格式无效。', 'error.archiveFailed': '归档会话失败。', 'error.archiveBeforeDeleteFailed': '归档会话失败，因此未删除工作区文件夹。',
      'error.sessionsActive': '有会话正在运行，不能直接归档。', 'error.deleteFailed': '未能删除工作区文件夹。', 'error.deleteBlocked': '未通过删除安全条件检查。',
      'error.unregisterPending': '文件夹已删除，但注销 DSH 工作区失败，将会重试。', 'error.internal': '工作区管理插件遇到未知错误。',
      'error.noWorkspaceRoot': '请先在设置中选择工作区根目录。',
      'error.workspaceRootMissing': '工作区根目录不存在，请在设置中重新选择。',
      'error.workspaceRootUnreadable': '无法访问工作区根目录，请检查路径和权限。',
      'error.workspaceRootNotDirectory': '工作区根目录不是文件夹，请在设置中重新选择。',
      'error.badWorkspaceName': '请输入有效的工作区名称，不能包含 \\ / : * ? " < > | 等字符，也不能以点或空格结尾。',
      'error.workspaceNameExists': '同名文件夹已存在，请换一个工作区名称。',
      'error.workspaceCreateFailed': '创建工作区文件夹失败。',
      'error.invalidWorkspaceRoot': '请输入完整的工作区根目录路径，或选择一个文件夹。',
      'settings.createTitle': '按名称新建工作区',
      'settings.namedCreateLabel': '“添加工作区”按名称新建',
      'settings.namedCreateHint': '开启后，点击 DSH 的“添加工作区”会弹出命名窗口，直接在下面的根目录下创建同名文件夹并注册为工作区。',
      'settings.workspaceRootLabel': '工作区根目录',
      'settings.workspaceRootHint': '新建的工作区文件夹都会放在这个文件夹下，请选择一个已有文件夹。',
      'settings.workspaceRootPick': '选择文件夹…',
      'settings.workspaceRootPicking': '正在选择…',
      'settings.workspaceRootRequired': '开启“按名称新建工作区”前，请先选择工作区根目录。',
      'settings.workspaceRootInvalid': '请输入完整的工作区根目录路径。',
      'newWs.title': '新建工作区',
      'newWs.description': '输入工作区名称，将在工作区根目录下创建同名文件夹并立即打开它。',
      'newWs.nameLabel': '工作区名称',
      'newWs.namePlaceholder': '例如：我的项目',
      'newWs.rootLabel': '将创建于',
      'newWs.confirm': '创建工作区',
      'newWs.creating': '正在创建…',
      'newWs.cancel': '取消',
      'newWs.invalidName': '请输入有效的工作区名称。',
      'settings.title': '设置', 'settings.subtitle': '此插件的全局默认值。已经初始化的既有工作区继续使用各自记录的资料目录，不会被移动。',
      'settings.storageTitle': '工作区资料目录', 'settings.storageDesc': '每个工作区内有一个资料目录。初始化时会准备下面的内容，已有文件会保留。',
      'settings.infoDirLabel': '默认资料目录名称', 'settings.infoDirHint': '每个工作区内单个文件夹名称，例如 .dsh；不允许绝对路径或路径分隔符。',
      'settings.infoDirPreview': '预览：{path}', 'settings.infoDirNote': '修改名称只影响之后新初始化的资料目录；既有工作区继续使用已记录的目录。',
      'settings.autoInitLabel': '新建工作区时自动初始化资料目录', 'settings.autoInitHint': '开启后，新建工作区会立即准备资料目录；关闭时，会在第一次打开该工作区的“增强配置”时自动准备。',
      'settings.recentTitle': '最近活动', 'settings.recentFirstLabel': '最近发送过消息的工作区和会话排在最前', 'settings.recentFirstHint': '开启后，会按最新一条用户消息的时间，把相关工作区和会话排到列表最前面。',
      'settings.memoryTitle': '工作区记忆', 'settings.autoLoadLabel': '会话自动载入工作区记忆',
      'settings.autoLoadHint': '让该工作区的会话自动参考 memory/MEMORY.md 的前 16,000 个字符。',
      'settings.autoBuildLabel': '自动形成工作区记忆',
      'settings.autoBuildHint': '每轮回答完成后，后台调用模型将长期偏好、项目事实与重要决策整理进 MEMORY.md；自动修改保存在 memory/history/，可回退。',
      'settings.autoBuildWarning': '每轮完成后会额外调用一次模型，并消耗相应额度。',
      'settings.unsaved': '有未保存修改', 'settings.saved': '所有修改已保存', 'settings.save': '保存设置', 'settings.saving': '正在保存…', 'settings.invalidName': '请输入一个有效的文件夹名称，例如 .dsh',
      'settings.unsavedHint': '设置已修改，请点击“保存设置”使其生效。', 'settings.restartRequired': '部分设置未能保存：当前运行的 DSH 仍是旧版本。请完全退出并重新打开 DSH 后再试。',
      'modal.tab.overview': '概览', 'modal.tab.links': '关联文件夹', 'modal.tab.memory': '工作区记忆', 'modal.tab.sessions': '会话管理', 'modal.tab.remove': '删除工作区',
      'modal.startSession': '开始会话', 'modal.opening': '正在打开…', 'modal.notInitTitle': '此工作区尚未初始化资料目录',
      'modal.notInitDesc': '创建下面的资料目录后即可使用关联文件夹与工作区记忆。工作区中已有文件不会受到影响。', 'modal.init': '初始化资料目录', 'modal.initing': '正在初始化…', 'modal.initNote': '只会创建这些文件：',
      'overview.workspaceFolder': '工作区文件夹', 'overview.infoDir': '资料目录', 'overview.copyPath': '复制路径', 'overview.copied': '已复制路径。',
      'overview.linksSummary': '{count} 个关联文件夹', 'overview.sessionsSummary': '{count} 个会话', 'overview.lastAuto': '上次自动整理记忆：{time}',
      'overview.noAuto': '还没有自动整理记忆的记录。', 'overview.memorySize': '已保存 {bytes}', 'overview.openDataFolder': '资料目录内文件', 'overview.autoMemory': '自动记忆整理',
      'dirs.workspaceJson': '工作区信息：关联文件夹、配置与版本', 'dirs.memory': '工作区记忆：MEMORY.md', 'dirs.history': '自动记忆更新记录（可撤销）', 'dirs.sessions': '会话索引；原始会话记录由 DSH 保存',
      'detail.granted': '已为 {count} 个进行中的会话同步关联文件夹访问权限；各会话的权限模式仍会生效',
      'detail.grantFailed': '有 {count} 项关联目录授权未生效，请检查文件夹后刷新重试', 'detail.linkMissing': '有 {count} 个关联文件夹不可用，请恢复原路径或取消关联',
      'detail.notGranted': '打开此工作区的新会话时，会自动为它授予全部关联目录的读写权限。',
      'links.title': '关联的外部文件夹', 'links.description': '关联文件夹保留在原位置。插件会把它们的读写权限授予此工作区的每个活动会话，可按需关联多个文件夹。',
      'links.windowsNote': '关联文件夹的写入权限作用于 DSH 的文件操作；终端进程仍受各自的安全边界限制，只读会话保持只读。',
      'links.empty': '还没有关联外部文件夹', 'links.emptyHint': '关联一个已有的用户文件夹，直接处理其中的文件，而不必把它们移进工作区目录。',
      'links.available': '可用', 'links.missing': '文件夹不存在', 'links.missingHint': '请恢复这个路径下的文件夹，或取消关联。文件夹缺失期间，会话不会被标记为已获得全部授权。',
      'links.remove': '取消关联', 'links.removing': '正在取消…', 'links.add': '关联文件夹…', 'links.formTitle': '关联外部文件夹',
      'links.name': '显示名称（可选）', 'links.namePlaceholder': '留空则使用文件夹名称', 'links.path': '文件夹', 'links.pathPlaceholder': '选择文件夹，或粘贴完整路径',
      'links.pick': '选择文件夹…', 'links.pickBusy': '正在选择…', 'links.confirm': '确认关联', 'links.linking': '正在关联…', 'links.cancel': '取消', 'links.pathRequired': '请先选择要关联的文件夹。',
      'links.notInit': '请先初始化此工作区的资料目录，再关联文件夹。',
      'memory.title': '工作区记忆', 'memory.description': 'MEMORY.md 由此工作区的所有会话共享。保存后，新对话会自动参考记忆的前 16,000 个字符；更长的内容仍保留在文件中。',
      'memory.placeholder': '在这里记录需要长期保留的用户偏好、项目约定、重要事实与决策…', 'memory.save': '保存记忆', 'memory.saving': '正在保存…',
      'memory.saved': '已保存', 'memory.unsaved': '有未保存修改', 'memory.bytes': '{bytes} / 128 KB', 'memory.autoLimit': '自动载入上限：16,000 字符',
      'memory.discard': '撤销修改', 'memory.reload': '从磁盘重新加载', 'memory.reloading': '正在加载…', 'memory.confirmReload': '放弃未保存的修改，并从磁盘重新加载 MEMORY.md？',
      'memory.tooLarge': '工作区记忆不能超过 128 KB。', 'memory.loadFailed': '无法加载工作区记忆', 'memory.saveFailed': '无法保存工作区记忆', 'memory.retry': '重试加载',
      'memory.undoAuto': '撤销上次自动更新', 'memory.undoing': '正在撤销…', 'memory.confirmUndo': '将 MEMORY.md 恢复到上次自动更新之前的内容？',
      'memory.confirmClose': '工作区记忆还有未保存的修改，确定放弃并关闭吗？', 'memory.closeDiscard': '放弃并关闭',
      'memory.autoOn': '自动形成工作区记忆已开启', 'memory.autoOff': '自动形成工作区记忆在设置中关闭。', 'memory.autoQueued': '记忆整理已排队…', 'memory.autoRunning': '正在自动整理工作区记忆…',
      'memory.autoFailed': '上次自动整理失败：{error}', 'memory.lastAuto': '上次自动更新：{time} · {session}', 'memory.noAuto': '还没有自动更新记录。',
      'memory.historyNote': '自动更新会保留更新前后的内容；若之后记忆未被改动，可以安全撤销。',
      'memory.promptTitle': '记忆抽取提示词', 'memory.promptHint': '告诉模型这个工作区里哪些内容值得长期记住、哪些不需要记录。留空时使用默认规则。', 'memory.promptPlaceholder': '例如：只记录我的长期偏好、项目约定和已确认的重要决策；不要记录临时调试过程或敏感信息。', 'memory.promptCustom': '已自定义', 'memory.promptDefault': '默认规则', 'memory.promptUnsaved': '未保存', 'memory.promptSave': '保存提示词', 'memory.promptSaving': '正在保存…', 'memory.promptSaved': '记忆抽取提示词已保存。', 'memory.promptFailed': '无法保存记忆抽取提示词', 'memory.promptConfirmClose': '记忆抽取提示词还有未保存的修改，确定放弃并关闭吗？', 'memory.confirmCloseBoth': '工作区记忆和抽取提示词都有未保存的修改，确定放弃并关闭吗？',
      'sessions.title': '此工作区的会话', 'sessions.description': '可以勾选一个或多个会话，使用 DSH 官方归档。归档后的会话仍保留在 DSH 中，之后可以恢复。',
      'sessions.selectAll': '选择所有未归档会话', 'sessions.select': '选择 {title}', 'sessions.untitled': '未命名会话', 'sessions.active': '进行中', 'sessions.archived': '已归档',
      'sessions.archiveSelected': '归档所选（{count}）', 'sessions.archiving': '正在归档…', 'sessions.empty': '此工作区还没有会话。', 'sessions.loadFailed': '无法加载会话',
      'sessions.archivedDone': '已归档 {count} 个会话。', 'sessions.archivedPartial': '成功归档 {ok} 个，失败 {failed} 个：{details}', 'sessions.noneSelected': '请先选择要归档的会话。', 'sessions.lastMessage': '最近消息 {time}',
      'sessions.activeConfirm': '所选会话中有 {count} 个正在运行。要停止并归档吗？', 'sessions.archiveTitle': '归档所选会话', 'sessions.noUnarchived': '所有会话均已归档。', 'sessions.updated': '更新于 {time}', 'sessions.id': 'ID {id}',
      'remove.dshTitle': '从 DSH 移除工作区', 'remove.dshDesc': '只从 DSH 的工作区列表移除这个工作区。工作区文件夹、资料目录、记忆、关联文件夹和会话记录都会保留。', 'remove.dshButton': '从 DSH 移除…',
      'remove.dshConfirmTitle': '从 DSH 移除这个工作区？', 'remove.dshConfirmBody': '将从 DSH 工作区列表移除“{name}”。工作区文件夹、资料目录、记忆和关联文件夹不会被删除，之后可以重新添加这个文件夹。', 'remove.dshConfirmButton': '从 DSH 移除', 'remove.dshDone': '已从 DSH 移除“{name}”，文件夹和文件均已保留。',
      'remove.permanentTitle': '永久删除工作区文件夹', 'remove.permanentDesc': '删除工作区文件夹及其中的所有内容。关联文件夹只会解除关联，其中的文件绝不会被删除。', 'remove.permanentButton': '永久删除工作区文件夹…',
      'archive.title': '归档所有会话', 'archive.desc': '使用 DSH 官方归档隐藏会话；工作区、资料目录、记忆和关联文件夹保持不变。',
      'archive.button': '归档所有会话', 'archive.archiving': '正在归档…', 'archive.activeTitle': '需要先停止运行中的会话',
      'archive.activeBody': '所选工作区中还有 {count} 个会话正在运行。可以先停止这些会话，再通过 DSH 官方归档隐藏它们。',
      'archive.stopAndArchive': '停止并归档', 'archive.partial': '成功 {ok} 个工作区，失败 {failed} 个：{details}',
      'archive.done': '已在 {workspaces} 个工作区中归档 {sessions} 个会话。', 'archive.failedTitle': '归档未完成', 'archive.none': '所选工作区没有可归档的会话。',
      'delete.title': '永久删除工作区文件夹', 'delete.titleOne': '永久删除这个工作区文件夹？', 'delete.bulkTitle': '永久删除 {count} 个工作区文件夹？',
      'delete.warning': '以下工作区文件夹及其中的所有内容将被永久删除，无法恢复。',
      'delete.linksNote': '已关联的外部文件夹只会解除关联，其中的文件绝不会被删除。', 'delete.sessionsNote': '删除前会归档会话记录，但不会删除会话记录。',
      'delete.activeNote': '其中 {count} 个会话正在运行，删除前会先停止并归档它们。', 'delete.includedLinks': '将会解除 {count} 个关联文件夹的关联关系。',
      'delete.confirmLabel': '输入确认文字“{phrase}”以继续', 'delete.confirmButton': '永久删除', 'delete.deleting': '正在永久删除…', 'delete.loading': '正在检查删除安全条件…',
      'delete.blockedTitle': '以下工作区不能删除：', 'delete.blockedHint': '请关闭此对话框，回到工作区列表取消选择有问题的项后再试。', 'delete.preflightFailed': '无法检查删除安全条件。',
      'delete.summaryDone': '删除流程完成', 'delete.summarySuccess': '已永久删除 {count} 个工作区文件夹，并清除 {links} 个关联关系。',
      'delete.summaryPartial': '成功 {ok} 个，未完成 {failed} 个。', 'delete.failedTitle': '未完成项',
      'info.autoMemoryStopped': '未开启自动形成工作区记忆', 'info.none': '无',
    }

    const LOCALES = { zh, en, ja: en, es: en, fr: en, de: en, ru: en, pt: en }
    const ERROR_KEY_BY_CODE = {
      'workspace-manager/bad-link-name': 'error.badLinkName',
      'workspace-manager/invalid-info-dir': 'error.invalidInfoDir',
      'workspace-manager/bad-settings': 'error.badSettings',
      'workspace-manager/folder-required': 'error.folderRequired',
      'workspace-manager/invalid-folder': 'error.invalidFolder',
      'workspace-manager/folder-missing': 'error.folderMissing',
      'workspace-manager/folder-unreadable': 'error.folderUnreadable',
      'workspace-manager/not-directory': 'error.notDirectory',
      'workspace-manager/request-too-large': 'error.requestTooLarge',
      'workspace-manager/info-dir-conflict': 'error.infoDirConflict',
      'workspace-manager/manifest-invalid': 'error.manifestInvalid',
      'workspace-manager/workspace-required': 'error.workspaceRequired',
      'workspace-manager/workspace-not-found': 'error.workspaceNotFound',
      'workspace-manager/not-initialized': 'error.notInitialized',
      'workspace-manager/overlapping-folder': 'error.overlappingFolder',
      'workspace-manager/link-exists': 'error.linkExists',
      'workspace-manager/link-not-found': 'error.linkNotFound',
      'workspace-manager/bad-memory': 'error.badMemory',
      'workspace-manager/memory-too-large': 'memory.tooLarge',
      'workspace-manager/memory-conflict': 'error.memoryConflict',
      'workspace-manager/no-memory-history': 'error.noMemoryHistory',
      'workspace-manager/memory-undo-conflict': 'error.memoryUndoConflict',
      'workspace-manager/selection-required': 'error.selectionRequired',
      'workspace-manager/session-required': 'error.sessionRequired',
      'workspace-manager/session-not-found': 'error.sessionNotFound',
      'workspace-manager/memory-prompt-invalid': 'error.memoryPromptInvalid',
      'workspace-manager/unknown-action': 'error.unknownAction',
      'workspace-manager/delete-confirmation-required': 'error.deleteConfirmation',
      'workspace-manager/forbidden': 'error.forbidden',
      'workspace-manager/method-not-allowed': 'error.methodNotAllowed',
      'workspace-manager/bad-json': 'error.badRequest',
      'workspace-manager/bad-request': 'error.badRequest',
      'workspace-manager/archive-failed': 'error.archiveFailed',
      'workspace-manager/archive-before-delete-failed': 'error.archiveBeforeDeleteFailed',
      'workspace-manager/sessions-active': 'error.sessionsActive',
      'workspace-manager/delete-failed': 'error.deleteFailed',
      'workspace-manager/delete-blocked': 'error.deleteBlocked',
      'workspace-manager/unregister-pending': 'error.unregisterPending',
      'workspace-manager/internal': 'error.internal',
      'workspace-manager/no-workspace-root': 'error.noWorkspaceRoot',
      'workspace-manager/workspace-root-missing': 'error.workspaceRootMissing',
      'workspace-manager/workspace-root-unreadable': 'error.workspaceRootUnreadable',
      'workspace-manager/workspace-root-not-directory': 'error.workspaceRootNotDirectory',
      'workspace-manager/bad-workspace-name': 'error.badWorkspaceName',
      'workspace-manager/workspace-name-exists': 'error.workspaceNameExists',
      'workspace-manager/workspace-create-failed': 'error.workspaceCreateFailed',
      'workspace-manager/invalid-workspace-root': 'error.invalidWorkspaceRoot',
    }
    let ACTIVE_T = key => key

    async function api(action, payload, signal) {
      const url = new URL('workspace-manager/api', document.baseURI)
      let response
      try {
        response = await fetch(url, {
          method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin',
          body: JSON.stringify({ ...(payload || {}), action }), signal,
        })
      } catch (error) {
        if (error && error.name === 'AbortError') throw error
        throw new Error(en['error.network'])
      }
      let body = null
      try { body = await response.json() } catch { /* non-JSON response */ }
      if (!response.ok || !body || body.ok !== true) {
        const message = (body && body.error && body.error.message) || `HTTP ${response.status}`
        const error = new Error(message)
        error.code = body && body.error && body.error.code
        error.status = response.status
        throw error
      }
      return body.data
    }

    function errorMessage(error) {
      const code = error && typeof error === 'object' ? error.code : undefined
      const key = code && ERROR_KEY_BY_CODE[code]
      if (key) return ACTIVE_T(key)
      return error instanceof Error ? error.message : String(error)
    }
    function itemMessage(item) {
      const key = item && item.code && ERROR_KEY_BY_CODE[item.code]
      return key ? ACTIVE_T(key) : String((item && item.message) || ACTIVE_T('error.operationFailed'))
    }
    function bytesOf(text) { return new TextEncoder().encode(String(text)).length }
    function shortSessionId(value) { return String(value || '').replace(/^session-/, '').slice(0, 8) }
    function validInfoDirName(raw) {
      if (typeof raw !== 'string') return false
      const value = raw.trim()
      if (value === '' || value === '.' || value === '..' || value.length > 64) return false
      if (/[\\/:*?"<>|\u0000-\u001f\u007f]/.test(value) || /[. ]$/.test(value)) return false
      if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(value)) return false
      return true
    }
    function formatTime(value, locale) {
      if (!value) return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value)
      try { return date.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) } catch { return value }
    }

    function Icon({ size = 16, children }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
        style: { flex: 'none', display: 'block' },
      }, children)
    }
    const folderPath = 'M3.5 7.5a2 2 0 0 1 2-2h3.8l2 2h7.2a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z'
    const linkPaths = () => [h('path', { key: 'a', d: 'M10.2 13.8a4 4 0 0 0 5.66 0l2.62-2.62a4 4 0 0 0-5.66-5.66l-1.3 1.3' }), h('path', { key: 'b', d: 'M13.8 10.2a4 4 0 0 0-5.66 0l-2.62 2.62a4 4 0 0 0 5.66 5.66l1.3-1.3' })]
    const FolderGlyph = ({ size = 16 }) => h(Icon, { size }, h('path', { d: folderPath }))
    const LinkGlyph = ({ size = 16 }) => h(Icon, { size }, linkPaths())
    const PlusGlyph = ({ size = 16 }) => h(Icon, { size }, h('path', { d: 'M12 5v14M5 12h14' }))
    const CloseGlyph = ({ size = 16 }) => h(Icon, { size }, h('path', { d: 'M6 6l12 12M18 6 6 18' }))
    const RefreshGlyph = ({ size = 15 }) => h(Icon, { size }, h('path', { d: 'M20 11a8 8 0 0 0-14.6-3.2M4 4v4h4M4 13a8 8 0 0 0 14.6 3.2M20 20v-4h-4' }))
    const TrashGlyph = ({ size = 15 }) => h(Icon, { size }, h('path', { d: 'M4 7h16M9 7V4h6v3M6.5 7l.9 12.5h9.2L17.5 7M10 11v5.5M14 11v5.5' }))
    const CheckGlyph = ({ size = 15 }) => h(Icon, { size }, h('path', { d: 'm5 12.5 4.2 4.2L19 6.8' }))
    const AlertGlyph = ({ size = 16 }) => h(Icon, { size }, h('path', { d: 'M12 3.5 2.8 19.5h18.4zM12 9.5v4.5M12 17h.01' }))
    const BookGlyph = ({ size = 16 }) => h(Icon, { size }, h('path', { d: 'M5.5 5.5a2.5 2.5 0 0 1 2.5-2.5h10.5v15H8a2.5 2.5 0 0 0-2.5 2.5zM5.5 20.5A2.5 2.5 0 0 1 8 18h10.5M9 7h5' }))
    const ArchiveGlyph = ({ size = 16 }) => h(Icon, { size }, h('path', { d: 'M4 8.5h16v10.5H4zM3 4.5h18v4H3zM9 12.5h6' }))
    const CopyGlyph = ({ size = 15 }) => h(Icon, { size }, h('rect', { x: 8.5, y: 8.5, width: 11, height: 11, rx: 2 }), h('path', { d: 'M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2' }))
    const GearGlyph = ({ size = 16 }) => h(Icon, { size }, h('circle', { cx: 12, cy: 12, r: 3 }), h('path', { d: 'M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.7a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.5A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.7a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z' }))
    const HistoryGlyph = ({ size = 16 }) => h(Icon, { size }, h('path', { d: 'M4 12a8 8 0 1 0 2.3-5.6L4 8.5M4 4v4.5h4.5M12 8v4.5l3 1.8' }))

    function WorkspaceManagerPanelIcon({ size = 18 }) {
      return h(Icon, { size }, h('path', { d: folderPath }), h('path', { d: 'M9.4 14.6h1.9a1.8 1.8 0 0 0 2.6-2.6l-.6-.6M14.6 12.4h-1.9a1.8 1.8 0 0 0-2.6 2.6l.6.6' }))
    }
    function WorkspaceMenuIcon() {
      return h(Icon, { size: 16 }, h('path', { d: folderPath }), h('path', { d: 'M9.4 14.6h1.9a1.8 1.8 0 0 0 2.6-2.6l-.6-.6M14.6 12.4h-1.9a1.8 1.8 0 0 0-2.6 2.6l.6.6' }))
    }

    function Button({ variant = 'outline', className = '', busy = false, children, ...rest }) {
      return h('button', { type: 'button', className: `wm-btn wm-btn-${variant}${className ? ` ${className}` : ''}`, ...rest },
        busy && h('span', { className: 'wm-spinner', 'aria-hidden': true }), children)
    }
    function Badge({ tone = '', children }) { return h('span', { className: `wm-badge${tone ? ` wm-badge-${tone}` : ''}` }, children) }
    function Field({ label, htmlFor, children, className = '' }) {
      return h('label', { className: `wm-field ${className}`.trim(), htmlFor }, h('span', { className: 'wm-field-label' }, label), children)
    }
    function Switch({ checked, onChange, disabled, label, hint, warning }) {
      const on = Boolean(checked)
      const toggle = () => { if (!disabled) onChange(!on) }
      return h('div', { className: 'wm-switch-row', onClick: event => { if (event.target.closest('button') === null) toggle() } },
        h('span', { className: 'wm-switch-copy' }, h('span', { className: 'wm-switch-title' }, label), hint && h('span', { className: 'wm-switch-hint' }, hint), warning && h('span', { className: 'wm-switch-warning' }, warning)),
        h('button', { type: 'button', role: 'switch', 'aria-checked': on, 'aria-label': typeof label === 'string' ? label : undefined, className: 'wm-switch-track', disabled, onClick: event => { event.stopPropagation(); toggle() } },
          h('span', { className: 'wm-switch-thumb', 'aria-hidden': true })))
    }

    function useNotice() {
      const [notice, setNotice] = useState(null)
      const timer = useRef(null)
      const clear = () => { if (timer.current !== null) { clearTimeout(timer.current); timer.current = null } }
      useEffect(() => () => { if (timer.current !== null) clearTimeout(timer.current) }, [])
      const notify = useCallback((tone, text) => {
        clear()
        setNotice({ tone, text })
        if (tone === 'error') return
        timer.current = setTimeout(() => { setNotice(null); timer.current = null }, 6000)
      }, [])
      return { notice, notify, dismiss: () => { clear(); setNotice(null) } }
    }

    function NoticeBanner({ notice, onClose, t }) {
      if (notice === null) return null
      return h('div', { className: `wm-toast wm-toast-${notice.tone}`, role: notice.tone === 'error' ? 'alert' : 'status' },
        notice.tone === 'success' ? h(CheckGlyph, { size: 16 }) : notice.tone === 'error' ? h(AlertGlyph, { size: 16 }) : h(LinkGlyph, { size: 16 }),
        h('span', null, notice.text),
        h('button', { type: 'button', className: 'wm-notice-close', 'aria-label': t('close'), onClick: onClose }, '×'))
    }

    function structureLines() {
      return [
        ['workspace.json', 'dirs.workspaceJson'],
        ['memory/MEMORY.md', 'dirs.memory'],
        ['memory/history/', 'dirs.history'],
        ['sessions/index.json', 'dirs.sessions'],
      ]
    }

    const CSS = `
.wm-page { position: relative; height: 100%; min-height: 0; overflow-y: auto; box-sizing: border-box; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); }
.wm-page *, .wm-modal *, .wm-backdrop * { box-sizing: border-box; }
.wm-shell { max-width: 1180px; margin: 0 auto; padding: 34px clamp(18px, 3.2vw, 44px) 56px; }
.wm-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; margin-bottom: 18px; flex-wrap: wrap; }
.wm-eyebrow { display: inline-flex; align-items: center; gap: 7px; margin-bottom: 9px; color: var(--dsw-alias-brand-primary); font-size: 12px; font-weight: 650; letter-spacing: .06em; }
.wm-title { margin: 0; font-size: clamp(23px, 2.3vw, 29px); line-height: 1.22; font-weight: 680; letter-spacing: -.025em; }
.wm-subtitle { margin: 9px 0 0; max-width: 730px; color: var(--dsw-alias-label-secondary); font-size: 13.5px; line-height: 1.65; }
.wm-header-actions { display: flex; align-items: center; gap: 8px; padding-top: 3px; }
.wm-tabs { display: inline-flex; align-items: center; gap: 3px; margin-bottom: 18px; padding: 3px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 11px; background: var(--dsw-alias-bg-layer-1); }
.wm-tab { appearance: none; display: inline-flex; align-items: center; gap: 7px; min-height: 32px; padding: 0 15px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 13px; font-weight: 560; cursor: pointer; }
.wm-tab:hover { color: var(--dsw-alias-label-primary); }
.wm-tab-active { color: var(--dsw-alias-brand-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 38%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, var(--dsw-alias-bg-layer-1)); }
.wm-btn { appearance: none; display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 34px; padding: 0 13px; border: 1px solid transparent; border-radius: var(--dsw-radius-sm, 8px); font: inherit; font-size: 13px; font-weight: 560; line-height: 1; white-space: nowrap; cursor: pointer; transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, opacity 120ms ease; }
.wm-btn:focus-visible, .wm-icon-btn:focus-visible, .wm-tab:focus-visible, .wm-ws-row:focus-visible, .wm-input:focus-visible, .wm-textarea:focus-visible, .wm-switch-track:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.wm-btn:disabled { opacity: .48; cursor: default; }
.wm-btn-primary { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 48%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 15%, var(--dsw-alias-bg-layer-1)); color: var(--dsw-alias-brand-primary); }
.wm-btn-primary:not(:disabled):hover { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 23%, var(--dsw-alias-bg-layer-1)); }
.wm-btn-outline { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.wm-btn-outline:not(:disabled):hover { background: var(--dsw-alias-bg-layer-2); }
.wm-btn-ghost { background: transparent; color: var(--dsw-alias-label-secondary); }
.wm-btn-ghost:not(:disabled):hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.wm-btn-danger { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 36%, var(--dsw-alias-border-l1)); background: transparent; color: var(--dsw-alias-state-error-primary); }
.wm-btn-danger:not(:disabled):hover { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, var(--dsw-alias-bg-layer-1)); }
.wm-btn-sm { min-height: 29px; padding: 0 9px; font-size: 12px; }
.wm-spinner { width: 12px; height: 12px; flex: none; border: 1.6px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: wm-spin .75s linear infinite; }
@keyframes wm-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .wm-spinner { animation-duration: 1.8s; } .wm-btn { transition: none; } }
.wm-notice { position: sticky; top: 12px; z-index: 30; display: flex; align-items: center; gap: 9px; margin: 0 0 16px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; font-size: 13px; line-height: 1.5; background: var(--dsw-alias-bg-overlay); box-shadow: 0 6px 20px color-mix(in srgb, var(--dsw-alias-label-primary) 12%, transparent); }
.wm-notice > span { flex: 1; min-width: 0; }
.wm-notice-success { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 40%, var(--dsw-alias-border-l1)); color: var(--dsw-alias-state-success-primary); }
.wm-notice-error { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 42%, var(--dsw-alias-border-l1)); color: var(--dsw-alias-state-error-primary); }
.wm-notice-info { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 38%, var(--dsw-alias-border-l1)); }
.wm-notice-close { appearance: none; border: 0; background: transparent; color: inherit; opacity: .75; cursor: pointer; font-size: 18px; line-height: 1; padding: 2px 4px; border-radius: 4px; }
.wm-notice-close:hover { opacity: 1; }
.wm-toast-anchor { position: sticky; top: 10px; z-index: 1000; height: 0; }
.wm-toast { position: absolute; top: 10px; left: 50%; transform: translateX(-50%); z-index: 1000; display: flex; align-items: center; gap: 9px; width: max-content; max-width: min(440px, calc(100% - 32px)); margin: 0; padding: 11px 13px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; font-size: 13px; line-height: 1.5; background: var(--dsw-alias-bg-overlay); box-shadow: 0 10px 32px color-mix(in srgb, var(--dsw-alias-label-primary) 22%, transparent); animation: wm-toast-in 160ms ease-out; }
.wm-toast > span { flex: 1; min-width: 0; }
.wm-toast-success { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 48%, var(--dsw-alias-border-l1)); color: var(--dsw-alias-state-success-primary); }
.wm-toast-error { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 48%, var(--dsw-alias-border-l1)); color: var(--dsw-alias-state-error-primary); }
.wm-toast-info { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, var(--dsw-alias-border-l1)); }
@keyframes wm-toast-in { from { opacity: 0; transform: translate(-50%, -8px); } to { opacity: 1; transform: translate(-50%, 0); } }
.wm-panel { border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); }
.wm-state { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 220px; padding: 24px; color: var(--dsw-alias-label-secondary); font-size: 13px; text-align: center; }
.wm-state .wm-btn { margin-top: 12px; }
.wm-state-title { color: var(--dsw-alias-state-error-primary); font-weight: 600; margin-bottom: 4px; }
.wm-badge { display: inline-flex; align-items: center; gap: 4px; flex: none; padding: 2px 7px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 560; line-height: 1.5; letter-spacing: 0; white-space: nowrap; }
.wm-badge-success { color: var(--dsw-alias-state-success-primary); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); }
.wm-badge-warn { color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 13%, transparent); }
.wm-badge-brand { color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent); }
.wm-badge-error { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); }
.wm-input, .wm-textarea, .wm-select { width: 100%; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 1.5; outline: none; transition: border-color 120ms ease, box-shadow 120ms ease; }
.wm-input, .wm-select { height: 34px; padding: 0 10px; }
.wm-select { width: auto; min-width: 130px; cursor: pointer; }
.wm-textarea { display: block; resize: vertical; min-height: 200px; padding: 11px 12px; font-family: ui-monospace, SFMono-Regular, Consolas, "Cascadia Mono", monospace; font-size: 12px; line-height: 1.7; tab-size: 2; }
.wm-input::placeholder, .wm-textarea::placeholder { color: var(--dsw-alias-label-secondary); opacity: .72; }
.wm-input:focus, .wm-textarea:focus, .wm-select:focus { border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent); }
.wm-input:disabled, .wm-textarea:disabled { opacity: .6; }
.wm-folder-box { display: flex; align-items: center; gap: 9px; min-width: 0; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-base); }
.wm-folder-box > svg { flex: none; color: var(--dsw-alias-brand-primary); }
.wm-copy-btn { appearance: none; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 7px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.wm-copy-btn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.wm-copy-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.wm-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; flex: 1 1 180px; }
.wm-field-label { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.4; }
.wm-form-row { display: flex; align-items: flex-end; gap: 8px; flex-wrap: wrap; }
.wm-form-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
.wm-inline-error { margin: 9px 0 0; color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 1.6; }
.wm-path { min-width: 0; overflow-wrap: anywhere; user-select: text; font-family: ui-monospace, SFMono-Regular, Consolas, "Cascadia Mono", monospace; font-size: 11.5px; line-height: 1.55; }
.wm-desc { margin: 0 0 10px; color: var(--dsw-alias-label-secondary); font-size: 12.5px; line-height: 1.7; }
.wm-hint { margin: 7px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.65; }
.wm-section-title { display: flex; align-items: center; gap: 7px; margin: 0; font-size: 15px; line-height: 1.45; font-weight: 650; }
.wm-section-title > svg { color: var(--dsw-alias-brand-primary); }
.wm-workspace-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.wm-search-wrap { position: relative; flex: 1 1 260px; max-width: 440px; }
.wm-search-wrap > svg { position: absolute; left: 11px; top: 9px; color: var(--dsw-alias-label-secondary); pointer-events: none; }
.wm-search-wrap .wm-input { padding-left: 34px; }
.wm-filter-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.wm-filter-chip { appearance: none; min-height: 30px; padding: 0 10px; border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; cursor: pointer; }
.wm-filter-chip:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.wm-filter-chip-active { color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, var(--dsw-alias-bg-layer-1)); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, var(--dsw-alias-border-l1)); }
.wm-bulkbar { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; padding: 9px 11px; border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 35%, var(--dsw-alias-border-l1)); border-radius: 11px; background: var(--dsw-alias-bg-overlay); box-shadow: 0 4px 16px color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent); }
.wm-bulk-count { margin-right: 4px; color: var(--dsw-alias-brand-primary); font-size: 12.5px; font-weight: 620; }
.wm-table { overflow-x: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 13px; background: var(--dsw-alias-bg-layer-1); }
.wm-table-inner { min-width: 850px; }
.wm-table-head, .wm-ws-row { display: grid; grid-template-columns: 38px minmax(260px, 1fr) 120px 108px 128px 94px; align-items: center; column-gap: 10px; padding: 0 14px; }
.wm-table-head { min-height: 38px; border-bottom: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); font-size: 11.5px; font-weight: 620; letter-spacing: .025em; }
.wm-ws-row { min-height: 68px; border-bottom: 1px solid var(--dsw-alias-border-l1); cursor: pointer; }
.wm-ws-row:last-child { border-bottom: 0; }
.wm-ws-row:hover { background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 72%, transparent); }
.wm-checkbox { width: 15px; height: 15px; margin: 0; accent-color: var(--dsw-alias-brand-primary); cursor: pointer; }
.wm-ws-main { display: flex; align-items: center; gap: 10px; min-width: 0; }
.wm-ws-glyph { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 32px; height: 32px; border-radius: 9px; color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, var(--dsw-alias-bg-layer-2)); }
.wm-ws-copy { min-width: 0; flex: 1; }
.wm-ws-name { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 13.5px; font-weight: 620; line-height: 1.45; }
.wm-ws-path { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; margin-top: 2px; color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.45; }
.wm-cell { min-width: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; }
.wm-cell-stack { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; }
.wm-cell-active { color: var(--dsw-alias-state-warn-primary); }
.wm-cell-warn { color: var(--dsw-alias-state-warn-primary); }
.wm-settings { max-width: 860px; display: flex; flex-direction: column; gap: 14px; }
.wm-settings-card { padding: 20px 21px; }
.wm-settings-card > p.wm-desc { margin-top: 7px; }
.wm-settings-grid { display: flex; flex-direction: column; gap: 12px; margin-top: 15px; }
.wm-setting-block { padding: 14px 15px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); }
.wm-info-dir-row { display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap; }
.wm-info-dir-row .wm-field { max-width: 280px; }
.wm-info-dir-row .wm-field-wide { flex: 1 1 360px; max-width: none; }
.wm-preview-chip { display: inline-flex; align-items: center; gap: 6px; min-height: 34px; padding: 0 10px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 8px; color: var(--dsw-alias-label-secondary); font-size: 12px; overflow-wrap: anywhere; }
.wm-preview-chip code { color: var(--dsw-alias-label-primary); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.wm-switch-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; cursor: pointer; }
.wm-switch-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.wm-switch-title { color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 600; line-height: 1.5; }
.wm-switch-hint { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.65; }
.wm-switch-warning { color: var(--dsw-alias-state-warn-primary); font-size: 11.5px; line-height: 1.6; }
.wm-switch-track { position: relative; flex: none; width: 38px; height: 22px; padding: 0; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); cursor: pointer; transition: background-color 140ms ease, border-color 140ms ease; }
.wm-switch-thumb { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-label-secondary); transition: transform 140ms ease, background-color 140ms ease; }
.wm-switch-track[aria-checked="true"] { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, var(--dsw-alias-bg-layer-2)); border-color: var(--dsw-alias-brand-primary); }
.wm-switch-track[aria-checked="true"] .wm-switch-thumb { transform: translateX(16px); background: var(--dsw-alias-brand-primary); }
.wm-switch-track:disabled { opacity: .55; cursor: default; }
.wm-settings-footer { position: sticky; bottom: 10px; z-index: 20; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 4px; padding: 12px 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); box-shadow: 0 8px 26px color-mix(in srgb, var(--dsw-alias-label-primary) 18%, transparent); }
.wm-settings-footer.is-dirty { border-color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 9%, var(--dsw-alias-bg-layer-1)); }
.wm-settings-footer-main { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; min-width: 0; }
.wm-settings-footer-hint { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-state-warn-primary); }
.wm-tab-dot { display: inline-block; width: 6px; height: 6px; margin-left: 5px; border-radius: 50%; background: var(--dsw-alias-state-warn-primary); vertical-align: middle; }
.wm-backdrop { position: fixed; inset: 0; z-index: 1000; pointer-events: auto; display: flex; align-items: center; justify-content: center; padding: 24px; background: color-mix(in srgb, var(--dsw-alias-bg-base) 68%, transparent); backdrop-filter: blur(4px); }
.wm-confirm-layer { z-index: 1100; }
.wm-modal { position: relative; width: min(920px, calc(100vw - 32px)); max-height: min(860px, calc(100vh - 40px)); display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--dsw-alias-border-l2); border-radius: 16px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); box-shadow: 0 24px 70px color-mix(in srgb, var(--dsw-alias-label-primary) 25%, transparent); }
.wm-modal-sm { width: min(620px, calc(100vw - 32px)); }
.wm-modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; padding: 20px 22px 15px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.wm-modal-title-wrap { min-width: 0; }
.wm-modal-eyebrow { display: inline-flex; align-items: center; gap: 6px; margin-bottom: 6px; color: var(--dsw-alias-brand-primary); font-size: 11.5px; font-weight: 620; }
.wm-modal-title { margin: 0; font-size: 20px; line-height: 1.35; font-weight: 660; letter-spacing: -.015em; overflow-wrap: anywhere; }
.wm-modal-path { margin-top: 4px; }
.wm-icon-btn { appearance: none; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.wm-icon-btn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.wm-modal-tabs { display: flex; align-items: center; gap: 3px; padding: 8px 18px 0; border-bottom: 1px solid var(--dsw-alias-border-l1); overflow-x: auto; }
.wm-modal-tab { appearance: none; min-height: 35px; padding: 0 11px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12.5px; font-weight: 560; cursor: pointer; white-space: nowrap; }
.wm-modal-tab:hover { color: var(--dsw-alias-label-primary); }
.wm-modal-tab-active { color: var(--dsw-alias-brand-primary); border-bottom-color: var(--dsw-alias-brand-primary); }
.wm-modal-tab:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.wm-modal-body { min-height: 280px; overflow-y: auto; padding: 18px 22px 22px; }
.wm-modal-footer { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 12px 22px; border-top: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.wm-dialog-body { padding: 18px 22px 21px; overflow-y: auto; }
.wm-dialog-footer { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; padding: 13px 22px; border-top: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.wm-stack { display: flex; flex-direction: column; gap: 14px; }
.wm-info-card { padding: 16px 17px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 11px; background: var(--dsw-alias-bg-layer-1); }
.wm-info-card-title { display: flex; align-items: center; gap: 7px; margin: 0 0 6px; font-size: 13.5px; font-weight: 650; }
.wm-info-card-title > svg { color: var(--dsw-alias-brand-primary); }
.wm-kv { display: grid; grid-template-columns: 115px minmax(0, 1fr); gap: 8px 12px; align-items: start; font-size: 12.5px; line-height: 1.6; }
.wm-kv dt { color: var(--dsw-alias-label-secondary); }
.wm-kv dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.wm-structure { margin: 11px 0 0; padding: 12px 13px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-base); }
.wm-structure-row { display: grid; grid-template-columns: minmax(150px, 210px) minmax(0, 1fr); gap: 10px; padding: 5px 0; font-size: 12px; line-height: 1.55; }
.wm-structure-row code { color: var(--dsw-alias-label-primary); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.wm-structure-row span { color: var(--dsw-alias-label-secondary); }
.wm-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 330px; padding: 34px 24px; text-align: center; }
.wm-empty .wm-big-glyph { display: inline-flex; align-items: center; justify-content: center; width: 52px; height: 52px; margin-bottom: 15px; border-radius: 15px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-brand-primary); }
.wm-empty h2 { margin: 0 0 7px; font-size: 16px; font-weight: 650; }
.wm-empty p { max-width: 420px; margin: 0 0 17px; color: var(--dsw-alias-label-secondary); font-size: 12.5px; line-height: 1.7; }
.wm-section { padding: 17px 18px 19px; }
.wm-section-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
.wm-link-list { display: flex; flex-direction: column; gap: 7px; }
.wm-link-row { display: flex; align-items: flex-start; gap: 10px; padding: 10px 11px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); }
.wm-link-glyph { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 28px; height: 28px; border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, var(--dsw-alias-bg-layer-1)); color: var(--dsw-alias-brand-primary); }
.wm-link-copy { flex: 1; min-width: 0; }
.wm-link-name { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; font-size: 13px; font-weight: 600; line-height: 1.5; }
.wm-link-path { margin-top: 2px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.wm-link-missing-hint { margin-top: 4px; color: var(--dsw-alias-state-warn-primary); font-size: 12px; line-height: 1.55; }
.wm-link-side { display: flex; align-items: center; gap: 5px; flex: none; padding-top: 1px; }
.wm-subpanel { margin-top: 12px; padding: 13px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 11px; background: var(--dsw-alias-bg-base); }
.wm-subpanel-title { margin: 0 0 10px; font-size: 12.5px; font-weight: 620; }
.wm-empty-inline { display: flex; align-items: flex-start; gap: 11px; padding: 14px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 10px; color: var(--dsw-alias-label-secondary); background: color-mix(in srgb, var(--dsw-alias-bg-base) 55%, transparent); }
.wm-empty-inline > svg { margin-top: 2px; }
.wm-empty-inline strong { display: block; margin-bottom: 3px; color: var(--dsw-alias-label-primary); font-size: 12.5px; font-weight: 600; }
.wm-empty-inline p { margin: 0; font-size: 12px; line-height: 1.65; }
.wm-grant-line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 4px 0 10px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.6; }
.wm-memory-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.6; }
.wm-memory-footer { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: 9px; }
.wm-memory-count { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.wm-memory-limit { display: block; margin-top: 2px; color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.5; }
.wm-memory-error { padding: 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 38%, var(--dsw-alias-border-l1)); border-radius: 9px; color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 1.6; }
.wm-memory-error .wm-btn { margin-top: 8px; }
.wm-auto-status { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin: 3px 0 10px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.6; }
.wm-auto-error { color: var(--dsw-alias-state-warn-primary); }
.wm-prompt-box { padding: 11px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); }
.wm-prompt-summary { display: flex; align-items: center; justify-content: space-between; gap: 10px; cursor: pointer; color: var(--dsw-alias-label-primary); font-size: 12.5px; font-weight: 620; }
.wm-prompt-heading { display: inline-flex; align-items: center; gap: 6px; }
.wm-prompt-textarea { min-height: 120px; margin-top: 8px; font-family: inherit; font-size: 12.5px; }
.wm-session-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
.wm-session-head .wm-form-actions { justify-content: flex-start; }
.wm-session-list { border: 1px solid var(--dsw-alias-border-l1); border-radius: 11px; overflow: hidden auto; background: var(--dsw-alias-bg-layer-1); max-height: 410px; }
.wm-session-row { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); cursor: pointer; }
.wm-session-row:last-child { border-bottom: 0; }
.wm-session-row:hover { background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 60%, transparent); }
.wm-session-row-head { align-items: center; padding-top: 8px; padding-bottom: 8px; background: var(--dsw-alias-bg-layer-2); cursor: default; }
.wm-session-row-head:hover { background: var(--dsw-alias-bg-layer-2); }
.wm-session-row-archived { opacity: .66; cursor: default; }
.wm-session-row-selected { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 7%, transparent); }
.wm-session-heading { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.wm-session-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1; }
.wm-session-title-line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
.wm-session-title { font-size: 13px; font-weight: 600; line-height: 1.5; overflow-wrap: anywhere; }
.wm-session-meta { color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.5; overflow-wrap: anywhere; }
.wm-danger-zone { padding: 16px 18px; border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 32%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 4%, var(--dsw-alias-bg-layer-1)); }
.wm-danger-zone h3 { display: flex; align-items: center; gap: 7px; margin: 0 0 5px; color: var(--dsw-alias-state-error-primary); font-size: 13.5px; font-weight: 650; }
.wm-danger-zone p { margin: 0 0 11px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.7; }
.wm-archive-box { padding: 14px 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 11px; background: var(--dsw-alias-bg-layer-1); }
.wm-archive-box h3 { display: flex; align-items: center; gap: 7px; margin: 0 0 6px; font-size: 13.5px; font-weight: 650; }
.wm-danger-list { margin: 10px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 7px; }
.wm-danger-item { padding: 9px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); display: flex; align-items: flex-start; gap: 8px; }
.wm-danger-item-copy { min-width: 0; flex: 1; }
.wm-danger-item-name { font-size: 12.5px; font-weight: 620; line-height: 1.5; }
.wm-danger-item-reason { margin-top: 3px; color: var(--dsw-alias-state-error-primary); font-size: 11.5px; line-height: 1.55; }
.wm-danger-item-meta { margin-top: 3px; color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.55; }
.wm-warning-box { padding: 11px 12px; margin: 10px 0; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 35%, var(--dsw-alias-border-l1)); border-radius: 9px; background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 6%, var(--dsw-alias-bg-base)); color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 1.65; }
.wm-warning-soft { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 35%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, var(--dsw-alias-bg-base)); }
.wm-result-list { margin: 10px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; }
.wm-result-item { padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); font-size: 12px; line-height: 1.6; }
.wm-result-ok { color: var(--dsw-alias-state-success-primary); }
.wm-result-fail { color: var(--dsw-alias-state-error-primary); }
.wm-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (max-width: 760px) { .wm-shell { padding: 24px 15px 42px; } .wm-modal-head, .wm-modal-body, .wm-modal-footer, .wm-dialog-body, .wm-dialog-footer { padding-left: 16px; padding-right: 16px; } .wm-backdrop { padding: 10px; } .wm-kv { grid-template-columns: 1fr; gap: 2px; } .wm-structure-row { grid-template-columns: 1fr; gap: 1px; } }
`

    /* ----------------------------- Global page ----------------------------- */
    function GlobalPage({ t, pickFolder, openWorkspace, localeId }) {
      const [tab, setTab] = useState('workspaces')
      const [data, setData] = useState(() => STATE_CACHE)
      const [loading, setLoading] = useState(STATE_CACHE === null)
      const [loadError, setLoadError] = useState(null)
      const [selected, setSelected] = useState([])
      const [query, setQuery] = useState('')
      const [filter, setFilter] = useState('all')
      const [busy, setBusy] = useState('')
      const { notice, notify, dismiss } = useNotice()
      const [settingsDraft, setSettingsDraft] = useState(null)
      const [settingsDirty, setSettingsDirty] = useState(false)
      const [settingsError, setSettingsError] = useState(null)

      const applyData = useCallback((next) => {
        setData(next)
        setSelected(previous => previous.filter(id => next.workspaces.some(workspace => workspace.workspaceId === id)))
        setSettingsDraft(previous => previous === null || !settingsDirty ? { ...next.settings } : previous)
      }, [settingsDirty])

      const dataRef = useRef(data)
      dataRef.current = data
      const inflightRef = useRef(null)
      const retryRef = useRef({ timer: null, attempt: 0, alive: true })
      const loadRef = useRef(null)

      const load = useCallback(async (quiet) => {
        if (inflightRef.current !== null) return inflightRef.current
        if (!quiet) setLoading(true)
        const run = (async () => {
          try {
            let next = null
            let lastError = null
            for (let attempt = 0; attempt < 2; attempt += 1) {
              try { next = await api('state'); break }
              catch (error) { lastError = error; if (error && error.name === 'AbortError') break; if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 250)) }
            }
            if (next === null) throw lastError ?? new Error('state unavailable')
            retryRef.current.attempt = 0
            STATE_CACHE = next
            LAST_SETTINGS = next.settings
            dataRef.current = next
            setData(next)
            setLoadError(null)
            setSelected(previous => previous.filter(id => next.workspaces.some(workspace => workspace.workspaceId === id)))
            setSettingsDraft(previous => previous === null || !settingsDirty ? { ...next.settings } : previous)
            return next
          } catch (error) {
            if (dataRef.current === null) {
              // First paint: never surface an error page for a brief startup hiccup.
              // Kick the request again shortly; the loading view stays on screen until it succeeds.
              const retry = retryRef.current
              if (retry.alive && retry.timer === null) {
                const delay = Math.min(4000, 250 * 2 ** Math.min(retry.attempt, 4))
                retry.attempt += 1
                retry.timer = setTimeout(() => { retry.timer = null; if (retry.alive && loadRef.current) void loadRef.current(true) }, delay)
              }
            } else {
              setLoadError(errorMessage(error))
            }
            return null
          } finally { if (!quiet) setLoading(false) }
        })()
        inflightRef.current = run
        try { return await run } finally { if (inflightRef.current === run) inflightRef.current = null }
      }, [settingsDirty])
      loadRef.current = load

      useEffect(() => {
        const retry = retryRef.current
        retry.alive = true
        void load(false)
        return () => {
          retry.alive = false
          if (retry.timer !== null) { clearTimeout(retry.timer); retry.timer = null }
        }
      }, [])
      useEffect(() => subscribeData(() => { void load(true) }), [load])

      const settingsOutdated = data !== null && Boolean(data.settings) && typeof data.settings.namedWorkspaceCreation !== 'boolean'
      const workspaces = data ? [...data.workspaces] : []
      if (data?.settings?.recentMessagesFirst) {
        workspaces.sort((left, right) => (right.sortAt ?? right.lastPromptAt ?? -1) - (left.sortAt ?? left.lastPromptAt ?? -1))
      }
      const visible = workspaces.filter(workspace => {
        const normalized = query.trim().toLowerCase()
        if (normalized && !`${workspace.title} ${workspace.path}`.toLowerCase().includes(normalized)) return false
        if (filter === 'initialized') return workspace.initialized
        if (filter === 'uninitialized') return !workspace.initialized
        if (filter === 'running') return workspace.activeSessionCount > 0
        return true
      })
      const allVisibleSelected = visible.length > 0 && visible.every(workspace => selected.includes(workspace.workspaceId))
      const toggleAll = () => {
        if (allVisibleSelected) setSelected(previous => previous.filter(id => !visible.some(workspace => workspace.workspaceId === id)))
        else setSelected(previous => [...new Set([...previous, ...visible.map(workspace => workspace.workspaceId)])])
      }
      const toggleOne = id => setSelected(previous => previous.includes(id) ? previous.filter(value => value !== id) : [...previous, id])
      const isBusy = busy !== ''
      const selectedActive = workspaces.filter(workspace => selected.includes(workspace.workspaceId)).reduce((sum, workspace) => sum + workspace.activeSessionCount, 0)

      const refresh = async () => {
        setBusy('refresh')
        try { const next = await load(true); if (next !== null) notify('info', t('toast.refreshed')) } finally { setBusy('') }
      }
      const initSelected = async () => {
        const targets = workspaces.filter(workspace => selected.includes(workspace.workspaceId) && !workspace.initialized)
        if (targets.length === 0) return
        setBusy('init-bulk')
        let ok = 0
        let failed = 0
        const failedNames = []
        try {
          for (const workspace of targets) {
            try { await api('initWorkspace', { workspaceId: workspace.workspaceId }); ok += 1 } catch { failed += 1; failedNames.push(workspace.title || workspace.path) }
          }
          await load(true)
          emitDataChanged()
          if (failed > 0) notify('error', t('toast.initFailedNames', { ok, count: failed, names: failedNames.join('；') }))
          else notify('success', t('toast.initResult', { ok, failed: '' }))
        } finally { setBusy('') }
      }
      const archiveSelected = () => {
        if (selected.length === 0) return
        if (selectedActive > 0) openArchiveFlow(selected, selectedActive, async result => { await load(true); afterArchiveResult(result) })
        else void runArchive(false)
      }
      const afterArchiveResult = (result) => {
        const ok = result.results.filter(item => item.ok)
        const failed = result.results.filter(item => !item.ok)
        const archived = ok.reduce((sum, item) => sum + (item.archivedSessionCount || 0), 0)
        if (failed.length === 0) notify(archived === 0 ? 'info' : 'success', archived === 0 ? t('archive.none') : t('archive.done', { workspaces: ok.length, sessions: archived }))
        else notify('error', `${t('archive.failedTitle')}: ${failed.map(item => `${item.title || item.workspaceId} — ${itemMessage(item)}`).join('；')}`)
      }
      const runArchive = async (stopActive) => {
        setBusy('archive')
        try {
          const result = await api('archive', { workspaceIds: selected, stopActive })
          await load(true)
          afterArchiveResult(result)
        } catch (error) { notify('error', `${t('archive.failedTitle')}: ${errorMessage(error)}`) } finally { setBusy('') }
      }
      const bulkDelete = () => { if (selected.length > 0) openDeleteFlow(selected, async results => { await load(true); emitDataChanged() }) }

      const saveSettings = async () => {
        if (!settingsDraft) return
        if (settingsOutdated) { setSettingsError(t('settings.restartRequired')); return }
        if (!validInfoDirName(settingsDraft.infoDirName)) { setSettingsError(t('settings.invalidName')); return }
        if (settingsDraft.namedWorkspaceCreation && String(settingsDraft.workspaceRoot || '').trim() === '') { setSettingsError(t('settings.workspaceRootRequired')); return }
        setSettingsError(null)
        setBusy('settings')
        try {
          const next = await api('saveSettings', { settings: settingsDraft })
          STATE_CACHE = { settings: next.settings, workspaces: next.workspaces }
          LAST_SETTINGS = next.settings
          dataRef.current = STATE_CACHE
          setData(STATE_CACHE)
          setSettingsDraft({ ...next.settings })
          setSettingsDirty(false)
          notify('success', t('toast.savedSettings'))
        } catch (error) { setSettingsError(errorMessage(error)) } finally { setBusy('') }
      }
      const changeDraft = patch => {
        setSettingsDraft(previous => ({ ...(previous || {}), ...patch }))
        setSettingsDirty(true)
        setSettingsError(null)
      }
      const pickWorkspaceRoot = async () => {
        setBusy('pick-root')
        try {
          const picked = await pickFolder()
          if (picked) changeDraft({ workspaceRoot: picked })
        } catch (error) { setSettingsError(`${t('error.pickFailed')}: ${errorMessage(error)}`) } finally { setBusy('') }
      }

      const renderWorkspaces = () => {
        if (data === null) return h('div', { className: 'wm-panel wm-state', 'aria-busy': true }, h('div', null, t('loading')), retryHint())
        if (workspaces.length === 0) return h('div', { className: 'wm-panel wm-empty' },
          h('span', { className: 'wm-big-glyph' }, h(FolderGlyph, { size: 25 })), h('h2', null, t('list.empty')), h('p', null, t('list.emptyHint')))
        return h(React.Fragment, null,
          h('div', { className: 'wm-workspace-toolbar' },
            h('div', { className: 'wm-search-wrap' },
              h(Icon, { size: 15 }, h('circle', { cx: 11, cy: 11, r: 6.5 }), h('path', { d: 'm16 16 4.5 4.5' })),
              h('input', { className: 'wm-input', value: query, onChange: event => setQuery(event.target.value), placeholder: t('list.searchPlaceholder'), 'aria-label': t('list.searchPlaceholder') })),
            h('div', { className: 'wm-filter-row', role: 'group' },
              ['all', 'initialized', 'uninitialized', 'running'].map(value => h('button', {
                key: value, type: 'button', className: `wm-filter-chip${filter === value ? ' wm-filter-chip-active' : ''}`,
                'aria-pressed': filter === value, onClick: () => setFilter(value),
              }, t(`filter.${value}`))))),
          selected.length > 0 && h('div', { className: 'wm-bulkbar', role: 'region' },
            h('span', { className: 'wm-bulk-count' }, t('bulk.selected', { count: selected.length })),
            h(Button, { variant: 'outline', className: 'wm-btn-sm', disabled: isBusy || !workspaces.some(workspace => selected.includes(workspace.workspaceId) && !workspace.initialized), busy: busy === 'init-bulk', onClick: () => { void initSelected() } }, busy === 'init-bulk' ? t('bulk.initializing') : t('bulk.init')),
            h(Button, { variant: 'outline', className: 'wm-btn-sm', disabled: isBusy, busy: busy === 'archive', onClick: archiveSelected }, h(ArchiveGlyph, { size: 14 }), t('bulk.archive')),
            h(Button, { variant: 'danger', className: 'wm-btn-sm', disabled: isBusy, onClick: bulkDelete }, h(TrashGlyph, { size: 14 }), t('bulk.delete')),
            h(Button, { variant: 'ghost', className: 'wm-btn-sm', disabled: isBusy, onClick: () => setSelected([]) }, t('bulk.clear'))),
          visible.length === 0
            ? h('div', { className: 'wm-panel wm-state' }, t('list.noMatches'))
            : h('div', { className: 'wm-table', role: 'table', 'aria-label': t('tab.workspaces') }, h('div', { className: 'wm-table-inner', role: 'rowgroup' },
                h('div', { className: 'wm-table-head', role: 'row' },
                  h('input', { type: 'checkbox', className: 'wm-checkbox', checked: allVisibleSelected, onChange: toggleAll, 'aria-label': t('list.selectAll') }),
                  h('span', { role: 'columnheader' }, t('list.col.workspace')), h('span', { role: 'columnheader' }, t('list.col.data')), h('span', { role: 'columnheader' }, t('list.col.links')), h('span', { role: 'columnheader' }, t('list.col.sessions')), h('span', { role: 'columnheader' }, t('list.col.actions'))),
                visible.map(workspace => {
                  const checked = selected.includes(workspace.workspaceId)
                  const missingLinks = workspace.links.filter(link => link.status !== 'ok').length
                  return h('div', { key: workspace.workspaceId, className: 'wm-ws-row', role: 'row', tabIndex: 0,
                    onClick: () => openWorkspaceManager({ workspaceId: workspace.workspaceId }),
                    onKeyDown: event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openWorkspaceManager({ workspaceId: workspace.workspaceId }) } },
                  },
                  h('input', { type: 'checkbox', className: 'wm-checkbox', checked, onClick: event => event.stopPropagation(), onChange: () => toggleOne(workspace.workspaceId), 'aria-label': t('list.select', { name: workspace.title }) }),
                  h('div', { className: 'wm-ws-main' }, h('span', { className: 'wm-ws-glyph' }, h(FolderGlyph, { size: 17 })),
                    h('div', { className: 'wm-ws-copy' }, h('span', { className: 'wm-ws-name', title: workspace.title }, workspace.title), h('span', { className: 'wm-ws-path', title: workspace.path }, workspace.path))),
                  h('div', { className: 'wm-cell wm-cell-stack', role: 'cell' },
                    workspace.initialized ? h(Badge, { tone: 'success' }, t('list.initialized')) : h(Badge, null, t('list.uninitialized')),
                    workspace.initialized && h('span', { className: 'wm-path' }, workspace.infoDir)),
                  h('div', { className: 'wm-cell wm-cell-stack', role: 'cell' },
                    !workspace.initialized ? h('span', null, '—') : workspace.links.length === 0 ? h('span', null, '0') : missingLinks > 0
                      ? h('span', { className: 'wm-cell-warn' }, t('list.linksWarning', { count: workspace.links.length, missing: missingLinks }))
                      : h('span', null, t('list.linksSummary', { count: workspace.links.length })),
                    workspace.grantFailures > 0 && h('span', { className: 'wm-cell-warn' }, t('detail.grantFailed', { count: workspace.grantFailures }))),
                  h('div', { className: 'wm-cell wm-cell-stack', role: 'cell' },
                    h('span', null, t('list.sessionsSummary', { count: workspace.sessionCount })),
                    workspace.activeSessionCount > 0 && h('span', { className: 'wm-cell-active' }, t('list.activeSessions', { count: workspace.activeSessionCount })),
                    workspace.archivedSessionCount > 0 && workspace.archivedSessionCount === workspace.sessionCount && workspace.activeSessionCount === 0 && h('span', null, t('list.archivedSessions', { count: workspace.archivedSessionCount }))),
                  h('div', { className: 'wm-cell', role: 'cell' }, h(Button, { variant: 'outline', className: 'wm-btn-sm', onClick: event => { event.stopPropagation(); openWorkspaceManager({ workspaceId: workspace.workspaceId }) } }, t('list.manage'))))
                })))
        )
      }

      const retryHint = () => retryRef.current.attempt > 0
        ? h('div', { className: 'wm-inline-hint', style: { marginTop: '8px', opacity: .7, fontSize: '12px' } }, t('loading'))
        : null

      const renderSettings = () => {
        if (!settingsDraft) return h('div', { className: 'wm-panel wm-state' }, t('loading'))
        const infoDirName = settingsDraft.infoDirName || ''
        const infoDirNameTrimmed = infoDirName.trim()
        const infoDirValid = validInfoDirName(infoDirName)
        return h('div', { className: 'wm-settings' },
          loadError !== null && data !== null && h('div', { className: 'wm-notice wm-notice-error', role: 'alert' }, h(AlertGlyph, { size: 16 }), h('span', null, `${t('error.load')}: ${loadError}`), h(Button, { variant: 'outline', className: 'wm-btn-sm', disabled: isBusy, onClick: () => { void refresh() } }, t('retry'))),
          settingsOutdated && h('div', { className: 'wm-notice wm-notice-error', role: 'alert' }, h(AlertGlyph, { size: 16 }), h('span', null, t('settings.restartRequired'))),
          h('section', { className: 'wm-panel wm-settings-card' },
            h('h2', { className: 'wm-section-title' }, h(FolderGlyph, { size: 17 }), t('settings.storageTitle')),
            h('p', { className: 'wm-desc' }, t('settings.storageDesc')),
            h('div', { className: 'wm-setting-block' },
              h('div', { className: 'wm-info-dir-row' },
                h(Field, { label: t('settings.infoDirLabel'), htmlFor: 'wm-setting-info-dir' },
                  h('input', { id: 'wm-setting-info-dir', className: 'wm-input wm-path', value: infoDirName, maxLength: 64, disabled: isBusy, 'aria-invalid': !infoDirValid, onChange: event => changeDraft({ infoDirName: event.target.value }) })),
                h('span', { className: 'wm-preview-chip' }, t('settings.infoDirPreview', { path: '' }), h('code', null, `<工作区>/${infoDirNameTrimmed || '.dsh'}/`))),
              !infoDirValid && h('div', { className: 'wm-inline-error', role: 'alert' }, t('settings.invalidName')),
              h('p', { className: 'wm-hint' }, t('settings.infoDirHint')),
              h('p', { className: 'wm-hint' }, t('settings.infoDirNote')),
              h('div', { className: 'wm-structure' }, structureLines().map(([file, key]) => h('div', { key: file, className: 'wm-structure-row' }, h('code', null, file), h('span', null, t(key)))))),
            h('div', { className: 'wm-settings-grid' },
              h('div', { className: 'wm-setting-block' }, h(Switch, { checked: settingsDraft.autoInitNewWorkspaces, disabled: isBusy, onChange: value => changeDraft({ autoInitNewWorkspaces: value }), label: t('settings.autoInitLabel'), hint: t('settings.autoInitHint') })))),
          h('section', { className: 'wm-panel wm-settings-card' },
            h('h2', { className: 'wm-section-title' }, h(HistoryGlyph, { size: 17 }), t('settings.recentTitle')),
            h('div', { className: 'wm-settings-grid', style: { marginTop: '13px' } },
              h('div', { className: 'wm-setting-block' }, h(Switch, { checked: settingsDraft.recentMessagesFirst, disabled: isBusy, onChange: value => changeDraft({ recentMessagesFirst: value }), label: t('settings.recentFirstLabel'), hint: t('settings.recentFirstHint') })))),
          h('section', { className: 'wm-panel wm-settings-card' },
            h('h2', { className: 'wm-section-title' }, h(PlusGlyph, { size: 17 }), t('settings.createTitle')),
            h('div', { className: 'wm-settings-grid' },
              h('div', { className: 'wm-setting-block' }, h(Switch, { checked: settingsDraft.namedWorkspaceCreation, disabled: isBusy, onChange: value => changeDraft({ namedWorkspaceCreation: value }), label: t('settings.namedCreateLabel'), hint: t('settings.namedCreateHint') })),
              h('div', { className: 'wm-setting-block' },
                h('div', { className: 'wm-info-dir-row' },
                  h(Field, { label: t('settings.workspaceRootLabel'), htmlFor: 'wm-setting-workspace-root', className: 'wm-field-wide' },
                    h('input', { id: 'wm-setting-workspace-root', className: 'wm-input wm-path', value: settingsDraft.workspaceRoot || '', disabled: isBusy, placeholder: 'D:\\Workspaces', onChange: event => changeDraft({ workspaceRoot: event.target.value }) })),
                  h(Button, { variant: 'outline', disabled: isBusy, busy: busy === 'pick-root', onClick: () => { void pickWorkspaceRoot() } }, busy === 'pick-root' ? t('settings.workspaceRootPicking') : t('settings.workspaceRootPick'))),
                h('p', { className: 'wm-hint' }, t('settings.workspaceRootHint'))))),
          h('section', { className: 'wm-panel wm-settings-card' },
            h('h2', { className: 'wm-section-title' }, h(BookGlyph, { size: 17 }), t('settings.memoryTitle')),
            h('div', { className: 'wm-settings-grid', style: { marginTop: '13px' } },
              h('div', { className: 'wm-setting-block' }, h(Switch, { checked: settingsDraft.autoLoadMemory, disabled: isBusy, onChange: value => changeDraft({ autoLoadMemory: value }), label: t('settings.autoLoadLabel'), hint: t('settings.autoLoadHint') })),
              h('div', { className: 'wm-setting-block' }, h(Switch, { checked: settingsDraft.autoBuildMemory, disabled: isBusy, onChange: value => changeDraft({ autoBuildMemory: value }), label: t('settings.autoBuildLabel'), hint: t('settings.autoBuildHint'), warning: t('settings.autoBuildWarning') })))),
          h('div', { className: `wm-settings-footer${settingsDirty ? ' is-dirty' : ''}` },
            h('div', { className: 'wm-settings-footer-main' },
              h('span', { className: `wm-badge ${settingsDirty ? 'wm-badge-warn' : 'wm-badge-success'}` }, settingsDirty ? t('settings.unsaved') : t('settings.saved')),
              settingsDirty && h('span', { className: 'wm-settings-footer-hint' }, t('settings.unsavedHint'))),
            h(Button, { variant: 'primary', disabled: isBusy || !settingsDirty || !infoDirValid || settingsOutdated, busy: busy === 'settings', onClick: () => { void saveSettings() } }, busy === 'settings' ? t('settings.saving') : t('settings.save'))),
          settingsError !== null && h('div', { className: 'wm-inline-error', role: 'alert', style: { marginTop: '-4px' } }, settingsError))
      }

      return h('div', { className: 'wm-page' },
        h('style', null, CSS),
        h('div', { className: 'wm-shell' },
          h('header', { className: 'wm-header' },
            h('div', { style: { minWidth: '0' } }, h('div', { className: 'wm-eyebrow' }, h(FolderGlyph, { size: 14 }), t('eyebrow')), h('h1', { className: 'wm-title' }, t('title')), h('p', { className: 'wm-subtitle' }, t('subtitle'))),
            h('div', { className: 'wm-header-actions' }, h(Button, { variant: 'outline', disabled: isBusy, busy: busy === 'refresh', onClick: () => { void refresh() } }, busy === 'refresh' ? t('refreshing') : h(React.Fragment, null, h(RefreshGlyph, { size: 15 }), t('refresh'))))),
          h('div', { className: 'wm-toast-anchor' }, h(NoticeBanner, { notice, onClose: dismiss, t })),
          h('div', { className: 'wm-tabs', role: 'tablist' },
            h('button', { type: 'button', role: 'tab', 'aria-selected': tab === 'workspaces', className: `wm-tab${tab === 'workspaces' ? ' wm-tab-active' : ''}`, onClick: () => setTab('workspaces') }, h(FolderGlyph, { size: 15 }), t('tab.workspaces')),
            h('button', { type: 'button', role: 'tab', 'aria-selected': tab === 'settings', className: `wm-tab${tab === 'settings' ? ' wm-tab-active' : ''}`, onClick: () => setTab('settings') }, h(GearGlyph, { size: 15 }), t('tab.settings'), settingsDirty && h('span', { className: 'wm-tab-dot', role: 'status', 'aria-label': t('settings.unsaved') }))),
          tab === 'workspaces' ? renderWorkspaces() : renderSettings()))
    }

    function ConfirmDialog({ title, message, confirmLabel, tone = 'primary', onConfirm, onCancel, t }) {
      useEffect(() => { const target = document.getElementById('wm-confirm-button'); if (target) target.focus() }, [])
      return h('div', { className: 'wm-backdrop wm-confirm-layer', role: 'presentation', onMouseDown: event => { if (event.target === event.currentTarget) onCancel() } },
        h('section', { className: 'wm-modal wm-modal-sm', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'wm-confirm-title' },
          h('header', { className: 'wm-modal-head' }, h('h2', { id: 'wm-confirm-title', className: 'wm-modal-title' }, title)),
          h('div', { className: 'wm-dialog-body' }, h('p', { className: 'wm-desc', style: { margin: 0 } }, message)),
          h('footer', { className: 'wm-dialog-footer' },
            h(Button, { variant: 'outline', onClick: onCancel }, t('cancel')),
            h(Button, { id: 'wm-confirm-button', variant: tone === 'danger' ? 'danger' : 'primary', onClick: onConfirm }, confirmLabel))))
    }

    /* ----------------------------- Manager modal ----------------------------- */
    function ManagerModal({ request, t, localeId, pickFolder, openWorkspace, onClose }) {
      const [state, setState] = useState(null)
      const [loading, setLoading] = useState(true)
      const [loadError, setLoadError] = useState(null)
      const [tab, setTab] = useState(request.tab || 'overview')
      const [busy, setBusy] = useState('')
      const { notice, notify, dismiss } = useNotice()
      const [linkForm, setLinkForm] = useState(false)
      const [linkName, setLinkName] = useState('')
      const [linkPath, setLinkPath] = useState('')
      const [linkError, setLinkError] = useState(null)
      const [memory, setMemory] = useState(null)
      const [memoryError, setMemoryError] = useState(null)
      const [memoryPrompt, setMemoryPrompt] = useState('')
      const [memoryPromptError, setMemoryPromptError] = useState(null)
      const [sessions, setSessions] = useState(null)
      const [sessionsLoading, setSessionsLoading] = useState(false)
      const [sessionsError, setSessionsError] = useState(null)
      const [sessionSelection, setSessionSelection] = useState([])
      const [confirm, setConfirm] = useState(null)
      const closeRef = useRef(null)
      const promptDirtyRef = useRef(false)
      const autoInitRef = useRef('')
      const workspaceId = request.workspaceId
      const stateRef = useRef(null)
      const modalRetryRef = useRef({ timer: null, attempt: 0, alive: true })
      const modalLoadRef = useRef(null)

      const load = useCallback(async (quiet) => {
        if (!quiet) setLoading(true)
        try {
          const next = await api('state')
          modalRetryRef.current.attempt = 0
          stateRef.current = next
          setState(next)
          setLoadError(null)
          if (!promptDirtyRef.current) {
            const found = next.workspaces.find(item => item.workspaceId === workspaceId)
            setMemoryPrompt(found && typeof found.memoryPrompt === 'string' ? found.memoryPrompt : '')
          }
          return next
        } catch (error) {
          if (stateRef.current === null) {
            // A brief startup hiccup must not replace the dialog with an error screen.
            const retry = modalRetryRef.current
            if (retry.alive && retry.timer === null) {
              const delay = Math.min(4000, 250 * 2 ** Math.min(retry.attempt, 4))
              retry.attempt += 1
              retry.timer = setTimeout(() => { retry.timer = null; if (retry.alive && modalLoadRef.current) void modalLoadRef.current(true) }, delay)
            }
          } else setLoadError(errorMessage(error))
          return null
        } finally { if (!quiet) setLoading(false) }
      }, [])
      modalLoadRef.current = load
      useEffect(() => { void load(false) }, [load, workspaceId])
      useEffect(() => () => {
        const retry = modalRetryRef.current
        retry.alive = false
        if (retry.timer !== null) { clearTimeout(retry.timer); retry.timer = null }
      }, [])
      useEffect(() => { if (closeRef.current) closeRef.current.focus() }, [loading])
      useEffect(() => {
        const previous = document.activeElement
        return () => { if (previous && typeof previous.focus === 'function') { try { previous.focus() } catch { /* trigger disappeared */ } } }
      }, [])

      const workspace = state && state.workspaces.find(item => item.workspaceId === workspaceId)
      const settings = state ? state.settings : null
      const initialized = Boolean(workspace && workspace.initialized)
      const infoDirPath = workspace && settings ? `${workspace.path}/${workspace.initialized ? workspace.infoDir : settings.infoDirName}` : ''
      const memoryPromptDirty = memoryPrompt !== ((workspace && workspace.memoryPrompt) || '')
      promptDirtyRef.current = memoryPromptDirty

      const fetchMemory = useCallback(async (options) => {
        if (!workspaceId) return
        const force = Boolean(options && options.force)
        setMemory(previous => ({ ...(previous || {}), loading: true, error: null }))
        try {
          const data = await api('readMemory', { workspaceId })
          setMemory(previous => {
            const current = previous || {}
            const cached = DRAFT_CACHE.get(workspaceId)
            if (!force && cached) {
              if (cached.draft === data.content) DRAFT_CACHE.delete(workspaceId)
              return { content: data.content, draft: cached.draft, dirty: cached.draft !== data.content, bytes: data.bytes, updatedAt: cached.baseUpdatedAt || data.updatedAt, serverUpdatedAt: data.updatedAt, lastAutoMemory: data.lastAutoMemory, loading: false, error: null }
            }
            if (current.dirty && !force) return { ...current, loading: false, error: null }
            if (force || !current.dirty) DRAFT_CACHE.delete(workspaceId)
            return { content: data.content, draft: data.content, dirty: false, bytes: data.bytes, updatedAt: data.updatedAt, serverUpdatedAt: data.updatedAt, lastAutoMemory: data.lastAutoMemory, loading: false, error: null }
          })
        } catch (error) {
          setMemory(previous => ({ ...(previous || {}), loading: false, error: errorMessage(error) }))
        }
      }, [workspaceId])

      useEffect(() => {
        if (initialized && tab === 'memory') void fetchMemory()
      }, [initialized, tab, fetchMemory])

      const loadSessions = useCallback(async (quiet) => {
        if (!workspaceId) return null
        if (!quiet) setSessionsLoading(true)
        try {
          const data = await api('listSessions', { workspaceId })
          const rows = Array.isArray(data.sessions)
            ? [...data.sessions].sort((left, right) => (right.sortAt ?? right.lastPromptAt ?? -1) - (left.sortAt ?? left.lastPromptAt ?? -1))
            : []
          setSessions(rows)
          setSessionSelection(previous => previous.filter(id => rows.some(row => row.sessionId === id && !row.archived)))
          setSessionsError(null)
          return rows
        } catch (error) {
          setSessionsError(errorMessage(error))
          return null
        } finally { if (!quiet) setSessionsLoading(false) }
      }, [workspaceId])

      useEffect(() => {
        if (tab === 'sessions' && workspace) void loadSessions(false)
      }, [tab, workspaceId, initialized, workspace ? workspace.workspaceId : '', loadSessions])

      useEffect(() => { DRAFT_CACHE.delete(workspaceId) }, [workspaceId])

      const act = async (key, action) => { setBusy(key); try { return await action() } finally { setBusy(current => current === key ? '' : current) } }
      const isBusy = busy !== ''

      const requestClose = () => {
        if (isBusy) return
        const memoryDirty = Boolean(memory && memory.dirty)
        if (memoryDirty || memoryPromptDirty) {
          const message = memoryDirty && memoryPromptDirty ? t('memory.confirmCloseBoth') : memoryDirty ? t('memory.confirmClose') : t('memory.promptConfirmClose')
          setConfirm({
            title: t('memory.title'), message, confirmLabel: t('memory.closeDiscard'), tone: 'danger',
            onConfirm: () => { setConfirm(null); DRAFT_CACHE.delete(workspaceId); onClose() },
          })
          return
        }
        onClose()
      }
      useEffect(() => {
        const onKey = event => {
          if (event.key === 'Escape') {
            event.preventDefault()
            if (confirm) { setConfirm(null); return }
            requestClose()
            return
          }
          if (event.key !== 'Tab' || confirm) return
          const root = document.getElementById('wm-manager-modal')
          if (!root) return
          const items = Array.from(root.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'))
            .filter(element => element.getClientRects().length > 0)
          if (items.length === 0) { event.preventDefault(); return }
          const first = items[0]
          const last = items[items.length - 1]
          if (event.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) { event.preventDefault(); last.focus() }
          else if (!event.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) { event.preventDefault(); first.focus() }
        }
        window.addEventListener('keydown', onKey)
        return () => { window.removeEventListener('keydown', onKey) }
      }, [confirm, memory, memoryPromptDirty, isBusy, onClose])

      const initialize = async () => {
        await act('init', async () => {
          try {
            const updated = await api('initWorkspace', { workspaceId })
            setState(previous => previous ? { ...previous, workspaces: previous.workspaces.map(item => item.workspaceId === workspaceId ? updated : item) } : previous)
            notify('success', t('toast.inited', { name: updated.title }))
            emitDataChanged()
            await load(true)
          } catch (error) { notify('error', errorMessage(error)) }
        })
      }
      useEffect(() => {
        if (!workspace || workspace.initialized) return
        if (autoInitRef.current === workspaceId) return
        autoInitRef.current = workspaceId
        void initialize()
      }, [workspace, workspaceId, initialized])
      const chooseLinkFolder = async () => {
        setLinkError(null)
        await act('pick-link', async () => {
          try {
            const picked = await pickFolder()
            if (picked) { setLinkName(''); setLinkPath(picked); setLinkForm(true); setLinkError(null) }
          } catch (error) { notify('error', `${t('error.pickFailed')}: ${errorMessage(error)}`) }
        })
      }
      const addLink = async event => {
        event.preventDefault()
        if (linkPath.trim() === '') { setLinkError(t('links.pathRequired')); return }
        setLinkError(null)
        await act('add-link', async () => {
          try {
            const updated = await api('addLink', { workspaceId, path: linkPath.trim(), name: linkName.trim() || undefined })
            setState(previous => previous ? { ...previous, workspaces: previous.workspaces.map(item => item.workspaceId === workspaceId ? updated : item) } : previous)
            const added = updated.links[updated.links.length - 1]
            const broken = updated.links.filter(link => link.status !== 'ok').length
            const warnings = (updated.grantFailures || 0) + broken
            if (warnings > 0) notify('error', t('toast.linkAddedWarning', { name: added ? added.name : '', count: warnings }))
            else notify('success', t('toast.linkAdded', { name: added ? added.name : '' }))
            setLinkForm(false); setLinkName(''); setLinkPath('')
            emitDataChanged()
          } catch (error) { setLinkError(errorMessage(error)) }
        })
      }
      const removeLink = async linkId => {
        await act(`unlink-${linkId}`, async () => {
          try {
            const updated = await api('removeLink', { workspaceId, linkId })
            setState(previous => previous ? { ...previous, workspaces: previous.workspaces.map(item => item.workspaceId === workspaceId ? updated : item) } : previous)
            notify('success', t('toast.linkRemoved'))
            emitDataChanged()
          } catch (error) { notify('error', errorMessage(error)) }
        })
      }
      const onMemoryChange = event => {
        const value = event.target.value
        const current = memory || {}
        const dirty = value !== (current.content || '')
        if (dirty) DRAFT_CACHE.set(workspaceId, { draft: value, baseUpdatedAt: current.updatedAt })
        else DRAFT_CACHE.delete(workspaceId)
        setMemoryError(null)
        setMemory(previous => ({ ...(previous || {}), draft: value, dirty: value !== ((previous || {}).content || ''), error: null }))
      }
      const discardMemory = () => {
        DRAFT_CACHE.delete(workspaceId); setMemoryError(null)
        setMemory(previous => previous ? { ...previous, draft: previous.content || '', dirty: false, updatedAt: previous.serverUpdatedAt || previous.updatedAt, error: null } : previous)
      }
      const reloadMemory = async () => {
        const perform = async () => {
          DRAFT_CACHE.delete(workspaceId); setMemoryError(null)
          await act('memory-reload', async () => { await fetchMemory({ force: true }) })
        }
        if (memory && memory.dirty) {
          setConfirm({ title: t('memory.title'), message: t('memory.confirmReload'), confirmLabel: t('memory.reload'), onConfirm: () => { setConfirm(null); void perform() } })
          return
        }
        await perform()
      }
      const saveMemory = async () => {
        if (!memory) return
        if (bytesOf(memory.draft || '') > MAX_MEMORY_BYTES) { setMemoryError(t('memory.tooLarge')); return }
        setMemoryError(null)
        await act('memory-save', async () => {
          try {
            const content = memory.draft || ''
            const saved = await api('writeMemory', { workspaceId, content, expectedUpdatedAt: memory.updatedAt })
            const newer = DRAFT_CACHE.get(workspaceId)
            if (newer && newer.draft !== content) DRAFT_CACHE.set(workspaceId, { ...newer, baseUpdatedAt: saved.updatedAt })
            else DRAFT_CACHE.delete(workspaceId)
            setMemory(previous => previous ? { ...previous, content: saved.content, draft: previous.draft === content ? saved.content : previous.draft, dirty: previous.draft !== content, bytes: saved.bytes, updatedAt: saved.updatedAt, serverUpdatedAt: saved.updatedAt, lastAutoMemory: saved.lastAutoMemory, error: null } : previous)
            notify('success', t('toast.memorySaved'))
            emitDataChanged()
          } catch (error) { setMemoryError(`${t('memory.saveFailed')}: ${errorMessage(error)}`) }
        })
      }
      const undoAutoMemory = () => {
        const perform = async () => {
          setMemoryError(null)
          await act('memory-undo', async () => {
            try {
              const restored = await api('undoMemory', { workspaceId })
              DRAFT_CACHE.delete(workspaceId); setMemory(previous => previous ? { ...previous, ...restored, draft: restored.content, dirty: false, serverUpdatedAt: restored.updatedAt, error: null } : previous)
              notify('success', t('toast.undoDone'))
              emitDataChanged()
              await load(true)
            } catch (error) { setMemoryError(errorMessage(error)) }
          })
        }
        setConfirm({ title: t('memory.title'), message: t('memory.confirmUndo'), confirmLabel: t('memory.undoAuto'), onConfirm: () => { setConfirm(null); void perform() } })
      }
      const saveMemoryPrompt = async () => {
        setMemoryPromptError(null)
        await act('memory-prompt', async () => {
          try {
            const updated = await api('saveMemoryPrompt', { workspaceId, prompt: memoryPrompt })
            setState(previous => previous ? { ...previous, workspaces: previous.workspaces.map(item => item.workspaceId === workspaceId ? updated : item) } : previous)
            setMemoryPrompt(updated.memoryPrompt || '')
            promptDirtyRef.current = false
            notify('success', t('memory.promptSaved'))
            emitDataChanged()
          } catch (error) { setMemoryPromptError(errorMessage(error)) }
        })
      }
      const archiveSelectedSessions = () => {
        const targets = (sessions || []).filter(item => sessionSelection.includes(item.sessionId) && !item.archived)
        if (targets.length === 0) { notify('info', t('sessions.noneSelected')); return }
        const run = async (stopActive) => {
          await act('sessions-archive', async () => {
            try {
              const result = await api('archiveSessions', { workspaceId, sessionIds: targets.map(item => item.sessionId), stopActive })
              const okRows = result.results.filter(item => item.ok)
              const failed = result.results.filter(item => !item.ok)
              if (failed.length === 0) notify(okRows.length === 0 ? 'info' : 'success', okRows.length === 0 ? t('sessions.noUnarchived') : t('sessions.archivedDone', { count: okRows.length }))
              else notify('error', t('sessions.archivedPartial', { ok: okRows.length, failed: failed.length, details: failed.map(item => `${String(item.sessionId).slice(0, 8)} — ${itemMessage(item)}`).join('；') }))
              setSessionSelection([])
              await load(true)
              await loadSessions(true)
              emitDataChanged()
            } catch (error) { notify('error', errorMessage(error)) }
          })
        }
        const activeCount = targets.filter(item => item.active).length
        if (activeCount > 0) {
          setConfirm({
            title: t('sessions.archiveTitle'), message: t('sessions.activeConfirm', { count: activeCount }), confirmLabel: t('archive.stopAndArchive'),
            onConfirm: () => { setConfirm(null); void run(true) },
          })
        } else void run(false)
      }
      const removeFromDsh = async () => {
        await act('remove-dsh', async () => {
          try {
            const result = await api('removeFromDsh', { workspaceId })
            notify('success', t('remove.dshDone', { name: result.title || (workspace && workspace.title) || '' }))
            emitDataChanged()
            onClose()
          } catch (error) { notify('error', errorMessage(error)) }
        })
      }
      const startSession = async () => {
        await act('open', async () => { try { await openWorkspace(workspaceId); requestClose() } catch (error) { notify('error', `${t('error.openFailed')}: ${errorMessage(error)}`) } })
      }
      const copyPath = async value => { try { await navigator.clipboard.writeText(value); notify('info', t('overview.copied')) } catch (error) { notify('error', `${t('error.copyFailed')}: ${errorMessage(error)}`) } }

      const renderNotInitialized = () => h('div', { className: 'wm-stack' },
        h('div', { className: 'wm-info-card' },
          h('h3', { className: 'wm-info-card-title' }, h(FolderGlyph, { size: 17 }), t('modal.notInitTitle')),
          h('p', { className: 'wm-desc' }, t('modal.notInitDesc')),
          h('div', { className: 'wm-folder-box' }, h(FolderGlyph, { size: 16 }), h('code', { className: 'wm-path', style: { flex: 1 } }, infoDirPath || '<工作区>/.dsh/')),
          h('p', { className: 'wm-hint' }, t('modal.initNote')),
          h('div', { className: 'wm-structure' }, structureLines().map(([file, key]) => h('div', { key: file, className: 'wm-structure-row' }, h('code', null, file), h('span', null, t(key))))),
          h('div', { style: { marginTop: '13px' } }, h(Button, { variant: 'primary', disabled: isBusy, busy: busy === 'init', onClick: () => { void initialize() } }, busy === 'init' ? t('modal.initing') : t('modal.init')))))

      const statusLine = (workspace) => {
        if (workspace.links.some(link => link.status !== 'ok')) return h('span', { className: 'wm-badge wm-badge-warn' }, h(AlertGlyph, { size: 12 }), t('detail.linkMissing', { count: workspace.links.filter(link => link.status !== 'ok').length }))
        if (workspace.grantFailures > 0) return h('span', { className: 'wm-badge wm-badge-warn' }, h(AlertGlyph, { size: 12 }), t('detail.grantFailed', { count: workspace.grantFailures }))
        if (workspace.activeGrantedSessions > 0) return h('span', { className: 'wm-badge wm-badge-success' }, h(CheckGlyph, { size: 12 }), t('detail.granted', { count: workspace.activeGrantedSessions }))
        return h('span', null, t('detail.notGranted'))
      }

      const renderStructure = () => h('div', { className: 'wm-structure' },
        structureLines().map(([file, key]) => h('div', { key: file, className: 'wm-structure-row' },
          h('code', null, file),
          h('span', null, t(key)))))

      const renderOverview = () => {
        const memoryLine = workspace.initialized ? t('overview.memorySize', { bytes: workspace.memoryBytes.toLocaleString() }) : '—'
        const linksLine = workspace.initialized ? t('overview.linksSummary', { count: workspace.links.length }) : '—'
        const sessionsLine = `${t('overview.sessionsSummary', { count: workspace.sessionCount })}${workspace.activeSessionCount > 0 ? ` · ${t('list.activeSessions', { count: workspace.activeSessionCount })}` : ''}`
        const autoLine = workspace.lastAutoMemory ? t('overview.lastAuto', { time: formatTime(workspace.lastAutoMemory.createdAt, localeId) }) : t('overview.noAuto')
        return h('div', { className: 'wm-stack' },
          h('div', { className: 'wm-info-card' },
            h('h3', { className: 'wm-info-card-title' }, h(FolderGlyph, { size: 17 }), t('overview.workspaceFolder')),
            h('div', { className: 'wm-folder-box' },
              h(FolderGlyph, { size: 16 }),
              h('code', { className: 'wm-path', style: { flex: 1 } }, workspace.path),
              h('button', {
                type: 'button', className: 'wm-copy-btn', title: t('overview.copyPath'), 'aria-label': t('overview.copyPath'),
                onClick: () => { void copyPath(workspace.path) },
              }, h(CopyGlyph, { size: 14 })))),
          h('div', { className: 'wm-info-card' },
            h('h3', { className: 'wm-info-card-title' }, h(BookGlyph, { size: 17 }), t('overview.infoDir')),
            h('div', { className: 'wm-folder-box' },
              h(FolderGlyph, { size: 16 }),
              h('code', { className: 'wm-path', style: { flex: 1 } }, workspace.initialized ? workspace.infoDirPath : infoDirPath),
              h('button', {
                type: 'button', className: 'wm-copy-btn', title: t('overview.copyPath'), 'aria-label': t('overview.copyPath'),
                onClick: () => { void copyPath(workspace.initialized ? workspace.infoDirPath : infoDirPath) },
              }, h(CopyGlyph, { size: 14 }))),
            h('dl', { className: 'wm-kv', style: { marginTop: '12px' } },
              h('dt', null, t('memory.title')), h('dd', null, memoryLine),
              h('dt', null, t('links.title')), h('dd', null, linksLine),
              h('dt', null, t('modal.tab.sessions')), h('dd', null, sessionsLine),
              h('dt', null, t('overview.autoMemory')), h('dd', null, workspace.initialized ? autoLine : '—')),
            workspace.initialized && renderStructure()),
          workspace.initialized && h('div', { className: 'wm-grant-line' }, statusLine(workspace)))
      }

      const renderLinks = (workspace) => !workspace.initialized ? renderNotInitialized() : h('div', { className: 'wm-stack' },
        h('div', { className: 'wm-stack', style: { gap: '8px' } },
          h('p', { className: 'wm-desc', style: { margin: 0 } }, t('links.description')),
          h('p', { className: 'wm-hint', style: { margin: 0 } }, t('links.windowsNote')),
          h('div', { className: 'wm-grant-line', style: { marginBottom: 0 } }, statusLine(workspace))),
        h('div', { className: 'wm-section wm-panel', style: { padding: '15px 16px' } },
          h('div', { className: 'wm-section-head' },
            h('h3', { className: 'wm-section-title' }, h(LinkGlyph, { size: 17 }), t('links.title'), workspace.links.length > 0 && h(Badge, { tone: 'brand' }, workspace.links.length)),
            h(Button, { variant: 'primary', className: 'wm-btn-sm', disabled: isBusy, busy: busy === 'pick-link', onClick: () => { void chooseLinkFolder() } }, h(PlusGlyph, { size: 14 }), busy === 'pick-link' ? t('links.pickBusy') : t('links.add'))),
          linkForm && h('div', { className: 'wm-subpanel' },
            h('h4', { className: 'wm-subpanel-title' }, t('links.formTitle')),
            h('form', { onSubmit: addLink },
              h('div', { className: 'wm-form-row' },
                h(Field, { label: t('links.name'), htmlFor: 'wm-link-name', className: 'wm-field-name', style: { flex: '0 1 170px' } }, h('input', { id: 'wm-link-name', className: 'wm-input', value: linkName, maxLength: 60, disabled: isBusy, placeholder: t('links.namePlaceholder'), onChange: event => { setLinkName(event.target.value); setLinkError(null) } })),
                h(Field, { label: t('links.path'), htmlFor: 'wm-link-path' }, h('input', { id: 'wm-link-path', className: 'wm-input', value: linkPath, disabled: isBusy, placeholder: t('links.pathPlaceholder'), onChange: event => { setLinkPath(event.target.value); setLinkError(null) } })),
                h(Button, { variant: 'primary', type: 'submit', disabled: isBusy, busy: busy === 'add-link' }, busy === 'add-link' ? t('links.linking') : t('links.confirm')),
                h(Button, { variant: 'ghost', disabled: isBusy, onClick: () => { setLinkForm(false); setLinkError(null) } }, t('links.cancel'))),
              linkError !== null && h('div', { className: 'wm-inline-error', role: 'alert' }, linkError))),
          workspace.links.length === 0
            ? h('div', { className: 'wm-empty-inline' }, h(LinkGlyph, { size: 19 }), h('div', null, h('strong', null, t('links.empty')), h('p', null, t('links.emptyHint'))))
            : h('div', { className: 'wm-link-list' }, workspace.links.map(link => h('div', { key: link.id, className: 'wm-link-row' },
                h('span', { className: 'wm-link-glyph' }, h(FolderGlyph, { size: 16 })),
                h('div', { className: 'wm-link-copy' },
                  h('div', { className: 'wm-link-name' }, link.name, link.status === 'ok' ? h(Badge, { tone: 'success' }, t('links.available')) : h(Badge, { tone: 'warn' }, h(AlertGlyph, { size: 11 }), t('links.missing'))),
                  h('div', { className: 'wm-path wm-link-path' }, link.path), link.status !== 'ok' && h('div', { className: 'wm-link-missing-hint' }, t('links.missingHint'))),
                h('div', { className: 'wm-link-side' }, h(Button, { variant: 'ghost', className: 'wm-btn-sm', disabled: isBusy, busy: busy === `unlink-${link.id}`, onClick: () => { void removeLink(link.id) } }, busy === `unlink-${link.id}` ? t('links.removing') : t('links.remove'))))))))

      const renderMemory = (workspace) => {
        if (!workspace.initialized) return renderNotInitialized()
        const draft = memory && typeof memory.draft === 'string' ? memory.draft : ''
        const bytes = memory && typeof memory.draft === 'string' ? bytesOf(memory.draft) : 0
        const tooLarge = bytes > MAX_MEMORY_BYTES
        const saving = busy === 'memory-save'
        const reloading = busy === 'memory-reload'
        const undoing = busy === 'memory-undo'
        const canSave = memory != null && memory.dirty === true && !isBusy && !tooLarge && memory.error == null
        const problem = tooLarge ? t('memory.tooLarge') : memoryError
        const lastAuto = memory && memory.lastAutoMemory ? memory.lastAutoMemory : workspace.lastAutoMemory
        return h('div', { className: 'wm-stack' },
          h('div', { className: 'wm-auto-status' },
            settings.autoBuildMemory ? h(Badge, { tone: 'success' }, h(CheckGlyph, { size: 12 }), t('memory.autoOn')) : h(Badge, null, t('memory.autoOff')),
            workspace.memoryJobState === 'queued' && h('span', null, t('memory.autoQueued')),
            workspace.memoryJobState === 'running' && h('span', null, t('memory.autoRunning')),
            lastAuto ? h('span', null, t('memory.lastAuto', { time: formatTime(lastAuto.createdAt, localeId), session: String(lastAuto.sessionId).slice(0, 16) })) : h('span', null, t('memory.noAuto')),
            lastAuto && h(Button, { variant: 'outline', className: 'wm-btn-sm', disabled: isBusy, busy: undoing, onClick: () => { void undoAutoMemory() } }, undoing ? t('memory.undoing') : h(React.Fragment, null, h(HistoryGlyph, { size: 13 }), t('memory.undoAuto')))),
          workspace.lastAutoMemoryError && h('div', { className: 'wm-inline-error', role: 'alert' }, t('memory.autoFailed', { error: workspace.lastAutoMemoryError })),
          h('p', { className: 'wm-desc', style: { margin: 0 } }, t('memory.description')),
          h('p', { className: 'wm-hint', style: { margin: 0 } }, t('memory.historyNote')),
          h('details', { className: 'wm-prompt-box' },
            h('summary', { className: 'wm-prompt-summary' },
              h('span', { className: 'wm-prompt-heading' }, h(BookGlyph, { size: 15 }), t('memory.promptTitle')),
              h(Badge, { tone: memoryPromptDirty ? 'warn' : (workspace.memoryPrompt || '') !== '' ? 'brand' : '' }, memoryPromptDirty ? t('memory.promptUnsaved') : (workspace.memoryPrompt || '') !== '' ? t('memory.promptCustom') : t('memory.promptDefault'))),
            h('p', { className: 'wm-hint', style: { marginTop: '9px' } }, t('memory.promptHint')),
            h('label', { className: 'wm-sr-only', htmlFor: 'wm-memory-prompt' }, t('memory.promptTitle')),
            h('textarea', { id: 'wm-memory-prompt', className: 'wm-textarea wm-prompt-textarea', value: memoryPrompt, maxLength: 4000, placeholder: t('memory.promptPlaceholder'), spellCheck: false, disabled: isBusy, onChange: event => { setMemoryPrompt(event.target.value); setMemoryPromptError(null) } }),
            h('div', { className: 'wm-memory-footer' },
              h('span', { className: 'wm-memory-count' }, `${memoryPrompt.length} / 4000`),
              h(Button, { variant: 'primary', className: 'wm-btn-sm', disabled: isBusy || !memoryPromptDirty, busy: busy === 'memory-prompt', onClick: () => { void saveMemoryPrompt() } }, busy === 'memory-prompt' ? t('memory.promptSaving') : t('memory.promptSave'))),
            memoryPromptError !== null && h('div', { className: 'wm-inline-error', role: 'alert' }, memoryPromptError)),
          memory && memory.error != null
            ? h('div', { className: 'wm-memory-error', role: 'alert' }, h('div', null, `${t('memory.loadFailed')}: ${memory.error}`), h(Button, { variant: 'outline', className: 'wm-btn-sm', disabled: isBusy, onClick: () => { void fetchMemory() } }, t('memory.retry')))
            : (memory == null || (memory.loading && typeof memory.draft !== 'string'))
              ? h('div', { className: 'wm-panel wm-state', style: { minHeight: '160px' } }, busy === 'memory-reload' ? t('memory.reloading') : t('loading'))
              : h(React.Fragment, null,
                  h('label', { className: 'wm-sr-only', htmlFor: 'wm-memory-input' }, t('memory.title')),
                  h('textarea', { id: 'wm-memory-input', className: 'wm-textarea', value: draft, placeholder: t('memory.placeholder'), spellCheck: false, disabled: isBusy, onChange: onMemoryChange }),
                  h('div', { className: 'wm-memory-footer' },
                    h('span', null, h('span', { className: 'wm-memory-count' }, t('memory.bytes', { bytes: bytes.toLocaleString() })), h('span', { className: 'wm-memory-limit' }, t('memory.autoLimit'))),
                    h('div', { className: 'wm-form-actions' },
                      memory.dirty && h(Button, { variant: 'ghost', className: 'wm-btn-sm', disabled: isBusy, onClick: discardMemory }, t('memory.discard')),
                      h(Button, { variant: 'ghost', className: 'wm-btn-sm', disabled: isBusy, busy: reloading, onClick: () => { void reloadMemory() } }, reloading ? t('memory.reloading') : t('memory.reload')),
                      h(Button, { variant: 'primary', disabled: !canSave || saving, busy: saving, onClick: () => { void saveMemory() } }, saving ? t('memory.saving') : t('memory.save')))),
                  problem !== null && h('div', { className: 'wm-inline-error', role: 'alert' }, problem)))
      }

      const renderSessions = () => {
        const rows = sessions || []
        const selectable = rows.filter(item => !item.archived)
        const selectedRows = rows.filter(item => sessionSelection.includes(item.sessionId) && !item.archived)
        const allSelected = selectable.length > 0 && selectable.every(item => sessionSelection.includes(item.sessionId))
        const toggleOne = id => setSessionSelection(previous => previous.includes(id) ? previous.filter(value => value !== id) : [...previous, id])
        const toggleAll = () => setSessionSelection(allSelected ? [] : selectable.map(item => item.sessionId))
        return h('div', { className: 'wm-stack' },
          h('div', { className: 'wm-session-head' },
            h('div', { style: { minWidth: 0 } },
              h('h3', { className: 'wm-section-title' }, h(HistoryGlyph, { size: 17 }), t('sessions.title')),
              h('p', { className: 'wm-desc', style: { margin: '6px 0 0' } }, t('sessions.description')),
              h('p', { className: 'wm-hint', style: { margin: '4px 0 0' } }, `${t('overview.sessionsSummary', { count: workspace.sessionCount })} · ${t('list.activeSessions', { count: workspace.activeSessionCount })} · ${t('list.archivedSessions', { count: workspace.archivedSessionCount })}`)),
            h('div', { className: 'wm-form-actions' },
              h(Button, { variant: 'outline', className: 'wm-btn-sm', disabled: isBusy || sessionsLoading, busy: sessionsLoading, onClick: () => { void loadSessions(false) } }, h(RefreshGlyph, { size: 14 }), t('refresh')),
              h(Button, { variant: 'primary', disabled: isBusy || selectedRows.length === 0, busy: busy === 'sessions-archive', onClick: archiveSelectedSessions },
                h(ArchiveGlyph, { size: 14 }), busy === 'sessions-archive' ? t('sessions.archiving') : t('sessions.archiveSelected', { count: selectedRows.length })))),
          sessionsError !== null && h('div', { className: 'wm-memory-error', role: 'alert' },
            h('div', null, `${t('sessions.loadFailed')}: ${sessionsError}`),
            h(Button, { variant: 'outline', className: 'wm-btn-sm', onClick: () => { void loadSessions(false) } }, t('retry'))),
          sessionsLoading && sessions === null
            ? h('div', { className: 'wm-panel wm-state', style: { minHeight: '160px' } }, t('loading'))
            : sessions !== null && rows.length === 0
              ? h('div', { className: 'wm-panel wm-empty', style: { minHeight: '220px' } }, h('h2', null, t('sessions.empty')))
              : sessions !== null && h('div', { className: 'wm-session-list', role: 'group' },
                  h('div', { className: 'wm-session-row wm-session-row-head' },
                    h('input', { type: 'checkbox', className: 'wm-checkbox', checked: allSelected, disabled: selectable.length === 0 || busy === 'sessions-archive', onChange: toggleAll, 'aria-label': t('sessions.selectAll') }),
                    h('span', { className: 'wm-session-heading' }, t('sessions.selectAll'))),
                  rows.map(item => {
                    const title = item.title || t('sessions.untitled')
                    const checked = sessionSelection.includes(item.sessionId)
                    const messageTime = typeof item.lastPromptAt === 'number' ? formatTime(item.lastPromptAt, localeId) : ''
                    const time = messageTime || formatTime(item.updatedAt || item.createdAt, localeId)
                    const timeLabel = messageTime ? t('sessions.lastMessage', { time: messageTime }) : (time ? t('sessions.updated', { time }) : '')
                    return h('label', { key: item.sessionId, className: `wm-session-row${item.archived ? ' wm-session-row-archived' : ''}${checked ? ' wm-session-row-selected' : ''}` },
                      h('input', { type: 'checkbox', className: 'wm-checkbox', checked, disabled: item.archived || busy === 'sessions-archive', onChange: () => toggleOne(item.sessionId), 'aria-label': t('sessions.select', { title }) }),
                      h('span', { className: 'wm-session-main' },
                        h('span', { className: 'wm-session-title-line' },
                          h('span', { className: 'wm-session-title', title }, title),
                          item.active && h(Badge, { tone: 'warn' }, t('sessions.active')),
                          item.archived && h(Badge, { tone: 'success' }, t('sessions.archived'))),
                        h('span', { className: 'wm-session-meta' }, `${timeLabel ? `${timeLabel} · ` : ''}${t('sessions.id', { id: shortSessionId(item.sessionId) })}`)))
                  })))
      }

      const renderRemove = () => h('div', { className: 'wm-stack' },
        h('div', { className: 'wm-panel wm-archive-box' },
          h('h3', null, h(FolderGlyph, { size: 17 }), t('remove.dshTitle')),
          h('p', { className: 'wm-desc' }, t('remove.dshDesc')),
          h(Button, { variant: 'outline', disabled: isBusy, busy: busy === 'remove-dsh', onClick: () => setConfirm({
            title: t('remove.dshConfirmTitle'), message: t('remove.dshConfirmBody', { name: workspace.title }), confirmLabel: t('remove.dshConfirmButton'), tone: 'danger',
            onConfirm: () => { setConfirm(null); void removeFromDsh() },
          }) }, busy === 'remove-dsh' ? t('loading') : h(React.Fragment, null, h(FolderGlyph, { size: 14 }), t('remove.dshButton')))),
        h('div', { className: 'wm-panel wm-danger-zone' },
          h('h3', null, h(TrashGlyph, { size: 17 }), t('remove.permanentTitle')),
          h('p', null, t('remove.permanentDesc')),
          h(Button, { variant: 'danger', disabled: isBusy, onClick: () => openDeleteFlow([workspaceId], async results => { const ok = results.some(item => item.ok); await load(true); emitDataChanged(); if (ok) onClose() }, 'remove') },
            h(TrashGlyph, { size: 14 }), t('remove.permanentButton'))))

      const renderBody = () => {
        if (state === null) return h('div', { className: 'wm-state', 'aria-busy': true }, t('loading'))
        if (!workspace) return h('div', { className: 'wm-state', role: 'alert' }, t('error.load'), h(Button, { variant: 'outline', disabled: isBusy, onClick: () => { void load(false) } }, t('retry')))
        if (!workspace.initialized) {
          if (busy === 'init') return h('div', { className: 'wm-state' }, t('modal.initing'))
          if (tab === 'sessions') return renderSessions()
          if (tab === 'remove') return renderRemove()
          return renderNotInitialized()
        }
        if (tab === 'links') return renderLinks(workspace)
        if (tab === 'memory') return renderMemory(workspace)
        if (tab === 'sessions') return renderSessions()
        if (tab === 'remove') return renderRemove()
        return renderOverview()
      }

      const showTabs = Boolean(workspace)
      const manager = h('div', { className: 'wm-backdrop', role: 'presentation', onMouseDown: event => { if (event.target === event.currentTarget && !isBusy) requestClose() } },
        h('section', { id: 'wm-manager-modal', className: 'wm-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'wm-modal-title', tabIndex: -1 },
          h('header', { className: 'wm-modal-head' },
            h('div', { className: 'wm-modal-title-wrap' },
              h('div', { className: 'wm-modal-eyebrow' }, h(FolderGlyph, { size: 14 }), t('eyebrow')),
              h('h2', { id: 'wm-modal-title', className: 'wm-modal-title' }, (workspace && workspace.title) || request.displayTitle || t('panel')),
              h('div', { className: 'wm-path wm-modal-path' }, request.path || (workspace && workspace.path) || '')),
            h('button', { ref: closeRef, type: 'button', className: 'wm-icon-btn', 'aria-label': t('close'), disabled: isBusy, onClick: requestClose }, h(CloseGlyph, { size: 17 }))),
          h(NoticeBanner, { notice, onClose: dismiss, t }),
          showTabs && h('nav', { className: 'wm-modal-tabs', role: 'tablist' },
            [['overview', 'modal.tab.overview'], ['links', 'modal.tab.links'], ['memory', 'modal.tab.memory'], ['sessions', 'modal.tab.sessions'], ['remove', 'modal.tab.remove']].map(([key, label]) => h('button', {
              key, type: 'button', role: 'tab', 'aria-selected': tab === key, className: `wm-modal-tab${tab === key ? ' wm-modal-tab-active' : ''}`, onClick: () => setTab(key),
            }, t(label)))),
          h('div', { className: 'wm-modal-body' }, renderBody()),
          workspace && h('footer', { className: 'wm-modal-footer' },
            h(Button, { variant: 'outline', disabled: isBusy, onClick: () => { void load(true) } }, h(RefreshGlyph, { size: 14 }), t('refresh')),
            tab !== 'remove' && h(Button, { variant: 'primary', disabled: isBusy || !initialized, busy: busy === 'open', onClick: () => { void startSession() } }, busy === 'open' ? t('modal.opening') : t('modal.startSession')))))
      if (!confirm) return manager
      return h(React.Fragment, null, manager,
        h(ConfirmDialog, { ...confirm, t, onCancel: () => setConfirm(null) }))
    }

    /* ----------------------------- Archive dialog ----------------------------- */
    function ArchiveDialog({ workspaceIds, activeCount, t, onDone, onClose }) {
      const [busy, setBusy] = useState(false)
      const [result, setResult] = useState(null)
      const [error, setError] = useState(null)
      const run = async () => {
        setBusy(true); setError(null)
        try { const value = await api('archive', { workspaceIds, stopActive: true }); setResult(value); emitDataChanged() } catch (reason) { setError(errorMessage(reason)) } finally { setBusy(false) }
      }
      const close = () => { if (busy) return; const done = onDone; onClose(); if (done && result) done(result) }
      useEffect(() => { const target = document.getElementById('wm-archive-cancel'); if (target) target.focus() }, [])
      useEffect(() => {
        const onKey = event => { if (event.key === 'Escape' && !busy) { event.preventDefault(); close() } }
        window.addEventListener('keydown', onKey)
        return () => { window.removeEventListener('keydown', onKey) }
      }, [busy, result, onDone, onClose])
      const ok = result ? result.results.filter(item => item.ok) : []
      const failed = result ? result.results.filter(item => !item.ok) : []
      const archived = ok.reduce((sum, item) => sum + (item.archivedSessionCount || 0), 0)
      const activeBody = h(React.Fragment, null,
        h('p', { className: 'wm-desc' }, t('archive.activeBody', { count: activeCount })),
        h('div', { className: 'wm-warning-box wm-warning-soft' }, t('archive.desc')),
        error !== null && h('div', { className: 'wm-inline-error', role: 'alert' }, error))
      const successBanner = failed.length === 0 && ok.length > 0
        ? h('div', { className: `wm-notice ${archived === 0 ? 'wm-notice-info' : 'wm-notice-success'}`, role: 'status' }, h(CheckGlyph, { size: 16 }), h('span', null, archived === 0 ? t('archive.none') : t('archive.done', { workspaces: ok.length, sessions: archived })))
        : null
      const failureList = failed.length > 0
        ? h('div', { className: 'wm-warning-box' }, t('archive.failedTitle'),
            h('ul', { className: 'wm-result-list' }, failed.map(item => h('li', { key: item.workspaceId, className: 'wm-result-item wm-result-fail' }, `${item.title || item.workspaceId} — ${itemMessage(item)}`))))
        : null
      const footerButtons = result === null
        ? [h(Button, { key: 'cancel', id: 'wm-archive-cancel', variant: 'outline', disabled: busy, onClick: close }, t('cancel')), h(Button, { key: 'run', variant: 'primary', disabled: busy, busy, onClick: () => { void run() } }, h(ArchiveGlyph, { size: 14 }), t('archive.stopAndArchive'))]
        : [h(Button, { key: 'done', variant: 'primary', onClick: close }, t('done'))]
      const header = h('header', { className: 'wm-modal-head' },
        h('div', { className: 'wm-modal-title-wrap' }, h('h2', { id: 'wm-archive-title', className: 'wm-modal-title' }, t('archive.title'))),
        !result && h('button', { type: 'button', className: 'wm-icon-btn', disabled: busy, 'aria-label': t('close'), onClick: close }, h(CloseGlyph, { size: 17 })))
      return h('div', { className: 'wm-backdrop', role: 'presentation' },
        h('section', { className: 'wm-modal wm-modal-sm', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'wm-archive-title' },
          header,
          h('div', { className: 'wm-dialog-body' }, result === null ? activeBody : successBanner, result !== null && failureList),
          h('footer', { className: 'wm-dialog-footer' }, footerButtons)))
    }

    /* ----------------------------- Delete dialog ----------------------------- */
    function DeleteDialog({ workspaceIds, t, localeId, onDone, onClose }) {
      const [preflight, setPreflight] = useState(null)
      const [loading, setLoading] = useState(true)
      const [loadError, setLoadError] = useState(null)
      const [phrase, setPhrase] = useState('')
      const [busy, setBusy] = useState(false)
      const [result, setResult] = useState(null)
      const [runError, setRunError] = useState(null)
      const phraseRef = useRef(null)
      const load = useCallback(async () => {
        setLoading(true); setLoadError(null)
        try { setPreflight(await api('deletePreflight', { workspaceIds, locale: localeId })) } catch (error) { setLoadError(errorMessage(error)) } finally { setLoading(false) }
      }, [workspaceIds, localeId])
      useEffect(() => { void load() }, [load])
      useEffect(() => { if (preflight && preflight.canDelete && phraseRef.current) phraseRef.current.focus() }, [preflight])
      useEffect(() => {
        const onKey = event => { if (event.key === 'Escape' && !busy) { event.preventDefault(); close() } }
        window.addEventListener('keydown', onKey)
        return () => { window.removeEventListener('keydown', onKey) }
      }, [busy, result, onDone, onClose])
      const run = async () => {
        setBusy(true); setRunError(null)
        try { const value = await api('delete', { workspaceIds, confirmation: phrase, locale: localeId }); setResult(value); emitDataChanged() } catch (error) { setRunError(errorMessage(error)) } finally { setBusy(false) }
      }
      const close = () => { if (busy) return; const done = onDone; onClose(); if (done && result) done(result.results) }
      const expected = preflight ? preflight.confirmationPhrase : ''
      const items = preflight && Array.isArray(preflight.items) ? preflight.items : []
      const canDelete = Boolean(preflight && preflight.canDelete && phrase === expected && !busy)
      const activeCount = items.reduce((sum, item) => sum + (item.activeSessionCount || 0), 0)
      const hasBlocked = items.some(item => !item.allowed)
      const preflightContent = result === null && preflight
        ? h(React.Fragment, null,
            h('p', { id: 'wm-delete-desc', className: 'wm-desc' }, t('delete.warning')),
            h('ul', { className: 'wm-danger-list' }, items.map(item => h('li', { key: item.workspaceId, className: 'wm-danger-item' },
              h('span', { style: { color: item.allowed ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-state-warn-primary)', marginTop: '2px' } }, item.allowed ? h(TrashGlyph, { size: 15 }) : h(AlertGlyph, { size: 15 })),
              h('div', { className: 'wm-danger-item-copy' },
                h('div', { className: 'wm-danger-item-name' }, item.title || item.workspaceId),
                h('div', { className: 'wm-path', style: { color: 'var(--dsw-alias-label-secondary)', marginTop: '2px' } }, item.path || '—'),
                !item.allowed && h('div', { className: 'wm-danger-item-reason' }, (item.reasons || []).join('；')),
                item.allowed && h('div', { className: 'wm-danger-item-meta' }, `${t('overview.sessionsSummary', { count: item.sessionCount || 0 })} · ${t('delete.includedLinks', { count: item.linkCount || 0 })}${item.activeSessionCount ? ` · ${t('delete.activeNote', { count: item.activeSessionCount })}` : ''}`))))),
            hasBlocked && h('div', { className: 'wm-warning-box wm-warning-soft' }, h('strong', null, t('delete.blockedTitle')), ' ', t('delete.blockedHint')),
            h('div', { className: 'wm-warning-box' }, t('delete.linksNote'), h('br'), t('delete.sessionsNote')),
            activeCount > 0 && h('div', { className: 'wm-warning-box wm-warning-soft' }, t('delete.activeNote', { count: activeCount })),
            h(Field, { label: t('delete.confirmLabel', { phrase: expected }), htmlFor: 'wm-delete-phrase', style: { marginTop: '12px' } },
              h('input', { ref: phraseRef, id: 'wm-delete-phrase', className: 'wm-input', value: phrase, disabled: busy || !preflight.canDelete, placeholder: expected, autoComplete: 'off', onChange: event => setPhrase(event.target.value) })),
            runError !== null && h('div', { className: 'wm-inline-error', role: 'alert' }, runError))
        : null
      const resultContent = result !== null
        ? h('div', null,
            h('p', { className: 'wm-desc' }, okText(result.results, t)),
            h('ul', { className: 'wm-result-list' }, result.results.map(item => h('li', { key: item.workspaceId, className: `wm-result-item ${item.ok ? 'wm-result-ok' : 'wm-result-fail'}` },
              `${item.ok ? '✓ ' : '✕ '}${item.title || item.workspaceId}${item.ok ? '' : ` — ${itemMessage(item)}`}`,
              item.ok && h('div', { style: { color: 'var(--dsw-alias-label-secondary)', marginTop: '3px' } }, `${item.path} · ${t('delete.summarySuccess', { count: 1, links: item.unlinkedCount || 0 })}`)))))
        : null
      return h('div', { className: 'wm-backdrop', role: 'presentation' },
        h('section', { className: 'wm-modal wm-modal-sm', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'wm-delete-title', 'aria-describedby': 'wm-delete-desc' },
          h('header', { className: 'wm-modal-head' },
            h('div', { className: 'wm-modal-title-wrap' }, h('div', { className: 'wm-modal-eyebrow', style: { color: 'var(--dsw-alias-state-error-primary)' } }, h(AlertGlyph, { size: 14 }), t('delete.title')),
              h('h2', { id: 'wm-delete-title', className: 'wm-modal-title' }, workspaceIds.length === 1 ? t('delete.titleOne') : t('delete.bulkTitle', { count: workspaceIds.length }))),
            !result && h('button', { type: 'button', className: 'wm-icon-btn', disabled: busy, 'aria-label': t('close'), onClick: close }, h(CloseGlyph, { size: 17 }))),
          h('div', { className: 'wm-dialog-body' },
            loading && h('div', { className: 'wm-state' }, t('delete.loading')),
            loadError !== null && h('div', { className: 'wm-error wm-memory-error', role: 'alert' }, t('delete.preflightFailed'), ': ', loadError, h('div', null, h(Button, { variant: 'outline', className: 'wm-btn-sm', onClick: () => { void load() } }, t('retry')))),
            preflightContent,
            resultContent),
          h('footer', { className: 'wm-dialog-footer' },
            result === null && h(Button, { variant: 'outline', disabled: busy, onClick: close }, t('cancel')),
            result === null && h(Button, { variant: 'danger', disabled: !canDelete, busy, onClick: () => { void run() } }, busy ? t('delete.deleting') : h(React.Fragment, null, h(TrashGlyph, { size: 14 }), t('delete.confirmButton'))),
            result !== null && h(Button, { variant: 'primary', onClick: close }, t('done')))))
    }
    function okText(results, t) {
      const ok = results.filter(item => item.ok)
      const failed = results.filter(item => !item.ok)
      if (failed.length === 0) return t('delete.summarySuccess', { count: ok.length, links: ok.reduce((sum, item) => sum + (item.unlinkedCount || 0), 0) })
      return `${t('delete.summarySuccess', { count: ok.length, links: ok.reduce((sum, item) => sum + (item.unlinkedCount || 0), 0) })} ${t('delete.summaryPartial', { ok: ok.length, failed: failed.length })}`
    }

    /* ----------------------- Named workspace creation ----------------------- */
    function CreateWorkspaceDialog({ t, workspaceRoot, onPicked, onCancel }) {
      const [name, setName] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const inputRef = useRef(null)
      useEffect(() => { if (inputRef.current) inputRef.current.focus() }, [])
      const cancel = () => { if (busy) return; onCancel() }
      useEffect(() => {
        const onKey = event => { if (event.key === 'Escape' && !busy) { event.preventDefault(); event.stopPropagation(); onCancel() } }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
      }, [busy])
      const submit = async event => {
        if (event) event.preventDefault()
        const value = name.trim()
        if (value === '') { setError(t('newWs.invalidName')); return }
        setError(null); setBusy(true)
        try {
          const created = await api('createWorkspaceByName', { name: value })
          onPicked(created.path)
        } catch (reason) { setError(errorMessage(reason)); setBusy(false) }
      }
      return h('div', { className: 'wm-backdrop wm-confirm-layer', role: 'presentation', onMouseDown: event => { if (event.target === event.currentTarget) cancel() } },
        h('section', { className: 'wm-modal wm-modal-sm', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'wm-new-ws-title' },
          h('header', { className: 'wm-modal-head' },
            h('div', { className: 'wm-modal-title-wrap' }, h('h2', { id: 'wm-new-ws-title', className: 'wm-modal-title' }, t('newWs.title')))),
          h('form', { onSubmit: submit },
            h('div', { className: 'wm-dialog-body' },
              h('p', { className: 'wm-desc', style: { margin: '0 0 14px' } }, t('newWs.description')),
              h(Field, { label: t('newWs.nameLabel'), htmlFor: 'wm-new-ws-name' },
                h('input', { ref: inputRef, id: 'wm-new-ws-name', className: 'wm-input', value: name, maxLength: 80, disabled: busy, placeholder: t('newWs.namePlaceholder'), onChange: event => { setName(event.target.value); setError(null) } })),
              workspaceRoot && h('p', { className: 'wm-hint', style: { margin: '10px 0 0', overflowWrap: 'anywhere' } }, `${t('newWs.rootLabel')}：`, h('code', null, workspaceRoot)),
              error !== null && h('div', { className: 'wm-inline-error', role: 'alert', style: { marginTop: '10px' } }, error)),
            h('footer', { className: 'wm-dialog-footer' },
              h(Button, { variant: 'outline', disabled: busy, onClick: cancel }, t('newWs.cancel')),
              h(Button, { variant: 'primary', type: 'submit', busy, disabled: busy }, busy ? t('newWs.creating') : t('newWs.confirm'))))))
    }

    /**
     * Occupant of DSH's directory-flow holes. Clicking the native “Add workspace”
     * opens this instead of the OS folder chooser. With the feature off it simply
     * delegates to the same native directory picker the shipped occupant uses.
     */
    function DirectoryFlowBridge(props) {
      const { open, pickFolder, named = true } = props
      const armed = useRef(false)
      const latest = useRef(props)
      latest.current = props
      useEffect(() => {
        if (!open) {
          armed.current = false
          if (overlayState !== null && overlayState.kind === 'createWorkspace') setOverlay(null)
          return
        }
        if (armed.current) return
        armed.current = true
        void (async () => {
          let settings = LAST_SETTINGS
          if (settings === null) {
            try { const next = await api('state'); LAST_SETTINGS = next.settings; STATE_CACHE = next; settings = next.settings }
            catch (error) { latest.current.onError(errorMessage(error)); return }
          }
          if (named && settings && settings.namedWorkspaceCreation) {
            setOverlay({ kind: 'createWorkspace', workspaceRoot: settings.workspaceRoot || '', onPicked: path => latest.current.onPicked(path), onCancel: () => latest.current.onCancel() })
            return
          }
          try {
            const picked = await pickFolder()
            if (picked === null || picked === undefined) latest.current.onCancel()
            else latest.current.onPicked(picked)
          } catch (error) { latest.current.onError(errorMessage(error)) }
        })()
      }, [open])
      return null
    }

    function OverlayHost({ t, localeId, pickFolder, openWorkspace }) {
      const [state, setState] = useState(overlayState)
      useEffect(() => subscribeOverlay(setState), [])
      if (state === null) return null
      let dialog = null
      if (state.kind === 'manager') dialog = h(ManagerModal, { request: state.request, t, localeId, pickFolder, openWorkspace, onClose: closeOverlay })
      else if (state.kind === 'archive') {
        const onClose = () => setOverlay(state.returnTo || null)
        dialog = h(ArchiveDialog, { workspaceIds: state.workspaceIds, activeCount: state.activeCount, t, onDone: state.onDone, onClose })
      } else if (state.kind === 'delete') {
        const onClose = () => setOverlay(state.returnTo || null)
        dialog = h(DeleteDialog, { workspaceIds: state.workspaceIds, t, localeId, onDone: state.onDone, onClose })
      } else if (state.kind === 'createWorkspace') {
        dialog = h(CreateWorkspaceDialog, {
          t, workspaceRoot: state.workspaceRoot,
          onCancel: () => { setOverlay(null); state.onCancel() },
          onPicked: path => { setOverlay(null); state.onPicked(path) },
        })
      }
      if (dialog === null) return null
      return h(React.Fragment, null, h('style', { key: 'styles' }, CSS), dialog)
    }

    class Boundary extends React.Component {
      constructor(props) { super(props); this.state = { error: null } }
      static getDerivedStateFromError(error) { return { error } }
      componentDidCatch(error, info) { if (typeof console !== 'undefined' && console.error) console.error('workspace-manager: UI render failed', error, info) }
      render() {
        if (this.state.error) return h('div', { role: 'alert', style: { padding: '24px', color: 'var(--dsw-alias-state-error-primary)' } }, h('strong', null, this.props.title || 'Workspace manager'), h('pre', { style: { whiteSpace: 'pre-wrap', marginTop: '8px' } }, errorMessage(this.state.error)))
        return this.props.children
      }
    }

    return {
      inject: ['slots', 'locale', 'layout', 'uiWorkspace', 'contextMenus'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, LOCALES), 'workspace-manager: dictionaries')
        const t = ctx.locale.bind(NS)
        ACTIVE_T = t
        const localeId = ctx.locale.getLocale ? ctx.locale.getLocale().id : 'zh'
        const pickFolder = () => ctx.uiWorkspace.pickDirectory()
        const openWorkspace = async workspaceId => { await ctx.uiWorkspace.openWorkspace(workspaceId); ctx.layout.selectPanel(null) }
        ctx.effect(() => {
          const guard = event => { if (DRAFT_CACHE.size === 0) return; event.preventDefault(); event.returnValue = '' }
          window.addEventListener('beforeunload', guard)
          return () => { window.removeEventListener('beforeunload', guard) }
        }, 'workspace-manager: unsaved memory guard')
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS },
          function WorkspaceManagerGlobalPage(props) {
            return h(Boundary, { title: 'Workspace manager' }, h(GlobalPage, { ...props, pickFolder, openWorkspace, localeId }))
          }))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 15, locale: NS, label: () => t('panel') }, WorkspaceManagerPanelIcon))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'workspace-manager-overlay', order: 700, locale: NS },
          function WorkspaceManagerGlobalOverlay(props) { return h(Boundary, { title: 'Workspace manager' }, h(OverlayHost, { ...props, localeId, pickFolder, openWorkspace })) }))
        ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({ name: 'contextMenu.icon', key: 'workspaceManager.open' }, WorkspaceMenuIcon))
        for (const [slotName, named] of [
          ['sidebar.workspaces.directoryFlow', true],
          ['conversation.hero.workspace.directoryFlow', true],
          ['workspace.picker.directoryFlow', true],
          ['workspace.dialogs.directoryFlow', false],
        ]) {
          ctx.slots.inject(slotName, () => ctx.slots.register({ name: slotName, locale: NS, priority: -1 },
            function WorkspaceToolsDirectoryFlow(props) {
              return h(Boundary, { title: 'Workspace manager' }, h(DirectoryFlowBridge, { ...props, pickFolder, named }))
            }))
        }
        ctx.effect(() => ctx.contextMenus.register({
          id: 'workspace.manager.enhance', target: 'workspace', order: 280,
          resolve: target => [{
            id: 'open-manager', label: t('menu.open'), icon: { key: 'workspaceManager.open' },
            run: () => { openWorkspaceManager({ workspaceId: target.workspaceId, path: target.path, displayTitle: target.displayTitle }) },
          }],
        }), 'workspace-manager: native workspace menu')
      },
    }
  },
})
