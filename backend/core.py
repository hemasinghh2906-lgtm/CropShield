import os
import uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path

import bcrypt
import jwt
from dotenv import load_dotenv
from fastapi import Depends, HTTPException, Request
from motor.motor_asyncio import AsyncIOMotorClient

load_dotenv(Path(__file__).parent / ".env")

client = AsyncIOMotorClient(os.environ["MONGO_URL"])
db = client[os.environ["DB_NAME"]]
JWT_ALG = "HS256"
NOPID = {"_id": 0}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id(prefix: str = "") -> str:
    return f"{prefix}{uuid.uuid4().hex[:8].upper()}" if prefix else str(uuid.uuid4())


def hash_password(p: str) -> str:
    return bcrypt.hashpw(p.encode(), bcrypt.gensalt()).decode()


def verify_password(p: str, h: str) -> bool:
    return bcrypt.checkpw(p.encode(), h.encode())


def create_token(user: dict) -> str:
    payload = {
        "sub": user["id"], "role": user["role"], "inst": user.get("institution_id"),
        "exp": datetime.now(timezone.utc) + timedelta(hours=int(os.environ.get("SESSION_HOURS", "8"))),
        "type": "access",
    }
    return jwt.encode(payload, os.environ["JWT_SECRET"], algorithm=JWT_ALG)


async def get_user(request: Request) -> dict:
    auth = request.headers.get("Authorization", "")
    token = auth[7:] if auth.startswith("Bearer ") else None
    if not token:
        raise HTTPException(401, "Not authenticated")
    try:
        payload = jwt.decode(token, os.environ["JWT_SECRET"], algorithms=[JWT_ALG])
    except jwt.ExpiredSignatureError:
        raise HTTPException(401, "Session expired, please log in again")
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Invalid session")
    user = await db.users.find_one({"id": payload["sub"]}, {"_id": 0, "password_hash": 0})
    if not user:
        raise HTTPException(401, "User not found")
    if user.get("status") in ("pending", "rejected", "suspended"):
        raise HTTPException(403, "Account not approved")
    return user


def require(*roles):
    async def dep(user: dict = Depends(get_user)):
        if user["role"] not in roles:
            raise HTTPException(403, "Your portal is not permitted to access this resource")
        if user["role"] in ("insurance", "bank", "government") and not user.get("institution_id"):
            raise HTTPException(403, "Institution membership has not been verified yet. Open your profile for status.")
        return user
    return dep


async def audit(user: dict, action: str, entity: str, entity_id: str, detail: str = ""):
    await db.audit_logs.insert_one({
        "id": new_id(), "user_id": user["id"], "role": user["role"],
        "institution_id": user.get("institution_id"), "action": action,
        "entity": entity, "entity_id": entity_id, "detail": detail, "at": now_iso(),
    })


async def find(coll: str, q: dict, sort=None, limit: int = 1000):
    cur = db[coll].find(q, NOPID)
    if sort:
        cur = cur.sort(sort[0], sort[1])
    return await cur.to_list(limit)


async def one(coll: str, q: dict):
    rows = await find(coll, q, limit=1)
    return rows[0] if rows else None
