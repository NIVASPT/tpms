from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from typing import Any, Literal
from uuid import uuid4

import bcrypt
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, EmailStr

load_dotenv()

MONGO_URI = os.getenv("MONGODB_URI", "mongodb://localhost:27017")
MONGO_DB = os.getenv("MONGODB_DB", "taskflow")
JWT_SECRET = os.getenv("JWT_SECRET", "taskflow-development-secret")
JWT_ALGORITHM = "HS256"
security = HTTPBearer()


class MemoryStore:
    def __init__(self):
        self.collections = {
            "users": [], "projects": [], "sprints": [],
            "chat": [], "notifications": [], "workspaces": [], "tasks": [], "comments": [],
        }

    async def find(self, name, query=None):
        query = query or {}
        return [item.copy() for item in self.collections[name] if all(item.get(k) == v for k, v in query.items())]

    async def find_one(self, name, query):
        for item in self.collections[name]:
            if all(item.get(k) == v for k, v in query.items()):
                return item.copy()
        return None

    async def insert(self, name, item):
        stored = {**item, "_id": item.get("_id", item.get("id", uuid4().hex))}
        self.collections[name].append(stored)
        return stored.copy()

    async def update(self, name, query, changes):
        for index, item in enumerate(self.collections[name]):
            if all(item.get(k) == v for k, v in query.items()):
                item.update(changes)
                item["updated_at"] = now()
                self.collections[name][index] = item
                return item.copy()
        return None

    async def delete(self, name, query):
        before = len(self.collections[name])
        self.collections[name] = [item for item in self.collections[name] if not all(item.get(k) == v for k, v in query.items())]
        return len(self.collections[name]) != before


class MongoStore:
    def __init__(self, database):
        self.database = database

    async def find(self, name, query=None):
        return [item async for item in self.database[name].find(query or {})]

    async def find_one(self, name, query):
        return await self.database[name].find_one(query)

    async def insert(self, name, item):
        result = await self.database[name].insert_one(item)
        item["_id"] = result.inserted_id
        return item

    async def update(self, name, query, changes):
        changes = {**changes, "updated_at": now()}
        await self.database[name].update_one(query, {"$set": changes})
        return await self.database[name].find_one(query)

    async def delete(self, name, query):
        result = await self.database[name].delete_one(query)
        return result.deleted_count > 0


memory_store = MemoryStore()
mongo_client: AsyncIOMotorClient | None = None
store: Any = memory_store

app = FastAPI(title="TaskFlow API", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://tpms-eight.vercel.app",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup():
    global mongo_client, store
    try:
        mongo_client = AsyncIOMotorClient(MONGO_URI, serverSelectionTimeoutMS=1500)
        await mongo_client.admin.command("ping")
        store = MongoStore(mongo_client[MONGO_DB])
        for demo_email in (
            "demo@taskflow.local",
            "lead@taskflow.local",
            "member@taskflow.local",
            "member2@taskflow.local",
            "hr@taskflow.local",
        ):
            await store.database["users"].delete_many({"email": demo_email})
        await store.database["projects"].delete_many({"id": "demo-project"})
        await store.database["sprints"].delete_many({"project_id": "demo-project"})
        await store.database["chat"].delete_many({"project_id": "demo-project"})
        print(f"Connected to MongoDB database: {MONGO_DB}")
    except Exception as exc:
        store = memory_store
        print(f"MongoDB unavailable; using in-memory store: {exc.__class__.__name__}")


@app.on_event("shutdown")
async def shutdown():
    if mongo_client:
        mongo_client.close()


def now():
    return datetime.now(timezone.utc).isoformat()


def serialize(item):
    if not item:
        return None
    result = item.copy()
    if "id" not in result:
        result["id"] = str(result.pop("_id"))
    else:
        result.pop("_id", None)
    result.pop("password_hash", None)
    return result


def serialize_project(item):
    result = serialize(item)
    if result:
        result["title"] = result.get("title") or result.get("name") or "Untitled project"
        result["description"] = result.get("description") or ""
        result["status"] = result.get("status") or "pending"
        result["member_ids"] = result.get("member_ids") or []
    return result


def create_token(user_id):
    return jwt.encode({"sub": user_id, "exp": datetime.now(timezone.utc) + timedelta(days=7)}, JWT_SECRET, algorithm=JWT_ALGORITHM)


async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)):
    try:
        payload = jwt.decode(credentials.credentials, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = payload.get("sub")
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    user = await store.find_one("users", {"id": user_id})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


class AuthRequest(BaseModel):
    name: str | None = None
    email: EmailStr
    password: str
    role: Literal["hr", "project_lead", "project_member"] = "project_member"


class ProjectCreate(BaseModel):
    title: str
    description: str = ""
    deadline: str | None = None
    status: Literal["pending", "in_progress", "completed"] = "in_progress"
    member_ids: list[str] = []


class ProjectUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    deadline: str | None = None
    status: Literal["pending", "in_progress", "completed"] | None = None
    member_ids: list[str] | None = None


class SprintCreate(BaseModel):
    title: str
    description: str = ""
    deadline: str | None = None
    status: Literal["pending", "in_progress", "completed"] = "pending"
    assignee_ids: list[str] = []


class SprintUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    deadline: str | None = None
    status: Literal["pending", "in_progress", "completed"] | None = None
    assignee_ids: list[str] | None = None


class ChatCreate(BaseModel):
    message: str


class ForgotPasswordRequest(BaseModel):
    email: EmailStr
    new_password: str


@app.get("/api/health")
async def health():
    return {"ok": True, "database": "mongodb" if isinstance(store, MongoStore) else "memory"}


@app.post("/api/auth/register")
async def register(body: AuthRequest):
    email = str(body.email).lower()
    if await store.find_one("users", {"email": email}):
        raise HTTPException(status_code=409, detail="Email is already registered")
    user = await store.insert("users", {
        "id": uuid4().hex, "name": body.name or email.split("@")[0],
        "email": email, "password_hash": bcrypt.hashpw(body.password.encode(), bcrypt.gensalt()).decode(),
        "role": body.role, "created_at": now(),
    })
    return {"access_token": create_token(user["id"]), "user": serialize(user)}


@app.post("/api/auth/login")
async def login(body: AuthRequest):
    user = await store.find_one("users", {"email": str(body.email).lower()})
    if not user or not bcrypt.checkpw(body.password.encode(), user["password_hash"].encode()):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    return {"access_token": create_token(user["id"]), "user": serialize(user)}


@app.post("/api/auth/forgot-password")
async def forgot_password(body: ForgotPasswordRequest):
    email = str(body.email).lower()
    user = await store.find_one("users", {"email": email})
    if not user:
        raise HTTPException(status_code=404, detail="No account exists with that email")
    if len(body.new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    password_hash = bcrypt.hashpw(body.new_password.encode(), bcrypt.gensalt()).decode()
    await store.update("users", {"id": user["id"]}, {"password_hash": password_hash})
    return {"reset": True}


@app.get("/api/me")
async def me(user=Depends(get_current_user)):
    return serialize(user)


@app.get("/api/users")
async def users(role: str | None = None, user=Depends(get_current_user)):
    items = await store.find("users", {"role": role} if role else {})
    return [serialize(item) for item in items]


def can_manage_project(project, user):
    return user["role"] in ("hr", "project_lead") and (user["role"] == "hr" or project.get("lead_id") == user["id"])


def can_view_project(project, user):
    return user["role"] == "hr" or project.get("lead_id") == user["id"] or user["id"] in project.get("member_ids", [])


@app.get("/api/projects")
async def projects(user=Depends(get_current_user)):
    items = await store.find("projects", {})
    visible = [item for item in items if can_view_project(item, user)]
    result = []
    for item in visible:
        row = serialize_project(item)
        lead = await store.find_one("users", {"id": item.get("lead_id")})
        row["lead_name"] = lead["name"] if lead else "Unassigned"
        result.append(row)
    return result


@app.post("/api/projects")
async def create_project(body: ProjectCreate, user=Depends(get_current_user)):
    if user["role"] != "project_lead":
        raise HTTPException(status_code=403, detail="Only project leads can create projects")
    item = await store.insert("projects", {
        "id": uuid4().hex, "title": body.title, "description": body.description,
        "deadline": body.deadline, "status": body.status, "lead_id": user["id"],
        "member_ids": list(dict.fromkeys([user["id"], *body.member_ids])), "created_at": now(),
    })
    return serialize(item)


@app.get("/api/projects/{project_id}")
async def project_detail(project_id: str, user=Depends(get_current_user)):
    project = await store.find_one("projects", {"id": project_id})
    if not project or not can_view_project(project, user):
        raise HTTPException(status_code=404, detail="Project not found")
    sprints = await store.find("sprints", {"project_id": project_id})
    sprint_rows = []
    for sprint in sprints:
        row = serialize(sprint)
        names = []
        for assignee_id in sprint.get("assignee_ids", []):
            assignee = await store.find_one("users", {"id": assignee_id})
            if assignee:
                names.append(assignee["name"])
        row["assignee_names"] = names
        sprint_rows.append(row)
    members = []
    lead_name = "Unassigned"
    lead = await store.find_one("users", {"id": project.get("lead_id")})
    if lead:
        lead_name = lead["name"]
    for member_id in project.get("member_ids", []):
        member = await store.find_one("users", {"id": member_id})
        if member:
            members.append(serialize(member))
    project_row = serialize_project(project)
    project_row["lead_name"] = lead_name
    return {"project": project_row, "members": members, "sprints": sprint_rows}


@app.patch("/api/projects/{project_id}")
async def update_project(project_id: str, body: ProjectUpdate, user=Depends(get_current_user)):
    project = await store.find_one("projects", {"id": project_id})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    if not can_manage_project(project, user):
        raise HTTPException(status_code=403, detail="Permission denied")
    changes = {key: value for key, value in body.model_dump().items() if value is not None}
    if "member_ids" in changes:
        changes["member_ids"] = list(dict.fromkeys([project["lead_id"], *changes["member_ids"]]))
    updated = await store.update("projects", {"id": project_id}, changes)
    return serialize(updated)


@app.delete("/api/projects/{project_id}")
async def delete_project(project_id: str, user=Depends(get_current_user)):
    project = await store.find_one("projects", {"id": project_id})
    if not project or not can_manage_project(project, user):
        raise HTTPException(status_code=403, detail="Permission denied")
    await store.delete("projects", {"id": project_id})
    for sprint in await store.find("sprints", {"project_id": project_id}):
        await store.delete("sprints", {"id": sprint["id"]})
    return {"deleted": True}


@app.post("/api/projects/{project_id}/sprints")
async def create_sprint(project_id: str, body: SprintCreate, user=Depends(get_current_user)):
    project = await store.find_one("projects", {"id": project_id})
    if not project or not can_manage_project(project, user):
        raise HTTPException(status_code=403, detail="Permission denied")
    item = await store.insert("sprints", {
        "id": uuid4().hex, "project_id": project_id, "title": body.title,
        "description": body.description, "deadline": body.deadline,
        "status": body.status, "assignee_ids": body.assignee_ids, "created_at": now(),
    })
    return serialize(item)


@app.patch("/api/sprints/{sprint_id}")
async def update_sprint(sprint_id: str, body: SprintUpdate, user=Depends(get_current_user)):
    sprint = await store.find_one("sprints", {"id": sprint_id})
    if not sprint:
        raise HTTPException(status_code=404, detail="Sprint not found")
    project = await store.find_one("projects", {"id": sprint["project_id"]})
    if not project:
        raise HTTPException(status_code=403, detail="Permission denied")
    is_lead = user["role"] == "project_lead" and project.get("lead_id") == user["id"]
    is_assigned_member = user["role"] == "project_member" and user["id"] in sprint.get("assignee_ids", [])
    if not is_lead and not is_assigned_member:
        raise HTTPException(status_code=403, detail="Only the project lead or an assigned member can update sprint status")
    changes = {key: value for key, value in body.model_dump().items() if value is not None}
    if is_assigned_member and not is_lead:
        changes = {"status": changes["status"]} if "status" in changes else {}
        if not changes:
            raise HTTPException(status_code=403, detail="Assigned members can only update sprint status")
    updated = await store.update("sprints", {"id": sprint_id}, changes)
    return serialize(updated)


@app.delete("/api/sprints/{sprint_id}")
async def delete_sprint(sprint_id: str, user=Depends(get_current_user)):
    sprint = await store.find_one("sprints", {"id": sprint_id})
    if not sprint:
        raise HTTPException(status_code=404, detail="Sprint not found")
    project = await store.find_one("projects", {"id": sprint["project_id"]})
    if not project or not can_manage_project(project, user):
        raise HTTPException(status_code=403, detail="Permission denied")
    await store.delete("sprints", {"id": sprint_id})
    return {"deleted": True}


@app.get("/api/projects/{project_id}/chat")
async def chat_history(project_id: str, user=Depends(get_current_user)):
    project = await store.find_one("projects", {"id": project_id})
    if not project or not can_view_project(project, user):
        raise HTTPException(status_code=403, detail="Permission denied")
    items = await store.find("chat", {"project_id": project_id})
    result = []
    for item in sorted(items, key=lambda value: value.get("created_at", "")):
        sender = await store.find_one("users", {"id": item["sender_id"]})
        row = serialize(item)
        row["sender"] = serialize(sender)
        result.append(row)
    return result


@app.post("/api/projects/{project_id}/chat")
async def send_chat(project_id: str, body: ChatCreate, user=Depends(get_current_user)):
    project = await store.find_one("projects", {"id": project_id})
    if not project or not can_view_project(project, user):
        raise HTTPException(status_code=403, detail="Permission denied")
    item = await store.insert("chat", {
        "id": uuid4().hex, "project_id": project_id, "sender_id": user["id"],
        "message": body.message, "created_at": now(),
    })
    row = serialize(item)
    row["sender"] = serialize(user)
    return row
