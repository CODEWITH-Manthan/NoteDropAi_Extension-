# NoteDrop AI

**Watch. Understand. Capture. Revise.**

Version 0.3.0 uses AI to explain the loaded captions in English, Hindi or Hinglish. **AI notes** covers the transcript in chronological sections. Each section has a takeaway, timestamped revision cards and a process diagram when relevant. Numerical comparisons can appear as interactive bars. **Transcript** contains the original lines.

The extension works from available text. It cannot hear uncaptioned speech or see diagrams on screen. AI can misinterpret translations, labels or numbers. Use timestamps to verify important details.

## Build and load in Chrome

Use Node.js 22.18+ or 24+ and npm for the build and native TypeScript tests. Run these commands from the project root.

```sh
npm ci
npm run build
```

1. Visit `chrome://extensions` in Chrome 116 or later and enable **Developer mode**.
2. Click **Load unpacked** and select the generated **dist** directory.
3. Pin NoteDrop AI in the Extensions menu. Click its toolbar icon to open the side panel.
4. After a code change, rebuild, click **Reload** on the extension card, and refresh any YouTube tabs to load the updated content script.

`npm run dev` shows the welcome screen in a web preview. Chrome integration requires the unpacked build.

## Connect AI

The default provider is local Ollama with a downloaded `llama3.2` model. Use `ollama pull llama3.2` if missing. In **Preferences**, select **Test and save**. If the default server blocks Chrome, start a separate local server in the project root after building.

```sh
npm run ollama
```

If the command starts Ollama, leave that terminal open during use and press Ctrl+C to stop it. If it reports that Ollama is already running, you can close the new terminal. The helper uses port 11435, permits the unpacked extension origin for this project path and disables Ollama cloud features on that process. It leaves the regular port 11434 server unchanged. When the default server refuses extension access, NoteDrop checks the helper automatically. If your extension ID differs, use `npm run ollama -- YOUR_EXTENSION_ID` with the ID from chrome://extensions.

For Gemini, choose **Preferences → Gemini**, enter your personal API key, and click **Test and save**. Allow Google API access when prompted. Generation sends the loaded text to Google and can use paid quota. The key stays in Chrome session storage until restart or removal. Never bundle a shared key. This build is for personal use.

If Gemini or Ollama returns HTTP 503, NoteDrop retries the affected request up to three times with increasing delays. It respects the server’s requested wait and stops if that wait exceeds 30 seconds or the remaining request time. Use **Cancel** during generation or close **Preferences** during a connection test to stop retries. If Gemini remains unavailable, try again later or select another model in **Preferences**. NoteDrop never switches providers or models automatically.

## Find your notes

1. With a YouTube video open, look for **Study notes** below the green video card. Loaded player captions or an open transcript can appear automatically.
2. Click **Load captions** to ask YouTube to open the transcript. If no lines appear, expand the video description, select **Show transcript**, and try again. For a Short, try **Open as a regular video** if the player does not expose captions.
3. Check the caption time range against the video. **Load captions** or **Load full transcript** can scroll through YouTube’s transcript to collect lines that only appear as you scroll. If the transcript was already open, **Generate AI notes** also checks for this and collects the lines first. Let it finish before interacting with the transcript. If some lines are still missing, scroll to them in the same language and use **Transcript → Add visible lines**. A gap warning can also mean there was silence.
4. Alternatively choose **Import captions** and load a UTF-8 SRT, VTT or timestamped TXT file up to 2 MB. You can also paste lines beginning with timestamps such as `0:15` or `1:02:30`. Choose the correct file for the current video. NoteDrop cannot independently check that it matches.
5. Open **AI notes**, choose the language and select **Generate AI notes**. The extension sends one section at a time, starting a new one after five minutes or sooner for dense captions. Gemini can produce up to ten cards per section. Long lectures take multiple requests and can use more quota. **Cancel** stops pending work. **Resume notes** continues from the first unfinished section while the panel stays open with the same captions and settings.
6. Select a timestamp or graph bar to seek. **Copy notes** or **Copy transcript** includes the title, video link and timestamps. Copy before changing captions, settings, tabs or videos or closing the panel. There is no permanent notes library yet.

Some videos have no available transcript or require access that the player has not granted. NoteDrop does not bypass restrictions or infer missing speech. The YouTube layout may vary. If an updated extension cannot connect, reload both the extension and the video tab.

## Check the panel

- On a non-YouTube tab, expect **Waiting for a video**. Select **Open YouTube** and look for **YouTube connected**.
- Play a video. Compare the title and ID with the page and its `v` parameter. Select **Copy link** and paste into a text editor. Playlist and tracking parameters should be absent.
- Follow a recommended video, then navigate back. Check that the details update without refreshing.
- Open Shorts and move through several items. Check that **YouTube Short** and the ID match the final URL. A missing title should produce **Title unavailable**.
- Switch to a different website and back. The old video should disappear and then return.
- Under **Preferences**, toggle **Show video ID**, **Include title when copying a link**, or **Reduce motion**. Close and reopen the panel to verify persistence.

## Automated checks

```sh
npm run check
npx playwright-core install chromium
npm test
```

The browser install is needed only once. Alternatively set `CHROMIUM_PATH` to a Playwright-compatible Chromium executable with unpacked extension support. The test rebuilds the extension, launches an isolated Chromium profile, opens the native side panel and serves local HTML fixtures on intercepted YouTube URLs. It replaces the clipboard writer to check link formatting without changing the system clipboard. This does not verify YouTube's live markup or playback.

## Architecture and privacy

- `public/manifest.json` declares the toolbar action, panel, service worker, and content script. Vite emits deterministic script names and bundles assets and fonts locally.
- `src/background/service-worker.ts` configures the toolbar action. The panel handles tab events only while open.
- `src/content/youtube-detector.ts` reads the matching video heading on request and signals YouTube navigation events.
- `src/content/transcript-extractor.ts` reads rendered transcript rows or loaded subtitle cues and handles timestamp jumps. On explicit loads it can scan a scrolling transcript and restore its original position. It checks the active video before acting.
- `src/services/transcript/TranscriptService.ts` handles parsing, cleaning and grouping. Each chunk holds at most 4,000 caption text characters including line separators and retains source timestamps.
- `src/services/ai/` contains the two providers, Zod validation, language prompts and long-input processing. Graphs are drawn by React from validated values found in the cited captions. No model HTML or script is executed.
- `src/sidepanel/useTranscript.ts` manages bounded retries and discards late responses after navigation. The panel keeps captions in memory for the current view.
- `src/sidepanel/video.ts` parses URLs and cleans titles. `useActiveVideo.ts` follows the active tab in the panel’s window, ignores outdated responses and falls back to the tab title if the content script is unavailable.
- `src/sidepanel/components` contains the UI. `usePreferences.ts` saves three boolean preferences in Chrome local storage.
- The extension reads YouTube pages and connects to loopback addresses for Ollama. Gemini access is optional. NoteDrop does not persist captions or generated notes. It sends text to the selected provider only when generation is requested.
