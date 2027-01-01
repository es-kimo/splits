import { Toast } from '@es-kimo/design-system'
import { CheckIcon } from '@es-kimo/design-system/icons'
import { useCallback, type ReactNode } from 'react'

function ToastList() {
  const { toasts } = Toast.useToastManager()
  return toasts.map((toast) => (
    <Toast.Root key={toast.id} toast={toast}>
      <Toast.Content>
        <CheckIcon />
        <Toast.Title />
      </Toast.Content>
    </Toast.Root>
  ))
}

/** 방금 한 일을 한 줄로 한 번 더 말한다. 한 번에 하나만 띄운다. */
export function Toasts({ children }: { children: ReactNode }) {
  return (
    <Toast.Provider timeout={2400} limit={1}>
      {children}
      <Toast.Portal>
        <Toast.Viewport className="screen-toasts">
          <ToastList />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  )
}

export function useToast(): (message: string) => void {
  const { add } = Toast.useToastManager()
  return useCallback((message: string) => void add({ title: message }), [add])
}
