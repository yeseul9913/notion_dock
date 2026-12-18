// 노션의 속성 필터를 메모 안에서 계산한다. 필터는 모두 "그리고"로 묶는다.
import { readCell, type Value } from './cells.ts'
import type { Prop, Row } from './notion.ts'

export type Op =
  | 'today' | 'past' | 'future' | 'this_week' | 'empty' | 'not_empty'
  | 'checked' | 'unchecked' | 'any' | 'none' | 'not_done' | 'contains' | 'not_contains'

/** values: 다음 중 하나 · 포함에 쓰는 값. */
export type Filter = { prop: string; op: Op; values: string[] }
export type Sort = { prop: string; dir: 'asc' | 'desc' }

const NAMES: Record<Op, string> = {
  today: '오늘', past: '지난', future: '오늘 이후', this_week: '이번 주', empty: '비어 있음', not_empty: '비어 있지 않음',
  checked: '체크됨', unchecked: '체크 안 됨', any: '다음 중 하나', none: '다음 중 하나 아님', not_done: '완료 아님',
  contains: '포함', not_contains: '포함 안 함',
}
export function opName(op: Op): string { return NAMES[op] }

const DATES = ['date', 'created_time', 'last_edited_time']
const TEXTS = ['title', 'text', 'url', 'email', 'phone_number', 'number']

/** 칸 종류마다 고를 수 있는 조건. */
export function opsOf(prop: Prop): Op[] {
  if (DATES.includes(prop.type)) return ['today', 'past', 'future', 'this_week', 'empty', 'not_empty']
  if (prop.type === 'checkbox') return ['checked', 'unchecked']
  if (prop.type === 'status') return ['not_done', 'any', 'none']
  if (prop.type === 'select' || prop.type === 'multi_select') return ['any', 'none', 'empty', 'not_empty']
  if (TEXTS.includes(prop.type)) return ['contains', 'not_contains', 'empty', 'not_empty']
  return ['empty', 'not_empty']
}

/** 값을 골라야 하는 조건. */
export function needsValues(op: Op): boolean { return op === 'any' || op === 'none' }
/** 글자를 적어야 하는 조건. */
export function needsWords(op: Op): boolean { return op === 'contains' || op === 'not_contains' }

/** 칩에 적는 말. "데드라인: 지난", "상태: 할 일, 진행 중" */
export function filterName(filter: Filter): string {
  if (needsValues(filter.op)) {
    const values = filter.values.length ? filter.values.join(', ') : '고르기'
    return `${filter.prop}: ${filter.op === 'none' ? '아님 ' : ''}${values}`
  }
  if (needsWords(filter.op)) return `${filter.prop}: ${filter.values[0] ? `"${filter.values[0]}" ${opName(filter.op)}` : opName(filter.op)}`
  return `${filter.prop}: ${opName(filter.op)}`
}

/** 그 주의 월요일~일요일. */
export function weekRange(today: string): [string, string] {
  const day = new Date(`${today}T00:00:00Z`)
  const monday = new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * 86_400_000)
  return [monday.toISOString().slice(0, 10), new Date(monday.getTime() + 6 * 86_400_000).toISOString().slice(0, 10)]
}

function isEmpty(prop: Prop, value: Value): boolean {
  if (prop.type === 'checkbox') return !value.checked
  if (DATES.includes(prop.type)) return value.day === ''
  return value.text === '' && value.list.length === 0
}

export function matches(row: Row, filter: Filter, props: Prop[], today: string): boolean {
  const prop = props.find(other => other.name === filter.prop)
  // 칸이 노션에서 지워졌으면 그 필터는 없는 것으로 친다.
  if (!prop) return true
  const value = readCell(row, prop)
  const first = value.day
  const last = value.end || value.day
  switch (filter.op) {
    case 'empty': return isEmpty(prop, value)
    case 'not_empty': return !isEmpty(prop, value)
    case 'today': return first !== '' && first <= today && today <= last
    case 'past': return first !== '' && last < today
    case 'future': return first !== '' && first > today
    case 'this_week': {
      const [monday, sunday] = weekRange(today)
      return first !== '' && first <= sunday && last >= monday
    }
    case 'checked': return value.checked
    case 'unchecked': return !value.checked
    case 'not_done': return !prop.done.includes(value.text)
    case 'any': return filter.values.length === 0 || value.list.some(name => filter.values.includes(name))
    case 'none': return !value.list.some(name => filter.values.includes(name))
    case 'contains': return value.text.toLowerCase().includes((filter.values[0] ?? '').toLowerCase())
    case 'not_contains': return !filter.values[0] || !value.text.toLowerCase().includes(filter.values[0].toLowerCase())
  }
}

function sortKey(row: Row, prop: Prop): string {
  const value = readCell(row, prop)
  if (DATES.includes(prop.type)) return value.day ? `${value.day} ${value.time ?? ''}` : ''
  if (prop.type === 'checkbox') return value.checked ? '1' : '0'
  if (prop.type === 'number' && value.text !== '') return String(Number(value.text) + 1e12).padStart(20, '0')
  if (prop.type === 'status' || prop.type === 'select') {
    const index = prop.options.indexOf(value.text)
    return index < 0 ? '' : String(index).padStart(4, '0')
  }
  return value.text.toLowerCase()
}

/** 필터를 거치고 정렬한 줄. 빈 값은 늘 뒤로. keep: 필터와 상관없이 남길 줄(방금 체크한 줄). */
export function shown(rows: Row[], filters: Filter[], sort: Sort | undefined, props: Prop[], today: string, keep?: (row: Row) => boolean): Row[] {
  const kept = rows.filter(row => keep?.(row) === true || filters.every(filter => matches(row, filter, props, today)))
  const prop = sort && props.find(other => other.name === sort.prop)
  if (!sort || !prop) return kept
  const keyed = kept.map(row => ({ row, key: sortKey(row, prop) }))
  keyed.sort((a, b) => {
    if (a.key === b.key) return 0
    if (a.key === '') return 1
    if (b.key === '') return -1
    return (a.key < b.key ? -1 : 1) * (sort.dir === 'asc' ? 1 : -1)
  })
  return keyed.map(({ row }) => row)
}
