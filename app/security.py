import os
import secrets

from fastapi import Header, HTTPException


def require_api_key(x_api_key: str | None = Header(default=None)) -> None:
    """Visi endpointai prieinami tik su slaptu raktu (X-API-Key antraštė)."""
    expected = os.getenv("API_KEY")
    # be nustatyto rakto neatidarom API visiems: geriau neveikti nei būti atviram
    if not expected:
        raise HTTPException(status_code=500, detail="Serveryje nenustatytas API_KEY")
    if x_api_key is None or not secrets.compare_digest(x_api_key, expected):
        raise HTTPException(status_code=401, detail="Neteisingas API raktas")
