import { Toast } from '@es-kimo/design-system'
import { CheckIcon } from '@es-kimo/design-system/icons'
import { useCallback, type ReactNode } from 'react'
import { useWide } from '../lib/viewport'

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

/**
 * 방금 한 일을 한 줄로 한 번 더 말한다. 한 번에 하나만 띄운다.
 * 좁은 화면은 발이나 하단 탭 위에, 넓은 화면은 내비게이션을 비켜 내용 자리의 가운데에 띄운다.
 */
export function Toasts({ children }: { children: ReactNode }) {
  const wide = useWide()
  return (
    <Toast.Provider timeout={2400} limit={1}>
      {children}
      <Toast.Portal>
        <Toast.Viewport className={wide ? 'pc-toasts' : 'screen-toasts'}>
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
