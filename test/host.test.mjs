import assert from 'node:assert'
import { existsSync, promises as fsp } from 'node:fs'
import { Readable } from 'node:stream'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { WorkspaceManagerHost, validateSettings } from '../index.js'

const base = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-workspace-tools-v2-'))
const stateFile = path.join(base, 'plugin-state', 'settings.json')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

try {
  const root = path.join(base, 'workspaces')
  const aDir = path.join(root, 'alpha')
  const bDir = path.join(root, 'beta')
  const cDir = path.join(root, 'gamma')
  const extA = path.join(base, 'linked-a')
  const extB = path.join(base, 'linked-b')
  const extC = path.join(base, 'linked-c')
  const extD = path.join(base, 'linked-d')
  await Promise.all([aDir, bDir, cDir, extA, extB, extC, extD].map(dir => fsp.mkdir(dir, { recursive: true })))
  await fsp.writeFile(path.join(extA, 'note.txt'), 'keep-a', 'utf8')
  await fsp.writeFile(path.join(extB, 'note.txt'), 'keep-b', 'utf8')
  await fsp.writeFile(path.join(extD, 'note.txt'), 'keep-d', 'utf8')
  await fsp.mkdir(path.join(aDir, 'existing'), { recursive: true })
  await fsp.writeFile(path.join(aDir, 'existing', 'user.txt'), 'keep user file', 'utf8')

  const workspaces = new Map()
  const archived = new Set()
  const active = new Set()
  const sessions = []
  const agents = new Map()
  const sessionTitles = new Map()
  let observeCalls = 0
  const grants = []
  const disposed = []
  const failPaths = new Set()
  const llmCalls = []
  const llmResponses = []
  const listeners = new Map()
  const captured = { context: null }

  function makeEntity(dir, title) {
    const now = new Date().toISOString()
    const entity = {
      id: randomUUID(), path: dir, title, createdAt: now, updatedAt: now, sessionIds: [],
      getSessionHeaders: () => entity.sessionIds.map(id => sessions.find(s => s.id === id)?.header).filter(Boolean),
      status: async () => 'ok',
      async setTitle(next) { entity.title = next },
    }
    workspaces.set(entity.id, entity)
    return entity
  }
  const registry = {
    get archivedSessionIds() { return [...archived] },
    list: () => [...workspaces.values()],
    get: id => workspaces.get(id),
    async create(dir, title) { const canonical = await fsp.realpath(dir); return makeEntity(canonical, title ?? path.basename(canonical)) },
    async delete(id) { return workspaces.delete(id) },
    async insertBefore(id, beforeId) {
      const list = [...workspaces.values()]
      const from = list.findIndex(item => item.id === id)
      if (from < 0) return []
      const [moved] = list.splice(from, 1)
      const target = beforeId === undefined ? list.length : list.findIndex(item => item.id === beforeId)
      list.splice(target < 0 ? list.length : target, 0, moved)
      workspaces.clear()
      for (const item of list) workspaces.set(item.id, item)
      return list.map(item => item.id)
    },
    async archiveAllSessions(id) {
      const entity = workspaces.get(id)
      if (!entity) return undefined
      const candidates = entity.sessionIds.filter(sessionId => !archived.has(sessionId))
      const activeSessions = candidates.filter(sessionId => active.has(sessionId))
      if (activeSessions.length > 0) {
        const error = new Error('active sessions')
        error.name = 'WorkspaceActiveSessionsError'
        error.sessions = activeSessions.map(sessionId => ({ sessionId, activity: [] }))
        throw error
      }
      for (const sessionId of candidates) archived.add(sessionId)
      return candidates
    },
    async archiveSession(sessionId, options = {}) {
      if (archived.has(sessionId)) return
      if (active.has(sessionId) && options.stopActivity !== true) {
        const error = new Error('active session')
        error.name = 'WorkspaceActiveSessionError'
        throw error
      }
      if (options.stopActivity === true) active.delete(sessionId)
      archived.add(sessionId)
    },
  }
  const sandboxPolicy = {
    registerWritableRoot(session, dir) {
      if (failPaths.has(dir)) throw new Error('simulated sandbox rejection')
      const record = { sessionId: session.id, dir, disposed: false }
      grants.push(record)
      return () => { if (!record.disposed) { record.disposed = true; disposed.push({ sessionId: session.id, dir }) } }
    },
  }
  const llm = {
    async *stream(options) {
      llmCalls.push(options)
      const output = llmResponses.shift()
      if (output instanceof Error) throw output
      yield { type: 'text-delta', text: output ?? 'NO_CHANGE' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const services = {
    workspaceRegistry: registry, sandboxPolicy, llm,
    agents: { get: id => agents.get(id), list: () => [...agents.values()] },
    sessions: { list: () => sessions, get: id => sessions.find(s => s.id === id) },
    sessionQuery: {
      async readTitleSnapshots(ids) {
        return ids.map(sessionId => ({ sessionId, status: 'fulfilled', value: sessionTitles.has(sessionId) ? { session: { id: sessionId }, title: { title: sessionTitles.get(sessionId), updatedAt: 1000 } } : { session: { id: sessionId } } }))
      },
      async observeSession(sessionId) {
        observeCalls += 1
        throw new Error('cold observeSession must not be used on list paths')
      },
    },
    workingDirectory: { get: session => session.header.cwd },
    agentDefaultModel: { currentSelection: () => ({ provider: 'fake', model: 'fake-model' }) },
  }
  const ctx = {
    workspaceRegistry: registry, sandboxPolicy, logger: { warn() {}, error() {} },
    get: name => services[name],
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') listeners.disposers = [...(listeners.disposers || []), dispose] },
    on(name, fn) { const list = listeners.get(name) || []; list.push(fn); listeners.set(name, list); return () => {} },
    webServer: { register() { return () => {} } },
    systemPrompt: {
      getContextOrder: () => 110,
      context(options) { captured.context = options; return () => {} },
    },
  }
  async function addSession(workspaceId, id, userText = '以后都先给结论，再解释。') {
    const entity = workspaces.get(workspaceId)
    const session = {
      id,
      header: { id, cwd: entity.path, createdAt: Date.now() },
      requestHeader: () => ({ config: { provider: 'fake', model: 'fake-model' } }),
      deriveMessages: () => [
        { role: 'user', content: [{ type: 'text', text: userText }] },
        { role: 'assistant', content: [{ type: 'text', text: '明白。' }] },
      ],
    }
    sessions.push(session)
    entity.sessionIds.push(id)
    agents.set(id, { id, status: 'idle' })
    return session
  }

  const alpha = await registry.create(aDir, 'Alpha')
  const beta = await registry.create(bDir, 'Beta')
  const host = new WorkspaceManagerHost(ctx, { stateFile, autoMemoryDelayMs: 15 })
  ctx.systemPrompt.context({ text: assembly => host.renderContext(assembly.session) })

  let state = await host.state()
  assert.equal(state.workspaces.length, 2)
  assert.equal(state.workspaces.every(w => !w.initialized), true)
  assert.equal(state.settings.infoDirName, '.dsh')

  const initialized = await host.initializeWorkspace({ workspaceId: alpha.id })
  assert.equal(initialized.initialized, true)
  const infoA = path.join(alpha.path, '.dsh')
  for (const rel of ['workspace.json', 'memory/MEMORY.md', 'sessions/index.json']) await assert.doesNotReject(fsp.access(path.join(infoA, rel)))
  assert.equal((await fsp.stat(path.join(infoA, 'memory', 'history'))).isDirectory(), true)
  for (const absent of ['scripts', 'tmp', 'memory/README.md', 'sessions/README.md']) await assert.rejects(fsp.access(path.join(aDir, absent)))
  assert.equal(await fsp.readFile(path.join(aDir, 'existing', 'user.txt'), 'utf8'), 'keep user file')

  assert.throws(() => validateSettings({ infoDirName: '../outside' }), /资料目录/)
  assert.throws(() => validateSettings({ infoDirName: 'a/b' }), /资料目录/)
  assert.throws(() => validateSettings({ infoDirName: 'CON' }), /保留名称/)
  let saved = await host.saveSettings({ infoDirName: '.dshdata', autoInitNewWorkspaces: true, autoLoadMemory: true, autoBuildMemory: true })
  assert.equal(saved.settings.infoDirName, '.dshdata')
  assert.equal(saved.workspaces.find(w => w.workspaceId === alpha.id).infoDir, '.dsh')
  assert.equal(saved.workspaces.find(w => w.workspaceId === beta.id).initialized, false)
  const gamma = await registry.create(cDir, 'Gamma')
  state = await host.state()
  assert.equal(state.workspaces.find(w => w.workspaceId === gamma.id).initialized, true)
  assert.equal(state.workspaces.find(w => w.workspaceId === gamma.id).infoDir, '.dshdata')
  await assert.doesNotReject(fsp.access(path.join(gamma.path, '.dshdata', 'workspace.json')))

  const sessionA = await addSession(alpha.id, 'sess-alpha')
  const sessionG = await addSession(gamma.id, 'sess-gamma', '项目代号蓝鲸。')
  sessionTitles.set('sess-alpha', 'Alpha planning')
  sessionTitles.set('sess-gamma', 'Gamma notes')
  host.ensureSessionGrants(sessionA)
  host.ensureSessionGrants(sessionG)

  let alphaView = await host.addLink({ workspaceId: alpha.id, path: extA, name: '客户资料' })
  assert.equal(alphaView.links.length, 1)
  assert.equal(alphaView.activeGrantedSessions, 1)
  alphaView = await host.addLink({ workspaceId: alpha.id, path: extB })
  assert.equal(alphaView.links.length, 2)
  const extAReal = await fsp.realpath(extA)
  const extBReal = await fsp.realpath(extB)
  const extCReal = await fsp.realpath(extC)
  assert.deepEqual(grants.filter(g => !g.disposed).map(g => g.dir).sort(), [extAReal, extBReal].sort())
  await assert.rejects(host.addLink({ workspaceId: alpha.id, path: extA }), /已经关联/)
  await assert.rejects(host.addLink({ workspaceId: alpha.id, path: path.join(aDir, 'existing') }), /不能位于工作区文件夹内部/)

  failPaths.add(extCReal)
  alphaView = await host.addLink({ workspaceId: alpha.id, path: extC })
  assert.equal(alphaView.grantFailures, 1)
  assert.equal(alphaView.activeGrantedSessions, 0)
  failPaths.delete(extCReal)
  alphaView = (await host.state()).workspaces.find(w => w.workspaceId === alpha.id)
  assert.equal(alphaView.grantFailures, 0)
  assert.equal(alphaView.activeGrantedSessions, 1)
  const movedB = `${extB}-moved`
  await fsp.rename(extB, movedB)
  alphaView = (await host.state()).workspaces.find(w => w.workspaceId === alpha.id)
  assert.equal(alphaView.links.find(link => link.path === extBReal).status, 'missing')
  assert.equal(alphaView.activeGrantedSessions, 0)
  await fsp.rename(movedB, extB)
  alphaView = (await host.state()).workspaces.find(w => w.workspaceId === alpha.id)
  assert.equal(alphaView.activeGrantedSessions, 1)
  const linkC = alphaView.links.find(link => link.path === extCReal)
  await host.removeLink({ workspaceId: alpha.id, linkId: linkC.id })
  assert.equal(disposed.filter(entry => entry.dir === extCReal).length, 1)

  let memory = await host.writeMemory({ workspaceId: alpha.id, content: '# 工作区记忆\n\n- 用户偏好：先给结论。\n' })
  assert.ok(memory.bytes > 0)
  assert.match(captured.context.text({ session: sessionA }), /用户偏好：先给结论/)
  await wait(20)
  const externalContent = '# 工作区记忆\n\n- 外部修改：保留我。\n'
  await fsp.writeFile(path.join(infoA, 'memory', 'MEMORY.md'), externalContent, 'utf8')
  await assert.rejects(host.writeMemory({ workspaceId: alpha.id, content: 'stale', expectedUpdatedAt: memory.updatedAt }), error => error.code === 'workspace-manager/memory-conflict')
  await host.saveSettings({ autoLoadMemory: false })
  assert.doesNotMatch(captured.context.text({ session: sessionA }), /保留我/)
  assert.match(captured.context.text({ session: sessionA }), /未开启/)
  await host.saveSettings({ autoLoadMemory: true, autoBuildMemory: true })

  let promptView = await host.saveMemoryPrompt({ workspaceId: alpha.id, prompt: '  只记录项目决策和长期偏好。  ' })
  assert.equal(promptView.memoryPrompt, '只记录项目决策和长期偏好。')
  assert.equal((await host.state()).workspaces.find(w => w.workspaceId === alpha.id).memoryPrompt, '只记录项目决策和长期偏好。')
  assert.equal(JSON.parse(await fsp.readFile(path.join(infoA, 'workspace.json'), 'utf8')).memoryPrompt, '只记录项目决策和长期偏好。')
  await assert.rejects(host.saveMemoryPrompt({ workspaceId: alpha.id, prompt: 'x'.repeat(4001) }), error => error.code === 'workspace-manager/memory-prompt-invalid')

  const beforeAuto = await host.readMemory({ workspaceId: alpha.id })
  llmResponses.push('# 工作区记忆\n\n- 用户偏好：先给结论。\n- 外部修改：保留我。\n- 自动整理：项目代号蓝鲸。\n')
  host.scheduleAutoMemory(sessionA)
  assert.ok(['queued', 'running'].includes((await host.state()).workspaces.find(w => w.workspaceId === alpha.id).memoryJobState))
  await wait(90)
  const afterAuto = await host.readMemory({ workspaceId: alpha.id })
  assert.match(afterAuto.content, /自动整理：项目代号蓝鲸/)
  assert.equal(llmCalls.length, 1)
  assert.equal(llmCalls[0].provider, 'fake')
  assert.match(llmCalls[0].system, /只记录项目决策和长期偏好/)
  const historyFiles = (await fsp.readdir(path.join(infoA, 'memory', 'history'))).filter(name => name.endsWith('.json'))
  assert.equal(historyFiles.length, 1)
  const historyEntry = JSON.parse(await fsp.readFile(path.join(infoA, 'memory', 'history', historyFiles[0]), 'utf8'))
  assert.equal(historyEntry.before, beforeAuto.content)
  assert.equal(historyEntry.after, afterAuto.content)
  assert.ok(afterAuto.lastAutoMemory)
  const undone = await host.undoMemoryUpdate({ workspaceId: alpha.id })
  assert.equal(undone.content, beforeAuto.content)
  assert.equal((await fsp.readdir(path.join(infoA, 'memory', 'history'))).filter(name => name.endsWith('.json')).length, 0)

  llmResponses.push(beforeAuto.content + '\n- 第二次自动整理。\n')
  await host.runAutoMemory(sessionA, alpha.id)
  await fsp.appendFile(path.join(infoA, 'memory', 'MEMORY.md'), '\n- 手动追加。\n', 'utf8')
  await assert.rejects(host.undoMemoryUpdate({ workspaceId: alpha.id }), error => error.code === 'workspace-manager/memory-undo-conflict')

  const listedAlpha = await host.listSessions({ workspaceId: alpha.id })
  assert.deepEqual(listedAlpha.sessions.map(item => item.sessionId), ['sess-alpha'])
  assert.equal(listedAlpha.sessions[0].title, 'Alpha planning')
  assert.equal(listedAlpha.sessions[0].active, false)
  assert.equal(listedAlpha.sessions[0].archived, false)
  const betaSession1 = await addSession(beta.id, 'sess-beta-1')
  const betaSession2 = await addSession(beta.id, 'sess-beta-2')
  sessionTitles.set('sess-beta-1', 'Beta first')
  sessionTitles.set('sess-beta-2', 'Beta second')
  active.add(betaSession2.id)
  agents.get(betaSession2.id).status = 'running'
  const listedBeta = await host.listSessions({ workspaceId: beta.id })
  assert.deepEqual(listedBeta.sessions.map(item => item.sessionId), ['sess-beta-1', 'sess-beta-2'])
  assert.equal(listedBeta.sessions[1].active, true)
  const partialArchive = await host.archiveSessions({ workspaceId: beta.id, sessionIds: ['sess-beta-1', 'sess-beta-2'], stopActive: false })
  assert.equal(partialArchive.results[0].ok, true)
  assert.equal(partialArchive.results[1].ok, false)
  assert.equal(partialArchive.results[1].code, 'workspace-manager/sessions-active')
  assert.equal(archived.has('sess-beta-1'), true)
  assert.equal(archived.has('sess-beta-2'), false)
  await assert.rejects(host.archiveSessions({ workspaceId: beta.id, sessionIds: ['sess-alpha'] }), error => error.code === 'workspace-manager/session-not-found')
  const stoppedArchive = await host.archiveSessions({ workspaceId: beta.id, sessionIds: ['sess-beta-2'], stopActive: true })
  assert.equal(stoppedArchive.results[0].ok, true)
  assert.equal(archived.has('sess-beta-2'), true)
  assert.equal(active.has('sess-beta-2'), false)
  const listedBetaAfter = await host.listSessions({ workspaceId: beta.id })
  assert.equal(listedBetaAfter.sessions.every(item => item.archived), true)
  assert.equal(listedBetaAfter.sessions[0].title, 'Beta first')

  // Recent-message ordering: the newest user message wins in both lists, and
  // the setting restores the original order when switched off.
  host.activityCache.clear()
  host.noteActivity('sess-beta-2', 3000)
  host.noteActivity('sess-alpha', 2000)
  host.noteActivity('sess-gamma', 1000)
  const ordered = await host.state()
  await host.orderChain
  assert.deepEqual(ordered.workspaces.map(item => item.title), ['Beta', 'Alpha', 'Gamma'])
  assert.deepEqual(registry.list().map(item => item.title), ['Beta', 'Alpha', 'Gamma'])
  assert.equal(ordered.workspaces[0].lastPromptAt, 3000)
  const orderedBeta = await host.listSessions({ workspaceId: beta.id })
  assert.deepEqual(orderedBeta.sessions.map(item => item.sessionId), ['sess-beta-2', 'sess-beta-1'])
  assert.equal(orderedBeta.sessions[0].lastPromptAt, 3000)
  assert.equal(observeCalls, 0, 'state and listSessions must avoid cold session-log reads')
  await host.saveSettings({ recentMessagesFirst: false })
  await host.orderChain
  const originalOrder = await host.state()
  await host.orderChain
  assert.deepEqual(originalOrder.workspaces.map(item => item.title), ['Alpha', 'Beta', 'Gamma'])
  assert.deepEqual(registry.list().map(item => item.title), ['Alpha', 'Beta', 'Gamma'])
  const originalBeta = await host.listSessions({ workspaceId: beta.id })
  assert.deepEqual(originalBeta.sessions.map(item => item.sessionId), ['sess-beta-1', 'sess-beta-2'])
  assert.equal(originalBeta.sessions[0].lastPromptAt, null)
  await host.saveSettings({ recentMessagesFirst: true })
  await host.orderChain
  host.activityCache.clear()

  // Named workspace creation: a name becomes one folder directly under the configured root.
  assert.equal(validateSettings({}).workspaceRoot, '')
  assert.equal(validateSettings({}).namedWorkspaceCreation, false)
  await assert.rejects(host.createWorkspaceByName({ name: 'New One' }), error => error.code === 'workspace-manager/no-workspace-root')
  const savedRoot = await host.saveSettings({ workspaceRoot: base, namedWorkspaceCreation: true })
  assert.equal(savedRoot.settings.workspaceRoot, base)
  assert.equal(savedRoot.settings.namedWorkspaceCreation, true)
  const named = await host.createWorkspaceByName({ name: '  New One  ' })
  assert.equal(path.basename(named.path), 'New One')
  assert.equal((await fsp.stat(named.path)).isDirectory(), true)
  await assert.rejects(host.createWorkspaceByName({ name: 'New One' }), error => error.code === 'workspace-manager/workspace-name-exists')
  await assert.rejects(host.createWorkspaceByName({ name: '../escape' }), error => error.code === 'workspace-manager/bad-workspace-name')
  await assert.rejects(host.createWorkspaceByName({ name: 'a/b' }), error => error.code === 'workspace-manager/bad-workspace-name')
  await assert.rejects(host.createWorkspaceByName({ name: '   ' }), error => error.code === 'workspace-manager/bad-workspace-name')
  assert.throws(() => validateSettings({ workspaceRoot: 'relative/path' }), error => error.code === 'workspace-manager/invalid-workspace-root')
  await host.saveSettings({ workspaceRoot: path.join(base, 'missing-root') })
  await assert.rejects(host.createWorkspaceByName({ name: 'Another' }), error => error.code === 'workspace-manager/workspace-root-missing')
  await host.saveSettings({ workspaceRoot: base, namedWorkspaceCreation: false })

  active.add(sessionA.id)
  agents.get(sessionA.id).status = 'running'
  let archivedResult = await host.archiveWorkspaces({ workspaceIds: [alpha.id], stopActive: false })
  assert.equal(archivedResult.results[0].ok, false)
  assert.equal(archivedResult.results[0].code, 'workspace-manager/sessions-active')
  assert.equal(archived.has(sessionA.id), false)
  archivedResult = await host.archiveWorkspaces({ workspaceIds: [alpha.id], stopActive: true })
  assert.equal(archivedResult.results[0].ok, true)
  assert.equal(archivedResult.results[0].archivedSessionCount, 1)
  assert.equal(archived.has(sessionA.id), true)
  assert.equal(active.has(sessionA.id), false)
  assert.equal(workspaces.has(alpha.id), true)
  assert.equal(existsSync(path.join(infoA, 'workspace.json')), true)

  const container = path.join(base, 'container')
  const child = path.join(container, 'child')
  await fsp.mkdir(child, { recursive: true })
  const containerWs = await registry.create(container, 'Container')
  await registry.create(child, 'Child')
  let preflight = await host.deletePreflight({ workspaceIds: [containerWs.id] })
  assert.equal(preflight.canDelete, false)
  assert.match(preflight.items[0].reasons.join(' '), /包含另一个已登记工作区/)
  const drive = await registry.create(path.parse(base).root, 'Drive root (fake)')
  const realDrive = await fsp.realpath(path.parse(base).root)
  workspaces.get(drive.id).path = realDrive
  preflight = await host.deletePreflight({ workspaceIds: [drive.id] })
  assert.equal(preflight.canDelete, false)
  assert.match(preflight.items[0].reasons.join(' '), /磁盘根目录/)
  workspaces.delete(drive.id)

  const delDir = path.join(root, 'delete-me')
  await fsp.mkdir(delDir, { recursive: true })
  const delWs = await registry.create(delDir, 'Delete Me')
  await host.initializeWorkspace({ workspaceId: delWs.id })
  const delView = await host.addLink({ workspaceId: delWs.id, path: extD, name: 'keep external' })
  const delSession = await addSession(delWs.id, 'sess-delete')
  active.add(delSession.id)
  agents.get(delSession.id).status = 'running'
  host.ensureSessionGrants(delSession)
  assert.equal(delView.links.length, 1)
  await assert.rejects(host.deleteWorkspaces({ workspaceIds: [delWs.id], confirmation: 'wrong' }), error => error.code === 'workspace-manager/delete-confirmation-required')
  const single = await host.deleteWorkspaces({ workspaceIds: [delWs.id], confirmation: '永久删除' })
  assert.equal(single.results[0].ok, true, JSON.stringify(single.results[0]))
  assert.equal(single.results[0].unlinkedCount, 1)
  assert.equal(single.results[0].archivedSessionCount, 1)
  assert.equal(archived.has(delSession.id), true)
  await assert.rejects(fsp.access(delDir))
  assert.equal(workspaces.has(delWs.id), false)
  assert.equal(await fsp.readFile(path.join(extD, 'note.txt'), 'utf8'), 'keep-d')
  assert.equal(grants.some(g => !g.disposed && g.sessionId === delSession.id), false)

  const removeDir = path.join(root, 'remove-from-dsh')
  await fsp.mkdir(removeDir, { recursive: true })
  const removeWs = await registry.create(removeDir, 'Remove From DSH')
  await host.initializeWorkspace({ workspaceId: removeWs.id })
  await host.addLink({ workspaceId: removeWs.id, path: extD, name: 'keep after remove' })
  const removeSession = await addSession(removeWs.id, 'sess-remove-dsh')
  host.ensureSessionGrants(removeSession)
  assert.ok(grants.some(g => !g.disposed && g.sessionId === removeSession.id))
  const removedFromDsh = await host.removeFromDsh({ workspaceId: removeWs.id })
  assert.equal(removedFromDsh.removed, true)
  assert.equal(workspaces.has(removeWs.id), false)
  assert.equal(existsSync(removeDir), true)
  assert.equal(existsSync(path.join(removeDir, '.dshdata', 'memory', 'MEMORY.md')), true)
  assert.equal(await fsp.readFile(path.join(extD, 'note.txt'), 'utf8'), 'keep-d')
  assert.equal(grants.some(g => !g.disposed && g.sessionId === removeSession.id), false)
  await assert.rejects(host.removeFromDsh({ workspaceId: removeWs.id }), error => error.code === 'workspace-manager/workspace-not-found')

  const bulk1 = path.join(root, 'bulk-one')
  const bulk2 = path.join(root, 'bulk-two')
  await Promise.all([fsp.mkdir(bulk1), fsp.mkdir(bulk2)])
  const b1 = await registry.create(bulk1, 'Bulk One')
  const b2 = await registry.create(bulk2, 'Bulk Two')
  preflight = await host.deletePreflight({ workspaceIds: [b1.id, b2.id] })
  assert.equal(preflight.confirmationPhrase, '永久删除 2 个工作区')
  assert.equal(preflight.canDelete, true)
  const englishPreflight = await host.deletePreflight({ workspaceIds: [b1.id, b2.id], locale: 'en-US' })
  assert.equal(englishPreflight.confirmationPhrase, 'DELETE 2 WORKSPACES')
  await assert.rejects(host.deleteWorkspaces({ workspaceIds: [b1.id, b2.id], confirmation: preflight.confirmationPhrase, locale: 'en-US' }),
    error => error.code === 'workspace-manager/delete-confirmation-required' && /DELETE 2 WORKSPACES/.test(error.message))
  await assert.rejects(host.deleteWorkspaces({ workspaceIds: [b1.id, b2.id], confirmation: '永久删除' }), /永久删除 2 个工作区/)
  const bulkResult = await host.deleteWorkspaces({ workspaceIds: [b1.id, b2.id], confirmation: preflight.confirmationPhrase })
  assert.equal(bulkResult.results.every(item => item.ok), true)
  await assert.rejects(fsp.access(bulk1))
  await assert.rejects(fsp.access(bulk2))

  const persisted = JSON.parse(await fsp.readFile(stateFile, 'utf8'))
  assert.equal(persisted.settings.infoDirName, '.dshdata')
  assert.equal(persisted.settings.autoBuildMemory, true)
  assert.ok(persisted.knownInfoDirs.includes('.dsh'))
  host.dispose()
  const host2 = new WorkspaceManagerHost(ctx, { stateFile, autoMemoryDelayMs: 15 })
  assert.equal(host2.settings.infoDirName, '.dshdata')
  assert.equal(host2.discoverManifest(alpha)?.infoDir, '.dsh')
  host2.dispose()

  const handler = host.handler()
  const request = Readable.from([Buffer.from(JSON.stringify({ action: 'state' }), 'utf8')])
  request.method = 'POST'
  const response = { headersSent: false, writeHead(status) { this.statusCode = status; this.headersSent = true }, end(text) { this.body = JSON.parse(text) } }
  await handler(request, response, { principal: { kind: 'user' } })
  assert.equal(response.statusCode, 403)
  assert.equal(response.body.error.code, 'workspace-manager/forbidden')
  console.log('PASS workspace-manager v2: all workspaces, .dsh layout, settings, links/grants, memory conflict/undo, auto curation, official archive, safe permanent delete, persistence, owner auth')
} finally {
  await fsp.rm(base, { recursive: true, force: true })
}

// DSH 0.4 workspace environments: Workspace.path and Workspace.status() are gone,
// and the main directory comes from ctx.workspaceRegistry.environments.mainDirectory().
{
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-workspace-tools-v04-'))
  const dir = path.join(base, 'env-workspace')
  await fsp.mkdir(dir, { recursive: true })
  const canonicalDir = await fsp.realpath(dir)
  const envMain = new Map()
  const entity = {
    id: randomUUID(),
    defaultEnvironmentId: 'env-1',
    title: 'Env Workspace',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    sessionIds: [],
    getSessionHeaders: () => [],
    async setTitle(next) { entity.title = next },
  }
  envMain.set(entity.defaultEnvironmentId, canonicalDir)
  const registry = {
    get archivedSessionIds() { return [] },
    list: () => [entity],
    get: id => id === entity.id ? entity : undefined,
    environments: { mainDirectory: id => envMain.get(id) },
    async insertBefore() { return [entity.id] },
  }
  const ctx = {
    workspaceRegistry: registry, sandboxPolicy: {}, logger: { warn() {}, error() {}, info() {} },
    get: () => undefined,
    effect() {}, on() { return () => {} },
    webServer: { register() { return () => {} } },
    systemPrompt: { getContextOrder: () => 110, context() { return () => {} } },
  }
  const host = new WorkspaceManagerHost(ctx, { stateFile: path.join(base, 'settings.json') })
  try {
    const init = await host.initializeWorkspace({ workspaceId: entity.id })
    assert.equal(init.initialized, true)
    assert.equal(init.path, canonicalDir)
    assert.equal(init.folderStatus, 'ok')
    const state = await host.state()
    assert.equal(state.workspaces[0].path, canonicalDir)
    assert.equal(state.workspaces[0].folderStatus, 'ok')
    const memory = await host.writeMemory({ workspaceId: entity.id, content: '# 0.4 memory\n' })
    assert.match(memory.content, /0\.4 memory/)
    const preflight = await host.deletePreflight({ workspaceIds: [entity.id] })
    assert.equal(preflight.canDelete, true, JSON.stringify(preflight.items[0].reasons))
    assert.equal(preflight.items[0].path, canonicalDir)
  } finally {
    host.dispose()
    await fsp.rm(base, { recursive: true, force: true })
  }
  console.log('PASS workspace-manager v0.4 environments: defaultEnvironmentId mainDirectory, no Workspace.path/status')
}
