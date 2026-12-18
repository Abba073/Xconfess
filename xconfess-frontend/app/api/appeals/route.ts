import {
  getSessionAuthorization,
  methodNotAllowedHandlers,
  resolveBackendRoute,
} from "@/app/lib/api/proxy";
import { createApiErrorResponse } from "@/lib/apiErrorHandler";
import { getOrCreateRequestId, requestIdResponseHeaders } from "@/app/lib/utils/requestId";

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  let body: Record<string, unknown>;

  try {
    body = await request.json();
  } catch {
    return createApiErrorResponse("Invalid appeal request.", {
      status: 400,
      correlationId: requestId,
    });
  }

  if (
    body?.targetType !== "account" ||
    typeof body.targetId !== "string" ||
    typeof body.reason !== "string" ||
    body.reason.trim().length < 20 ||
    body.reason.trim().length > 2000
  ) {
    return createApiErrorResponse("Provide an appeal explanation between 20 and 2000 characters.", {
      status: 400,
      correlationId: requestId,
    });
  }

  try {
    const backend = resolveBackendRoute(request, "/appeals");
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "x-request-id": requestId,
    };
    const cookie = request.headers.get("cookie");
    const csrfToken = request.headers.get("x-xsrf-token");
    const authorization = getSessionAuthorization(request);
    if (cookie) headers.cookie = cookie;
    if (csrfToken) headers["x-xsrf-token"] = csrfToken;
    if (authorization) headers.Authorization = authorization;

    const response = await fetch(backend.url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        targetType: "account",
        targetId: body.targetId,
        reason: body.reason.trim(),
      }),
      cache: "no-store",
    });
    const data = await response.json();
    return new Response(JSON.stringify(data), {
      status: response.status,
      headers: {
        "Content-Type": "application/json",
        ...requestIdResponseHeaders(requestId),
      },
    });
  } catch (error) {
    return createApiErrorResponse(error, {
      status: 503,
      correlationId: requestId,
      fallbackMessage: "We could not submit your appeal. Please try again later.",
      route: "POST /api/appeals",
    });
  }
}

export const { GET, PUT, PATCH, DELETE } = methodNotAllowedHandlers(["POST"]);
