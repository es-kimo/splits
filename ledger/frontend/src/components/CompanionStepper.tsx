import { NumberField } from '@es-kimo/design-system'
import { MinusIcon, PlusIcon } from '@es-kimo/design-system/icons'

export const MAX_COMPANIONS = 9

/** 같이 온 사람 수. 0부터 9까지. */
export function CompanionStepper({
  value,
  onChange,
  disabled = false,
}: {
  value: number
  onChange: (value: number) => void
  disabled?: boolean
}) {
  return (
    <NumberField.Root
      value={value}
      min={0}
      max={MAX_COMPANIONS}
      disabled={disabled}
      onValueChange={(next) => onChange(Math.min(MAX_COMPANIONS, Math.max(0, Math.round(next ?? 0))))}
    >
      <NumberField.Group>
        <NumberField.Decrement aria-label="동반 한 명 빼기">
          <MinusIcon />
        </NumberField.Decrement>
        <NumberField.Input aria-label="동반 인원" />
        <NumberField.Increment aria-label="동반 한 명 더하기">
          <PlusIcon />
        </NumberField.Increment>
      </NumberField.Group>
    </NumberField.Root>
  )
}
