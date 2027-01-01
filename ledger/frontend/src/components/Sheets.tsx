import { Alert, AlertDialog, Button, Form, Sheet } from '@es-kimo/design-system'
import { useId, useRef, type ReactNode } from 'react'

interface BottomSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: ReactNode
  children?: ReactNode
  /** 늘 보이는 발. 버튼 둘이면 1:2로 나뉜다. */
  footer?: ReactNode
}

/** 아래에서 올라오는 시트. 머리·몸·발로 나누고 몸만 스크롤된다. */
export function BottomSheet({ open, onOpenChange, title, description, children, footer }: BottomSheetProps) {
  return (
    <Sheet.Root open={open} onOpenChange={onOpenChange}>
      <Sheet.Portal>
        <Sheet.Backdrop />
        <Sheet.Viewport>
          <Sheet.Popup>
            <Sheet.Content>
              <Sheet.Header>
                <Sheet.Title>{title}</Sheet.Title>
              </Sheet.Header>
              <Sheet.Body>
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

interface FormSheetProps extends Omit<BottomSheetProps, 'footer' | 'children'> {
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

/** 시트 안의 폼. 발의 버튼이 폼을 보낸다. */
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
    <BottomSheet
      {...sheet}
      footer={
        <>
          {secondary}
          <Button.Root type="submit" form={formId} size="lg" loading={pending}>
            {submitLabel}
          </Button.Root>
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
    </BottomSheet>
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
