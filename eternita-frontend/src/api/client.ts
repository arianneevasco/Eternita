import { getFirebaseAuth, signOut } from "../features/account/firebase";

type ApiRequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  idToken?: string;
  body?: unknown;
};

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly errors?: unknown,
    public readonly line?: number,
    public readonly column?: number,
    public readonly expected?: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function getApiBaseUrl(): string {
  const baseUrl = process.env.EXPO_PUBLIC_API_BASE_URL?.replace(/\/+$/, "");

  if (!baseUrl) {
    throw new Error("EXPO_PUBLIC_API_BASE_URL is not configured.");
  }

  return baseUrl;
}

export function getApiUrl(path: string): string {
  return `${getApiBaseUrl()}${path}`;
}

function getApplicationError(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object") {
    return undefined;
  }

  if ("error" in payload && typeof payload.error === "string") {
    return payload.error;
  }

  return undefined;
}

function getResponseMessage(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object") {
    return undefined;
  }

  if ("message" in payload && typeof payload.message === "string") {
    return payload.message;
  }

  if ("message" in payload && Array.isArray(payload.message)) {
    return payload.message.join(", ");
  }

  return undefined;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const formDataBody = typeof FormData !== "undefined" && options.body instanceof FormData
    ? options.body
    : null;
  const headers: Record<string, string> = formDataBody
    ? {}
    : { "Content-Type": "application/json" };

  const sendRequest = async (idToken?: string) => {
    const requestHeaders = { ...headers };
    if (idToken) requestHeaders.Authorization = `Bearer ${idToken}`;
    try {
      return await fetch(getApiUrl(path), {
      method: options.method ?? "GET",
      headers: requestHeaders,
      cache: "no-store",
      body:
        options.body === undefined
          ? undefined
          : formDataBody
            ? formDataBody
            : JSON.stringify(options.body),
      });
    } catch {
      throw new Error(
        "Could not connect to the Eternita backend. Check that it is running and that EXPO_PUBLIC_API_BASE_URL is correct.",
      );
    }
  };

  let response = await sendRequest(options.idToken);
  if (response.status === 401 && options.idToken) {
    const auth = getFirebaseAuth();
    const user = auth.currentUser;
    if (user) {
      const refreshedToken = await user.getIdToken(true);
      response = await sendRequest(refreshedToken);
      if (response.status === 401) {
        await signOut(auth);
      }
    }
  }
  const responseText = await response.text();
  let payload: unknown;

  if (responseText) {
    try {
      payload = JSON.parse(responseText);
    } catch {
      if (!response.ok) {
        throw new ApiError(responseText, response.status);
      }

      throw new Error("Backend returned an invalid JSON response.");
    }
  }

  if (!response.ok) {
    const details = payload && typeof payload === "object" ? payload : undefined;
    throw new ApiError(
      getResponseMessage(payload) ?? "Backend request failed.",
      response.status,
      details && "code" in details && typeof details.code === "string" ? details.code : undefined,
      details && "errors" in details ? details.errors : undefined,
      details && "line" in details && typeof details.line === "number" ? details.line : undefined,
      details && "column" in details && typeof details.column === "number" ? details.column : undefined,
      details && "expected" in details && typeof details.expected === "string" ? details.expected : undefined
    );
  }

  const applicationError = getApplicationError(payload);
  if (applicationError) {
    throw new ApiError(applicationError, response.status);
  }

  return payload as T;
}
