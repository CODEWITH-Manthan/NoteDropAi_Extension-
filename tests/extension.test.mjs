import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { chromium } from 'playwright-core'

// Playwright doesn't expose the native side panel in context.pages().
// Attach to the panel through Chromium's DevTools protocol to read its UI.
async function panelReader(tab, url) {
  const cdp = await tab.context().newCDPSession(tab)
  const { targetInfos } = await cdp.send('Target.getTargets')
  const panel = targetInfos.find(t => t.url === url)
  assert.ok(panel, 'Chrome opened the side panel')
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: panel.targetId })
  let id = 0
  return async function read(expression = 'document.body.innerText') {
    id++
    const result = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Panel read timed out')), 3000)
      function handle(event) {
        if (event.sessionId !== sessionId) return
        const message = JSON.parse(event.message)
        if (message.id !== id) return
        clearTimeout(timer)
        cdp.off('Target.receivedMessageFromTarget', handle)
        resolve(message.result.result.value)
      }
      cdp.on('Target.receivedMessageFromTarget', handle)
    })
    const message = JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })
    await cdp.send('Target.sendMessageToTarget', { sessionId, message })
    return result
  }
}

test('unpacked extension follows the active video in Chrome’s side panel', { timeout: 45000 }, async t => {
  const dir = resolve('dist')
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
    args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir],
  })
  t.after(() => context.close())
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
  const url = new URL('index.html', worker.url()).href
  const page = await context.newPage()
  await page.goto(url)
  assert.equal(await worker.evaluate(async () => (await chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick), true)
  await page.getByText('Waiting for a video').waitFor()
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of [[320, 650], [360, 720], [390, 800], [420, 860]]) {
    await page.setViewportSize({ width, height })
    const size = await page.evaluate(() => [document.body.scrollWidth, document.body.scrollHeight])
    assert.deepEqual(size, [width, height])
  }
  await page.getByRole('button', { name: 'Preferences' }).click()
  await page.getByLabel('Reduce motion').check()
  await page.waitForFunction(async () => (await chrome.storage.local.get('reduceMotion')).reduceMotion)
  await page.reload()
  await page.getByRole('button', { name: 'Preferences' }).click()
  await page.locator('[data-reduced=true]').waitFor()
  assert.equal(await page.getByLabel('Reduce motion').isChecked(), true)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => chrome.sidePanel.open({ windowId: (await chrome.windows.getCurrent()).id }))

  // These responses are local fixtures, including the YouTube SPA events.
  await context.route('https://www.youtube.com/**', route => route.fulfill({
    contentType: 'text/html',
    body: '<title>YouTube</title><main></main>',
  }))
  const [tab] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name: 'Open YouTube' }).click(),
  ])
  await tab.bringToFront()
  await tab.waitForLoadState()
  await page.close()
  const read = await panelReader(tab, url)
  // The native panel isn't a Playwright tab. Stub requests in its own context.
  await read(`window.fetch = async (url, options) => {
    if (url.endsWith('/show')) return Response.json({ details: {} })
    window.chatAttempts = (window.chatAttempts ?? 0) + 1
    if (window.chatAttempts === 1) return new Response(null, { status: 503 })
    window.payload = JSON.parse(options.body)
    const lesson = {
      summary: 'Vectors tell you both size and direction.',
      cards: [{ kind: 'Example', title: 'Velocity', explanation: 'Velocity includes direction.', line: 2 }],
      steps: ['Speed', 'Add direction', 'Velocity'], unit: '', bars: [],
    }
    return Response.json({ done: true, message: { content: JSON.stringify(lesson) } })
  }; true`)
  async function expectPanel(...parts) {
    let text
    for (let i = 0; i < 60; i++) {
      text = await read()
      if (parts.every(part => text.includes(part))) return
      await pause(75)
    }
    assert.fail('Expected ' + parts.join(', ') + ' in panel. Received ' + text)
  }
  await expectPanel('YouTube connected', 'Pick a video')
  await tab.evaluate(() => {
    history.pushState({}, '', '/watch?v=Abc_d123-45&list=playlist')
    document.title = '(2) Old title - YouTube'
    document.querySelector('main').innerHTML =
      '<ytd-watch-flexy video-id="Abc_d123-45"><h1 class="title">Linear algebra</h1></ytd-watch-flexy>'
    document.dispatchEvent(new Event('yt-navigate-finish'))
  })
  await expectPanel('Linear algebra', 'Abc_d123-45', 'YouTube Video')
  // Keep the system clipboard untouched while checking the exact copied text.
  await read(`Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async text => { window.copied = text } }
  }); document.querySelector('button.copy-link').click()`)
  await expectPanel('Link copied')
  assert.equal(await read('window.copied'), 'https://www.youtube.com/watch?v=Abc_d123-45')
  await expectPanel('Load captions', 'No captions are visible')
  await tab.evaluate(() => {
    const watch = document.querySelector('ytd-watch-flexy')
    watch.insertAdjacentHTML('beforeend', '<video></video><button aria-label="Show transcript">Show transcript</button>')
    watch.querySelector('button').onclick = () => setTimeout(() => {
      watch.insertAdjacentHTML('beforeend', `
        <transcript-segment-view-model>
          <span class="ytwTranscriptSegmentViewModelTimestamp">0:12</span>
          <span role="text">A vector is a   quantity with direction.</span>
        </transcript-segment-view-model>
        <ytd-transcript-segment-renderer>
          <span class="segment-timestamp">1:02</span>
          <span class="segment-text">For example, velocity.</span>
        </ytd-transcript-segment-renderer>`)
    }, 200)
  })
  await read('document.querySelector("button.primary").click()')
  await expectPanel('Visible YouTube transcript', 'Generate AI notes')
  assert.doesNotMatch(await read(), /For example, velocity/)
  await read('document.querySelector("[data-generate]").click()')
  await expectPanel('Ollama is busy', 'Cancel')
  await expectPanel('Vectors tell you both size and direction.', 'Add direction', 'Quick revision', '01:02')
  assert.equal(await read('window.chatAttempts'), 2)
  assert.match(await read('payload.messages[0].content'), /plain English/)
  assert.match(await read('payload.messages[1].content'), /A vector is a quantity/)
  await read('document.querySelector(".switch button:last-child").click()')
  await expectPanel('A vector is a quantity with direction.', 'For example, velocity.')
  await read('document.querySelector(".passages .stamp").click()')
  await expectPanel('Jumped to 00:12')
  assert.equal(await tab.evaluate(() => document.querySelector('video').currentTime), 12)
  await read('document.querySelector(".switch button:last-child").click()')
  await expectPanel('Copy transcript')
  await read('document.querySelector(".study > .flex-wrap button").click()')
  await expectPanel('Transcript copied')
  assert.match(await read('window.copied'), /01:02  For example, velocity\./)
  await tab.evaluate(() => {
    document.querySelector('transcript-segment-view-model').remove()
    document.querySelector('ytd-watch-flexy').insertAdjacentHTML('beforeend', `
      <ytd-transcript-segment-renderer>
        <span class="segment-timestamp">2:09</span>
        <span class="segment-text">Now add the vectors.</span>
      </ytd-transcript-segment-renderer>`)
  })
  await read('document.querySelector(".study > .flex-wrap button:last-child").click()')
  await expectPanel('3 timed lines', 'A vector is a quantity', 'Now add the vectors.')
  // The transcript panel recycles the only visible row on each scroll.
  await tab.evaluate(() => {
    const watch = document.querySelector('ytd-watch-flexy')
    watch.querySelectorAll('ytd-transcript-segment-renderer').forEach(node => node.remove())
    watch.insertAdjacentHTML('beforeend', '<div id="transcript" style="height:100px;overflow-y:auto"><div style="height:600px;position:relative"></div></div>')
    const box = watch.querySelector('#transcript')
    function render() {
      const index = Math.floor(box.scrollTop / 100)
      box.firstChild.innerHTML = `
        <ytd-transcript-segment-renderer style="position:absolute;top:${index * 100}px">
          <span class="segment-timestamp">${3 + index * 3}:00</span>
          <span class="segment-text">Topic number ${index}.</span>
        </ytd-transcript-segment-renderer>`
    }
    box.addEventListener('scroll', render)
    box.scrollTop = 200
    render()
    history.pushState({}, '', '/watch?v=Lecture1234')
    watch.setAttribute('video-id', 'Lecture1234')
    document.dispatchEvent(new Event('yt-navigate-finish'))
  })
  await expectPanel('Load full transcript', '1 timed line', 'Generating notes will first scroll')
  assert.equal(await tab.evaluate(() => document.querySelector('#transcript').scrollTop), 200)
  await read(`window.sections = []
    window.fetch = async (url, options) => {
      if (url.endsWith('/show')) return Response.json({ details: {} })
      const lines = JSON.parse(options.body).messages[1].content.split('\\n\\n')[0].split('\\n')
      const summary = lines.at(-1).replace(/^\\d+\\. /, '')
      window.sections.push(summary)
      if (window.sections.length === 2) return new Response(null, { status: 429 })
      const data = { summary, cards: [{ kind: 'Concept', title: 'Topic', explanation: summary, line: lines.length }], steps: [], unit: '', bars: [] }
      return Response.json({ done: true, message: { content: JSON.stringify(data) } })
    }; true`)
  await read('document.querySelector("[data-generate]").click()')
  await expectPanel('6 timed lines', '18:00', 'Request limit reached', 'Resume notes', '1 of 3 sections ready')
  assert.equal(await tab.evaluate(() => document.querySelector('#transcript').scrollTop), 200)
  await read('document.querySelector("[data-generate]").click()')
  await expectPanel('3 of 3 sections ready', 'Topic number 5.', 'Copy notes')
  assert.deepEqual(await read('window.sections'), [1, 3, 3, 5].map(i => 'Topic number ' + i + '.'))
  await read('[...document.querySelectorAll("button")].find(b => b.innerText.includes("Copy notes")).click()')
  await expectPanel('Copied')
  assert.match(await read('window.copied'), /Section 1 of 3.*Topic number 1.*Section 3 of 3.*18:00.*Topic number 5/s)
  await tab.evaluate(() => {
    history.pushState({}, '', '/shorts/1a2b3c4d5e6')
    const reel = document.createElement('ytd-reel-video-renderer')
    reel.setAttribute('is-active', '')
    reel.innerHTML = '<video></video>'
    document.body.append(reel)
    const track = reel.querySelector('video').addTextTrack('captions', 'English', 'en')
    track.mode = 'hidden'
    track.addCue(new VTTCue(2.25, 5, 'Remember the magnitude.'))
    document.dispatchEvent(new Event('yt-navigate-finish'))
  })
  await expectPanel('1a2b3c4d5e6', 'YouTube Short', 'Player captions')
  await read('document.querySelector(".switch button:last-child").click()')
  await expectPanel('Remember the magnitude.')
  assert.doesNotMatch(await read(), /Old title|Linear algebra|For example, velocity/)
  await tab.evaluate(() => { document.title = '(5) Vectors in 60 seconds - YouTube' })
  await expectPanel('Vectors in 60 seconds')
  assert.doesNotMatch(await read(), /\(5\)| - YouTube/)
  await tab.evaluate(() => {
    document.querySelector('ytd-reel-video-renderer').remove()
    document.querySelector('ytd-watch-flexy').remove()
    history.replaceState({}, '', '/shorts/abcdefghi12?feature=share')
    document.title = 'Matrices - YouTube'
  })
  await expectPanel('Matrices', 'abcdefghi12')
  await expectPanel('No captions are visible')
  assert.doesNotMatch(await read(), /Remember the magnitude|For example, velocity/)
  await read('document.querySelector(".study button.primary").click()')
  await expectPanel('Couldn’t read any captions')
  await read('document.querySelector(".study button.small-action").click()')
  await read(`const box = document.querySelector("textarea")
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(box, "0:05 A matrix is a table of values.")
    box.dispatchEvent(new Event("input", { bubbles: true }))`)
  await read('document.querySelector(".study dialog button.primary").click()')
  await expectPanel('Imported captions', 'Generate AI notes')
  await read('document.querySelector(".switch button:last-child").click()')
  await expectPanel('A matrix is a table of values.')
  await read('document.querySelector(".study > button.small-action").click()')
  await read(`const files = new DataTransfer()
    files.items.add(new File(['WEBVTT\\n\\n00:01:12.300 --> 00:01:17.600\\nRemember the row order.'], 'lecture.vtt'))
    const input = document.querySelector('.study input[type=file]')
    input.files = files.files
    input.dispatchEvent(new Event('change', { bubbles: true }))`)
  for (let i = 0; i < 40 && !await read('document.querySelector(".study textarea").value'); i++) await pause(50)
  assert.match(await read('document.querySelector(".study textarea").value'), /Remember the row order/)
  await read('document.querySelector(".study dialog button.primary").click()')
  await expectPanel('Imported captions', 'Generate AI notes')
  await read('document.querySelector(".switch button:last-child").click()')
  await expectPanel('Remember the row order.', '01:12')
  const other = await context.newPage()
  await other.bringToFront()
  await expectPanel('Waiting for a video')
  await tab.bringToFront()
  await expectPanel('Matrices', 'abcdefghi12')
  await tab.evaluate(() => {
    history.pushState({}, '', '/watch?v=abcde123456')
    document.title = location.href
  })
  await expectPanel('abcde123456', 'Title unavailable')
  assert.doesNotMatch(await read(), /A matrix is a table/)
  await tab.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<ytd-player-error-message-renderer>Unavailable</ytd-player-error-message-renderer>')
  })
  await expectPanel('YouTube can’t play this video')
  await tab.evaluate(() => document.querySelector('ytd-player-error-message-renderer').remove())
  await context.setOffline(true)
  await read('document.querySelector(".study button.primary").click()')
  await expectPanel('network issue')
  await context.setOffline(false)
  await tab.evaluate(() => history.pushState({}, '', '/watch?v=bad'))
  await expectPanel('Pick a video')
  assert.doesNotMatch(await read(), /Matrices|abcdefghi12/)
})
