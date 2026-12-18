// 설정 화면: 탭 목록(순서 바꾸기 · 고치기 · 빼기)과 탭 추가.
import type { EngineInterface } from 'claude-code'
import { PALETTES, STRIPE } from '../core/shapes.ts'
import { SHAPES, type TabConfig } from '../core/tabs.ts'
import { partsOf, type BandArgument } from './parts.tsx'

type Tools = {
  tabs: TabConfig[]
  /** 빼기를 한 번 누른 탭. 한 번 더 눌러야 뺀다. */
  removing?: string
  server?: string
  add: () => void
  edit: (tab: TabConfig) => void
  move: (tab: TabConfig, by: number) => void
  remove: (tab: TabConfig) => void
  close: () => void
}

export function settingsView($: EngineInterface, e: BandArgument, tools: Tools) {
  const { tabs, removing, server, add, edit, move, remove, close } = tools
  const { Box } = $.ui.resolve(e)
  const { words, textButton, pill, icon } = partsOf($, e)
  const isDesktop = e.surface === 'desktop'

  const row = (tab: TabConfig, index: number) => {
    const colors = PALETTES[tab.color]
    const isRemoving = removing === tab.id
    return (
      <Box flexDirection="row" alignItems="center" columnGap="xs" width="100%" {...(isDesktop ? { height: 1.6, ...(index % 2 === 1 ? { backgroundColor: STRIPE } : {}) } : {})}>
        <Box width="30%" minWidth={0} paddingLeft={isDesktop ? 'xs' : 0}>
          {pill(`settings-name-${tab.id}`, tab.name || '(이름 없음)', () => edit(tab), { fill: colors.fill, ink: colors.ink, isBold: true }, `고치기: ${tab.name}`, 1.2)}
        </Box>
        <Box flexGrow={1} flexShrink={1} width="30%" minWidth={0}>{words(`${tab.db.title} · ${SHAPES[tab.shape]} · 필터 ${tab.filters.length}개`, { isDim: true })}</Box>
        {index > 0 ? icon(`settings-up-${tab.id}`, 'up', `${tab.name} 앞으로`, () => move(tab, -1)) : null}
        {index < tabs.length - 1 ? icon(`settings-down-${tab.id}`, 'down', `${tab.name} 뒤로`, () => move(tab, 1)) : null}
        {textButton(`settings-edit-${tab.id}`, '고치기', () => edit(tab), { color: colors.line }, `고치기: ${tab.name}`)}
        {textButton(`settings-remove-${tab.id}`, isRemoving ? '정말 빼기' : '빼기', () => remove(tab), isRemoving ? { color: 'error', isBold: true } : { isDim: true }, `탭 빼기: ${tab.name}`)}
      </Box>
    )
  }
  return (
    <Box flexDirection="column" rowGap="xs" width="100%">
      <Box flexDirection="row" alignItems="center" columnGap="xs" width="100%">
        {icon('settings-back', 'left', '목록으로', close)}
        {words('탭 설정', { isBold: true })}
        <Box flexGrow={1} />
        {textButton('settings-add', '+ 탭 추가', add, { isBold: true })}
      </Box>
      {tabs.length === 0 ? words('아직 탭이 없어요. "+ 탭 추가"로 노션 DB를 골라 주세요.', { isDim: true }) : tabs.map(row)}
      {words(`설정은 이 컴퓨터에만 저장돼요. 탭을 빼도 노션은 그대로예요.${server ? ` 노션 연결: ${server}` : ''}`, { isDim: true })}
    </Box>
  )
}
