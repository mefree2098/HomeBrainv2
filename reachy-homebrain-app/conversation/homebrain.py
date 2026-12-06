"""Local tool for the stock Reachy Mini Conversation app."""

import asyncio
import json
import logging
from collections.abc import Callable
from pathlib import Path
from typing import ClassVar
from uuid import uuid4

import aiohttp
from reachy_mini_conversation_app.tools.core_tools import Tool, ToolDependencies

from reachy_homebrain.config import SecureConfigStore

LOGGER = logging.getLogger(__name__)
CONTROL_OPERATIONS = {"turn_on", "turn_off", "set_brightness", "activate", "run"}
CONFIG_PATH = Path.home() / ".config" / "homebrain-reachy" / "config.json"


async def invoke_tool(
    session: aiohttp.ClientSession, url: str, headers: dict[str, str], payload: dict
) -> dict:
    async with session.post(url, headers=headers, json=payload, allow_redirects=False) as response:
        try:
            await response.content.readexactly(64 * 1024 + 1)
        except asyncio.IncompleteReadError as end:
            body = json.loads(end.partial)
        else:
            raise ValueError("HomeBrain response exceeded the size limit")
        if not isinstance(body, dict):
            raise ValueError("HomeBrain returned an invalid tool response")
        if response.status >= 400 or body.get("success") is False:
            return {
                "error": str(body.get("message") or "HomeBrain could not complete the request.")[:300],
                **({"targets": body["targets"]} if isinstance(body.get("targets"), list) else {}),
            }
        if response.status != 200:
            raise ValueError("HomeBrain returned an unexpected response")
        return body


async def ask_local(
    session: aiohttp.ClientSession,
    url: str,
    headers: dict[str, str],
    question: object,
    wake_word: str | None = None,
    *,
    on_research: Callable[[], None] | None = None,
) -> dict:
    payload = {"question": question}
    if wake_word:
        payload["wakeWord"] = wake_word
    async with session.post(
        f"{url}/ask",
        headers={**headers, "Accept": "text/event-stream"},
        json=payload,
        allow_redirects=False,
    ) as response:
        if response.status != 404:
            if response.status != 200 or not response.content_type.startswith("text/event-stream"):
                return {"error": "HomeBrain could not start the local answer."}
            event = ""
            async for line in response.content:
                if line.startswith(b"event: "):
                    event = line[7:].decode().strip()
                if line.startswith(b"data: ") and event in {"result", "failed", "research"}:
                    result = json.loads(line[6:])
                    if not isinstance(result, dict):
                        break
                    if event == "research":
                        if on_research and result.get("tool") == "web_search" and (
                            result.get("state") == "started"
                        ):
                            on_research()
                        continue
                    if event == "failed":
                        message = result.get("message") or "The local model could not answer."
                        return {"error": str(message)[:300]}
                    if "modelConfigured" in result:
                        return result
                    break
            return {"error": "The local model disconnected before returning an answer."}
    # Older paired hubs still support the original JSON tool route.
    return await invoke_tool(session, url, headers, {"operation": "ask", "question": question})


class HomeBrain(Tool):
    name = "homebrain"
    description = (
        "Use for HomeBrain light and switch status or control, scenes, and workflows. "
        "Use ask for a general question so the configured local model can answer it. "
        "A running action has started and has no confirmed result yet."
    )
    parameters_schema: ClassVar[dict] = {
        "type": "object",
        "properties": {
            "operation": {
                "type": "string",
                "enum": [
                    "list",
                    "turn_on",
                    "turn_off",
                    "set_brightness",
                    "activate",
                    "run",
                    "command_status",
                    "ask",
                ],
            },
            "kind": {"type": "string", "enum": ["device", "scene", "workflow"]},
            "name": {
                "type": "string",
                "description": "Target in the user's words, such as living room lights.",
            },
            "room": {"type": "string", "description": "Room from the request or the conversation, if known."},
            "onOnly": {"type": "boolean", "description": "For list, include only devices that are on."},
            "brightness": {"type": "integer", "minimum": 0, "maximum": 100},
            "question": {"type": "string", "description": "The user's general question, for ask."},
            "requestId": {"type": "string", "description": "ID from an earlier action, for command_status."},
        },
        "required": ["operation"],
        "additionalProperties": False,
    }

    async def __call__(self, deps: ToolDependencies, **kwargs: object) -> dict:
        wake_guard = getattr(deps, "homebrain_command_allowed", None)
        if wake_guard is not None and not wake_guard():
            return {"error": "The managed app handles this request directly or is waiting for a command."}
        return await self.request(deps, **kwargs)

    @staticmethod
    async def request(deps: ToolDependencies, **kwargs: object) -> dict:
        operation = kwargs.get("operation")
        if not isinstance(operation, str):
            return {"error": "Choose a HomeBrain operation."}
        try:
            config = getattr(deps, "homebrain_config", None) or SecureConfigStore(CONFIG_PATH).load()
            if not config.device_token or not config.http_base_url.startswith("https://"):
                return {"error": "Pair Reachy with an HTTPS HomeBrain server first."}
            url = f"{config.http_base_url}/api/reachy-mini/{config.device_id}/conversation"
            transcript = getattr(deps, "homebrain_transcript", None)
            if operation == "ask" and isinstance(transcript, str) and transcript.strip():
                kwargs["question"] = transcript
            if operation in CONTROL_OPERATIONS:
                kwargs["requestId"] = str(uuid4())
            timeout = aiohttp.ClientTimeout(total=135 if operation == "ask" else 17)
            async with aiohttp.ClientSession(timeout=timeout) as session:
                if operation == "ask":
                    body = await ask_local(
                        session, url, config.auth_headers(), kwargs.get("question"),
                        getattr(deps, "homebrain_wake_word", None),
                        on_research=getattr(deps, "homebrain_on_research", None),
                    )
                else:
                    body = await invoke_tool(session, url, config.auth_headers(), kwargs)
                if body.get("state") == "running" and operation in CONTROL_OPERATIONS:
                    # Poll only the retained receipt. Never replay a physical action.
                    for _ in range(3):
                        await asyncio.sleep(0.35)
                        check = await invoke_tool(
                            session,
                            url,
                            config.auth_headers(),
                            {"operation": "command_status", "requestId": kwargs["requestId"]},
                        )
                        if check.get("state") != "running":
                            body = check
                            break
            LOGGER.info("HomeBrain tool completed operation=%s", operation)
            return body
        except (aiohttp.ClientError, TimeoutError, OSError, ValueError):
            if operation in CONTROL_OPERATIONS:
                return {
                    "error": "HomeBrain could not confirm the result. Check its status before repeating it."
                }
            return {"error": "The HomeBrain tool could not reach the paired hub."}
