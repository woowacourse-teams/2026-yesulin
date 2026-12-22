import { withCsrfHeaders } from "../csrf";
import { readErrorCode, readErrorDetail, readErrorMessage, type ApiErrorDetail } from "../api-error";
import { authenticatedFetch } from "../auth/unauthorized";
import { responseRequestId, withRequestId } from "../monitoring/request-id";
import { reportError } from "../monitoring/report-error";

const API_BASE_PATH = "/api";
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** 서버가 내려준 메시지를 그대로 화면에 띄우기 위한 오류 타입. */
export class AuditionRequestError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly detail: ApiErrorDetail;
  readonly requestId: string;

  constructor(
    message: string,
    status: number,
    requestId: string,
    code: string | null = null,
    detail: ApiErrorDetail = {},
  ) {
    super(message);
    this.name = "AuditionRequestError";
    this.status = status;
    this.code = code;
    this.detail = detail;
    this.requestId = requestId;
  }
}

type OnSuccess = (headers: Headers, status?: number) => void;

export function request<T>(path: string, init?: RequestInit, onSuccess?: OnSuccess): Promise<T> {
  return executeRequest(path, init, fetch, onSuccess);
}

export function producerRequest<T>(path: string, init?: RequestInit): Promise<T> {
  return executeRequest(path, init, authenticatedFetch);
}

async function executeRequest<T>(
  path: string,
  init: RequestInit | undefined,
  fetcher: typeof fetch,
  onSuccess?: OnSuccess,
): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  const baseHeaders = defaultHeaders(init);
  const csrfHeaders = WRITE_METHODS.has(method) ? await withCsrfHeaders(baseHeaders, init?.signal ?? undefined) : baseHeaders;
  init?.signal?.throwIfAborted();
  const correlated = withRequestId(csrfHeaders);
  let response: Response;
  try {
    response = await fetcher(`${API_BASE_PATH}${path}`, {
      ...init,
      credentials: "include",
      headers: correlated.headers,
    });
  } catch (cause) {
    init?.signal?.throwIfAborted();
    reportError(cause, {
      feature: "api",
      operation: "request",
      requestId: correlated.requestId,
    });
    throw cause;
  }

  init?.signal?.throwIfAborted();
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    init?.signal?.throwIfAborted();
    const detail = readErrorDetail(body);
    const error = new AuditionRequestError(
      readErrorMessage(body, detail),
      response.status,
      responseRequestId(response, correlated.requestId),
      readErrorCode(body),
      detail,
    );
    if (response.status >= 500) {
      reportError(error, {
        feature: "api",
        operation: "response",
        requestId: error.requestId,
        errorCode: error.code,
        status: error.status,
      });
    }
    throw error;
  }

  onSuccess?.(response.headers, response.status);
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

/** FormData는 브라우저가 경계 값이 든 multipart 형식을 직접 붙이므로 JSON 형식을 넣지 않는다. */
function defaultHeaders(init: RequestInit | undefined): Record<string, string> {
  const headers = { ...init?.headers } as Record<string, string>;
  if (init?.body instanceof FormData) return headers;
  return { "Content-Type": "application/json", ...headers };
}
