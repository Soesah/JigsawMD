export function requestResponse<T>(target: HTMLElement, name: string, detail: object = {}): Promise<T | undefined> {
  let response: Promise<T> | undefined
  let dispatching = true
  target.dispatchEvent(new CustomEvent(name, {
    bubbles: true, composed: true,
    detail: {
      ...detail,
      respondWith(value: T | PromiseLike<T>) {
        if (!dispatching || response) throw new DOMException('Call respondWith once, during event dispatch.', 'InvalidStateError')
        response = Promise.resolve(value)
      },
    },
  }))
  dispatching = false
  return response ?? Promise.resolve(undefined)
}
