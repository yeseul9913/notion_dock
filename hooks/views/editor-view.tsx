// 탭 추가 · 고치기 화면. "DB와 필터"와 "보기 설정" 두 쪽으로 나눠 메모 높이를 넘지 않게 한다.
// 노션을 읽는 일(검색, 페이지 · DB 읽기)은 register.tsx가 하고, 여기서는 고른 값을 draft에 담는다.
import type { EngineInterface, RenderChildren } from 'claude-code'
import { filterName, needsValues, needsWords, opName, opsOf, shown, type Filter } from '../core/filter.ts'
import type { Db, Found, Prop, Row } from '../core/notion.ts'
import { NEUTRAL, PALETTES, type Palette } from '../core/shapes.ts'
import { COLORS, COLOR_NAMES, SHAPES, WEEKDAYS, canCheck, type Shape, type TabConfig } from '../core/tabs.ts'
import { partsOf, type BandArgument } from './parts.tsx'
import { titleOf } from './table-view.tsx'

/** open: 펼친 곳. 숫자면 그 번째 필터. */
export type Draft = {
  editing?: string
  part: 'what' | 'how'
  query: string
  pages?: Found[]
  page?: { url: string; title: string }
  dbs?: { url: string; title: string }[]
  db?: Db
  rows?: Row[]
  tab?: TabConfig
  open?: 'page' | 'db' | 'add-filter' | number
  isLoading: boolean
  /** DB의 보기에 모두 필터가 있어 줄을 다 읽을 수 없다. */
  needsView?: boolean
  error?: string
}

type Tools = {
  draft: Draft
  today: string
  paint: () => void
  search: (query: string) => Promise<void>
  pickPage: (found: Found) => Promise<void>
  pickDb: (db: { url: string; title: string }) => Promise<void>
  makeView: () => Promise<void>
  save: () => Promise<void>
  cancel: () => void
}

/** 정렬할 수 있는 칸. */
const SORTABLE = ['title', 'text', 'number', 'date', 'created_time', 'last_edited_time', 'select', 'status', 'checkbox', 'url']

export function editorView($: EngineInterface, e: BandArgument, tools: Tools) {
  const { draft, today, paint, search, pickPage, pickDb, makeView, save, cancel } = tools
  const { Box, Button, Input } = $.ui.resolve(e)
  const parts = partsOf($, e)
  const tab = draft.tab
  const colors: Palette = tab ? PALETTES[tab.color] : NEUTRAL
  const props = draft.db?.props ?? []
  const change = (apply: () => void) => () => {
    apply()
    paint()
  }
  const choose = (choices: { key: string; name: string; isPicked: boolean; pick: () => void }[]) => parts.chips(choices.map(choice => ({ ...choice, pick: change(choice.pick) })), colors)
  // 고른 것은 칩 하나로 접어 두고, 누르면 다시 고를 수 있게 펼친다.
  const picked = (key: string, text: string, open: Draft['open']) => (
    <Box flexDirection="row">
      {parts.pill(key, `${text}  ▾`, change(() => {
        draft.open = draft.open === open ? undefined : open
      }), { fill: colors.fill, ink: colors.ink, isBold: true }, `${text} 바꾸기`, 1.2)}
    </Box>
  )

  // 페이지와 DB
  const pageRow = () => {
    if (draft.page && draft.open !== 'page') return parts.field('페이지', picked('pick-page', draft.page.title, 'page'))
    const pages = draft.pages
    return parts.field('페이지', (
      <Box flexDirection="column" rowGap={0.4} width="100%">
        <Input key="page-search" placeholder="페이지 이름으로 찾기 (Enter)" value={draft.query} onInput={value => { draft.query = value }}
          onSubmit={value => search(value)} />
        {pages === undefined ? parts.words('노션에서 찾는 중…', { isDim: true })
          : pages.length === 0 ? parts.words('찾은 페이지가 없어요.', { isDim: true })
          : parts.chips(pages.slice(0, 12).map(found => ({
            key: `page-${found.url}`, name: found.kind === 'database' ? `DB · ${found.title}` : found.title,
            isPicked: draft.page?.url === found.url, pick: () => pickPage(found),
          })), colors)}
      </Box>
    ))
  }
  const dbRow = () => {
    if (!draft.page) return null
    if (draft.db && draft.open !== 'db') return parts.field('DB', picked('pick-db', draft.db.title, 'db'))
    const dbs = draft.dbs
    return parts.field('DB', dbs === undefined ? parts.words('페이지를 읽는 중…', { isDim: true })
      : dbs.length === 0 ? parts.words('이 페이지에는 DB가 없어요. 다른 페이지를 골라 주세요.', { isDim: true })
      : parts.chips(dbs.map(db => ({
        key: `db-${db.url}`, name: db.title || '(연결된 DB)', isPicked: draft.db?.url === db.url, pick: () => pickDb(db),
      })), colors))
  }

  // 필터
  const filterEditor = (filter: Filter, index: number): RenderChildren => {
    const prop = props.find(other => other.name === filter.prop)
    if (!prop) return null
    const ops = choose(opsOf(prop).map(op => ({
      key: `op-${op}`, name: opName(op), isPicked: filter.op === op,
      pick: () => {
        filter.op = op
        if (!needsValues(op) && !needsWords(op)) filter.values = []
      },
    })))
    const values = needsValues(filter.op) ? choose(prop.options.map(name => ({
      key: `value-${name}`, name, isPicked: filter.values.includes(name),
      pick: () => { filter.values = filter.values.includes(name) ? filter.values.filter(other => other !== name) : [...filter.values, name] },
    }))) : needsWords(filter.op) ? (
      <Input key={`words-${index}`} placeholder="찾을 글자 (Enter)" value={filter.values[0] ?? ''}
        onInput={value => { filter.values = value ? [value] : [] }} onSubmit={value => {
          filter.values = value ? [value] : []
          paint()
        }} />
    ) : null
    const labeled = (name: string, content: RenderChildren) => (
      <Box flexDirection="row" alignItems="flex-start" columnGap="xs" width="100%">
        <Box width={5} flexShrink={0} {...(e.surface === 'desktop' ? { height: 1.2, alignItems: 'center' as const } : {})}>{parts.words(name, { isDim: true })}</Box>
        <Box flexGrow={1} flexShrink={1} width="50%" minWidth={0}>{content}</Box>
      </Box>
    )
    return (
      <Box flexDirection="column" rowGap={0.4} width="100%">
        {labeled('조건', ops)}
        {values ? labeled(needsWords(filter.op) ? '글자' : '값', values) : null}
        {parts.textButton(`filter-remove-${index}`, '이 필터 빼기', change(() => {
          tab!.filters.splice(index, 1)
          draft.open = undefined
        }), { isDim: true })}
      </Box>
    )
  }
  const filterRow = () => {
    if (!tab) return null
    const current = tab.filters.map((filter, index) => ({
      key: `filter-${index}`, name: filterName(filter), isPicked: draft.open === index,
      pick: () => { draft.open = draft.open === index ? undefined : index },
    }))
    const add = { key: 'filter-add', name: '+ 필터', isPicked: draft.open === 'add-filter', pick: () => { draft.open = draft.open === 'add-filter' ? undefined : 'add-filter' } }
    const open = draft.open
    return parts.field('필터', (
      <Box flexDirection="column" rowGap={0.4} width="100%">
        {choose([...current, add])}
        {open === 'add-filter' ? (
          <Box flexDirection="column" rowGap={0.4}>
            {parts.words('어느 칸으로 거를까요?', { isDim: true })}
            {choose(props.map(prop => ({
              key: `filter-prop-${prop.name}`, name: prop.name, isPicked: false,
              pick: () => {
                tab.filters.push({ prop: prop.name, op: opsOf(prop)[0]!, values: [] })
                draft.open = tab.filters.length - 1
              },
            })))}
          </Box>
        ) : typeof open === 'number' && tab.filters[open] ? filterEditor(tab.filters[open], open) : null}
      </Box>
    ))
  }
  const preview = () => {
    if (!tab || !draft.rows) return draft.db && !draft.needsView ? parts.field('미리보기', parts.words('항목을 읽는 중…', { isDim: true })) : null
    const rows = shown(draft.rows, tab.filters, tab.sort, props, today)
    const names = rows.slice(0, 3).map(row => titleOf(row, props)).join(' · ')
    return parts.field('미리보기', (
      <Box flexDirection="column" width="100%">
        {parts.words(`지금 조건으로 ${rows.length}개`, { isBold: true, color: colors.line })}
        {names ? parts.words(`${names}${rows.length > 3 ? ' …' : ''}`, { isDim: true }) : null}
      </Box>
    ))
  }

  // 보기 설정
  const how = (config: TabConfig) => {
    const dates = props.filter(prop => prop.type === 'date')
    const sort = config.sort
    return [
      parts.field('보일 칸', choose(props.map(prop => ({
        key: `column-${prop.name}`, name: prop.name, isPicked: config.columns.includes(prop.name),
        pick: () => {
          config.columns = config.columns.includes(prop.name) ? config.columns.filter(name => name !== prop.name) : [...config.columns, prop.name]
        },
      }))), 'how-columns'),
      parts.field('정렬', (
        <Box flexDirection="column" rowGap={0.4} width="100%">
          {choose([
            { key: 'sort-none', name: '없음', isPicked: !sort, pick: () => { delete config.sort } },
            ...props.filter(prop => SORTABLE.includes(prop.type)).map(prop => ({
              key: `sort-${prop.name}`, name: prop.name, isPicked: sort?.prop === prop.name,
              pick: () => { config.sort = { prop: prop.name, dir: sort?.dir ?? 'asc' } },
            })),
          ])}
          {sort ? choose((['asc', 'desc'] as const).map(dir => ({
            key: `sort-${dir}`, name: dir === 'asc' ? '오름차순' : '내림차순', isPicked: sort.dir === dir, pick: () => { sort.dir = dir },
          }))) : null}
        </Box>
      ), 'how-sort'),
      parts.field('체크 칸', choose([
        { key: 'check-none', name: '없음', isPicked: !config.check, pick: () => { delete config.check } },
        ...props.filter(canCheck).map(prop => ({ key: `check-${prop.name}`, name: prop.name, isPicked: config.check === prop.name, pick: () => { config.check = prop.name } })),
      ]), 'how-check'),
      parts.field('모양', (
        <Box flexDirection="column" rowGap={0.4} width="100%">
          {choose((Object.keys(SHAPES) as Shape[]).map(shape => ({
            key: `shape-${shape}`, name: SHAPES[shape], isPicked: config.shape === shape, pick: () => { config.shape = shape },
          })))}
          {config.shape === 'week' ? (dates.length === 0 ? parts.words('이 DB에는 날짜 칸이 없어요.', { color: 'error' }) : choose(dates.map(prop => ({
            key: `date-${prop.name}`, name: prop.name, isPicked: config.date === prop.name, pick: () => { config.date = prop.name },
          })))) : null}
          {config.shape === 'week' ? choose([1, 2, 3, 4, 5, 6, 0].map(day => ({
            key: `weekday-${day}`, name: WEEKDAYS[day]!, isPicked: config.weekdays.includes(day),
            pick: () => {
              config.weekdays = config.weekdays.includes(day) ? config.weekdays.filter(other => other !== day) : [...config.weekdays, day]
            },
          }))) : null}
        </Box>
      ), 'how-shape'),
      parts.field('색', (
        <Box flexDirection="row" flexWrap="wrap" columnGap="xs" rowGap={0.4}>
          {COLORS.map(color => {
            const look = PALETTES[color]
            const isPicked = config.color === color
            return parts.pill(`color-${color}`, COLOR_NAMES[color], change(() => { config.color = color }),
              isPicked ? { fill: look.fill, ink: look.ink, isBold: true } : { fill: look.tint, ink: look.line }, `${COLOR_NAMES[color]}${isPicked ? ' (고름)' : ''}`, 1.2)
          })}
        </Box>
      ), 'how-color'),
      parts.field('탭 이름', <Input key="tab-name" placeholder="탭 이름" value={config.name} onInput={value => { config.name = value }} onSubmit={value => {
        config.name = value
        return save()
      }} />, 'how-name'),
    ]
  }

  const isReady = tab !== undefined && !draft.isLoading
  const action = draft.editing ? '저장' : '추가'
  const top = (
    <Box flexDirection="row" alignItems="center" columnGap="xs" width="100%">
      {parts.icon('editor-back', 'left', '설정으로', cancel)}
      {parts.words(draft.editing ? '탭 고치기' : '탭 추가', { isBold: true })}
      {tab ? parts.chips([
        { key: 'part-what', name: 'DB와 필터', isPicked: draft.part === 'what', pick: change(() => { draft.part = 'what' }) },
        { key: 'part-how', name: '보기 설정', isPicked: draft.part === 'how', pick: change(() => { draft.part = 'how' }) },
      ], colors) : null}
      <Box flexGrow={1} />
      {parts.textButton('editor-cancel', '취소', cancel, { isDim: true })}
      {isReady ? <Button key="editor-save" variant="primary" label={action} onPress={save} /> : null}
    </Box>
  )
  const body = draft.part === 'how' && tab ? how(tab) : [
    pageRow(),
    dbRow(),
    draft.needsView ? parts.field('', (
      <Box flexDirection="column" rowGap={0.4}>
        {parts.words('이 DB의 보기에는 모두 필터가 있어 항목을 다 읽을 수 없어요. 노션독이 읽을 "노션독" 표 보기를 DB에 하나 만들까요?', { isDim: true })}
        {parts.textButton('make-view', '보기 만들기', makeView, { color: colors.line, isBold: true })}
      </Box>
    )) : null,
    filterRow(),
    preview(),
  ]
  return (
    <Box flexDirection="column" rowGap="xs" width="100%">
      {top}
      {draft.error ? parts.words(draft.error, { color: 'error' }) : null}
      {draft.isLoading && draft.db ? parts.words('노션에서 읽는 중…', { isDim: true }) : null}
      {body}
    </Box>
  )
}
