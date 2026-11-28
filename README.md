# GLUSE GPT V3.4 EXTREME — Full Source for Render

## Deploy (3 steps)
1. Upload all files in this folder to the root of a GitHub repository.
2. Render → New → Web Service → connect that repository.
3. Set Runtime `Node`, Build Command `npm install`, Start Command `npm start`.
4. Render → Environment: add `OPENROUTER_API_KEY` as the key and your private OpenRouter key as the value. No model variable is required.
5. Deploy. Check `https://YOUR-SERVICE.onrender.com/health`.

## What's included
- Token-by-token AI streaming; stop generation button.
- Search chat history and export the current conversation to Markdown.
- Dark premium responsive interface.
- Redesigned premium code frames with language labels, line counts, one-tap copy, and source download for common code languages.
- Isolated HTML preview (`iframe sandbox`) and HTML file download.
- Chat history stored in the current browser only.
- Same-origin `/api/chat`; API key stays on the server.
- No Supabase, Express, database, framework, or manual dependency installation.

## Requirements
Node.js 18+ (Render Node runtime). This project uses only Node built-ins and browser APIs.

## Security
Never commit `.env`, paste the API key into `index.html`, or expose it in client-side JavaScript. Use Render Environment Variables. The included local history is not cloud sync or account authentication.


## V3 upgrades
- Sidebar can be opened/closed with the menu button; mobile supports edge-swipe to open and swipe-left to close.
- Three AI modes: Fast, Smart, Deep. Optional separate OpenRouter models: `OPENROUTER_MODEL_FAST`, `OPENROUTER_MODEL_SMART`, `OPENROUTER_MODEL_DEEP`. If omitted, all modes use `OPENROUTER_MODEL`.
- Strict black-and-white visual theme and smoother transitions.


## V3.2 code viewer upgrade
- Redesigned black code panels with compact language badges, clean action buttons, and mobile-friendly layout.
- Copy and download work for all fenced code blocks; HTML blocks also include a sandboxed preview.
- Code is copied/downloaded as its original text, preserving symbols such as `<`, `>`, quotes, and `&`.


## V3.3 free multi-model AI (legacy)
- Fast mode prefers Google Gemma 4 26B A4B Free, then Gemma 4 31B Free.
- Smart and Deep prefer Google Gemma 4 31B Free, then Gemma 4 26B A4B Free.
- All modes use `openrouter/free` as the final fallback.
- The OpenRouter `models` routing list contains free variants only, so automatic fallback does not switch to a paid model.
- Legacy `OPENROUTER_MODEL` and `OPENROUTER_MODEL_*` values are ignored to prevent an old paid-model setting from silently overriding the free configuration.
- Optional overrides: `GLUSE_MODEL_FAST`, `GLUSE_MODEL_SMART`, `GLUSE_MODEL_DEEP`; only values ending in `:free` or exactly `openrouter/free` are accepted.
- Free model availability and limits are controlled by OpenRouter and may change. A fallback improves availability but cannot guarantee uninterrupted service or identical quality.


## V3.4 EXTREME upgrades
- Fast prefers Baidu ERNIE 5.5 Flash Preview Free; Smart/Deep prefer NVIDIA Nemotron 3 Ultra Free.
- Free-only fallback chain: alternate free models, then OpenRouter's free router. No paid model IDs are included in the default chain.
- Streaming UI no longer rebuilds the entire chat after every token. It updates only the active response and performs one full render at completion, reducing CPU work and mobile stutter.
- Removed smooth-scroll work during streaming, reduced mobile blur/shadows, and respects reduced-motion settings.
- Static assets use short browser caching; HTML remains revalidated.
- Server reports version 3.4 at `/health`, applies a 90-second upstream timeout, and sends additional browser security headers.

### Model notes
Free model availability, provider capacity, and rate limits are controlled by OpenRouter and may change. A free fallback can improve resilience but cannot guarantee uptime or identical output quality. If a model is temporarily unavailable, retry later or choose another `:free` model in Render Environment.
