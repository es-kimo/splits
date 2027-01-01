import { Alert, AlertDialog, Button, Form, Sheet } from '@es-kimo/design-system'
import { XIcon } from '@es-kimo/design-system/icons'
import { useId, useRef, type ComponentProps, type ReactNode } from 'react'
import { useWide } from '../lib/viewport'

/**
 * 발에 놓는 버튼. 좁은 화면은 lg, 넓은 화면은 md다.
 * 넓은 화면에서는 lg(52) 버튼을 쓰지 않는다.
 */
export function FootButton(props: ComponentProps<typeof Button.Root>) {
  const wide = useWide()
  return <Button.Root size={wide ? 'md' : 'lg'} {...props} />
}

interface EdgeSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: ReactNode
  children?: ReactNode
  /** 늘 보이는 발. 버튼 둘이면 1:2로 나뉜다. */
  footer?: ReactNode
}

/**
 * 가장자리에 붙는 시트. 좁은 화면은 아래에서, 넓은 화면은 오른쪽에서 나온다.
 * 머리·몸·발로 나누고 몸만 스크롤된다. 옆 시트에는 손잡이 대신 닫기 버튼이 있다.
 */
export function EdgeSheet({ open, onOpenChange, title, description, children, footer }: EdgeSheetProps) {
  const wide = useWide()
  return (
    <Sheet.Root open={open} onOpenChange={onOpenChange} swipeDirection={wide ? 'right' : 'down'}>
      <Sheet.Portal>
        <Sheet.Backdrop />
        <Sheet.Viewport>
          <Sheet.Popup>
            <Sheet.Content>
              <Sheet.Header>
                <Sheet.Title>{title}</Sheet.Title>
                {wide && (
                  <Sheet.Close render={<Button.Root variant="ghost" tone="neutral" size="sm" />} aria-label="닫기">
                    <XIcon />
                  </Sheet.Close>
                )}
              </Sheet.Header>
              <Sheet.Body className={wide ? 'pc-sheet' : undefined}>
                {description && <Sheet.Description>{description}</Sheet.Description>}
                {children}
              </Sheet.Body>
              {footer && <Sheet.Footer>{footer}</Sheet.Footer>}
            </Sheet.Content>
          </Sheet.Popup>
        </Sheet.Viewport>
      </Sheet.Portal>
    </Sheet.Root>
  )
}

interface QuestionSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 물음 한 줄. */
  title: string
  description?: ReactNode
  /** 1:2로 나뉘는 두 답. 주 행동이 넓은 쪽이다. */
  children: ReactNode
}

/** 보내기 전에 한 번 묻는 시트. 좁은 화면은 물음 → 설명 → 버튼을 한 덩이로 올린다. */
export function QuestionSheet({ open, onOpenChange, title, description, children }: QuestionSheetProps) {
  const wide = useWide()
  if (wide) {
    return (
      <EdgeSheet open={open} onOpenChange={onOpenChange} title={title} description={description} footer={children} />
    )
  }
  return (
    <Sheet.Root open={open} onOpenChange={onOpenChange}>
      <Sheet.Portal>
        <Sheet.Backdrop />
        <Sheet.Viewport>
          <Sheet.Popup>
            <Sheet.Content>
              <Sheet.Title>{title}</Sheet.Title>
              {description && <Sheet.Description>{description}</Sheet.Description>}
              <div className="screen-actions app-gap">{children}</div>
            </Sheet.Content>
          </Sheet.Popup>
        </Sheet.Viewport>
      </Sheet.Portal>
    </Sheet.Root>
  )
}

interface FormSheetProps extends Omit<EdgeSheetProps, 'footer' | 'children'> {
  submitLabel: string
  pending?: boolean
  /** 어느 칸의 잘못도 아닌 오류. 폼 위에 알림으로 말한다. */
  error?: string | null
  /** 서버가 돌려준 칸별 오류. */
  fieldErrors?: Record<string, string>
  onSubmit: (values: Record<string, string>) => void
  children: ReactNode
  /** 보내기 옆에 두는 다른 행동. */
  secondary?: ReactNode
}

/** 시트 안의 폼. 발의 버튼이 폼을 보낸다. 넓은 화면에서도 이름표는 칸 위에 둔다. */
export function FormSheet({
  submitLabel,
  pending = false,
  error,
  fieldErrors,
  onSubmit,
  children,
  secondary,
  ...sheet
}: FormSheetProps) {
  const formId = useId()
  return (
    <EdgeSheet
      {...sheet}
      footer={
        <>
          {secondary}
          <FootButton type="submit" form={formId} loading={pending}>
            {submitLabel}
          </FootButton>
        </>
      }
    >
      <Form.Root
        id={formId}
        className="app-stack app-gap"
        errors={fieldErrors}
        onFormSubmit={(values) => {
          const texts: Record<string, string> = {}
          Object.entries(values).forEach(([key, value]) => {
            texts[key] = typeof value === 'string' ? value : value == null ? '' : String(value)
          })
          onSubmit(texts)
        }}
      >
        {error && (
          <Alert.Root tone="danger" role="alert">
            <Alert.Description>{error}</Alert.Description>
          </Alert.Root>
        )}
        {children}
      </Form.Root>
    </EdgeSheet>
  )
}

interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 물음 한 줄. */
  title: string
  children?: ReactNode
  /** 그 물음의 답. */
  confirmLabel: string
  cancelLabel?: string
  onConfirm: () => void
}

/** 되돌릴 수 없는 일을 가운데에서 한 번 더 묻는다. 취소가 왼쪽이고 처음 포커스를 받는다. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  children,
  confirmLabel,
  cancelLabel = '취소',
  onConfirm,
}: ConfirmDialogProps) {
  const cancel = useRef<HTMLButtonElement>(null)
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop />
        <AlertDialog.Popup className="screen-confirm" initialFocus={cancel}>
          <AlertDialog.Title>{title}</AlertDialog.Title>
          {children && <AlertDialog.Description>{children}</AlertDialog.Description>}
          <div className="screen-dialog-actions">
            <AlertDialog.Close ref={cancel} render={<Button.Root variant="soft" tone="neutral" />}>
              {cancelLabel}
            </AlertDialog.Close>
            <AlertDialog.Close render={<Button.Root tone="danger" />} onClick={onConfirm}>
              {confirmLabel}
            </AlertDialog.Close>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
