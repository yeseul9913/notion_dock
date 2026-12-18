// 자세히 · 추가 화면. 목록 자리에 뜬다. 고친 값은 form에 담고, 저장은 register.tsx가 한다.
import type { EngineInterface, RenderChildren } from 'claude-code'
import { readCell } from '../core/cells.ts'
import { canEdit, valueOf, type Form } from '../core/form.ts'
import type { Prop } from '../core/notion.ts'
import type { Palette } from '../core/shapes.ts'
import type { TabConfig } from '../core/tabs.ts'
import { partsOf, type BandArgument } from './parts.tsx'
import { titleOf, urlOf } from './table-view.tsx'

type Tools = {
  form: Form
  tab: TabConfig
  colors: Palette
  props: Prop[]
  isSaving: boolean
  paint: () => void
  save: () => Promise<void>
  /** 목록으로. 적던 내용이 있으면 넘어가지 않는다. */
  back: () => void
  /** 적던 내용을 버리고 목록으로. */
  cancel: () => void
}

export function detailView($: EngineInterface, e: BandArgument, tools: Tools) {
  const { form, tab, colors, props, isSaving, paint, save, back, cancel } = tools
  const { Box, Button, Input, Link } = $.ui.resolve(e)
  const parts = partsOf($, e)
  const isAdding = !form.row
  const enter = isAdding ? '추가' : '저장'

  const edit = (prop: Prop, change: Record<string, unknown>) => {
    if (isSaving) return
    form.edits[prop.name] = { ...form.edits[prop.name], ...change }
    paint()
  }
  const chips = (prop: Prop, names: string[], picked: string[], pick: (name: string) => void) => parts.chips(names.map(name => ({
    key: `${prop.name}-${name}`, name, isPicked: picked.includes(name), pick: () => pick(name),
  })), colors)

  const editor = (prop: Prop): RenderChildren => {
    const value = valueOf(form, prop)
    if (!canEdit(form, prop)) {
      const text = form.row ? readCell(form.row, prop).text : ''
      return parts.words(text || '노션에서 고칠 수 있어요.', { isDim: !text })
    }
    const key = `field-${prop.name}`
    const store = (text: string) => edit(prop, { text })
    switch (prop.type) {
      case 'checkbox':
        return chips(prop, ['체크됨', '체크 안 됨'], [value.checked ? '체크됨' : '체크 안 됨'], name => edit(prop, { checked: name === '체크됨' }))
      case 'select': case 'status':
        return chips(prop, prop.options, value.list, name => edit(prop, { list: value.list[0] === name && prop.type === 'select' ? [] : [name] }))
      case 'multi_select':
        return chips(prop, prop.options, value.list, name => edit(prop, {
          list: value.list.includes(name) ? value.list.filter(other => other !== name) : [...value.list, name],
        }))
      case 'date': {
        const text = form.edits[prop.name]?.text ?? value.day
        return (
          <Box flexDirection="row" alignItems="center" columnGap="xs" width="100%">
            {parts.chips(['오늘', '내일'].map(name => ({ key: `${key}-${name}`, name, isPicked: text === name, pick: () => edit(prop, { text: name }) })), colors)}
            <Input key={key} placeholder="12/20, 비우면 지움" value={text} onInput={store} onSubmit={value => {
              store(value)
              return save()
            }} />
          </Box>
        )
      }
      default: {
        const isLong = prop.type === 'text'
        return (
          <Input key={prop.type === 'title' ? 'field-title' : key} {...(isLong ? { rows: 2, submitLabel: enter } : {})}
            placeholder={prop.type === 'title' && isSaving ? '노션에 저장하는 중…' : prop.name} value={value.text}
            {...(prop.type === 'title' && isAdding ? { autoFocus: true as const } : {})} onInput={store} onSubmit={text => {
              store(text)
              return save()
            }} />
        )
      }
    }
  }

  // 추가는 제목만, 자세히는 보일 칸과 체크 칸 먼저. 나머지는 "칸 더 보기"로.
  const title = props.find(prop => prop.type === 'title')
  const first = isAdding ? (title ? [title] : [])
    : props.filter(prop => prop.type === 'title' || prop.name === tab.check || tab.columns.includes(prop.name))
  const rest = isAdding ? [] : props.filter(prop => !first.includes(prop))
  const heading = isAdding ? `${tab.name}에 추가` : titleOf(form.row!, props)
  const top = (
    <Box flexDirection="row" alignItems="center" columnGap="xs" width="100%">
      {parts.icon('form-back', 'left', '목록으로', back)}
      <Box flexGrow={1} flexShrink={1} width="50%" minWidth={0}>{parts.words(heading, { isBold: true })}</Box>
      {form.row ? <Link key="form-notion" href={urlOf(form.row)} label="노션에서 열기" /> : null}
      {parts.textButton('form-close', '취소', cancel, { isDim: true })}
      <Button key="form-save" variant="primary" label={isSaving ? '저장 중…' : enter} onPress={save} />
    </Box>
  )
  const more = rest.length > 0 ? parts.textButton('form-more', form.isAll ? '칸 접기' : `칸 ${rest.length}개 더 보기`, () => {
    form.isAll = !form.isAll
    paint()
  }, { color: colors.line }) : null
  return (
    <Box flexDirection="column" rowGap="xs" width="100%">
      {top}
      {[...first, ...(form.isAll ? rest : [])].map(prop => parts.field(prop.name, editor(prop), `row-${prop.name}`))}
      {more}
    </Box>
  )
}
