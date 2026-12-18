import hmac

from fastapi import Header, HTTPException, Request


def require_service_token(request: Request, authorization: str | None = Header(default=None)) -> None:
    """Only the Express backend holds the shared secret. Constant-time comparison."""
    expected = f"Bearer {request.app.state.settings.service_token}"
    if not authorization or not hmac.compare_digest(authorization.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="unauthorized")
