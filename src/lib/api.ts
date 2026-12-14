export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code)
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, init.body ? { ...init, headers: { 'content-type': 'application/json', ...init.headers } } : init)
  } catch (e) {
    if (init.signal?.aborted) throw e
    throw new ApiError(0, 'network')
  }
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => null)
    const code = body && typeof body === 'object' && 'code' in body && typeof body.code === 'string' ? body.code : 'http'
    throw new ApiError(res.status, code)
  }
  return (await res.json()) as T
}
