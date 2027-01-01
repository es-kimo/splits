import { Button, Calendar, Field, Input } from '@es-kimo/design-system'
import { ChevronLeftIcon, ChevronRightIcon } from '@es-kimo/design-system/icons'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { api, errorMessage, serverNow } from '../lib/api'
import { shortDateLabel, todayInKst } from '../lib/dates'
import { keys } from '../lib/queries'
import type { Session } from '../lib/types'
import { BottomSheet } from './Sheets'

interface SessionFormSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 고칠 회차. 없으면 새로 만든다. */
  session?: Session
  onSaved: (session: Session) => void
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

/** 회차의 날짜, 시작 시각, 장소. 달력은 시트 안에 놓고 발의 버튼을 눌러야 정해진다. */
export function SessionFormSheet({ open, onOpenChange, session, onSaved }: SessionFormSheetProps) {
  const queryClient = useQueryClient()
  const [date, setDate] = useState<string | null>(null)
  const [startTime, setStartTime] = useState('10:30')
  const [place, setPlace] = useState('')

  // 열 때마다 그 회차의 값(또는 빈 값)에서 다시 시작한다.
  useEffect(() => {
    if (!open) return
    setDate(session?.date ?? null)
    setStartTime(session?.startTime ?? '10:30')
    setPlace(session?.place ?? '')
  }, [open, session])

  const save = useMutation({
    mutationFn: () => {
      const input = { date: date as string, startTime, place: place.trim() }
      return session ? api.updateSession(session.id, input) : api.createSession(input)
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: keys.sessions })
      onSaved(saved)
      onOpenChange(false)
    },
  })
  useEffect(() => {
    if (open) save.reset()
    // 열 때 지난 오류를 지운다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const timeOk = TIME_PATTERN.test(startTime)
  const reason = date === null ? '날짜를 골라 주세요' : !timeOk ? '시작 시각을 적어 주세요' : null
  const verb = session ? '고치기' : '만들기'

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={session ? '회차 고치기' : '새 회차'}
      footer={
        <Button.Root
          size="lg"
          disabled={reason !== null}
          focusableWhenDisabled
          loading={save.isPending}
          onClick={() => save.mutate()}
        >
          {reason ?? `${shortDateLabel(date as string)} ${startTime}으로 ${verb}`}
        </Button.Root>
      }
    >
      <Calendar.Root
        className="screen-sheet-calendar"
        fill
        today={todayInKst(serverNow())}
        value={date}
        onValueChange={setDate}
        defaultMonth={(session?.date ?? todayInKst(serverNow())).slice(0, 7)}
      >
        <Calendar.Header>
          <Calendar.Heading />
          <Calendar.PrevButton>
            <ChevronLeftIcon />
          </Calendar.PrevButton>
          <Calendar.NextButton>
            <ChevronRightIcon />
          </Calendar.NextButton>
        </Calendar.Header>
        <Calendar.Grid />
      </Calendar.Root>
      <div className="app-stack">
        <Field.Root invalid={!timeOk}>
          <Field.Label>시작 시각</Field.Label>
          <Input.Root type="time" value={startTime} onValueChange={(value) => setStartTime(value)} />
          <Field.Description>체크인은 시작 1시간 전부터 3시간 뒤까지 열려요.</Field.Description>
        </Field.Root>
        <Field.Root>
          <Field.Label>장소</Field.Label>
          <Input.Root value={place} onValueChange={(value) => setPlace(value)} maxLength={60} autoComplete="off" />
          <Field.Description>적지 않아도 돼요.</Field.Description>
        </Field.Root>
        {save.error && (
          <p className="app-note" role="alert">
            {errorMessage(save.error)}
          </p>
        )}
      </div>
    </BottomSheet>
  )
}
