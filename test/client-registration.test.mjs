import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { TextEncoder } from 'node:util'

const resolveSignal = { aborted: false }

const here = path.dirname(fileURLToPath(import.meta.url))
const source = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8')
let definition
const listeners = {}
const fakeWindow = {
  __ModuleLoader__: { load(value) { definition = value } },
  addEventListener(name, fn) { if (listeners[name] === undefined) listeners[name] = []; listeners[name].push(fn) },
  removeEventListener(name, fn) { listeners[name] = (listeners[name] ?? []).filter(item => item !== fn) },
  matchMedia: () => ({ matches: false }),
  confirm: () => false,
}
vm.runInNewContext(source, { window: fakeWindow, URL, TextEncoder, console })
assert.ok(definition)

class Component { constructor(props) { this.props = props } }
const React = {
  createElement: (...args) => args,
  Fragment: Symbol('Fragment'),
  Component,
  useCallback: fn => fn,
  useEffect() {},
  useRef: value => ({ current: value }),
  useState: value => [value, () => {}],
}
const plugin = definition.factory(name => {
  assert.equal(name, 'react')
  return React
})
assert.ok(plugin && typeof plugin.apply === 'function')

let dictionaries
let localeId = 'zh'
const slots = []
const cleanups = []
const menus = []
const ctx = {
  effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup) },
  locale: {
    register(namespace, value) { dictionaries = { namespace, value }; return () => {} },
    bind() { return key => key },
    getLocale() { return { id: localeId } },
  },
  slots: {
    inject(name, callback) { callback() },
    register(options, component) { slots.push({ options, component }); return () => {} },
  },
  contextMenus: { register(contribution) { menus.push(contribution); return () => {} } },
  uiWorkspace: {}, layout: {},
}
plugin.apply(ctx)
assert.deepEqual(plugin.inject, ['slots', 'locale', 'layout', 'uiWorkspace', 'contextMenus'])
assert.equal(dictionaries.namespace, 'workspaceManager')
assert.equal(dictionaries.value.en.panel, 'Workspace manager')
assert.equal(dictionaries.value.zh.panel, '工作区管理')
assert.equal(dictionaries.value.zh['menu.open'], '增强配置…')
assert.equal(dictionaries.value.en['menu.open'], 'Enhanced configuration…')
assert.deepEqual(Object.keys(dictionaries.value.en).sort(), Object.keys(dictionaries.value.zh).sort())
assert.deepEqual(Object.keys(dictionaries.value.en).sort(), Object.keys(dictionaries.value.ja).sort())

const usedKeys = new Set([...source.matchAll(/\bt\('([^']+)'/g)].map(match => match[1]))
for (const key of usedKeys) {
  assert.equal(typeof dictionaries.value.en[key], 'string', `Missing English locale key: ${key}`)
  assert.equal(typeof dictionaries.value.zh[key], 'string', `Missing Chinese locale key: ${key}`)
}
for (const key of ['menu.open', 'tab.settings', 'delete.bulkTitle', 'delete.confirmLabel', 'settings.autoBuildWarning', 'settings.recentFirstLabel', 'sessions.lastMessage', 'archive.stopAndArchive']) {
  assert.ok(usedKeys.has(key), `Expected key was not wired: ${key}`)
}
for (const key of ['settings.createTitle', 'settings.namedCreateLabel', 'settings.workspaceRootLabel', 'newWs.title', 'newWs.confirm', 'error.workspaceNameExists']) {
  assert.equal(typeof dictionaries.value.en[key], 'string', `Missing English locale key: ${key}`)
  assert.equal(typeof dictionaries.value.zh[key], 'string', `Missing Chinese locale key: ${key}`)
}
const flowNames = ['sidebar.workspaces.directoryFlow', 'conversation.hero.workspace.directoryFlow', 'workspace.picker.directoryFlow', 'workspace.dialogs.directoryFlow']
for (const name of flowNames) {
  const entry = slots.find(item => item.options.name === name)
  assert.ok(entry, `Directory-flow occupant must be registered: ${name}`)
  assert.equal(entry.options.priority, -1, `Directory-flow occupant must shadow the built-in picker: ${name}`)
  assert.equal(typeof entry.component, 'function')
}
assert.ok(!usedKeys.has('dirs.scripts'), 'scripts directory copy must be removed')
assert.ok(!usedKeys.has('dirs.tmp'), 'tmp directory copy must be removed')

const main = slots.find(entry => entry.options.name === 'main')
const nav = slots.find(entry => entry.options.name === 'sidebar.panellist')
const overlay = slots.find(entry => entry.options.name === 'shell.overlay')
const icon = slots.find(entry => entry.options.name === 'contextMenu.icon')
assert.equal(main.options.key, 'workspace-manager')
assert.equal(nav.options.id, 'workspace-manager')
assert.equal(overlay.options.id, 'workspace-manager-overlay')
assert.equal(icon.options.key, 'workspaceManager.open')
assert.equal(menus.length, 1)
assert.equal(menus[0].target, 'workspace')
assert.equal(menus[0].id, 'workspace.manager.enhance')
const action = menus[0].resolve({ workspaceId: 'w1', path: 'D:\\w', displayTitle: 'Demo' }, resolveSignal)[0]
assert.equal(action.id, 'open-manager')
assert.equal(action.icon.key, 'workspaceManager.open')
assert.equal(typeof action.run, 'function')
assert.equal((listeners.beforeunload ?? []).length, 1)

// The sidebar label is a thunk resolved by the host's locale-bound t at runtime.
assert.equal(typeof nav.options.label, 'function')
assert.notEqual(dictionaries.value.zh['menu.open'], dictionaries.value.zh.panel)
assert.notEqual(dictionaries.value.en['menu.open'], dictionaries.value.en.panel)
assert.ok(source.includes("h('style', { key: 'styles' }, CSS)"), 'Overlay must render its styles even when the global page is not mounted')
assert.ok(source.includes('.wm-folder-box {'), 'Overview folder rows need layout styles')
assert.ok(source.includes('pointer-events: auto'), 'Overlay must opt back into pointer events')
for (const key of ['memory.confirmClose', 'memory.closeDiscard', 'error.workspaceNotFound', 'error.memoryConflict', 'error.deleteConfirmation', 'overview.autoMemory']) {
  assert.equal(typeof dictionaries.value.en[key], 'string', `Missing English locale key: ${key}`)
  assert.equal(typeof dictionaries.value.zh[key], 'string', `Missing Chinese locale key: ${key}`)
}
// Every mapped API error code must point at a translated key in both languages.
for (const match of source.matchAll(/'([a-z-]+\/[a-z-]+)': '([a-zA-Z.]+)'/g)) {
  if (!match[1].startsWith('workspace-manager/')) continue
  assert.equal(typeof dictionaries.value.en[match[2]], 'string', `Missing English error key ${match[2]}`)
  assert.equal(typeof dictionaries.value.zh[match[2]], 'string', `Missing Chinese error key ${match[2]}`)
}

for (const cleanup of cleanups) cleanup()
assert.equal((listeners.beforeunload ?? []).length, 0)
console.log(`PASS client v2 registration: native workspace menu, main/list/settings page, modal overlay, ${Object.keys(dictionaries.value.en).length} locale keys on en/zh, ${usedKeys.size} literal keys checked`)
