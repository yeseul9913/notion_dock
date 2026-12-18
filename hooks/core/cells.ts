// 노션 줄의 칸을 화면용 값으로 읽고, 고친 값을 노션에 보낼 모양으로 바꾼다.
import type { Prop, Row } from './notion.ts'
import { fromNotion, oneLine, toNotion } from './text.ts'

/**
 * text: 화면에 보일 한 줄. list: 여러 값(선택지, 관계 주소). day · time: 날짜 칸(그 지역 시간).
 * isRich: 꾸밈이 있어 고치면 사라지는 글자.
 */
export type Value = { text: string; list: string[]; checked: boolean; day: string; end: string; time?: string; isRich: boolean }

const EMPTY: Value = { text: '', list: [], checked: false, day: '', end: '', isRich: false }

/** 글자로 읽어 그대로 고칠 수 있는 칸. */
export const TEXT_TYPES = ['title', 'text', 'url', 'email', 'phone_number', 'number']
/** 메모에서 고칠 수 있는 칸. */
export const EDITABLE = [...TEXT_TYPES, 'date', 'checkbox', 'select', 'multi_select', 'status']

function list(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter(entry => typeof entry === 'string')
  if (typeof value !== 'string' || !value.startsWith('[')) return typeof value === 'string' && value ? [value] : []
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.filter(entry => typeof entry === 'string') : []
  } catch {
    return [value]
  }
}

/** 이 컴퓨터의 시간대로 본 날짜(YYYY-MM-DD). */
export function localDay(ms: number): string {
  return new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

/** 노션 날짜 글자를 날짜와, 시각이 있으면 시각으로. */
export function momentOf(value: string): { day: string; time?: string } {
  if (value.length <= 10) return { day: value }
  const ms = Date.parse(value.replace(' ', 'T'))
  if (Number.isNaN(ms)) return { day: value.slice(0, 10) }
  const local = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString()
  return { day: local.slice(0, 10), time: local.slice(11, 16) }
}

/** 2026-12-15 → 12/15 */
export function shortDate(day: string): string {
  return day && `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`
}

export function readCell(row: Row, prop: Prop): Value {
  const raw = row[prop.name]
  switch (prop.type) {
    case 'title': case 'text': case 'url': case 'email': case 'phone_number': {
      const plain = fromNotion(raw)
      return { ...EMPTY, text: plain.text, isRich: plain.isRich }
    }
    case 'number': return { ...EMPTY, text: typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw : '' }
    case 'checkbox': return { ...EMPTY, checked: raw === '__YES__' || raw === true, text: raw === '__YES__' || raw === true ? '✓' : '' }
    case 'date': case 'created_time': case 'last_edited_time': {
      const start = row[`date:${prop.name}:start`] ?? raw
      const end = row[`date:${prop.name}:end`]
      const { day, time } = momentOf(typeof start === 'string' ? start : '')
      const last = momentOf(typeof end === 'string' ? end : '').day
      return { ...EMPTY, day, end: last, ...(time ? { time } : {}), text: day ? `${shortDate(day)}${last && last !== day ? `~${shortDate(last)}` : ''}${time ? ` ${time}` : ''}` : '' }
    }
    case 'select': case 'status': {
      const name = typeof raw === 'string' ? raw : ''
      return { ...EMPTY, text: name, list: name ? [name] : [] }
    }
    case 'multi_select': {
      const names = list(raw)
      return { ...EMPTY, text: names.join(', '), list: names }
    }
    case 'relation': case 'person': case 'file': case 'people': {
      const links = list(raw)
      return { ...EMPTY, list: links, text: links.length ? `${links.length}개` : '' }
    }
    default: {
      const text = typeof raw === 'string' ? oneLine(fromNotion(raw).text) : typeof raw === 'number' || typeof raw === 'boolean' ? String(raw) : ''
      return { ...EMPTY, text }
    }
  }
}

/** 상태 칸이 끝난 상태인지. */
export function isDone(prop: Prop, value: Value): boolean {
  return prop.type === 'checkbox' ? value.checked : prop.done.includes(value.text)
}

/** 고친 값. text: 글자 칸, day: 날짜 칸(빈 글자면 지움), checked, list(선택 · 다중 선택 · 상태). */
export type Edit = { text?: string; day?: string; checked?: boolean; list?: string[] }

/** 노션에 보낼 칸. time: 원래 시각이 있으면 날짜를 옮겨도 지킨다. */
export function writeCell(prop: Prop, edit: Edit, time?: string): Record<string, unknown> {
  switch (prop.type) {
    case 'title': case 'text': return { [prop.name]: toNotion(edit.text ?? '') }
    case 'url': case 'email': case 'phone_number': return { [prop.name]: (edit.text ?? '').trim() || null }
    case 'number': {
      const text = (edit.text ?? '').trim()
      if (text === '') return { [prop.name]: null }
      const number = Number(text.replace(/,/g, ''))
      if (Number.isNaN(number)) throw new Error(`${prop.name}: 숫자로 적어 주세요.`)
      return { [prop.name]: number }
    }
    case 'checkbox': return { [prop.name]: edit.checked ? '__YES__' : '__NO__' }
    case 'date': {
      if (!edit.day) return { [`date:${prop.name}:start`]: null }
      if (!time) return { [`date:${prop.name}:start`]: edit.day, [`date:${prop.name}:is_datetime`]: 0 }
      const offset = -new Date(Date.parse(`${edit.day}T12:00:00Z`)).getTimezoneOffset()
      const sign = offset >= 0 ? '+' : '-'
      const zone = `${sign}${String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')}:${String(Math.abs(offset) % 60).padStart(2, '0')}`
      return { [`date:${prop.name}:start`]: `${edit.day}T${time}:00${zone}`, [`date:${prop.name}:is_datetime`]: 1 }
    }
    case 'select': case 'status': return { [prop.name]: edit.list?.[0] ?? null }
    case 'multi_select': return { [prop.name]: edit.list ?? [] }
    default: throw new Error(`${prop.name}: 이 칸은 노션에서 고칠 수 있어요.`)
  }
}

/** 고친 값을 줄에 반영한다. 노션이 돌려주는 모양과 같게 적는다. */
export function applyEdit(row: Row, prop: Prop, properties: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(properties)) {
    if (prop.type === 'multi_select') row[key] = JSON.stringify(value)
    else if (prop.type === 'title' || prop.type === 'text') row[key] = value
    else row[key] = value
  }
  if (prop.type === 'date' && properties[`date:${prop.name}:start`] === null) delete row[`date:${prop.name}:end`]
}
