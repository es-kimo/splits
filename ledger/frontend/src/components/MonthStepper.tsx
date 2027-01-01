import { Button } from '@es-kimo/design-system'
import { ChevronLeftIcon, ChevronRightIcon } from '@es-kimo/design-system/icons'
import { monthLabel } from '../lib/dates'

interface MonthStepperProps {
  /** 고를 수 있는 달. 순서는 상관없다. */
  months: string[]
  /** 2027-01 */
  value: string
  onChange: (month: string) => void
}

/** 달을 하나씩 앞뒤로 넘긴다. 거래나 회차가 있는 달만 오간다. */
export function MonthStepper({ months, value, onChange }: MonthStepperProps) {
  const sorted = [...new Set([...months, value])].sort()
  const index = sorted.indexOf(value)
  const previous = sorted[index - 1]
  const next = sorted[index + 1]
  return (
    <div className="app-month" role="group" aria-label="달 고르기">
      <Button.Root
        variant="ghost"
        tone="neutral"
        size="sm"
        aria-label="이전 달"
        disabled={previous === undefined}
        onClick={() => previous && onChange(previous)}
      >
        <ChevronLeftIcon />
      </Button.Root>
      <span aria-live="polite">{monthLabel(value)}</span>
      <Button.Root
        variant="ghost"
        tone="neutral"
        size="sm"
        aria-label="다음 달"
        disabled={next === undefined}
        onClick={() => next && onChange(next)}
      >
        <ChevronRightIcon />
      </Button.Root>
    </div>
  )
}
