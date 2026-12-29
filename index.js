/**
 * Workspace Manager — Host half.
 *
 * Enhances every native DSH workspace with an optional, configurable data
 * folder (default `.dsh/`), persistent workspace memory, multiple linked user
 * folders, official session archiving and permanent workspace-folder deletion.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const inject = ['workspaceRegistry', 'sandboxPolicy', 'webServer', 'systemPrompt']
export const API_PATH = '/workspace-manager/api'
export const DEFAULT_SETTINGS = Object.freeze({
  infoDirName: '.dsh',
  autoInitNewWorkspaces: false,
  autoLoadMemory: true,
  autoBuildMemory: false,
  recentMessagesFirst: true,
  workspaceRoot: '',
  namedWorkspaceCreation: false,
})
export const AUTO_MEMORY_DELAY_MS = 6000
const ACTIVITY_TTL_MS = 15000
const ACTIVITY_CONCURRENCY = 8
const TITLE_TTL_MS = 15000
const VIEW_TTL_MS = 5000

const STORE_VERSION = 1
const MANIFEST_VERSION = 2
const MAP_VERSION = 1
const MANIFEST_FILE = 'workspace.json'
const MEMORY_DIR = 'memory'
const MEMORY_FILE = 'MEMORY.md'
const HISTORY_DIR = 'history'
const SESSIONS_DIR = 'sessions'
const SESSION_INDEX_FILE = 'index.json'
const MAX_MEMORY_BYTES = 128 * 1024
const MAX_MEMORY_PROMPT_CHARS = 4000
const MEMORY_CONTEXT_CHARS = 16000
const MAX_HISTORY_FILES = 100
const MAX_REQUEST_BYTES = 512 * 1024
const IS_WINDOWS = process.platform === 'win32'
const IS_CASE_INSENSITIVE_PATHS = IS_WINDOWS || process.platform === 'darwin'
const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const DEFAULT_STATE_FILE = path.join(DSH_HOME, 'workspace-manager', 'settings.json')

class ManagerError extends Error {
  constructor(message, code = 'workspace-manager/error', status = 400, details) {
    super(message)
    this.name = 'ManagerError'
    this.code = code
    this.status = status
    if (details !== undefined) this.details = details
  }
}

function normalizeKey(value) {
  const resolved = path.resolve(value)
  return IS_CASE_INSENSITIVE_PATHS ? resolved.toLowerCase() : resolved
}

function samePath(left, right) {
  return normalizeKey(left) === normalizeKey(right)
}

/** DSH 0.3 exposes Workspace.path; 0.4 moves it to the default environment's main directory. */
function workspaceRoot(ctx, entity) {
  if (typeof entity?.path === 'string') return entity.path
  const environments = ctx?.workspaceRegistry?.environments
  if (entity?.defaultEnvironmentId && environments && typeof environments.mainDirectory === 'function') {
    return environments.mainDirectory(entity.defaultEnvironmentId)
  }
  return undefined
}

async function workspaceFolderStatus(ctx, entity, root) {
  if (typeof entity?.status === 'function') return await entity.status()
  try { return (await fsp.stat(root)).isDirectory() ? 'ok' : 'missing' }
  catch { return 'missing' }
}

function isInside(parent, candidate) {
  const rel = path.relative(normalizeKey(parent), normalizeKey(candidate))
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
}

function cleanLinkName(raw, fallback) {
  if (raw === undefined || raw === null) return fallback
  if (typeof raw !== 'string') throw new ManagerError('关联名称必须是文本', 'workspace-manager/bad-link-name')
  const value = raw.trim()
  if (value === '') return fallback
  if (value.length > 60) throw new ManagerError('关联名称不能超过 60 个字符', 'workspace-manager/bad-link-name')
  if (/[\u0000-\u001f\u007f]/.test(value)) throw new ManagerError('关联名称不能包含控制字符', 'workspace-manager/bad-link-name')
  return value
}

function validateInfoDirName(raw) {
  if (typeof raw !== 'string') throw new ManagerError('资料目录名称必须是文本', 'workspace-manager/invalid-info-dir')
  const value = raw.trim()
  if (value === '' || value === '.' || value === '..') throw new ManagerError('请输入有效的资料目录名称', 'workspace-manager/invalid-info-dir')
  if (value.length > 64) throw new ManagerError('资料目录名称不能超过 64 个字符', 'workspace-manager/invalid-info-dir')
  if (/[\\/:*?"<>|\u0000-\u001f\u007f]/.test(value) || /[. ]$/.test(value)) {
    throw new ManagerError('资料目录只能是一个文件夹名称，不能包含路径分隔符或特殊字符', 'workspace-manager/invalid-info-dir')
  }
  if (IS_WINDOWS && /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(value)) {
    throw new ManagerError('该名称是系统保留名称，请换一个资料目录名称', 'workspace-manager/invalid-info-dir')
  }
  return value
}

function validateWorkspaceName(raw) {
  if (typeof raw !== 'string') throw new ManagerError('请输入工作区名称', 'workspace-manager/bad-workspace-name')
  const value = raw.trim()
  if (value === '' || value === '.' || value === '..') throw new ManagerError('请输入有效的工作区名称', 'workspace-manager/bad-workspace-name')
  if (value.length > 80) throw new ManagerError('工作区名称不能超过 80 个字符', 'workspace-manager/bad-workspace-name')
  if (/[\\/:*?"<>|\u0000-\u001f\u007f]/.test(value) || /[. ]$/.test(value)) {
    throw new ManagerError('工作区名称不能包含 \\ / : * ? " < > | 等特殊字符，也不能以点或空格结尾', 'workspace-manager/bad-workspace-name')
  }
  if (IS_WINDOWS && /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(value)) {
    throw new ManagerError('该名称是系统保留名称，请换一个工作区名称', 'workspace-manager/bad-workspace-name')
  }
  return value
}

function validateWorkspaceRoot(raw) {
  if (typeof raw !== 'string') throw new ManagerError('工作区根目录必须是文本', 'workspace-manager/invalid-workspace-root')
  const value = raw.trim()
  if (value.length > 1024) throw new ManagerError('工作区根目录路径过长', 'workspace-manager/invalid-workspace-root')
  if (value !== '' && !path.isAbsolute(value)) throw new ManagerError('请输入完整的工作区根目录路径', 'workspace-manager/invalid-workspace-root')
  return value
}

export function validateSettings(input, current = DEFAULT_SETTINGS) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new ManagerError('设置格式无效', 'workspace-manager/bad-settings')
  }
  const next = {
    infoDirName: input.infoDirName === undefined ? current.infoDirName : validateInfoDirName(input.infoDirName),
    autoInitNewWorkspaces: input.autoInitNewWorkspaces === undefined ? current.autoInitNewWorkspaces : input.autoInitNewWorkspaces,
    autoLoadMemory: input.autoLoadMemory === undefined ? current.autoLoadMemory : input.autoLoadMemory,
    autoBuildMemory: input.autoBuildMemory === undefined ? current.autoBuildMemory : input.autoBuildMemory,
    recentMessagesFirst: input.recentMessagesFirst === undefined ? current.recentMessagesFirst : input.recentMessagesFirst,
    workspaceRoot: input.workspaceRoot === undefined ? current.workspaceRoot : validateWorkspaceRoot(input.workspaceRoot),
    namedWorkspaceCreation: input.namedWorkspaceCreation === undefined ? current.namedWorkspaceCreation : input.namedWorkspaceCreation,
  }
  for (const key of ['autoInitNewWorkspaces', 'autoLoadMemory', 'autoBuildMemory', 'recentMessagesFirst', 'namedWorkspaceCreation']) {
    if (typeof next[key] !== 'boolean') throw new ManagerError('设置项格式无效', 'workspace-manager/bad-settings')
  }
  return next
}

function validManifest(value) {
  return value !== null && typeof value === 'object' && value.version === MANIFEST_VERSION
    && typeof value.infoDir === 'string' && Array.isArray(value.links)
    && (value.memoryPrompt === undefined || typeof value.memoryPrompt === 'string')
    && value.links.every(link => link !== null && typeof link === 'object'
      && typeof link.id === 'string' && typeof link.name === 'string'
      && typeof link.path === 'string' && typeof link.addedAt === 'string')
}

function manifestPath(root, infoDir) { return path.join(root, infoDir, MANIFEST_FILE) }
function memoryPath(root, infoDir) { return path.join(root, infoDir, MEMORY_DIR, MEMORY_FILE) }
function historyDir(root, infoDir) { return path.join(root, infoDir, MEMORY_DIR, HISTORY_DIR) }
function sessionIndexPath(root, infoDir) { return path.join(root, infoDir, SESSIONS_DIR, SESSION_INDEX_FILE) }

function readManifestSync(root, infoDir) {
  try {
    const file = manifestPath(root, infoDir)
    if (!existsSync(file)) return null
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    return validManifest(parsed) ? parsed : null
  } catch {
    return null
  }
}

async function writeFileAtomic(file, content) {
  const dir = path.dirname(file)
  await fsp.mkdir(dir, { recursive: true })
  const temp = path.join(dir, `.${path.basename(file)}.${process.pid}.${randomUUID()}.tmp`)
  try {
    await fsp.writeFile(temp, content, 'utf8')
    await fsp.rename(temp, file)
  } catch (error) {
    await fsp.rm(temp, { force: true }).catch(() => {})
    throw error
  }
}

async function canonicalDirectory(raw) {
  if (typeof raw !== 'string') throw new ManagerError('请选择一个文件夹', 'workspace-manager/folder-required')
  let value = raw.trim()
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1).trim()
  if (value === '') throw new ManagerError('请选择一个文件夹', 'workspace-manager/folder-required')
  if (value.includes('\0') || !path.isAbsolute(value)) throw new ManagerError('请输入完整的文件夹路径', 'workspace-manager/invalid-folder')
  let real
  try {
    real = await fsp.realpath(value)
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') throw new ManagerError('文件夹不存在，请重新选择', 'workspace-manager/folder-missing')
    throw new ManagerError('无法访问该文件夹，请检查路径和权限', 'workspace-manager/folder-unreadable')
  }
  if (!(await fsp.stat(real)).isDirectory()) throw new ManagerError('所选路径不是文件夹', 'workspace-manager/not-directory')
  return { path: real, name: path.basename(real) || real }
}

async function readRequestBody(request, limit) {
  const chunks = []
  let total = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buffer.length
    if (total > limit) throw new ManagerError('请求内容过大', 'workspace-manager/request-too-large', 413)
    chunks.push(buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function sendJson(response, status, body) {
  if (response.headersSent) return
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  response.end(JSON.stringify(body))
}

function errorText(error) { return error instanceof Error ? error.message : String(error) }

function contentText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.filter(block => block && block.type === 'text' && typeof block.text === 'string').map(block => block.text).join('\n')
}

function stripCodeFence(text) {
  const value = text.trim()
  const match = value.match(/^```(?:markdown|md)?\s*\r?\n([\s\S]*?)\r?\n```$/i)
  return match ? match[1].trim() : value
}

/** Per-process owner of settings, workspace manifests, link grants and memory. */
export class WorkspaceManagerHost {
  constructor(ctx, options = {}) {
    this.ctx = ctx
    this.stateFile = options.stateFile ?? DEFAULT_STATE_FILE
    this.autoMemoryDelayMs = options.autoMemoryDelayMs ?? AUTO_MEMORY_DELAY_MS
    this.settings = { ...DEFAULT_SETTINGS }
    this.knownInfoDirs = ['.dsh', '.dsh-workspace']
    this.knownWorkspaceIds = []
    this.pendingUnregisters = []
    this.cache = new Map()
    this.grants = new Map()
    this.grantFailures = new Map()
    this.memoryTimers = new Map()
    this.memoryQueues = new Map()
    this.memoryJobs = new Map()
    this.activityCache = new Map()
    this.titleCache = new Map()
    this.viewCache = new Map()
    this.nativeOrderSignature = null
    this.originalNativeOrder = null
    this.orderChain = Promise.resolve()
    this.disposed = false
    this.queue = Promise.resolve()
    this.loadStoreSync()
    this.refreshCacheSync()
  }

  loadStoreSync() {
    try {
      if (!existsSync(this.stateFile)) {
        this.knownWorkspaceIds = this.ctx.workspaceRegistry.list().map(workspace => workspace.id)
        return
      }
      const stored = JSON.parse(readFileSync(this.stateFile, 'utf8'))
      if (stored === null || typeof stored !== 'object') return
      if (stored.settings) this.settings = validateSettings(stored.settings, DEFAULT_SETTINGS)
      if (Array.isArray(stored.knownInfoDirs)) {
        this.knownInfoDirs = [...new Set([...stored.knownInfoDirs.filter(value => typeof value === 'string'), '.dsh', this.settings.infoDirName])]
      }
      if (Array.isArray(stored.knownWorkspaceIds)) this.knownWorkspaceIds = stored.knownWorkspaceIds.filter(value => typeof value === 'string')
      else this.knownWorkspaceIds = this.ctx.workspaceRegistry.list().map(workspace => workspace.id)
      if (Array.isArray(stored.pendingUnregisters)) this.pendingUnregisters = stored.pendingUnregisters.filter(value => typeof value === 'string')
    } catch (error) {
      this.ctx.logger?.warn?.('workspace-manager: could not read %s: %s', this.stateFile, errorText(error))
    }
  }

  async saveStore() {
    const stored = {
      version: STORE_VERSION,
      settings: this.settings,
      knownInfoDirs: this.knownInfoDirs,
      knownWorkspaceIds: this.knownWorkspaceIds,
      pendingUnregisters: this.pendingUnregisters,
    }
    await writeFileAtomic(this.stateFile, `${JSON.stringify(stored, null, 2)}\n`)
  }

  withLock(operation) {
    const run = this.queue.then(operation, operation)
    this.queue = run.then(() => {}, () => {})
    return run
  }

  candidateInfoDirs(entity) {
    return [...new Set([this.settings.infoDirName, ...this.knownInfoDirs, '.dsh', '.dsh-workspace'])]
  }

  discoverManifest(entity) {
    const root = workspaceRoot(this.ctx, entity)
    if (root === undefined) return undefined
    for (const infoDir of this.candidateInfoDirs(entity)) {
      const manifest = readManifestSync(root, infoDir)
      if (manifest !== null && manifest.infoDir === infoDir) return { manifest, infoDir }
    }
    return undefined
  }

  refreshCacheSync() {
    const seen = new Set()
    for (const entity of this.ctx.workspaceRegistry.list()) {
      const found = this.discoverManifest(entity)
      if (found === undefined) continue
      const root = workspaceRoot(this.ctx, entity)
      const key = normalizeKey(root)
      seen.add(key)
      const manifest = found.manifest
      this.cache.set(key, {
        workspaceId: entity.id,
        root,
        infoDir: found.infoDir,
        links: manifest.links.map(link => ({ ...link })),
        manifest,
      })
    }
    for (const key of [...this.cache.keys()]) if (!seen.has(key)) this.cache.delete(key)
  }

  entryForWorkspace(workspaceId) {
    this.refreshCacheSync()
    for (const entry of this.cache.values()) if (entry.workspaceId === workspaceId) return entry
    return undefined
  }

  activeSessionCount(entity) {
    const agents = this.ctx.get('agents')
    if (agents && typeof agents.get === 'function') {
      let count = 0
      for (const id of entity.sessionIds) {
        const agent = agents.get(id)
        if (agent !== undefined && agent.status !== 'idle') count += 1
      }
      return count
    }
    const agentsList = typeof agents?.list === 'function' ? agents.list() : []
    const active = new Set(agentsList.filter(agent => agent.status !== 'idle').map(agent => agent.id))
    return entity.sessionIds.filter(id => active.has(id)).length
  }

  publicSettings() { return { ...this.settings } }

  invalidateView(workspaceId) {
    for (const key of [...this.viewCache.keys()]) {
      if (key.startsWith(`${workspaceId}:`)) this.viewCache.delete(key)
    }
  }

  /** Called from the durable user-message activity event; keeps the first refresh immediate. */
  noteActivity(sessionId, updatedAt) {
    if (typeof sessionId !== 'string' || typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) return
    this.activityCache.set(sessionId, { at: Date.now(), value: updatedAt })
  }

  /**
   * Latest human-prompt time from cheap sources only: the activity event cache
   * and live Session projection state. Cold log reads are deliberately avoided
   * here — list pages must never wait on session persistence.
   */
  async readLastPromptAt(sessionId) {
    const query = this.ctx.get('sessionQuery')
    const live = this.ctx.get('sessions')?.get?.(sessionId)
    if (live && query && typeof query.getListMetadata === 'function') {
      try {
        const metadata = query.getListMetadata(live)
        if (typeof metadata?.lastPromptAt === 'number' && Number.isFinite(metadata.lastPromptAt)) return metadata.lastPromptAt
      } catch { /* metadata is optional */ }
    }
    return null
  }

  /** Batch title read with a short TTL, so repeated list opens stay cheap. */
  async readTitleSnapshots(sessionIds) {
    const result = new Map()
    const ids = [...new Set(Array.isArray(sessionIds) ? sessionIds.filter(id => typeof id === 'string') : [])]
    if (ids.length === 0) return result
    const query = this.ctx.get('sessionQuery')
    if (!query || typeof query.readTitleSnapshots !== 'function') return result
    const now = Date.now()
    const pending = ids.filter(id => {
      const cached = this.titleCache.get(id)
      return cached === undefined || now - cached.at > TITLE_TTL_MS
    })
    if (pending.length > 0) {
      try {
        const results = await query.readTitleSnapshots(pending)
        for (const item of Array.isArray(results) ? results : []) {
          const title = item?.status === 'fulfilled' ? item.value?.title : undefined
          const value = title && typeof title.title === 'string' && title.title.trim() !== ''
            ? { title: title.title.trim(), updatedAt: typeof title.updatedAt === 'number' ? title.updatedAt : null }
            : null
          this.titleCache.set(item.sessionId, { at: Date.now(), value })
        }
      } catch (error) {
        this.ctx.logger?.warn?.('workspace-manager: could not read session titles: %s', errorText(error))
      }
    }
    for (const id of ids) result.set(id, this.titleCache.get(id)?.value ?? null)
    return result
  }

  /** Resolve the latest user-message time for a set of sessions, with a short shared cache. */
  async sessionActivity(sessionIds) {
    const result = new Map()
    if (!this.settings.recentMessagesFirst) return result
    const ids = [...new Set(Array.isArray(sessionIds) ? sessionIds.filter(id => typeof id === 'string') : [])]
    if (ids.length === 0) return result
    const now = Date.now()
    const pending = ids.filter(id => {
      const cached = this.activityCache.get(id)
      return cached === undefined || now - cached.at > ACTIVITY_TTL_MS
    })
    for (let offset = 0; offset < pending.length; offset += ACTIVITY_CONCURRENCY) {
      await Promise.all(pending.slice(offset, offset + ACTIVITY_CONCURRENCY).map(async (id) => {
        const value = await this.readLastPromptAt(id)
        this.activityCache.set(id, { at: Date.now(), value })
      }))
    }
    for (const id of ids) result.set(id, this.activityCache.get(id)?.value ?? null)
    return result
  }

  /** Cheap per-workspace activity snapshot used for ordering, without reading full session logs. */
  async workspaceActivity(entity) {
    const activities = await this.sessionActivity(entity.sessionIds)
    const headers = new Map()
    try {
      for (const header of entity.getSessionHeaders?.() ?? []) headers.set(header.id, header)
    } catch { /* headers are optional metadata */ }
    const times = new Map()
    for (const id of entity.sessionIds) {
      const at = activities.get(id) ?? (typeof headers.get(id)?.createdAt === 'number' ? headers.get(id).createdAt : null)
      if (typeof at === 'number') times.set(id, at)
    }
    const order = [...entity.sessionIds].sort((left, right) => (times.get(right) ?? -1) - (times.get(left) ?? -1))
    return { activities, times, order }
  }

  /** Newest first by user-message time; sessions without a message keep their relative order at the end. */
  sortByRecentActivity(items, activities) {
    return items
      .map((item, index) => ({ item, index, at: activities?.get(item.sessionId ?? item.workspaceId) ?? null }))
      .sort((left, right) => {
        if (left.at !== null && right.at !== null && left.at !== right.at) return right.at - left.at
        if (left.at !== null && right.at === null) return -1
        if (left.at === null && right.at !== null) return 1
        return left.index - right.index
      })
      .map(entry => entry.item)
  }

  /**
   * Reflect the recent-first order in DSH's native workspace list as well.
   * Guarded by a signature so reads do not keep rewriting the registry order.
   */
  async applyNativeOrder(views) {
    const registry = this.ctx.workspaceRegistry
    if (!this.settings.recentMessagesFirst) {
      if (Array.isArray(this.originalNativeOrder) && typeof registry?.insertBefore === 'function') {
        const current = registry.list().map(workspace => workspace.id)
        if (current.join('|') !== this.originalNativeOrder.join('|')) {
          try {
            for (let index = this.originalNativeOrder.length - 1; index >= 0; index -= 1) {
              const before = index + 1 < this.originalNativeOrder.length ? this.originalNativeOrder[index + 1] : undefined
              await registry.insertBefore(this.originalNativeOrder[index], before)
            }
          } catch (error) {
            this.ctx.logger?.warn?.('workspace-manager: could not restore native workspace order: %s', errorText(error))
          }
        }
      }
      this.originalNativeOrder = null
      this.nativeOrderSignature = null
      return
    }
    const desired = views.map(view => view.workspaceId)
    if (desired.length === 0) return
    const signature = views.map(view => `${view.workspaceId}:${(view.sessionOrder ?? []).join(',')}`).join('|')
    if (signature === this.nativeOrderSignature) return
    this.nativeOrderSignature = signature
    if (typeof registry?.insertBefore !== 'function') return
    const current = registry.list().map(workspace => workspace.id)
    if (desired.join('|') === current.join('|')) return
    if (this.originalNativeOrder === null) this.originalNativeOrder = current
    try {
      for (let index = desired.length - 1; index >= 0; index -= 1) {
        const before = index + 1 < desired.length ? desired[index + 1] : undefined
        await registry.insertBefore(desired[index], before)
      }
      this.ctx.logger?.info?.('workspace-manager: applied recent-first order to %d native workspace(s)', desired.length)
    } catch (error) {
      this.ctx.logger?.warn?.('workspace-manager: could not apply recent-native workspace order: %s', errorText(error))
    }
    await this.applyNativeSessionOrder(views)
  }

  /**
   * Native order writes are durable registry mutations and can be slow.
   * Run them after the list response is produced, one batch at a time.
   */
  scheduleNativeOrder(views) {
    const snapshot = views.map(view => ({
      workspaceId: view.workspaceId,
      sessionOrder: Array.isArray(view.sessionOrder) ? [...view.sessionOrder] : [],
    }))
    this.orderChain = this.orderChain
      .then(() => this.applyNativeOrder(snapshot))
      .catch(error => { this.ctx.logger?.warn?.('workspace-manager: native workspace order failed: %s', errorText(error)) })
    return this.orderChain
  }

  async applyNativeSessionOrder(views) {
    const controller = this.ctx.get('workspaceController')
    if (!controller || typeof controller.insertSessionBefore !== 'function') return
    for (const view of views) {
      const order = Array.isArray(view.sessionOrder) ? view.sessionOrder : []
      if (order.length < 2) continue
      const entity = this.ctx.workspaceRegistry.get?.(view.workspaceId)
      const current = Array.isArray(entity?.sessionIds) ? entity.sessionIds : []
      if (order.join('|') === current.join('|')) continue
      try {
        for (let index = order.length - 1; index >= 0; index -= 1) {
          const before = index + 1 < order.length ? order[index + 1] : undefined
          await controller.insertSessionBefore({
            workspaceId: view.workspaceId,
            sessionId: order[index],
            ...(before === undefined ? {} : { beforeSessionId: before }),
          })
        }
      } catch (error) {
        this.ctx.logger?.warn?.('workspace-manager: could not apply recent-native session order: %s', errorText(error))
      }
    }
  }

  /** Lightweight recomputation used when a new user message arrives. */
  async refreshNativeOrder() {
    if (!this.settings.recentMessagesFirst) return
    const views = []
    for (const entity of this.ctx.workspaceRegistry.list()) {
      const activity = await this.workspaceActivity(entity)
      const times = [...activity.times.values()]
      views.push({ workspaceId: entity.id, sortAt: times.length === 0 ? null : Math.max(...times), sessionOrder: activity.order })
    }
    const activities = new Map(views.map(view => [view.workspaceId, view.sortAt]))
    await this.scheduleNativeOrder(this.sortByRecentActivity(views, activities))
  }

  async scaffold(entity, infoDir) {
    const root = workspaceRoot(this.ctx, entity)
    for (const dir of [
      infoDir,
      path.join(infoDir, MEMORY_DIR),
      path.join(infoDir, MEMORY_DIR, HISTORY_DIR),
      path.join(infoDir, SESSIONS_DIR),
    ]) {
      await fsp.mkdir(path.join(root, dir), { recursive: true })
    }
    const memFile = memoryPath(root, infoDir)
    if (!existsSync(memFile)) {
      try {
        await fsp.writeFile(memFile, '# 工作区记忆\n\n', 'utf8')
      } catch (error) {
        this.ctx.logger?.error?.('workspace-manager: scaffold memory write failed: %s %s', memFile, String(error))
        throw error
      }
    }
    const indexFile = sessionIndexPath(root, infoDir)
    if (!existsSync(indexFile)) {
      const initial = { version: MAP_VERSION, updatedAt: new Date().toISOString(), note: 'DSH 原始会话日志保存在 DSH 会话存储中；本文件是此工作区的会话索引。', sessions: [] }
      await fsp.writeFile(indexFile, `${JSON.stringify(initial, null, 2)}\n`, 'utf8')
    }
  }

  async initializeWorkspaceInternal(entity) {
    const existing = this.discoverManifest(entity)
    if (existing !== undefined) return existing
    const infoDir = this.settings.infoDirName
    const root = workspaceRoot(this.ctx, entity)
    const dir = path.join(root, infoDir)
    try {
      const info = await fsp.stat(dir)
      if (!info.isDirectory()) throw new ManagerError('资料目录路径已存在但不是文件夹', 'workspace-manager/info-dir-conflict', 409)
    } catch (error) {
      if (error instanceof ManagerError) throw error
      if (!(error && typeof error === 'object' && error.code === 'ENOENT')) throw error
    }
    const file = manifestPath(root, infoDir)
    if (existsSync(file)) {
      // An existing but unreadable manifest is never silently replaced.
      throw new ManagerError('资料目录中已有无法识别的 workspace.json，未做修改', 'workspace-manager/manifest-invalid', 409)
    }
    const now = new Date().toISOString()
    const manifest = { version: MANIFEST_VERSION, infoDir, createdAt: now, updatedAt: now, links: [], memoryPrompt: '' }
    await this.scaffold(entity, infoDir)
    await writeFileAtomic(file, `${JSON.stringify(manifest, null, 2)}\n`)
    if (!this.knownInfoDirs.includes(infoDir)) this.knownInfoDirs.push(infoDir)
    this.refreshCacheSync()
    return this.cache.get(normalizeKey(root))
  }

  async initializeWorkspace(input = {}) {
    return await this.withLock(async () => {
      const entity = this.requireWorkspace(input.workspaceId)
      await this.initializeWorkspaceInternal(entity)
      await this.touchKnownWorkspace(entity.id)
      this.reconcileGrants()
      await this.syncSessionIndex(entity, this.cache.get(normalizeKey(workspaceRoot(this.ctx, entity))))
      return await this.viewOf(entity)
    })
  }

  /**
   * Create one named workspace folder under the configured workspace root.
   * Returns the absolute path; DSH's own Add workspace flow adopts it from there.
   */
  async createWorkspaceByName(input = {}) {
    const name = validateWorkspaceName(input.name)
    const root = typeof this.settings.workspaceRoot === 'string' ? this.settings.workspaceRoot.trim() : ''
    if (root === '') throw new ManagerError('请先在设置中选择工作区根目录', 'workspace-manager/no-workspace-root')
    let stat
    try { stat = await fsp.stat(root) } catch (error) {
      if (error && typeof error === 'object' && error.code === 'ENOENT') throw new ManagerError('工作区根目录不存在，请在设置中重新选择', 'workspace-manager/workspace-root-missing', 409)
      throw new ManagerError('无法访问工作区根目录，请检查路径和权限', 'workspace-manager/workspace-root-unreadable', 409)
    }
    if (!stat.isDirectory()) throw new ManagerError('工作区根目录不是文件夹，请在设置中重新选择', 'workspace-manager/workspace-root-not-directory', 409)
    const dir = path.join(root, name)
    if (!isInside(root, dir) || samePath(root, dir)) throw new ManagerError('请输入有效的工作区名称', 'workspace-manager/bad-workspace-name')
    let exists = false
    try { await fsp.lstat(dir); exists = true } catch (error) { if (!error || error.code !== 'ENOENT') throw new ManagerError('无法访问目标文件夹，请检查权限', 'workspace-manager/workspace-create-failed', 500) }
    if (exists) throw new ManagerError('同名文件夹已存在，请换一个工作区名称', 'workspace-manager/workspace-name-exists', 409)
    try { await fsp.mkdir(dir) } catch (error) {
      if (error && typeof error === 'object' && error.code === 'EEXIST') throw new ManagerError('同名文件夹已存在，请换一个工作区名称', 'workspace-manager/workspace-name-exists', 409)
      throw new ManagerError(`创建工作区文件夹失败：${errorText(error)}`, 'workspace-manager/workspace-create-failed', 500)
    }
    let resolved = dir
    try { resolved = await fsp.realpath(dir) } catch { /* fall back to the path we just created */ }
    return { name, path: resolved }
  }

  requireWorkspace(workspaceId) {
    if (typeof workspaceId !== 'string' || workspaceId === '') throw new ManagerError('缺少工作区标识', 'workspace-manager/workspace-required')
    const entity = this.ctx.workspaceRegistry.get(workspaceId)
    if (entity === undefined) throw new ManagerError('工作区不存在', 'workspace-manager/workspace-not-found', 404)
    return entity
  }

  async touchKnownWorkspace(workspaceId) {
    if (!this.knownWorkspaceIds.includes(workspaceId)) {
      this.knownWorkspaceIds.push(workspaceId)
      await this.saveStore()
    }
  }

  async maybeAutoInitAndPurge() {
    let changed = false
    for (const id of [...this.pendingUnregisters]) {
      try {
        if (this.ctx.workspaceRegistry.get(id) !== undefined) await this.ctx.workspaceRegistry.delete(id)
        this.pendingUnregisters = this.pendingUnregisters.filter(value => value !== id)
        changed = true
      } catch (error) {
        this.ctx.logger?.warn?.('workspace-manager: pending unregister retry failed: %s', errorText(error))
      }
    }
    for (const entity of this.ctx.workspaceRegistry.list()) {
      const unseen = !this.knownWorkspaceIds.includes(entity.id)
      if (unseen) {
        this.knownWorkspaceIds.push(entity.id)
        changed = true
        if (this.settings.autoInitNewWorkspaces && this.discoverManifest(entity) === undefined) {
          try {
            await this.initializeWorkspaceInternal(entity)
          } catch (error) {
            this.ctx.logger?.warn?.('workspace-manager: automatic initialization failed for %s: %s', workspaceRoot(this.ctx, entity), errorText(error))
          }
        }
      }
    }
    if (changed) await this.saveStore()
  }

  async readMemorySyncOrAsync(root, infoDir) {
    try {
      const content = await fsp.readFile(memoryPath(root, infoDir), 'utf8')
      return content
    } catch { return '' }
  }

  async latestHistoryEntry(root, infoDir) {
    try {
      const dir = historyDir(root, infoDir)
      const files = (await fsp.readdir(dir)).filter(name => name.endsWith('.json')).sort()
      if (files.length === 0) return undefined
      const latest = files[files.length - 1]
      const data = JSON.parse(await fsp.readFile(path.join(dir, latest), 'utf8'))
      return { file: latest, ...data }
    } catch { return undefined }
  }

  async viewOf(entity, sessionSortTimes = null, sessionOrder = null, activityTimes = null) {
    const root = workspaceRoot(this.ctx, entity)
    const entry = this.cache.get(normalizeKey(root))
    const archived = new Set(this.ctx.workspaceRegistry.archivedSessionIds ?? [])
    const activities = activityTimes instanceof Map ? activityTimes : await this.sessionActivity(entity.sessionIds)
    const activeTimes = [...activities.values()].filter(value => typeof value === 'number')
    const sortTimes = entity.sessionIds
      .map(id => sessionSortTimes?.get(id) ?? activities.get(id))
      .filter(value => typeof value === 'number')
    const base = {
      workspaceId: entity.id,
      title: entity.title,
      path: root,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
      sessionCount: entity.sessionIds.length,
      archivedSessionCount: entity.sessionIds.filter(id => archived.has(id)).length,
      activeSessionCount: this.activeSessionCount(entity),
      lastPromptAt: activeTimes.length === 0 ? null : Math.max(...activeTimes),
      sortAt: sortTimes.length === 0 ? null : Math.max(...sortTimes),
      sessionOrder: Array.isArray(sessionOrder) ? [...sessionOrder] : null,
      folderStatus: await workspaceFolderStatus(this.ctx, entity, root),
    }
    if (entry === undefined) {
      return {
        ...base, initialized: false, infoDir: null, infoDirPath: null, links: [], activeGrantedSessions: 0, memoryPrompt: '',
        grantFailures: 0, memoryBytes: 0, memoryFile: null, lastAutoMemory: null, memoryJobState: 'idle', lastAutoMemoryError: null,
      }
    }
    const cacheKey = `${entity.id}:${entry.infoDir}`
    const cachedView = this.viewCache.get(cacheKey)
    let memoryBytes = cachedView?.memoryBytes ?? 0
    let memoryUpdatedAt = cachedView?.memoryUpdatedAt
    let latest = cachedView?.latest
    const linkViews = []
    for (const link of entry.manifest.links) {
      let status = 'ok'
      try { if (!(await fsp.stat(link.path)).isDirectory()) status = 'missing' } catch { status = 'missing' }
      linkViews.push({ id: link.id, name: link.name, path: link.path, addedAt: link.addedAt, status })
    }
    if (cachedView === undefined || Date.now() - cachedView.at > VIEW_TTL_MS) {
      try {
        const info = await fsp.stat(memoryPath(root, entry.infoDir))
        memoryBytes = info.size
        memoryUpdatedAt = info.mtime.toISOString()
      } catch { /* memory file is created lazily */ }
      latest = await this.latestHistoryEntry(root, entry.infoDir)
      this.viewCache.set(cacheKey, { at: Date.now(), memoryBytes, memoryUpdatedAt, latest })
    }
    const desired = new Set(entry.manifest.links.map(link => link.id))
    const hasUnavailable = linkViews.some(link => link.status !== 'ok')
    let grantedSessionCount = 0
    const key = normalizeKey(root)
    for (const record of this.grants.values()) {
      let cwd
      try { cwd = this.ctx.get('workingDirectory')?.get(record.session) ?? record.session.header?.cwd } catch { cwd = record.session?.header?.cwd }
      if (typeof cwd !== 'string' || normalizeKey(cwd) !== key) continue
      let allGranted = desired.size > 0 && !hasUnavailable
      for (const linkId of desired) if (!record.roots.has(linkId)) { allGranted = false; break }
      if (allGranted) grantedSessionCount += 1
    }
    let grantFailureCount = 0
    for (const [sessionId, failures] of this.grantFailures) {
      const record = this.grants.get(sessionId)
      if (record === undefined || failures.size === 0) continue
      let cwd
      try { cwd = this.ctx.get('workingDirectory')?.get(record.session) ?? record.session?.header?.cwd } catch { cwd = record.session?.header?.cwd }
      if (typeof cwd === 'string' && normalizeKey(cwd) === key) grantFailureCount += failures.size
    }
    const job = this.memoryJobs.get(entity.id) ?? { state: 'idle', error: null }
    return {
      ...base, initialized: true, infoDir: entry.infoDir, infoDirPath: path.join(root, entry.infoDir),
      links: linkViews, activeGrantedSessions: grantedSessionCount, grantFailures: grantFailureCount,
      memoryPrompt: typeof entry.manifest.memoryPrompt === 'string' ? entry.manifest.memoryPrompt : '',
      memoryFile: memoryPath(root, entry.infoDir), memoryBytes,
      ...(memoryUpdatedAt === undefined ? {} : { memoryUpdatedAt }),
      lastAutoMemory: latest === undefined ? null : { id: latest.id, createdAt: latest.createdAt, sessionId: latest.sessionId, file: latest.file },
      memoryJobState: job.state, lastAutoMemoryError: job.error ?? null,
    }
  }

  async state() {
    await this.maybeAutoInitAndPurge()
    this.reconcileGrants()
    const entities = this.ctx.workspaceRegistry.list()
    const sessionSortTimes = new Map()
    const sessionOrders = new Map()
    const activityTimes = new Map()
    for (const entity of entities) {
      const activity = await this.workspaceActivity(entity)
      sessionOrders.set(entity.id, activity.order)
      for (const [id, at] of activity.times) sessionSortTimes.set(id, at)
      for (const [id, at] of activity.activities) activityTimes.set(id, at)
    }
    const result = []
    for (const entity of entities) {
      const view = await this.viewOf(entity, sessionSortTimes, sessionOrders.get(entity.id), activityTimes)
      result.push(view)
      if (view.initialized) await this.syncSessionIndex(entity, this.cache.get(normalizeKey(view.path)))
    }
    const activities = new Map(result.map(view => [view.workspaceId, view.sortAt]))
    const workspaces = this.settings.recentMessagesFirst ? this.sortByRecentActivity(result, activities) : result
    // Do not block the list response on durable registry order writes.
    void this.scheduleNativeOrder(workspaces)
    return {
      settings: this.publicSettings(),
      workspaces,
    }
  }

  async saveSettings(input) {
    return await this.withLock(async () => {
      const previous = this.settings
      const next = validateSettings(input, previous)
      if (next.infoDirName !== previous.infoDirName) {
        // Existing workspaces keep their recorded folder; only future initializations use the new name.
        if (!this.knownInfoDirs.includes(next.infoDirName)) this.knownInfoDirs.push(next.infoDirName)
      }
      if (next.autoInitNewWorkspaces !== previous.autoInitNewWorkspaces) {
        // Enabling auto-init never retroactively adds folders to existing workspaces.
        for (const workspace of this.ctx.workspaceRegistry.list()) if (!this.knownWorkspaceIds.includes(workspace.id)) this.knownWorkspaceIds.push(workspace.id)
      }
      this.settings = next
      await this.saveStore()
      this.refreshCacheSync()
      return await this.state()
    })
  }

  async writeManifest(entry, manifest) {
    await writeFileAtomic(manifestPath(entry.root, entry.infoDir), `${JSON.stringify(manifest, null, 2)}\n`)
  }

  async managedEntry(workspaceId) {
    const entity = this.requireWorkspace(workspaceId)
    const root = workspaceRoot(this.ctx, entity)
    this.refreshCacheSync()
    const entry = this.cache.get(normalizeKey(root))
    if (entry === undefined) throw new ManagerError('此工作区尚未初始化资料目录', 'workspace-manager/not-initialized', 409)
    return { entry, entity, root }
  }

  async addLink(input = {}) {
    return await this.withLock(async () => {
      const { entry, entity } = await this.managedEntry(input.workspaceId)
      const folder = await canonicalDirectory(input.path)
      if (isInside(entry.root, folder.path) || isInside(folder.path, entry.root)) {
        throw new ManagerError('关联目录不能位于工作区文件夹内部，也不能包含工作区文件夹', 'workspace-manager/overlapping-folder')
      }
      if (entry.manifest.links.some(link => samePath(link.path, folder.path))) throw new ManagerError('该文件夹已经关联到此工作区', 'workspace-manager/link-exists', 409)
      const link = { id: randomUUID(), name: cleanLinkName(input.name, folder.name), path: folder.path, addedAt: new Date().toISOString() }
      const manifest = { ...entry.manifest, updatedAt: new Date().toISOString(), links: [...entry.manifest.links, link] }
      await this.writeManifest(entry, manifest)
      this.refreshCacheSync()
      this.invalidateView(entity.id)
      this.reconcileGrants()
      return await this.viewOf(entity)
    })
  }

  async removeLink(input = {}) {
    return await this.withLock(async () => {
      const { entry, entity } = await this.managedEntry(input.workspaceId)
      const links = entry.manifest.links.filter(link => link.id !== input.linkId)
      if (links.length === entry.manifest.links.length) throw new ManagerError('关联目录不存在', 'workspace-manager/link-not-found', 404)
      await this.writeManifest(entry, { ...entry.manifest, updatedAt: new Date().toISOString(), links })
      this.refreshCacheSync()
      this.invalidateView(entity.id)
      this.reconcileGrants()
      return await this.viewOf(entity)
    })
  }

  async ensureMemoryFile(root, infoDir) {
    const file = memoryPath(root, infoDir)
    if (!existsSync(file)) {
      await fsp.mkdir(path.dirname(file), { recursive: true })
      await fsp.writeFile(file, '# 工作区记忆\n\n', 'utf8')
    }
    return file
  }

  async readMemory(input = {}) {
    const { root } = await this.managedEntry(input.workspaceId)
    const entry = this.cache.get(normalizeKey(root))
    const file = await this.ensureMemoryFile(root, entry.infoDir)
    const [content, info] = await Promise.all([fsp.readFile(file, 'utf8'), fsp.stat(file)])
    const latest = await this.latestHistoryEntry(root, entry.infoDir)
    return { content, bytes: Buffer.byteLength(content), updatedAt: info.mtime.toISOString(), memoryFile: file, lastAutoMemory: latest === undefined ? null : { id: latest.id, createdAt: latest.createdAt, sessionId: latest.sessionId } }
  }

  async writeMemory(input = {}) {
    return await this.withLock(async () => {
      if (typeof input.content !== 'string') throw new ManagerError('记忆内容必须是文本', 'workspace-manager/bad-memory')
      if (Buffer.byteLength(input.content, 'utf8') > MAX_MEMORY_BYTES) throw new ManagerError('工作区记忆不能超过 128 KB', 'workspace-manager/memory-too-large', 413)
      const { entity, root } = await this.managedEntry(input.workspaceId)
      const entry = this.cache.get(normalizeKey(root))
      const file = await this.ensureMemoryFile(root, entry.infoDir)
      if (typeof input.expectedUpdatedAt === 'string') {
        const before = await fsp.stat(file)
        if (before.mtime.toISOString() !== input.expectedUpdatedAt) throw new ManagerError('工作区记忆已被其他会话、自动整理或窗口更新。请重新加载并确认内容后再保存。', 'workspace-manager/memory-conflict', 409)
      }
      await writeFileAtomic(file, input.content)
      this.invalidateView(entity.id)
      const info = await fsp.stat(file)
      const latest = await this.latestHistoryEntry(root, entry.infoDir)
      return { content: input.content, bytes: Buffer.byteLength(input.content), updatedAt: info.mtime.toISOString(), memoryFile: file, lastAutoMemory: latest === undefined ? null : { id: latest.id, createdAt: latest.createdAt, sessionId: latest.sessionId } }
    })
  }

  async undoMemoryUpdate(input = {}) {
    return await this.withLock(async () => {
      const { entity, root } = await this.managedEntry(input.workspaceId)
      const entry = this.cache.get(normalizeKey(root))
      const latest = await this.latestHistoryEntry(root, entry.infoDir)
      if (latest === undefined) throw new ManagerError('没有可撤销的自动记忆更新', 'workspace-manager/no-memory-history', 404)
      const file = await this.ensureMemoryFile(root, entry.infoDir)
      const current = await fsp.readFile(file, 'utf8')
      if (current !== latest.after) throw new ManagerError('自动更新之后记忆又被修改，无法安全撤销。请先查看并保留当前内容。', 'workspace-manager/memory-undo-conflict', 409)
      await writeFileAtomic(file, latest.before)
      await fsp.rm(path.join(historyDir(root, entry.infoDir), latest.file), { force: true })
      this.invalidateView(entity.id)
      const info = await fsp.stat(file)
      return { content: latest.before, bytes: Buffer.byteLength(latest.before), updatedAt: info.mtime.toISOString(), memoryFile: file, lastAutoMemory: null }
    })
  }

  async saveMemoryPrompt(input = {}) {
    return await this.withLock(async () => {
      const { entity, entry } = await this.managedEntry(input.workspaceId)
      if (typeof input.prompt !== 'string') throw new ManagerError('记忆抽取提示词必须是文本', 'workspace-manager/memory-prompt-invalid')
      const prompt = input.prompt.trim()
      if (prompt.length > MAX_MEMORY_PROMPT_CHARS) throw new ManagerError(`记忆抽取提示词不能超过 ${MAX_MEMORY_PROMPT_CHARS} 个字符`, 'workspace-manager/memory-prompt-invalid')
      const manifest = { ...entry.manifest, memoryPrompt: prompt, updatedAt: new Date().toISOString() }
      await this.writeManifest(entry, manifest)
      this.refreshCacheSync()
      this.invalidateView(entity.id)
      return await this.viewOf(entity)
    })
  }

  async syncSessionIndex(entity, entry) {
    if (entry === undefined) return
    try {
      const live = this.ctx.get('sessions')
      const storedHeaders = new Map()
      for (const header of entity.getSessionHeaders()) storedHeaders.set(header.id, header)
      const sessions = []
      for (const id of entity.sessionIds) {
        const header = live?.get(id)?.header ?? storedHeaders.get(id)
        sessions.push(header === undefined ? { sessionId: id } : { sessionId: id, createdAt: new Date(header.createdAt).toISOString() })
      }
      const file = sessionIndexPath(workspaceRoot(this.ctx, entity), entry.infoDir)
      let previous = null
      try { previous = JSON.parse(await fsp.readFile(file, 'utf8')) } catch { /* rebuilt below */ }
      if (previous && Array.isArray(previous.sessions) && JSON.stringify(previous.sessions) === JSON.stringify(sessions)) return
      const index = { version: MAP_VERSION, updatedAt: new Date().toISOString(), note: 'DSH 原始会话日志保存在 DSH 会话存储中；本文件是此工作区的会话索引。', sessions }
      await writeFileAtomic(file, `${JSON.stringify(index, null, 2)}\n`)
    } catch (error) {
      this.ctx.logger?.warn?.('workspace-manager: could not update sessions/index.json: %s', errorText(error))
    }
  }

  releaseSession(sessionId) {
    const record = this.grants.get(sessionId)
    if (record !== undefined) {
      for (const grant of record.roots.values()) {
        try { grant.dispose() } catch (error) { this.ctx.logger?.warn?.('workspace-manager: grant disposal failed: %s', errorText(error)) }
      }
      this.grants.delete(sessionId)
    }
    this.grantFailures.delete(sessionId)
  }

  clearGrantFailure(sessionId, linkId) {
    const failures = this.grantFailures.get(sessionId)
    if (failures === undefined) return
    failures.delete(linkId)
    if (failures.size === 0) this.grantFailures.delete(sessionId)
  }

  releaseAll() {
    for (const sessionId of new Set([...this.grants.keys(), ...this.grantFailures.keys()])) this.releaseSession(sessionId)
  }

  releaseGrantsForRoot(root) {
    for (const [sessionId, record] of [...this.grants]) {
      let cwd
      try { cwd = this.ctx.get('workingDirectory')?.get(record.session) ?? record.session?.header?.cwd } catch { cwd = record.session?.header?.cwd }
      if (typeof cwd === 'string' && samePath(cwd, root)) this.releaseSession(sessionId)
    }
  }

  ensureSessionGrants(session) {
    if (!session || typeof session.id !== 'string') return []
    this.refreshCacheSync()
    let cwd
    try { cwd = this.ctx.get('workingDirectory')?.get(session) ?? session.header?.cwd } catch { cwd = session.header?.cwd }
    const entry = typeof cwd === 'string' ? this.cache.get(normalizeKey(cwd)) : undefined
    if (entry === undefined) { this.releaseSession(session.id); return [] }
    let record = this.grants.get(session.id)
    if (record !== undefined && record.session !== session) { this.releaseSession(session.id); record = undefined }
    if (record === undefined) { record = { session, roots: new Map() }; this.grants.set(session.id, record) }
    const wanted = new Map(entry.manifest.links.map(link => [link.id, link]))
    for (const [linkId, grant] of [...record.roots]) {
      const link = wanted.get(linkId)
      if (link === undefined || !samePath(link.path, grant.path)) {
        try { grant.dispose() } catch (error) { this.ctx.logger?.warn?.('workspace-manager: stale grant disposal failed: %s', errorText(error)) }
        record.roots.delete(linkId)
        this.clearGrantFailure(session.id, linkId)
      }
    }
    for (const linkId of [...(this.grantFailures.get(session.id)?.keys() ?? [])]) if (!wanted.has(linkId)) this.clearGrantFailure(session.id, linkId)
    for (const link of wanted.values()) {
      if (record.roots.has(link.id)) { this.clearGrantFailure(session.id, link.id); continue }
      try {
        if (!statSync(link.path).isDirectory()) throw new Error('关联路径不是文件夹')
        const dispose = this.ctx.sandboxPolicy.registerWritableRoot(session, link.path)
        record.roots.set(link.id, { path: link.path, dispose })
        this.clearGrantFailure(session.id, link.id)
      } catch (error) {
        let failures = this.grantFailures.get(session.id)
        if (failures === undefined) { failures = new Map(); this.grantFailures.set(session.id, failures) }
        failures.set(link.id, errorText(error))
        this.ctx.logger?.warn?.('workspace-manager: could not grant linked folder %s: %s', link.path, errorText(error))
      }
    }
    return [...record.roots.keys()]
  }

  reconcileGrants() {
    this.refreshCacheSync()
    const sessions = this.ctx.get('sessions')?.list?.() ?? []
    const liveIds = new Set()
    for (const session of sessions) { liveIds.add(session.id); this.ensureSessionGrants(session) }
    for (const id of [...this.grants.keys()]) if (!liveIds.has(id)) this.releaseSession(id)
  }

  renderContext(session) {
    if (!session) return ''
    let cwd
    try { cwd = this.ctx.get('workingDirectory')?.get(session) ?? session.header?.cwd } catch { cwd = session.header?.cwd }
    if (typeof cwd !== 'string') return ''
    this.refreshCacheSync()
    const entry = this.cache.get(normalizeKey(cwd))
    if (entry === undefined) return ''
    const entity = this.ctx.workspaceRegistry.get(entry.workspaceId)
    if (entity === undefined) return ''
    const root = workspaceRoot(this.ctx, entity)
    const memoryFile = memoryPath(root, entry.infoDir)
    const lines = [
      '## Workspace Manager — 受管工作区',
      '',
      `当前会话位于工作区“${entity.title}”：${root}`,
      `工作区资料目录：${path.join(root, entry.infoDir)}`,
      `工作区记忆文件：${memoryFile}`,
      '当你了解到需要跨会话保留的用户偏好、项目约定、重要决策或事实时，请用文件工具更新工作区记忆文件。保持记忆简洁、准确，不要把临时推理或大段原文写入记忆。',
      '',
      '### 已关联的外部文件夹',
    ]
    if (entry.manifest.links.length === 0) {
      lines.push('（暂无关联文件夹；用户可以通过原生工作区菜单的“增强配置…”添加多个关联文件夹。）')
    } else {
      for (const [index, link] of entry.manifest.links.entries()) {
        let available = true
        try { available = statSync(link.path).isDirectory() } catch { available = false }
        lines.push(`${index + 1}. ${link.name}：${link.path}${available ? '' : '（目录暂不可用）'}`)
      }
      lines.push('', '这些关联文件夹是用户授权的工作文件，可直接用文件工具读取和写入；请保留用户的原有文件，不要擅自删除。若当前会话是只读模式，写入会被拒绝，请提示用户切换到 Workspace write（工作区可写）模式。')
    }
    if (this.settings.autoLoadMemory) {
      let memory = ''
      try {
        if (existsSync(memoryFile)) {
          memory = readFileSync(memoryFile, 'utf8')
          if (memory.length > MEMORY_CONTEXT_CHARS) memory = `${memory.slice(0, MEMORY_CONTEXT_CHARS)}\n…（记忆较长，后续内容已截断；请用文件工具读取 ${memoryFile}）`
          else memory = memory.trimEnd()
        }
      } catch { memory = '' }
      lines.push('', '### 当前工作区记忆（memory/MEMORY.md）', '')
      lines.push(memory.trim() === '' || memory.trim() === '# 工作区记忆' ? '（空）' : memory)
    } else {
      lines.push('', '当前设置未开启“自动载入工作区记忆”；如需参考，请用文件工具读取上述记忆文件。')
    }
    return lines.join('\n')
  }

  scheduleAutoMemory(session) {
    if (!this.settings.autoBuildMemory || this.disposed) return
    if (!session || typeof session.id !== 'string') return
    const header = session.header ?? {}
    if (header.origin === 'subagent' || header.origin === 'side') return
    let cwd
    try { cwd = this.ctx.get('workingDirectory')?.get(session) ?? header.cwd } catch { cwd = header.cwd }
    if (typeof cwd !== 'string') return
    const entry = this.cache.get(normalizeKey(cwd))
    if (entry === undefined) { this.refreshCacheSync() }
    const current = this.cache.get(normalizeKey(cwd))
    if (current === undefined) return
    const key = current.workspaceId
    const old = this.memoryTimers.get(key)
    if (old !== undefined) clearTimeout(old)
    this.setJobState(key, 'queued', null)
    const timer = setTimeout(() => {
      this.memoryTimers.delete(key)
      this.enqueueAutoMemory(session, current.workspaceId).catch(error => {
        this.ctx.logger?.warn?.('workspace-manager: automatic memory update failed: %s', errorText(error))
      })
    }, this.autoMemoryDelayMs)
    if (typeof timer.unref === 'function') timer.unref()
    this.memoryTimers.set(key, timer)
  }

  setJobState(workspaceId, state, error = null) {
    this.memoryJobs.set(workspaceId, { state, error })
  }

  enqueueAutoMemory(session, workspaceId) {
    const previous = this.memoryQueues.get(workspaceId) ?? Promise.resolve()
    const next = previous.catch(() => {}).then(async () => {
      if (this.disposed || !this.settings.autoBuildMemory) { this.setJobState(workspaceId, 'idle', null); return }
      this.setJobState(workspaceId, 'running', null)
      try {
        await this.runAutoMemory(session, workspaceId)
        this.setJobState(workspaceId, 'idle', null)
      } catch (error) {
        this.setJobState(workspaceId, 'failed', errorText(error))
        throw error
      }
    })
    this.memoryQueues.set(workspaceId, next)
    next.finally(() => { if (this.memoryQueues.get(workspaceId) === next) this.memoryQueues.delete(workspaceId) }).catch(() => {})
    return next
  }

  async runAutoMemory(session, workspaceId) {
    const entity = this.ctx.workspaceRegistry.get(workspaceId)
    if (entity === undefined) return { updated: false, reason: 'workspace-missing' }
    const root = workspaceRoot(this.ctx, entity)
    this.refreshCacheSync()
    const entry = this.cache.get(normalizeKey(root))
    if (entry === undefined) return { updated: false, reason: 'not-initialized' }
    const llm = this.ctx.get('llm')
    if (!llm || typeof llm.stream !== 'function') throw new Error('模型服务不可用')
    const selection = session.requestHeader?.()?.config ?? this.ctx.get('agentDefaultModel')?.currentSelection?.()
    if (!selection || !selection.provider || !selection.model) throw new Error('没有可用于整理记忆的模型')
    const file = await this.ensureMemoryFile(root, entry.infoDir)
    const before = await fsp.readFile(file, 'utf8')
    const messages = typeof session.deriveMessages === 'function' ? session.deriveMessages() : []
    const usable = []
    for (const message of messages) {
      if (message.role !== 'user' && message.role !== 'assistant') continue
      const text = contentText(message.content).trim()
      if (text !== '') usable.push(`${message.role === 'user' ? '用户' : '助手'}：${text}`)
    }
    if (usable.length === 0) return { updated: false, reason: 'no-dialogue' }
    let excerpt = usable.slice(-6).join('\n\n')
    if (excerpt.length > 12000) excerpt = excerpt.slice(-12000)
    let currentMemory = before.slice(0, 50000)
    const systemLines = [
      '你是工作区记忆整理器。只输出更新后的完整 MEMORY.md 内容，不要解释，不要代码围栏。',
      '如果没有值得跨会话保留的新信息，只输出 NO_CHANGE。',
      '保留仍然有效的已有记忆，合并重复、修正过时内容；只吸收用户明确表达且以后仍有用的偏好、项目事实、约定、重要决策。',
      '不要把临时推理、普通闲聊、一次性输出、密码、令牌、密钥或敏感凭据写入记忆。',
      '输出 Markdown，简洁、准确，建议不超过 16000 字符。',
    ]
    const customPrompt = typeof entry.manifest.memoryPrompt === 'string' ? entry.manifest.memoryPrompt.trim() : ''
    if (customPrompt !== '') {
      systemLines.push('', '用户补充的记忆抽取要求（请遵循这些要求判断哪些内容值得长期记住；仍不得记录密码、令牌、密钥等敏感凭据）：', customPrompt)
    }
    const system = systemLines.join('\n')
    const user = `当前工作区记忆：\n<<<MEMORY\n${currentMemory}\nMEMORY>>>\n\n最近的对话片段：\n<<<DIALOGUE\n${excerpt}\nDIALOGUE>>>\n\n请输出更新后的完整记忆，或 NO_CHANGE。`
    let output = ''
    for await (const chunk of llm.stream({
      provider: selection.provider,
      model: selection.model,
      system,
      messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
      maxTokens: 2000,
      temperature: 0.1,
      purpose: 'workspace-memory',
      sessionId: session.id,
    })) {
      if (!chunk || typeof chunk !== 'object') continue
      if (chunk.type === 'text-delta') output += chunk.text
      if (chunk.type === 'finish' && chunk.reason && (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted')) {
        throw new Error(chunk.reason.failure?.message || '自动整理记忆的模型请求失败')
      }
    }
    let after = stripCodeFence(output)
    if (after === '' || after === 'NO_CHANGE') return { updated: false, reason: 'no-change' }
    if (!after.endsWith('\n')) after += '\n'
    if (Buffer.byteLength(after, 'utf8') > MAX_MEMORY_BYTES) throw new Error('自动整理结果超过 128 KB，已忽略')
    if (after === before) return { updated: false, reason: 'no-change' }
    const now = new Date()
    const id = randomUUID()
    const dir = historyDir(root, entry.infoDir)
    await fsp.mkdir(dir, { recursive: true })
    const stamp = now.toISOString().replace(/[:.]/g, '-')
    const historyFile = `${stamp}-${id.slice(0, 8)}.json`
    const history = { version: 1, id, createdAt: now.toISOString(), sessionId: session.id, reason: 'auto', before, after }
    await writeFileAtomic(path.join(dir, historyFile), `${JSON.stringify(history, null, 2)}\n`)
    await writeFileAtomic(file, after)
    this.invalidateView(workspaceId)
    try {
      const files = (await fsp.readdir(dir)).filter(name => name.endsWith('.json')).sort()
      for (const old of files.slice(0, Math.max(0, files.length - MAX_HISTORY_FILES))) await fsp.rm(path.join(dir, old), { force: true })
    } catch { /* pruning is best-effort */ }
    return { updated: true, historyFile, bytes: Buffer.byteLength(after) }
  }

  async workspaceSessions(entity) {
    const archived = new Set(this.ctx.workspaceRegistry.archivedSessionIds ?? [])
    const agents = this.ctx.get('agents')
    const activities = await this.sessionActivity(entity.sessionIds)
    const headers = new Map()
    try {
      for (const header of entity.getSessionHeaders?.() ?? []) headers.set(header.id, header)
    } catch { /* headers are optional metadata */ }
    const titles = await this.readTitleSnapshots(entity.sessionIds)
    const sessions = []
    for (const sessionId of entity.sessionIds) {
      const header = headers.get(sessionId)
      let agent
      try { agent = agents && typeof agents.get === 'function' ? agents.get(sessionId) : undefined } catch { agent = undefined }
      const title = titles.get(sessionId)
      const updatedAt = title?.updatedAt ?? (typeof header?.createdAt === 'number' ? header.createdAt : null)
      const promptAt = activities.get(sessionId) ?? null
      const sortAt = typeof promptAt === 'number' ? promptAt : (typeof updatedAt === 'number' ? updatedAt : null)
      sessions.push({
        sessionId,
        title: title === undefined ? '' : title.title,
        createdAt: typeof header?.createdAt === 'number' ? header.createdAt : null,
        updatedAt,
        lastPromptAt: promptAt,
        sortAt,
        active: agent !== undefined && agent.status !== 'idle',
        live: agent !== undefined,
        archived: archived.has(sessionId),
      })
    }
    const sortTimes = new Map(sessions.map(session => [session.sessionId, session.sortAt]))
    return this.settings.recentMessagesFirst ? this.sortByRecentActivity(sessions, sortTimes) : sessions
  }

  async listSessions(input = {}) {
    const entity = this.requireWorkspace(input.workspaceId)
    return { workspaceId: entity.id, sessions: await this.workspaceSessions(entity) }
  }

  async archiveSessions(input = {}) {
    return await this.withLock(async () => {
      const entity = this.requireWorkspace(input.workspaceId)
      const requested = Array.isArray(input.sessionIds)
        ? [...new Set(input.sessionIds.filter(id => typeof id === 'string' && id !== ''))]
        : []
      if (requested.length === 0) throw new ManagerError('请选择要归档的会话', 'workspace-manager/session-required')
      const members = new Set(entity.sessionIds)
      if (requested.some(id => !members.has(id))) throw new ManagerError('所选会话不属于这个工作区', 'workspace-manager/session-not-found', 404)
      const archived = new Set(this.ctx.workspaceRegistry.archivedSessionIds ?? [])
      const results = []
      for (const sessionId of requested) {
        if (archived.has(sessionId)) {
          results.push({ sessionId, ok: true, alreadyArchived: true })
          continue
        }
        try {
          await this.ctx.workspaceRegistry.archiveSession(sessionId, { stopActivity: input.stopActive === true })
          archived.add(sessionId)
          results.push({ sessionId, ok: true })
        } catch (error) {
          const active = error?.name === 'WorkspaceActiveSessionError' || error?.name === 'WorkspaceActiveSessionsError'
          results.push({
            sessionId,
            ok: false,
            code: active ? 'workspace-manager/sessions-active' : 'workspace-manager/archive-failed',
            message: errorText(error),
          })
        }
      }
      const entry = this.cache.get(normalizeKey(workspaceRoot(this.ctx, entity)))
      if (entry !== undefined) await this.syncSessionIndex(entity, entry)
      return { results, archivedSessionCount: results.filter(item => item.ok && !item.alreadyArchived).length }
    })
  }

  async removeFromDsh(input = {}) {
    return await this.withLock(async () => {
      const entity = this.requireWorkspace(input.workspaceId)
      const root = workspaceRoot(this.ctx, entity)
      this.releaseGrantsForRoot(root)
      const removed = await this.ctx.workspaceRegistry.delete(entity.id)
      if (removed === false) throw new ManagerError('工作区不存在或已移除', 'workspace-manager/workspace-not-found', 404)
      this.knownWorkspaceIds = this.knownWorkspaceIds.filter(id => id !== entity.id)
      this.pendingUnregisters = this.pendingUnregisters.filter(id => id !== entity.id)
      this.memoryJobs.delete(entity.id)
      const timer = this.memoryTimers.get(entity.id)
      if (timer !== undefined) clearTimeout(timer)
      this.memoryTimers.delete(entity.id)
      this.refreshCacheSync()
      await this.saveStore().catch(() => {})
      return { workspaceId: entity.id, title: entity.title, path: root, removed: true }
    })
  }

  async archiveWorkspaces(input = {}) {
    const ids = Array.isArray(input.workspaceIds) ? [...new Set(input.workspaceIds.filter(id => typeof id === 'string'))] : []
    if (ids.length === 0) throw new ManagerError('请选择工作区', 'workspace-manager/selection-required')
    const results = []
    for (const workspaceId of ids) {
      const entity = this.ctx.workspaceRegistry.get(workspaceId)
      if (entity === undefined) { results.push({ workspaceId, ok: false, code: 'workspace-manager/workspace-not-found', message: '工作区不存在' }); continue }
      const archivedSet = new Set(this.ctx.workspaceRegistry.archivedSessionIds ?? [])
      const candidates = entity.sessionIds.filter(id => !archivedSet.has(id))
      if (candidates.length === 0) { results.push({ workspaceId, title: entity.title, ok: true, archivedSessionCount: 0 }); continue }
      try {
        const archived = await this.ctx.workspaceRegistry.archiveAllSessions(workspaceId) ?? []
        results.push({ workspaceId, title: entity.title, ok: true, archivedSessionCount: archived.length })
      } catch (error) {
        const activeSessions = Array.isArray(error?.sessions) ? error.sessions.length : undefined
        if (input.stopActive === true) {
          let count = 0
          let failure
          for (const sessionId of candidates) {
            try { await this.ctx.workspaceRegistry.archiveSession(sessionId, { stopActivity: true }); count += 1 }
            catch (reason) { failure = reason; break }
          }
          results.push(failure === undefined
            ? { workspaceId, title: entity.title, ok: true, archivedSessionCount: count, stoppedActive: true }
            : { workspaceId, title: entity.title, ok: false, code: 'workspace-manager/archive-failed', message: errorText(failure), archivedSessionCount: count })
        } else if (error?.name === 'WorkspaceActiveSessionsError' || error?.name === 'WorkspaceActiveSessionError') {
          results.push({ workspaceId, title: entity.title, ok: false, code: 'workspace-manager/sessions-active', message: '有会话正在运行，不能直接归档', activeSessionCount: activeSessions })
        } else {
          results.push({ workspaceId, title: entity.title, ok: false, code: 'workspace-manager/archive-failed', message: errorText(error) })
        }
      }
    }
    return { results }
  }

  expectedDeletePhrase(count, locale = 'zh') {
    const chinese = typeof locale !== 'string' || locale.trim() === '' || /^zh(?:[-_]|$)/i.test(locale.trim())
    if (!chinese) return count === 1 ? 'DELETE' : `DELETE ${count} WORKSPACES`
    return count === 1 ? '永久删除' : `永久删除 ${count} 个工作区`
  }

  async deletePreflightOne(entity) {
    const id = entity.id
    const reasons = []
    const root = workspaceRoot(this.ctx, entity)
    let canonical = root
    try { canonical = await fsp.realpath(root) } catch { reasons.push('工作区文件夹不存在或无法访问') }
    const volumeRoot = path.parse(canonical).root
    const home = path.resolve(os.homedir())
    const dshInstall = process.env.DSH_INSTALL_DIR ? path.resolve(process.env.DSH_INSTALL_DIR) : undefined
    if (samePath(canonical, volumeRoot)) reasons.push('不能删除磁盘根目录')
    if (samePath(canonical, home) || isInside(canonical, home)) reasons.push('不能删除用户主目录或包含用户主目录的父目录')
    if (isInside(canonical, DSH_HOME)) reasons.push('不能删除包含 DSH 配置数据的目录')
    if (dshInstall && isInside(canonical, dshInstall)) reasons.push('不能删除包含 DSH 安装目录的目录')
    if (root !== canonical) reasons.push('工作区路径不是规范真实路径，请重新添加工作区后再试')
    for (const other of this.ctx.workspaceRegistry.list()) {
      if (other.id === entity.id) continue
      const otherPath = workspaceRoot(this.ctx, other)
      if (otherPath && isInside(canonical, otherPath)) { reasons.push(`目录包含另一个已登记工作区：${other.title || otherPath}`); break }
    }
    const entry = this.cache.get(normalizeKey(root))
    const links = entry === undefined ? [] : entry.manifest.links.map(link => ({ id: link.id, name: link.name, path: link.path }))
    return {
      workspaceId: id, title: entity.title, path: root, infoDir: entry?.infoDir ?? null,
      initialized: entry !== undefined, allowed: reasons.length === 0, reasons,
      links, linkCount: links.length, sessionCount: entity.sessionIds.length, activeSessionCount: this.activeSessionCount(entity),
    }
  }

  async deletePreflight(input = {}) {
    const ids = Array.isArray(input.workspaceIds) ? [...new Set(input.workspaceIds.filter(id => typeof id === 'string'))] : []
    if (ids.length === 0) throw new ManagerError('请选择工作区', 'workspace-manager/selection-required')
    this.refreshCacheSync()
    const items = []
    for (const id of ids) {
      const entity = this.ctx.workspaceRegistry.get(id)
      if (entity === undefined) { items.push({ workspaceId: id, title: '', path: '', allowed: false, reasons: ['工作区不存在'], links: [], linkCount: 0, sessionCount: 0, activeSessionCount: 0 }); continue }
      items.push(await this.deletePreflightOne(entity))
    }
    return { items, canDelete: items.every(item => item.allowed), confirmationPhrase: this.expectedDeletePhrase(ids.length, input.locale) }
  }

  async deleteWorkspaces(input = {}) {
    return await this.withLock(async () => {
      const ids = Array.isArray(input.workspaceIds) ? [...new Set(input.workspaceIds.filter(id => typeof id === 'string'))] : []
      if (ids.length === 0) throw new ManagerError('请选择工作区', 'workspace-manager/selection-required')
      const expected = this.expectedDeletePhrase(ids.length, input.locale)
      if (input.confirmation !== expected) {
        const chinese = typeof input.locale !== 'string' || /^zh(?:[-_]|$)/i.test(input.locale.trim())
        throw new ManagerError(chinese ? `请输入确认文字“${expected}”` : `Type “${expected}” to confirm`, 'workspace-manager/delete-confirmation-required', 400)
      }
      this.refreshCacheSync()
      const results = []
      for (const workspaceId of ids) {
        const entity = this.ctx.workspaceRegistry.get(workspaceId)
        if (entity === undefined) { results.push({ workspaceId, ok: false, code: 'workspace-manager/workspace-not-found', message: '工作区不存在' }); continue }
        const title = entity.title
        const root = workspaceRoot(this.ctx, entity)
        const preflight = await this.deletePreflightOne(entity)
        if (!preflight.allowed) { results.push({ workspaceId, title, path: root, ok: false, code: 'workspace-manager/delete-blocked', message: preflight.reasons.join('；'), reasons: preflight.reasons }); continue }
        const entry = this.cache.get(normalizeKey(root))
        const archivedSet = new Set(this.ctx.workspaceRegistry.archivedSessionIds ?? [])
        let archivedCount = 0
        let archiveError
        for (const sessionId of entity.sessionIds) {
          if (archivedSet.has(sessionId)) continue
          try { await this.ctx.workspaceRegistry.archiveSession(sessionId, { stopActivity: true }); archivedCount += 1 }
          catch (error) { archiveError = error; break }
        }
        if (archiveError !== undefined) {
          results.push({ workspaceId, title, path: root, ok: false, code: 'workspace-manager/archive-before-delete-failed', message: `归档会话失败，未删除文件夹：${errorText(archiveError)}`, archivedSessionCount: archivedCount })
          continue
        }
        // Revoke every live grant for Sessions in this workspace before deleting its folder.
        this.releaseGrantsForRoot(root)
        try {
          const stat = await fsp.lstat(root)
          if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('目标已不是普通文件夹，拒绝删除')
          if (!samePath(await fsp.realpath(root), root)) throw new Error('目标真实路径已变化，拒绝删除')
          await fsp.rm(root, { recursive: true, force: false, maxRetries: 3, retryDelay: 120 })
        } catch (error) {
          this.reconcileGrants()
          results.push({ workspaceId, title, path: root, ok: false, code: 'workspace-manager/delete-failed', message: errorText(error), archivedSessionCount: archivedCount })
          continue
        }
        // The folder is gone. If unregistering fails, remember it for a retry and report honestly.
        try {
          await this.ctx.workspaceRegistry.delete(workspaceId)
          this.knownWorkspaceIds = this.knownWorkspaceIds.filter(id => id !== workspaceId)
          this.pendingUnregisters = this.pendingUnregisters.filter(id => id !== workspaceId)
        } catch (error) {
          if (!this.pendingUnregisters.includes(workspaceId)) this.pendingUnregisters.push(workspaceId)
          await this.saveStore().catch(() => {})
          results.push({ workspaceId, title, path: root, ok: false, code: 'workspace-manager/unregister-pending', folderRemoved: true, message: `文件夹已删除，但注销 DSH 工作区失败，将重试：${errorText(error)}`, archivedSessionCount: archivedCount })
          continue
        }
        this.cache.delete(normalizeKey(root))
        this.grantFailures.delete(workspaceId)
        this.setJobState(workspaceId, 'idle', null)
        this.memoryJobs.delete(workspaceId)
        if (entry !== undefined) this.knownInfoDirs = [...new Set([...this.knownInfoDirs, entry.infoDir])]
        await this.saveStore().catch(() => {})
        results.push({ workspaceId, title, path: root, ok: true, folderRemoved: true, unregistered: true, archivedSessionCount: archivedCount, unlinkedCount: preflight.linkCount })
      }
      this.reconcileGrants()
      return { results }
    })
  }

  async dispatch(action, payload) {
    switch (action) {
      case 'state': return await this.state()
      case 'saveSettings': return await this.saveSettings(payload.settings)
      case 'initWorkspace': return await this.initializeWorkspace(payload)
      case 'createWorkspaceByName': return await this.createWorkspaceByName(payload)
      case 'addLink': return await this.addLink(payload)
      case 'removeLink': return await this.removeLink(payload)
      case 'readMemory': return await this.readMemory(payload)
      case 'writeMemory': return await this.writeMemory(payload)
      case 'undoMemory': return await this.undoMemoryUpdate(payload)
      case 'saveMemoryPrompt': return await this.saveMemoryPrompt(payload)
      case 'listSessions': return await this.listSessions(payload)
      case 'archiveSessions': return await this.archiveSessions(payload)
      case 'removeFromDsh': return await this.removeFromDsh(payload)
      case 'archive': return await this.archiveWorkspaces(payload)
      case 'deletePreflight': return await this.deletePreflight(payload)
      case 'delete': return await this.deleteWorkspaces(payload)
      default: throw new ManagerError('未知操作', 'workspace-manager/unknown-action', 400)
    }
  }

  handler() {
    return async (request, response, peer) => {
      try {
        if (peer?.principal?.kind !== 'owner') throw new ManagerError('仅工作区所有者可以执行此操作', 'workspace-manager/forbidden', 403)
        if (request.method !== 'POST') {
          response.writeHead(405, { allow: 'POST', 'content-type': 'application/json; charset=utf-8' })
          response.end(JSON.stringify({ ok: false, error: { code: 'workspace-manager/method-not-allowed', message: '请使用 POST' } }))
          return
        }
        const raw = await readRequestBody(request, MAX_REQUEST_BYTES)
        let payload
        try { payload = raw === '' ? {} : JSON.parse(raw) } catch { throw new ManagerError('请求不是有效的 JSON', 'workspace-manager/bad-json') }
        if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) throw new ManagerError('请求格式无效', 'workspace-manager/bad-request')
        const data = await this.dispatch(payload.action, payload)
        sendJson(response, 200, { ok: true, data })
      } catch (error) {
        const status = Number.isInteger(error?.status) ? error.status : 500
        if (status >= 500) this.ctx.logger?.warn?.('workspace-manager request failed: %s', String(error))
        sendJson(response, status, { ok: false, error: { code: typeof error?.code === 'string' ? error.code : 'workspace-manager/internal', message: errorText(error), ...(error?.details === undefined ? {} : { details: error.details }) } })
      }
    }
  }

  dispose() {
    this.disposed = true
    for (const timer of this.memoryTimers.values()) clearTimeout(timer)
    this.memoryTimers.clear()
    this.releaseAll()
  }
}

export async function apply(ctx) {
  const host = new WorkspaceManagerHost(ctx)
  ctx.effect(() => {
    host.reconcileGrants()
    return () => { host.dispose() }
  }, 'workspace-manager: runtime lifecycle')

  ctx.on('session/created', (session) => {
    try { host.ensureSessionGrants(session) } catch (error) { ctx.logger?.warn?.('workspace-manager: could not reconcile a new Session: %s', errorText(error)) }
  })
  ctx.on('session/disposed', (session) => { host.releaseSession(session.id) })
  ctx.on('api-session/activity', (sessionId, updatedAt) => {
    host.noteActivity(sessionId, updatedAt)
    void host.refreshNativeOrder().catch(error => {
      ctx.logger?.warn?.('workspace-manager: recent-native order refresh failed: %s', errorText(error))
    })
  })
  ctx.on('agent/pre-step', async (payload, next) => {
    try { host.ensureSessionGrants(payload.agent?.session) } catch (error) { ctx.logger?.warn?.('workspace-manager: pre-step grant reconciliation failed: %s', errorText(error)) }
    return await next()
  })
  ctx.on('session/event', (session, event) => {
    if (event && event.type === 'turn/end' && event.data?.reason?.kind === 'completed') {
      try { host.scheduleAutoMemory(session) } catch (error) { ctx.logger?.warn?.('workspace-manager: could not schedule automatic memory: %s', errorText(error)) }
    }
  })

  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: API_PATH, auth: 'required', handler: host.handler() }), 'workspace-manager: API route')
  ctx.effect(() => ctx.systemPrompt.context({
    name: 'workspace-manager:context',
    order: ctx.systemPrompt.getContextOrder('SANDBOX_POLICY') + 10,
    interpolate: false,
    text: assembly => host.renderContext(assembly.session),
  }), 'workspace-manager: model context')
}
