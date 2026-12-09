"""Local tool for the stock Reachy Mini Conversation app."""

import asyncio
import logging
from pathlib import Path
from typing import ClassVar
from uuid import uuid4

import aiohttp
from reachy_mini_conversation_app.tools.core_tools import Tool, ToolDependencies

from reachy_homebrain.config import SecureConfigStore
from reachy_homebrain.conversation.requests import ask_local, invoke_tool

LOGGER = logging.getLogger(__name__)
CONTROL_OPERATIONS = {"turn_on", "turn_off", "set_brightness", "activate", "run"}
CONFIG_PATH = Path.home() / ".config" / "homebrain-reachy" / "config.json"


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
