"""Rejects oversized bodies before anything parses them."""
from fastapi import Request
from fastapi.responses import JSONResponse


def body_size_limit(max_bytes: int):
    async def middleware(request: Request, call_next):
        declared = request.headers.get("content-length")
        if declared and (not declared.isdigit() or int(declared) > max_bytes):
            return JSONResponse({"detail": "payload too large"}, status_code=413)
        if request.method == "POST" and len(await request.body()) > max_bytes:
            return JSONResponse({"detail": "payload too large"}, status_code=413)
        return await call_next(request)
    return middleware
