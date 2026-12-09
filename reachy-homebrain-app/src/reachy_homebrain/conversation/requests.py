"""HomeBrain conversation transport shared with the stock app tool."""

import asyncio
import json
from collections.abc import Callable

import aiohttp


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
    evidence: dict | None = None,
    quick_control: dict | None = None,
) -> dict:
    payload = {"question": question}
    if wake_word:
        payload["wakeWord"] = wake_word
    if evidence is not None:
        payload["evidence"] = evidence
    if quick_control is not None:
        payload["quickControl"] = quick_control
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
