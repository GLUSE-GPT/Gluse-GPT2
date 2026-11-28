# GLUSE GPT V3 — Full Source for Render

## Deploy (3 steps)
1. Upload all files in this folder to the root of a GitHub repository.
2. Render → New → Web Service → connect that repository.
3. Set Runtime `Node`, Build Command `npm install`, Start Command `npm start`.
4. Render → Environment: add `OPENROUTER_API_KEY` as the key and your private OpenRouter key as the value. Optional: `OPENROUTER_MODEL` = `openai/gpt-4o-mini`.
5. Deploy. Check `https://YOUR-SERVICE.onrender.com/health`.

## What's upgraded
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
