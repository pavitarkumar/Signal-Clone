from typing import Any
import requests
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token

_GOOGLE_SESSION = requests.Session()
_GOOGLE_REQUEST = google_requests.Request(session=_GOOGLE_SESSION)


def verify_firebase_id_token(token: str, project_id: str) -> dict[str, Any]:
    """Verify a Firebase ID token's signature, project audience, issuer, expiry, and phone claim."""
    if not project_id:
        raise ValueError("FIREBASE_PROJECT_ID is not configured")

    claims = google_id_token.verify_firebase_token(
        token,
        _GOOGLE_REQUEST,
        audience=project_id,
        clock_skew_in_seconds=30,
    )
    phone = claims.get("phone_number")
    if not isinstance(phone, str) or not phone.strip():
        raise ValueError("Verified Firebase token does not include a phone_number claim")
    return dict(claims)
