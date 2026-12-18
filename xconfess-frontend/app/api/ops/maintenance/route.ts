import { resolveBackendRoute, methodNotAllowedHandlers } from "@/app/lib/api/proxy";
import { createApiErrorResponse } from "@/lib/apiErrorHandler";
import { getOrCreateRequestId, requestIdResponseHeaders } from "@/app/lib/utils/requestId";

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);

  try {
    const backend = resolveBackendRoute(request, "/ops/maintenance");
    const response = await fetch(backend.url, {
      method: "GET",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "x-request-id": requestId,
      },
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
      fallbackMessage: "Maintenance status is temporarily unavailable.",
      route: "GET /api/ops/maintenance",
    });
  }
}

export const { POST, PUT, PATCH, DELETE } = methodNotAllowedHandlers(["GET"]);
