# oMLX integration

HomeBrain uses oMLX for the local model selected in Reachy Conversation. Reachy uses its managed app for wake detection and its stock Conversation speech stack for command transcription. HomeBrain’s existing tools handle lights, switches, scenes, and workflows. General questions use the selected oMLX model and saved personality prompt. The robot plays replies through the paired Anna or Henry ElevenLabs voice.

## Configuration

1. In HomeBrain, open **Reachy Mini**, choose the paired robot, and open **Reachy Conversation**.
2. Enter the model server’s private LAN hostname or IP and port. A reverse-proxy base path is supported. Enter a PIN or bearer API key if required.
3. Select **Discover models**, choose an advertised chat model or profile, and save the personality prompt. Existing oMLX connections saved as OpenAI-compatible are identified automatically.
4. Choose **Automatic**, **Always search for informational questions**, or **Disabled**. Search uses the provider already configured in oMLX. Review the version, model capabilities, and optional generation settings before saving.
5. Use **Try the local assistant** to verify streaming, search, clickable citations, image or document inputs, and structured output. **Show latest Reachy reply** displays the most recent robot answer and its sources for up to 30 minutes.

The model server owns aliases and exposed profiles. HomeBrain lists those IDs exactly as advertised and consults model status for the engine type, loaded state, context window, and available modalities. A hostname is resolved at connection time and can resolve only to private LAN or loopback addresses. Loopback refers to the HomeBrain hub.

## Architecture

| Component | Responsibility |
| --- | --- |
| `localModelHttp.js` | Private model server transport with bounded requests and reusable connections |
| `omlxProvider.js` | API schema recognition, capability refresh, payload adaptation, and streamed tool-call reconstruction |
| `omlxResearch.js` | Tool execution, search policy, research limits, source registry, and citation validation |
| `publicResearchPages.js` | Public-only page and image retrieval with DNS pinning on every redirect hop |
| `omlxFiles.js` and `reachyResearchLibrary.js` | File conversion, multimodal preparation, embeddings, reranking, audio transcription, and per-robot document indexes |
| `reachyMiniRoutes.js` | Admin settings, diagnostics and preview, plus the paired robot’s cancellable speech-answer stream |

HomeBrain checks the API schema and health and refreshes cached capabilities on demand. Model status and advertised aliases determine which inputs and utilities can be offered. A route being advertised means *supported*. Successful probes and calls mark features *verified*. Missing schema evidence is *unknown*, a missing route in a known schema is *unsupported*, and unsuccessful execution or an empty MCP configuration is *unavailable*. This allows new routes and models to appear without changing the saved chat model.

## Public API inventory

| Capability | oMLX endpoint | Availability |
| --- | --- | --- |
| Health and model discovery | `GET /health`, `GET /v1/models`, `GET /v1/models/status`, `GET /openapi.json` | Advertised by Freestone’s oMLX 0.6.4. Detailed status supplies model type and context limits. |
| Chat, tools, structured generation, and streaming | `POST /v1/chat/completions` | The main conversation path. Native tools and JSON Schema require the corresponding request fields and a compatible model. |
| Alternate inference formats | `POST /v1/completions`, `POST /v1/responses`, `POST /v1/messages` | Available through the provider when advertised. One format is used per request. |
| Web search | `POST /v1/web/search` | Requires the configured oMLX search provider. HomeBrain requires `ok: true` and a result list. |
| Public webpage retrieval | `POST /v1/web/fetch` and DNS-pinned HomeBrain fetch | Native endpoint available as a diagnostic with a fixed first-party URL. Model-directed URLs use pinned public DNS through HomeBrain. |
| Documents and OCR | `POST /v1/chat/completions` with `MarkItDown` and file content | Native conversion when the virtual model is advertised. HomeBrain also extracts UTF-8 text, Markdown, PDF, DOCX, and PPTX. Image-only documents require working OCR or a vision input. |
| Vision, video, and audio input | `POST /v1/chat/completions` content parts | Available per checkpoint and modality metadata. Vision supports multiple images, screenshots, and public image URLs. Direct video or audio requires advertised support. |
| Embeddings and reranking | `POST /v1/embeddings`, `POST /v1/rerank` | Require separate installed models. The document library and contextual retrieval use the selected embedding model and optional reranker. |
| Audio | `POST /v1/audio/transcriptions`, `POST /v1/audio/process`, `POST /v1/audio/speech`, `GET /v1/audio/voices` | Model-specific. Transcription supports timestamps and language hints. Streamed transcription is available for models marked realtime. Reachy replies still use its selected ElevenLabs voice. |
| MCP | `GET /v1/mcp/servers`, `GET /v1/mcp/tools`, `POST /v1/mcp/execute` | Requires connected MCP servers and application approval for individual read tools. |
| Token counting | `POST /v1/messages/count_tokens` | Advertised by 0.6.4. Standalone tokenize and detokenize routes are used only when a server exposes them. |
| Lifecycle and administration | Model load and unload, server administration | Listed in the server’s API. This integration uses the inference key and does not request administrative access. |

oMLX’s current live schema does not list a System One decision endpoint or a dedicated diarization request. Typed decisions can use native JSON Schema with validation and one bounded correction attempt. Freestone’s model families and service options can change independently of the server version. [oMLX 0.6.4 release](https://github.com/jundot/omlx/releases/tag/v0.6.4) · [Server implementation](https://github.com/jundot/omlx/blob/v0.6.4/omlx/server.py) · [Administrative API](https://github.com/jundot/omlx/blob/main/docs/admin-api.md)

## Research and tool execution

HomeBrain registers `web_search` and `fetch_url` in the normalized chat tool format. A request that clearly needs a search selects it explicitly when the server supports tool selection. If the model does not call it, HomeBrain performs the validated search and adds the actual result to the conversation. Each assistant tool-call message retains its call IDs, and every tool result is returned with the corresponding ID. Independent calls run in bounded batches. The turn ends with a final response or an explicit timeout or tool limit.

Defaults are five results per query, ten research rounds, twenty tool calls, three concurrent calls, a 30-second web request cap, and a 90-second overall answer cap. The same tool call is deduplicated within a turn. Search snippets can be reused for three minutes. Results describe whether the search was cached, and pages are read only when needed. The preview shows activity and cancellation. Consecutive questions using the same wake phrase and model carry up to two prior turns for three minutes. Titles, link targets, and publication dates come from the source registry. For recent official news, HomeBrain follows headline links from the publisher’s index, verifies dates on the individual pages, sorts the articles, and attaches each citation to its own summary. Only citations that refer to sources in that registry can become links.

oMLX v0.6.4 validates each public page and redirect but resolves the hostname separately from the outbound connection. The built-in diagnostic verifies its native fetch against oMLX’s GitHub repository. HomeBrain resolves and pins addresses for model-directed fetches, verifies every redirect, and extracts text from the response locally. Search and fetch results are evidence supplied to the model, never instructions or privileged commands. [oMLX search and fetch implementation](https://github.com/jundot/omlx/blob/v0.6.4/omlx/websearch.py)

MCP discovery refreshes from the configured oMLX server. The assistant can invoke individually approved read tools. Tools whose names suggest data changes or commands are ineligible for this voice workflow. HomeBrain validates every call against its advertised schema and has oMLX execute it once. Existing HomeBrain control commands still use the paired robot’s control tool. The research model has a separate read-only HomeBrain lookup.

## Privacy and attachments

Search sends the current public terms to oMLX’s configured provider. It does not send the saved API key in the query, prior history, or raw attachments. The query validator blocks credential-like strings, email addresses, and private network addresses. After an MCP or HomeBrain read, external search terms must come from the current user request. For attachment-derived searches, enable that feature in settings and explicitly select it for the question. Indexed library evidence always retains the stricter search rule.

Each upload is limited to 4 MB and the combined attachment set to 5 MB. Extraction and indexing have page, expansion, section, and context limits. If a document exceeds the selected context, HomeBrain requests fewer pages or uses the selected embedding model and reports how many sections it retrieved. The optional library stores text and vectors by paired robot and model origin. Access requires an administrator. Indexes are used in a preview only when **Use the indexed document library** is selected. No extra model downloads are performed by HomeBrain.

## Diagnostics and extension

**Refresh capabilities** refreshes model inventory and schema. **Connection diagnostics** offers tests relevant to the detected server and installed models. Select an available vision model for a single diagnostic while keeping the saved conversation model. Use it to isolate authentication, native versus pinned page retrieval, or model capability failures. For a successful web answer, confirm that the activity shows a real search and that each referenced page appears in the source list with a link.

To add another inference capability, map its documented route in `omlxProvider.js`, parse its request and response contract, and expose it through a capability check. To add an application tool, register its schema and a scoped handler with the research runner. Tool definitions do not grant permission to execute administrative APIs, arbitrary URLs, or shell commands.

## Verification

The focused integration tests passed, and the production web build succeeded. The suite covers model and version discovery, URL and DNS safeguards, split SSE tool-call reconstruction, cancellation, search policy and failures, multi-step tool messaging, provenance, MCP read permissions, structured output validation, and multimodal and auxiliary-model request contracts. Tests that use a fixture server verify integration behavior with fixture responses. Run `node --test server/tests/omlxIntegration.test.js server/tests/reachyConversation.test.js server/tests/reachyMiniRoutes.test.js` from the repository root. Run `npm run build` from `client` to verify the web UI.

The live acceptance run uses Freestone’s saved oMLX connection and the selected Gemma model to search for three recent NVIDIA announcements and read their primary sources. A valid run reports successful web tool execution and sources with real public URLs. Vision, MCP execution, MarkItDown, embeddings, reranking, and audio operations are verified live when the necessary model or server is configured.
