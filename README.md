# ClassShare AI

A ClassShare-style room app where classmates/friends can chat in a room, ask an AI assistant questions, and play mini games.

## Features
- **Room chat (like ClassShare):** create/join a room by code, share messages with your class/friends.
- **Host admission control:** when someone tries to join a room, the host gets a join request and must **Admit** or **Deny** them before they can enter.
- **Separate sharing options:** Text, Code, Image, File, and Folder sharing modes in the composer.
- **AI asking:** built-in "Ask AI" assistant. Works in **Demo mode** offline, or use a real API key in Settings for live AI answers. You can also type `@ai` in a text message.
- **Mini games:** Tic-Tac-Toe (2 players) and Quick Quiz.

## Run locally
1. Open `index.html` in your browser (double-click it).
2. Click **Create a room** (you become the host).
3. Share the room code/link with friends.

## Deploy globally (share a public link)
This is a static site (just `index.html`, `styles.css`, `app.js`), so you can deploy it easily:

### Option A: Vercel (recommended)
1. Push this folder to a GitHub repo.
2. Go to Vercel and **Import Project** from that repo.
3. Framework preset: **Other** (no build command needed). Output/public directory: the project root.
4. Deploy — Vercel will give you a public URL you can share.

### Option B: Netlify
1. Drag-and-drop this folder into Netlify Drop, or connect a GitHub repo.
2. Build command: *(none)*. Publish directory: the project root.
3. Netlify will give you a public URL.

### Option C: GitHub Pages
1. Push to GitHub.
2. In repo Settings → Pages, deploy from the `main` branch (root).
3. Share the GitHub Pages URL.

## Important notes (demo/local-storage version)
- This version stores room data in the browser's `localStorage` (no backend).
- **Join approval and room sync work across tabs/windows in the same browser**.
- **Cross-device/global joining does NOT fully sync** with this local-storage version (people on other devices won't see the same room messages in real time).
- Image/file/folder sharing is stored locally in the browser demo (small files work best). Folder picking works best in Chrome/Edge.

To make the shared public link work as a real global multi-user chat (join requests + messages synced across devices), connect a backend (e.g., Firebase/Supabase/WebSocket) for room storage and realtime updates.
