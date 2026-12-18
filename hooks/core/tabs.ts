// 탭 설정: 어떤 DB를 어떤 조건으로 어떻게 보여 줄지. 이 컴퓨터의 $.store에만 저장한다.
import type { Filter, Op, Sort } from './filter.ts'
import { plainView, type Db, type Prop } from './notion.ts'

/** 노션의 색 이름. */
export type ColorKey = 'blue' | 'red' | 'green' | 'purple' | 'orange' | 'yellow' | 'pink' | 'gray'
export type Shape = 'table' | 'week'

export type TabConfig = {
  id: string
  name: string
  color: ColorKey
  page: { url: string; title: string }
  db: { url: string; title: string }
  /** 줄을 읽는 보기. 필터가 없어 모든 줄이 나온다. */
  view: string
  filters: Filter[]
  sort?: Sort
  columns: string[]
  /** 체크 칸. 체크박스나 상태 칸. */
  check?: string
  shape: Shape
  /** 주간 모양에서 쓰는 날짜 칸. */
  date?: string
  /** 주간 모양에서 보일 요일. 0이 일요일. */
  weekdays: number[]
}

export const SHAPES: Record<Shape, string> = { table: '표', week: '주간' }
export const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']
export const COLOR_NAMES: Record<ColorKey, string> = {
  blue: '파랑', red: '빨강', green: '초록', purple: '보라', orange: '주황', yellow: '노랑', pink: '분홍', gray: '회색',
}
export const COLORS = Object.keys(COLOR_NAMES) as ColorKey[]

/** 체크 칸이 될 수 있는 칸. 상태 칸은 완료 그룹이 있어야 한다. */
export function canCheck(prop: Prop): boolean {
  return prop.type === 'checkbox' || (prop.type === 'status' && prop.done.length > 0)
}

const DATE = (prop: Prop) => prop.type === 'date'

/** DB를 처음 골랐을 때의 설정. 체크 칸이 있으면 끝내지 않은 것만, 날짜가 있으면 날짜순. */
export function newTab(id: string, page: TabConfig['page'], db: Db, used: ColorKey[]): TabConfig | undefined {
  const view = plainView(db)
  if (!view) return undefined
  const check = db.props.find(prop => prop.type === 'checkbox') ?? db.props.find(canCheck)
  const date = db.props.find(DATE)
  const title = db.props.find(prop => prop.type === 'title')
  const others = db.props.filter(prop => prop !== title && prop !== check && ['date', 'status', 'select', 'multi_select', 'text', 'number'].includes(prop.type))
  const filters: Filter[] = check ? [{ prop: check.name, op: (check.type === 'checkbox' ? 'unchecked' : 'not_done') as Op, values: [] }] : []
  return {
    id, name: db.title, color: COLORS.find(color => !used.includes(color)) ?? 'blue',
    page, db: { url: db.url, title: db.title }, view: view.url, filters,
    ...(date ? { sort: { prop: date.name, dir: 'asc' as const }, date: date.name } : {}),
    columns: [...(title ? [title.name] : []), ...others.slice(0, 3).map(prop => prop.name)],
    ...(check ? { check: check.name } : {}),
    shape: 'table', weekdays: [1, 2, 3, 4, 5],
  }
}

/** 저장된 값이 탭 설정 모양인지. 옛 버전이 저장한 값이나 망가진 값은 버린다. */
export function readTabs(value: unknown): TabConfig[] {
  if (!Array.isArray(value)) return []
  return value.filter((tab): tab is TabConfig => {
    const candidate = tab as Partial<TabConfig> | null
    return typeof candidate?.id === 'string' && typeof candidate.name === 'string' && typeof candidate.view === 'string'
      && typeof candidate.db?.url === 'string' && Array.isArray(candidate.filters) && Array.isArray(candidate.columns)
      && COLORS.includes(candidate.color as ColorKey) && (candidate.shape === 'table' || candidate.shape === 'week')
      && Array.isArray(candidate.weekdays)
  })
}

/** 노션에서 칸 이름이 바뀌거나 지워졌을 때, 없는 칸을 가리키는 설정을 뺀다. */
export function fitTab(tab: TabConfig, db: Db): TabConfig {
  const has = (name: string | undefined) => name !== undefined && db.props.some(prop => prop.name === name)
  const { sort, check, date, ...rest } = tab
  return {
    ...rest,
    filters: tab.filters.filter(filter => has(filter.prop)),
    columns: tab.columns.filter(has),
    ...(sort && has(sort.prop) ? { sort } : {}),
    ...(has(check) ? { check } : {}),
    ...(has(date) ? { date } : {}),
  }
}

/** 새로 만든 줄에 미리 넣을 값: 필터에 걸리도록. 날짜가 "오늘"이면 오늘, 선택지 하나만 고른 필터면 그 값. */
export function startValues(tab: TabConfig, props: Prop[], today: string): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  for (const filter of tab.filters) {
    const prop = props.find(other => other.name === filter.prop)
    if (!prop) continue
    if (prop.type === 'date' && (filter.op === 'today' || filter.op === 'this_week' || filter.op === 'not_empty')) {
      values[`date:${prop.name}:start`] = today
      values[`date:${prop.name}:is_datetime`] = 0
    }
    if (filter.op === 'any' && filter.values.length === 1 && (prop.type === 'select' || prop.type === 'status')) values[prop.name] = filter.values[0]
    if (filter.op === 'any' && filter.values.length > 0 && prop.type === 'multi_select') values[prop.name] = [filter.values[0]]
    if (filter.op === 'checked' && prop.type === 'checkbox') values[prop.name] = '__YES__'
  }
  return values
}
