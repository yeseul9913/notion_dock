// 여러 화면이 함께 쓰는 부품: 글자 버튼, 칩, 선 아이콘 버튼, 표의 한 줄, 이름 붙은 줄.
import type { EngineInterface, RenderChildren, RenderInput } from 'claude-code'
import { iconSvg, type IconName, type Palette } from '../core/shapes.ts'

export type BandArgument = Extract<RenderInput, { component: 'AbovePrompt'; surface: 'desktop' | 'terminal' }>
type Press = () => unknown
type Look = { color?: string; isBold?: boolean; isDim?: boolean; isDone?: boolean }
/** width: 칸의 폭(%). isPadded: 안에 버튼이 있으면 버튼의 여백이 있으므로 끈다. */
export type Cell = { width: string; content: RenderChildren; isPadded?: boolean }

/** 모든 글씨의 크기. */
export const SIZE = 'footnote'

export function partsOf($: EngineInterface, e: BandArgument) {
  const { Box, Button, Text } = $.ui.resolve(e)
  const isDesktop = e.surface === 'desktop'

  const words = (text: string, { color, isBold, isDim, isDone }: Look = {}) => (
    <Text size={SIZE} wrap="truncate-end" color={color} weight={isBold ? 'semibold' : 'regular'}
      dimColor={isDim === true} strikethrough={isDone === true}>{text || ' '}</Text>
  )
  // 그림이나 상자가 든 버튼은 앱이 더 둥글게 표시하므로, 글자만 넣는다.
  const textButton = (key: string, text: string, press: Press, look: Look = {}, label = text) => (
    <Button key={key} plain label={label} onPress={async () => { await press() }}>{words(text, look)}</Button>
  )
  /** 둥근 버튼. 테두리는 고르기 전후에 글자가 밀리지 않도록 늘 같은 굵기로 둔다. */
  const pill = (key: string, text: string, press: Press, look: { fill: string; ink: string; isBold?: boolean }, label = text, height = 1.4) => {
    const button = textButton(key, text, press, { color: look.ink, isBold: look.isBold === true }, label)
    if (!isDesktop) return button
    return (
      <Box height={height} alignItems="center" flexShrink={0} paddingX={0} paddingY={0}
        borderStyle="single" borderColor={look.fill} backgroundColor={look.fill}>{button}</Box>
    )
  }
  const chips = (choices: { key: string; name: string; isPicked: boolean; pick: Press }[], tab: Palette) => (
    <Box flexDirection="row" flexWrap="wrap" columnGap="xs" rowGap={0.4}>
      {choices.map(({ key, name, isPicked, pick }) => pill(
        key, isDesktop ? name : `${isPicked ? '●' : '○'} ${name}`, pick,
        isPicked ? { fill: tab.fill, ink: tab.ink, isBold: true } : { fill: tab.tint, ink: tab.line },
        `${name}${isPicked ? ' (고름)' : ''}`, 1.2,
      ))}
    </Box>
  )
  const icon = (key: string, name: IconName, label: string, press: Press, isFaint = false) => {
    const run = async () => { await press() }
    if (e.surface !== 'desktop') return <Button key={key} dimColor={isFaint} label={label} onPress={run} />
    const { Svg } = $.ui.resolve(e)
    return <Button key={key} plain label={label} onPress={run}><Svg {...iconSvg(name, isFaint)} alt={label} /></Button>
  }
  /** 표의 한 줄. 제목 줄도 같은 부품으로 그려 칸이 어긋나지 않는다. */
  const line = (check: RenderChildren, cells: Cell[], background?: string) => (
    <Box flexDirection="row" alignItems="center" width="100%" height={isDesktop ? 1.3 : 1} flexShrink={0}
      {...(background && isDesktop ? { backgroundColor: background } : {})}>
      <Box width={isDesktop ? 5 : 3} flexShrink={0}>{check}</Box>
      <Box flexDirection="row" alignItems="center" flexGrow={1} flexShrink={1} width="50%" minWidth={0}>
        {cells.map(({ width, content, isPadded = true }) => (
          <Box width={width} minWidth={0} paddingX={isPadded && isDesktop ? 'md' : 0}>{content}</Box>
        ))}
      </Box>
    </Box>
  )
  /** 왼쪽에 이름, 오른쪽에 내용이 있는 줄. 설정과 자세히 화면이 쓴다. */
  const field = (name: string, content: RenderChildren, key?: string) => (
    <Box key={key} flexDirection="row" alignItems="flex-start" columnGap={1} width="100%">
      <Box width={11} flexShrink={0} paddingLeft={isDesktop ? 'md' : 0} {...(isDesktop ? { height: 1.4, alignItems: 'center' as const } : {})}>
        {words(name, { isDim: true })}
      </Box>
      <Box flexGrow={1} flexShrink={1} width="50%" minWidth={0} flexDirection="column">{content}</Box>
    </Box>
  )
  return { words, textButton, pill, chips, icon, line, field }
}
