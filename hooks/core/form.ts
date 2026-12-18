// 자세히 · 추가 화면에서 고친 값. 바뀐 칸만 노션에 보낸다.
import { EDITABLE, TEXT_TYPES, readCell, writeCell, type Edit, type Value } from './cells.ts'
import type { Prop, Row } from './notion.ts'

/** row: 고치는 줄(추가면 없음). edits: 고친 칸. 날짜 칸은 적은 글자를 text에 둔다. isAll: 보일 칸 밖의 칸도 펼침. */
export type Form = { row?: Row; edits: Record<string, Edit>; isAll: boolean }

export function newForm(row?: Row): Form { return { ...(row ? { row } : {}), edits: {}, isAll: false } }

/** 칸의 지금 값: 고친 값이 있으면 그것. */
export function valueOf(form: Form, prop: Prop): Value {
  const base = form.row ? readCell(form.row, prop) : readCell({}, prop)
  const edit = form.edits[prop.name]
  if (!edit) return base
  return {
    ...base,
    ...(edit.text !== undefined ? { text: edit.text } : {}),
    ...(edit.checked !== undefined ? { checked: edit.checked } : {}),
    ...(edit.list !== undefined ? { list: edit.list, text: edit.list.join(', ') } : {}),
    ...(edit.day !== undefined ? { day: edit.day } : {}),
  }
}

/** 메모에서 고칠 수 있는 칸인지. 꾸밈이 있는 글자와 기간 날짜는 노션에서 고친다. */
export function canEdit(form: Form, prop: Prop): boolean {
  if (!EDITABLE.includes(prop.type)) return false
  if (!form.row) return true
  const value = readCell(form.row, prop)
  if (value.isRich) return false
  return !(prop.type === 'date' && value.end && value.end !== value.day)
}

/** 날짜 칸에 적은 글자를 날짜로. 오늘 · 내일 · 12/20 · 12월 20일 · 2026-12-20. 빈 글자는 지우기. */
export function parseDay(text: string, today: string): string | undefined {
  const words = text.trim()
  if (words === '') return ''
  const shift = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
  if (words === '오늘') return today
  if (words === '내일') return shift(1)
  if (words === '모레') return shift(2)
  const full = /^(\d{4})[-./]\s*(\d{1,2})[-./]\s*(\d{1,2})$/.exec(words)
  const short = /^(\d{1,2})\s*(?:[/.-]|월)\s*(\d{1,2})\s*일?$/.exec(words)
  const [year, month, day] = full ? [Number(full[1]), Number(full[2]), Number(full[3])]
    : short ? [Number(today.slice(0, 4)), Number(short[1]), Number(short[2])] : [0, 0, 0]
  if (!month || month > 12 || !day || day > 31) return undefined
  let result = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  if (Number.isNaN(Date.parse(`${result}T00:00:00Z`)) || new Date(`${result}T00:00:00Z`).getUTCDate() !== day) return undefined
  // 연도 없이 적은 날짜가 반년 넘게 지났으면 내년.
  if (!full && result < shift(-183)) result = `${year + 1}${result.slice(4)}`
  return result
}

/** 노션에 보낼 칸들. 원래 값과 같으면 보내지 않는다. 날짜를 알아볼 수 없으면 오류. */
export function changes(form: Form, props: Prop[], today: string): Record<string, unknown> {
  const properties: Record<string, unknown> = {}
  for (const [name, edit] of Object.entries(form.edits)) {
    const prop = props.find(other => other.name === name)
    if (!prop || !canEdit(form, prop)) continue
    const before = form.row ? readCell(form.row, prop) : readCell({}, prop)
    if (prop.type === 'date') {
      const day = parseDay(edit.text ?? '', today)
      if (day === undefined) throw new Error(`${name}: 날짜를 12/20처럼 적어 주세요.`)
      if (day === before.day) continue
      Object.assign(properties, writeCell(prop, { day }, before.time))
      continue
    }
    if (TEXT_TYPES.includes(prop.type) && (edit.text ?? '').trim() === before.text.trim()) continue
    if (prop.type === 'checkbox' && edit.checked === before.checked) continue
    if (edit.list && edit.list.join('\n') === before.list.join('\n')) continue
    Object.assign(properties, writeCell(prop, edit))
  }
  return properties
}

/** 저장하지 않은 고친 값이 있는지. */
export function isDirty(form: Form, props: Prop[], today: string): boolean {
  try {
    return Object.keys(changes(form, props, today)).length > 0
  } catch {
    return true
  }
}
