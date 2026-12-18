from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse


class BodySizeLimitMiddleware(BaseHTTPMiddleware):
    """Reject oversized bodies before they are parsed (declared length and actual bytes)."""

    def __init__(self, app, max_bytes: int):
        super().__init__(app)
        self.max_bytes = max_bytes

    async def dispatch(self, request, call_next):
        declared = request.headers.get("content-length")
        if declared and (not declared.isdigit() or int(declared) > self.max_bytes):
            return JSONResponse({"detail": "payload too large"}, status_code=413)
        if request.method == "POST":
            body = await request.body()
            if len(body) > self.max_bytes:
                return JSONResponse({"detail": "payload too large"}, status_code=413)
        return await call_next(request)
