// 노션독: 입력창 위의 띠. 탭마다 고른 노션 DB를 보여 주고, 체크 · 고치기 · 추가를 노션에 바로 저장한다.
import type { EngineInterface, Register, Timer } from 'claude-code'
import { isDone, localDay, readCell } from './core/cells.ts'
import { matches, shown } from './core/filter.ts'
import { changes, isDirty, newForm, type Form } from './core/form.ts'
import {
  CREATE_TOOL, FETCH_TOOL, QUERY_TOOL, SEARCH_TOOL, SERVER_NAMES, UPDATE_TOOL, VIEW_TOOL,
  createArgs, createdUrl, dbTitle, pageOf, parseDb, parsePageDbs, parseSearch, plainView, queryArgs, searchArgs,
  serverFrom, textOf, updateArgs, viewArgs, type Db, type Found, type Prop, type Row,
} from './core/notion.ts'
import { CLEAR, PALETTES } from './core/shapes.ts'
import { fitTab, newTab, readTabs, startValues, type TabConfig } from './core/tabs.ts'
import { detailView } from './views/detail-view.tsx'
import { editorView, type Draft } from './views/editor-view.tsx'
import { partsOf } from './views/parts.tsx'
import { settingsView } from './views/settings-view.tsx'
import { tableView, urlOf } from './views/table-view.tsx'
import { weekView } from './views/week-view.tsx'

/** 자동 새로고침 간격. */
const POLL_MS = 10 * 60 * 1000
/** 화면이 다시 보일 때(다른 세션에서 돌아왔을 때 등) 이보다 오래 읽지 않았으면 다시 읽는다. */
const FRESH_MS = 60 * 1000
/** 읽기에 실패하면 이만큼 기다렸다가 다시 해 본다. */
const RETRY_MS = [3000, 10_000]
/** 세션을 시작할 때 노션 커넥터가 연결되기를 기다리는 최대 시간. */
const CONNECT_WAIT_MS = 30 * 1000
/** 한 번에 읽을 최대 쪽수 (한 쪽 100줄). */
const MAX_PAGES = 10
/** 체크해서 필터에서 빠지는 줄이 사라지기까지. 이 동안 다시 누르면 취소된다. */
const VANISH_MS = 5000
/** 페이지에서 이름을 따로 읽어 올 DB의 최대 개수. */
const MAX_NAMES = 8
const TABS_KEY = 'tabs'
const ACTIVE_KEY = 'active'

type Loaded = { db: Db; rows: Row[] }
type Screen = 'list' | 'settings' | 'editor'

/** 플러그인 설정에 적은 노션 연결 이름. */
let option: string | undefined
let server: string | undefined
let tabs: TabConfig[] = []
let activeId: string | undefined
const loaded = new Map<string, Loaded>()
/** 탭마다 읽지 못한 까닭. */
const failures = new Map<string, string>()
let failure: string | undefined
let notice: string | undefined
let isLoading = false
/** 세션을 시작할 때는 늘 접혀 있다. */
let isFolded = true
let screen: Screen = 'list'
let form: Form | undefined
let isSaving = false
let draft: Draft | undefined
/** 설정 화면에서 빼기를 한 번 누른 탭. */
let removing: string | undefined
let today = ''
let weekOffset = 0
/** 탭마다, 주간 모양은 요일마다, 몇 번째부터 보여 줄지. */
const starts = new Map<string, number>()
/** 지금 노션에 저장하고 있는 줄들의 주소. */
const saving = new Set<string>()
/** 방금 체크해서 잠시 남겨 두는 줄. 값은 체크할 때마다 새로 받는 표. */
const lingering = new Map<string, object>()
/** 상태 칸으로 체크한 줄의 원래 상태. 체크를 풀면 되돌린다. */
const previous = new Map<string, string>()
/** 체크 · 고치기를 한 횟수. 읽는 사이에 바뀌었으면 읽은 결과가 옛것이므로 버린다. */
let edits = 0
let poll: Timer | undefined
/** 마지막으로 노션에서 읽기 시작한 시각. */
let loadedAt = 0
/** 노션 커넥터가 아직 연결 중이라 기다리고 있다. */
let isWaiting = false

function paint($: EngineInterface): void { $.ui.invalidate('ui.render') }

function reason(error: unknown): string { return error instanceof Error ? error.message : String(error) }

/** 노션 연결: 설정에 적은 이름 → 세션의 도구에서 찾은 이름 → 흔한 이름 순서. */
async function notion($: EngineInterface, tool: string, args: Record<string, unknown>): Promise<string> {
  if (server !== undefined) return textOf(await $.mcp.call(server, tool, args))
  let found: string | undefined
  try {
    found = serverFrom((await $.tool.list()).map(info => info.name))
  } catch { /* 도구 목록을 못 읽으면 흔한 이름으로 시도한다. */ }
  const names = [...new Set([option, found, ...SERVER_NAMES].filter((name): name is string => !!name))]
  const errors: string[] = []
  for (const name of names) {
    let result
    try {
      result = await $.mcp.call(name, tool, args)
    } catch (error) {
      errors.push(`${name}: ${reason(error)}`)
      continue
    }
    server = name
    return textOf(result)
  }
  throw new Error(`노션 연결을 찾지 못했어요. Claude에 노션 커넥터를 연결해 주세요. (${errors.join(' / ').slice(0, 160)})`)
}

async function readDb($: EngineInterface, url: string): Promise<Db> {
  return parseDb(url, await notion($, FETCH_TOOL, { id: url }))
}

async function readRows($: EngineInterface, view: string): Promise<Row[]> {
  const rows: Row[] = []
  let cursor: string | undefined
  for (let page = 0; page < MAX_PAGES; page++) {
    const answer = pageOf(await notion($, QUERY_TOOL, queryArgs(view, cursor)))
    rows.push(...answer.rows)
    cursor = answer.next
    if (cursor === undefined) break
  }
  return rows
}

async function readTab($: EngineInterface, tab: TabConfig): Promise<Loaded> {
  const db = await readDb($, tab.db.url)
  const view = db.views.find(other => other.url === tab.view)
  if (!view) throw new Error('이 탭이 읽던 보기가 노션에서 지워졌어요. 탭 설정에서 DB를 다시 골라 주세요.')
  return { db, rows: await readRows($, tab.view) }
}

function wait($: EngineInterface, ms: number): Promise<void> {
  return new Promise(resolve => { $.clock.after(ms, () => resolve()) })
}

/** 읽다가 실패하면 잠깐 기다렸다가 다시 해 본다. 커넥터가 막 연결되는 중일 수 있다. */
async function withRetry<T>($: EngineInterface, work: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await work()
    } catch (error) {
      if (i >= RETRY_MS.length) throw error
      // 연결 이름을 잘못 기억했을 수 있어 다시 찾게 한다.
      server = undefined
      await wait($, RETRY_MS[i]!)
    }
  }
}

/** 노션 커넥터의 연결 상태. 목록에 없으면 undefined. */
function notionState(servers: unknown): string | undefined {
  if (!Array.isArray(servers)) return undefined
  const entry = (servers as { name?: unknown; state?: unknown }[])
    .find(other => typeof other.name === 'string' && (other.name === option || /notion/i.test(other.name)))
  return typeof entry?.state === 'string' ? entry.state : undefined
}

/** 세션을 시작할 때: 노션 커넥터가 연결 중이면 연결되거나 30초가 지날 때까지 기다렸다가 읽는다. */
async function start($: EngineInterface): Promise<void> {
  let state: string | undefined
  try {
    state = notionState((await $.state.get({ plugin: 'engine', key: 'servers' })).value)
  } catch { /* 연결 상태를 알 수 없으면 그냥 읽어 본다. */ }
  if (state !== 'pending') return refresh($)
  isWaiting = true
  paint($)
  $.clock.after(CONNECT_WAIT_MS, () => connected($))
}

function connected($: EngineInterface): void {
  if (!isWaiting) return
  isWaiting = false
  void refresh($)
}

/** 화면이 다시 보일 때 1분이 지났으면 다시 읽는다. */
async function check($: EngineInterface): Promise<void> {
  if (isLoading || isWaiting || tabs.length === 0) return
  if (await $.clock.now() - loadedAt < FRESH_MS) return
  void refresh($)
}

async function refresh($: EngineInterface): Promise<void> {
  if (isLoading) return
  isLoading = true
  paint($)
  try {
    loadedAt = await $.clock.now()
    today = localDay(loadedAt)
    const before = edits
    for (const tab of [...tabs]) {
      try {
        const data = await withRetry($, () => readTab($, tab))
        if (edits === before && saving.size === 0 && !isSaving) loaded.set(tab.id, data)
        failures.delete(tab.id)
      } catch (error) {
        // 마지막으로 읽은 목록은 남겨 두고 오류만 알린다.
        failures.set(tab.id, reason(error))
      }
    }
  } finally {
    isLoading = false
    paint($)
  }
}

/** 고친 값을 줄에 반영한다. 노션이 돌려주는 모양과 같게 적는다. */
function patch(row: Row, props: Prop[], properties: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(properties)) {
    const prop = props.find(other => other.name === key)
    row[key] = prop?.type === 'multi_select' ? JSON.stringify(value ?? []) : value
  }
}

/** 탭 설정을 지금 DB의 칸에 맞춘 것. */
function configOf(tab: TabConfig): TabConfig {
  const data = loaded.get(tab.id)
  return data ? fitTab(tab, data.db) : tab
}

/** 탭에 보일 줄: 필터와 정렬을 거친 것. 방금 체크한 줄은 잠시 남긴다. */
function rowsOf(tab: TabConfig): Row[] {
  const data = loaded.get(tab.id)
  if (!data) return []
  const config = configOf(tab)
  return shown(data.rows, config.filters, config.sort, data.db.props, today, row => lingering.has(urlOf(row)))
}

/** 체크하거나 체크를 풀고 노션에 바로 저장한다. 저장하지 못하면 되돌린다. */
async function toggle($: EngineInterface, tab: TabConfig, row: Row): Promise<void> {
  const data = loaded.get(tab.id)
  const prop = data?.db.props.find(other => other.name === configOf(tab).check)
  const url = urlOf(row)
  if (!data || !prop || !url || saving.has(url)) return
  notice = undefined
  const value = readCell(row, prop)
  const done = !isDone(prop, value)
  let target: unknown
  if (prop.type === 'checkbox') target = done ? '__YES__' : '__NO__'
  else if (done) {
    previous.set(url, value.text)
    target = prop.done[0]
  } else target = previous.get(url) ?? prop.start[0] ?? prop.options.find(name => !prop.done.includes(name))
  const before = row[prop.name]
  const token = {}
  row[prop.name] = target
  lingering.set(url, token)
  saving.add(url)
  edits++
  paint($)
  try {
    await notion($, UPDATE_TOOL, updateArgs(url, { [prop.name]: target ?? null }))
    failure = undefined
    $.clock.after(VANISH_MS, () => {
      if (lingering.get(url) !== token) return
      lingering.delete(url)
      paint($)
    })
  } catch (error) {
    row[prop.name] = before
    lingering.delete(url)
    failure = `저장하지 못했어요: ${reason(error)}`
  } finally {
    saving.delete(url)
    edits++
    paint($)
  }
}

/** 자세히 · 추가 화면의 내용을 노션에 저장한다. 실패하면 적던 내용을 남겨 둔다. */
async function save($: EngineInterface, tab: TabConfig): Promise<void> {
  const current = form
  const data = loaded.get(tab.id)
  if (!current || isSaving || !data) return
  notice = undefined
  isSaving = true
  paint($)
  try {
    today = localDay(await $.clock.now())
    const props = data.db.props
    const properties = changes(current, props, today)
    if (current.row) {
      const url = urlOf(current.row)
      if (Object.keys(properties).length > 0) {
        await notion($, UPDATE_TOOL, updateArgs(url, properties))
        patch(current.row, props, properties)
      }
    } else {
      const title = props.find(prop => prop.type === 'title')
      if (title && !properties[title.name]) throw new Error('제목을 적어 주세요.')
      const all = { ...startValues(configOf(tab), props, today), ...properties }
      const row: Row = { url: createdUrl(await notion($, CREATE_TOOL, createArgs(data.db, all))) }
      patch(row, props, all)
      data.rows.unshift(row)
      if (!configOf(tab).filters.every(filter => matches(row, filter, props, today))) notice = '추가했어요. 지금 필터에는 걸리지 않아 목록에는 안 보여요.'
    }
    edits++
    form = undefined
    failure = undefined
  } catch (error) {
    failure = `저장하지 못했어요: ${reason(error)}`
  } finally {
    isSaving = false
    paint($)
  }
}

async function storeTabs($: EngineInterface): Promise<void> {
  await $.store.set(TABS_KEY, tabs)
  await $.store.set(ACTIVE_KEY, activeId ?? null)
}

// 탭 추가 · 고치기

/** 편집하는 동안 노션을 읽는 일. 그 사이에 다른 편집을 시작했으면 결과를 버린다. */
async function step($: EngineInterface, work: (current: Draft) => Promise<void>): Promise<void> {
  const current = draft
  if (!current) return
  current.isLoading = true
  current.error = undefined
  paint($)
  try {
    await work(current)
  } catch (error) {
    if (draft === current) current.error = reason(error)
  } finally {
    current.isLoading = false
    paint($)
  }
}

function search($: EngineInterface, query: string): Promise<void> {
  return step($, async current => {
    current.pages = undefined
    current.query = query
    const pages = parseSearch(await notion($, SEARCH_TOOL, searchArgs(query)))
    if (current.query === query) current.pages = pages
  })
}

function pickPage($: EngineInterface, found: Found): Promise<void> {
  return step($, async current => {
    current.open = undefined
    current.db = undefined
    current.rows = undefined
    current.tab = undefined
    current.needsView = undefined
    if (found.kind === 'database') {
      // 검색에서 DB를 바로 고르면 페이지는 DB가 있는 곳으로 적는다.
      current.page = { url: found.url, title: found.path.split(' / ').pop() || found.title }
      current.dbs = [{ url: found.url, title: found.title }]
      await pickDb($, { url: found.url, title: found.title }, current)
      return
    }
    current.page = { url: found.url, title: found.title }
    current.dbs = undefined
    current.dbs = await namedDbs($, found.url)
    if (current.dbs.length === 1) await pickDb($, current.dbs[0]!, current)
  })
}

/** 페이지 안의 DB들. 이름이 없는 것(연결된 보기)은 한 번 더 읽어 이름을 얻는다. */
async function namedDbs($: EngineInterface, page: string): Promise<{ url: string; title: string }[]> {
  const dbs = parsePageDbs(await notion($, FETCH_TOOL, { id: page }))
  for (const db of dbs.filter(other => !other.title).slice(0, MAX_NAMES)) {
    try {
      db.title = dbTitle(await notion($, FETCH_TOOL, { id: db.url }))
    } catch { /* 이름 없이 둔다. */ }
  }
  return dbs
}

async function pickDb($: EngineInterface, picked: { url: string; title: string }, current: Draft): Promise<void> {
  current.open = undefined
  current.rows = undefined
  current.needsView = undefined
  const db = await readDb($, picked.url)
  current.db = db
  if (!plainView(db)) {
    current.needsView = true
    current.tab = undefined
    return
  }
  const old = current.editing ? tabs.find(tab => tab.id === current.editing) : undefined
  let id = old?.id ?? `tab-${(await $.clock.now()).toString(36)}`
  while (!old && tabs.some(tab => tab.id === id)) id = `${id}x`
  const fresh = newTab(id, current.page!, db, tabs.map(tab => tab.color))!
  // 고치는 탭이 같은 DB면 이름 · 색 · 보기 설정은 그대로 둔다.
  current.tab = old && old.db.url === db.url ? fitTab({ ...old, page: current.page!, view: fresh.view, db: fresh.db }, db) : fresh
  current.rows = await readRows($, current.tab.view)
}

function makeView($: EngineInterface): Promise<void> {
  return step($, async current => {
    if (!current.db) return
    await notion($, VIEW_TOOL, viewArgs(current.db))
    // 만든 보기는 DB를 다시 읽어 찾는다. 답의 모양에 기대지 않는다.
    await pickDb($, { url: current.db.url, title: current.db.title }, current)
    if (current.needsView) throw new Error('보기를 만들었지만 아직 읽히지 않아요. 잠시 뒤 DB를 다시 골라 주세요.')
  })
}

async function saveDraft($: EngineInterface): Promise<void> {
  const current = draft
  const tab = current?.tab
  if (!current || !tab || current.isLoading) return
  if (!tab.name.trim()) {
    current.error = '탭 이름을 적어 주세요.'
    paint($)
    return
  }
  if (tab.shape === 'week' && !tab.date) {
    current.error = '주간 모양에 쓸 날짜 칸을 골라 주세요.'
    current.part = 'how'
    paint($)
    return
  }
  tab.name = tab.name.trim()
  // 값을 고정해 둔다: 편집 화면이 쥔 객체와 떨어뜨린다.
  const saved: TabConfig = JSON.parse(JSON.stringify(tab)) as TabConfig
  const index = tabs.findIndex(other => other.id === saved.id)
  tabs = index < 0 ? [...tabs, saved] : tabs.map(other => (other.id === saved.id ? saved : other))
  if (current.db && current.rows) loaded.set(saved.id, { db: current.db, rows: current.rows })
  failures.delete(saved.id)
  starts.delete(saved.id)
  activeId = saved.id
  draft = undefined
  screen = 'list'
  isFolded = false
  notice = index < 0 ? `"${saved.name}" 탭을 추가했어요.` : `"${saved.name}" 탭을 고쳤어요.`
  paint($)
  await storeTabs($)
}

export const register: Register = (on, options) => {
  option = typeof options.notionServer === 'string' && options.notionServer.trim() ? options.notionServer.trim() : undefined

  on('session.start', async ($, e, next) => {
    isFolded = true
    screen = 'list'
    tabs = readTabs(await $.store.get(TABS_KEY))
    const saved = await $.store.get(ACTIVE_KEY)
    activeId = tabs.find(tab => tab.id === saved)?.id ?? tabs[0]?.id
    today = localDay(await $.clock.now())
    poll?.cancel()
    poll = $.clock.every(POLL_MS, () => { void refresh($) })
    void start($)
    return next(e)
  })

  // 노션 커넥터가 연결되면 기다리던 첫 읽기를 한다.
  on('state.set', { plugin: 'engine', key: 'servers' }, async ($, e, next) => {
    const result = await next(e)
    if (isWaiting && notionState(e.value) !== 'pending') connected($)
    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || (e.surface !== 'desktop' && e.surface !== 'terminal')) return next(e)
    void check($)
    const { Box } = $.ui.resolve(e)
    const { words, pill, icon } = partsOf($, e)
    const isDesktop = e.surface === 'desktop'
    const active = tabs.find(tab => tab.id === activeId) ?? tabs[0]
    const data = active && loaded.get(active.id)

    /** 저장하지 않은 내용이 있으면 다른 화면을 열지 않는다. */
    const canLeave = () => {
      if (isSaving) return false
      if (!form || !data || !isDirty(form, data.db.props, today)) return true
      notice = '적던 내용이 있어요. 저장하거나 취소한 뒤에 눌러 주세요.'
      paint($)
      return false
    }
    const show = (to: Screen) => {
      screen = to
      form = undefined
      removing = undefined
      isFolded = false
      paint($)
    }
    // 접힌 상태에서 탭을 누르면 그 탭이 펼쳐진다.
    const pick = async (tab: TabConfig) => {
      const isUnfolding = isFolded && tab.id === active?.id
      if (!isUnfolding && !canLeave()) return
      if (!isUnfolding) form = undefined
      if (screen === 'settings') screen = 'list'
      if (screen === 'editor') return
      notice = undefined
      activeId = tab.id
      isFolded = false
      paint($)
      await $.store.set(ACTIVE_KEY, tab.id)
    }
    const startDraft = async (tab?: TabConfig) => {
      if (!canLeave()) return
      draft = { part: 'what', query: '', isLoading: false, ...(tab ? { editing: tab.id, page: tab.page } : {}) }
      show('editor')
      if (tab) {
        const current = draft
        await step($, async () => {
          current.dbs = await namedDbs($, tab.page.url)
          if (!current.dbs.some(db => db.url === tab.db.url)) current.dbs.unshift(tab.db)
          await pickDb($, tab.db, current)
        })
      } else {
        await search($, '')
        try {
          await $.ui.focus({ requestId: e.requestId, key: 'page-search' })
        } catch { /* 자동으로 선택되지 않으면 입력칸을 직접 누르면 된다. */ }
      }
    }
    const openAdd = async () => {
      if (!active || !data || !canLeave()) return
      notice = undefined
      const isOpen = form !== undefined && !form.row
      form = isOpen ? undefined : newForm()
      screen = 'list'
      isFolded = false
      paint($)
      if (!form) return
      try {
        await $.ui.focus({ requestId: e.requestId, key: 'field-title' })
      } catch { /* 위와 같다. */ }
    }
    const openRow = (row: Row) => {
      notice = undefined
      const isOpen = form?.row === row
      if (!canLeave()) return
      form = isOpen ? undefined : newForm(row)
      paint($)
    }

    const content = () => {
      if (screen === 'editor' && draft) {
        return editorView($, e, {
          draft, today, paint: () => paint($),
          search: query => search($, query),
          pickPage: found => pickPage($, found),
          pickDb: db => step($, current => pickDb($, db, current)),
          makeView: () => makeView($),
          save: () => saveDraft($),
          cancel: () => {
            draft = undefined
            show(tabs.length > 0 ? 'settings' : 'list')
          },
        })
      }
      if (screen === 'settings' || !active) {
        return settingsView($, e, {
          tabs, ...(removing ? { removing } : {}), ...(server ? { server } : {}),
          add: () => startDraft(),
          edit: tab => startDraft(tab),
          move: (tab, by) => {
            const index = tabs.indexOf(tab)
            const other = index + by
            if (index < 0 || other < 0 || other >= tabs.length) return
            const order = [...tabs]
            order[index] = order[other]!
            order[other] = tab
            tabs = order
            paint($)
            void storeTabs($)
          },
          remove: tab => {
            if (removing !== tab.id) {
              removing = tab.id
              paint($)
              return
            }
            removing = undefined
            tabs = tabs.filter(other => other.id !== tab.id)
            loaded.delete(tab.id)
            failures.delete(tab.id)
            if (activeId === tab.id) activeId = tabs[0]?.id
            paint($)
            void storeTabs($)
          },
          close: () => show('list'),
        })
      }
      if (!data) return words(failures.get(active.id) ? '아직 읽지 못했어요.' : isWaiting ? '노션 연결을 기다리는 중…' : '노션에서 읽는 중…', { isDim: true })
      const config = configOf(active)
      const colors = PALETTES[config.color]
      if (form) {
        return detailView($, e, {
          form, tab: config, colors, props: data.db.props, isSaving,
          paint: () => paint($), save: () => save($, active),
          back: () => {
            if (!canLeave()) return
            form = undefined
            paint($)
          },
          cancel: () => {
            if (isSaving) return
            form = undefined
            failure = undefined
            notice = undefined
            paint($)
          },
        })
      }
      const rows = rowsOf(active)
      if (config.shape === 'week') {
        return weekView($, e, {
          tab: config, colors, props: data.db.props, rows, today, offset: weekOffset, starts, open: openRow, add: openAdd,
          setOffset: offset => {
            weekOffset = offset
            paint($)
          },
          setStart: (day, start) => {
            starts.set(day, start)
            paint($)
          },
        })
      }
      return tableView($, e, {
        tab: config, colors, props: data.db.props, rows, start: starts.get(active.id) ?? 0, toggle: row => toggle($, active, row), open: openRow, add: openAdd,
        setStart: start => {
          starts.set(active.id, start)
          paint($)
        },
      })
    }

    /** 탭의 숫자: 보이는 항목 중 아직 끝내지 않은 것. */
    const labelOf = (tab: TabConfig) => {
      const tabData = loaded.get(tab.id)
      if (!tabData) return `${tab.name} ${failures.has(tab.id) ? '!' : '…'}`
      const check = tabData.db.props.find(prop => prop.name === configOf(tab).check)
      const rows = rowsOf(tab)
      const count = check ? rows.filter(row => !isDone(check, readCell(row, check))).length : rows.length
      return configOf(tab).shape === 'week' ? tab.name : `${tab.name} ${count}`
    }
    const tabFailure = active && screen === 'list' ? failures.get(active.id) : undefined
    const shownFailure = failure ?? tabFailure
    const message = shownFailure ? words(shownFailure, { color: 'error' }) : notice ? words(notice, { isDim: true }) : null
    const isSettings = screen !== 'list'

    return (
      <Box flexDirection="column" rowGap={isDesktop ? 'xs' : 0} width="100%">
        <Box flexDirection="row" alignItems="center" columnGap={isDesktop ? 'xs' : 1} width="100%">
          {tabs.length === 0 ? words('노션독', { isBold: true }) : null}
          {tabs.map(tab => {
            const colors = PALETTES[tab.color]
            const isOpen = tab.id === active?.id && !isFolded && !isSettings
            return pill(`tab-${tab.id}`, labelOf(tab), () => pick(tab), isOpen ? { fill: colors.fill, ink: colors.ink, isBold: true } : { fill: CLEAR, ink: colors.line })
          })}
          {tabs.length === 0
            ? pill('first-tab', '+ 탭 추가', () => startDraft(), { fill: PALETTES.blue.fill, ink: PALETTES.blue.ink, isBold: true })
            : icon('add-tab', 'plus', '탭 추가', () => startDraft())}
          <Box flexGrow={1} />
          {icon('refresh', 'refresh', '새로고침', () => refresh($), isLoading)}
          {icon('settings', 'settings', isSettings ? '설정 닫기' : '탭 설정', () => {
            if (screen === 'settings') show('list')
            else if (screen === 'list' && canLeave()) show('settings')
          })}
          {icon('fold', isFolded ? 'down' : 'up', isFolded ? '펼치기' : '접기', () => {
            isFolded = !isFolded
            paint($)
          })}
        </Box>
        {message}
        {isFolded ? null : content()}
      </Box>
    )
  })
}
