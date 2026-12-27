import assert from 'node:assert/strict'

async function until(check, label) {
  const deadline = Date.now() + 12000
  while (Date.now() < deadline) {
    if (await check()) return
    await new Promise((done) => setTimeout(done, 40))
  }
  throw new Error(`Acceptance timed out: ${label}`)
}

// Shared real-browser cases. The adapters use native pointer input in CDP/BiDi;
// calculations and persistence are inspected independently of rendered labels.
export async function runCalendarAcceptance(driver) {
  const e = driver.evaluate
  const log = (message) => console.log(`PASS: ${message}`)
  const click = (text) => e(`new Promise(resolve => { [...document.querySelectorAll('button')].find(button => button.textContent.trim() === ${JSON.stringify(text)}).click(); requestAnimationFrame(() => resolve()); })`)
  const saved = () => until(() => e('document.body.textContent.includes("Saved in this browser.")'), 'saved status')
  const snapshot = () => e(`new Promise((resolve, reject) => {
    const request = indexedDB.open('time2plan', 1);
    request.onsuccess = () => {
      const db = request.result, tx = db.transaction('activities', 'readonly');
      const records = tx.objectStore('activities').getAll();
      tx.oncomplete = () => { db.close(); resolve(records.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  })`)
  async function recordsMatch(check, label) {
    await until(async () => check(await snapshot()), label)
    await saved()
  }
  async function fill(selector, value) {
    await e(`{
      const input = document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }`)
  }
  async function date(value) {
    await fill('input[type=date]', value)
    await until(() => e(`document.querySelector('input[type=date]').value === ${JSON.stringify(value)}`), 'date picker')
  }
  async function fittedGrid() {
    await until(() => e(`(() => {
      const scroll = document.querySelector('.calendar-scroll');
      const header = document.querySelector('.weekday-headings').getBoundingClientRect().height;
      const day = document.querySelector('.day-column').clientHeight;
      return Math.abs((scroll.clientHeight - header) / day * 24 - 14) < 0.05;
    })()`), 'grid layout after form or viewport change')
  }
  async function point(value, minutes, fraction = 0.9) {
    return e(`(() => {
      const scroll = document.querySelector('.calendar-scroll');
      scroll.scrollIntoView({ block:'center' });
      const column = document.querySelector('.day-column[data-date="${value}"]');
      const scale = column.clientHeight / 1440;
      scroll.scrollTop = Math.max(0, ${minutes} * scale - 180);
      const viewport = scroll.getBoundingClientRect();
      let bounds = column.getBoundingClientRect();
      if (bounds.right > viewport.right) scroll.scrollLeft += bounds.right - viewport.right;
      if (bounds.left < viewport.left) scroll.scrollLeft -= viewport.left - bounds.left;
      bounds = column.getBoundingClientRect();
      const y = Math.round(bounds.top + ${minutes} * scale + 2);
      const candidates = [${fraction}, 0.02, 0.98, 0.5, 0.7, 0.3];
      const free = candidates.find(f => {
        const hit = document.elementFromPoint(Math.round(bounds.left + bounds.width*f),y);
        return hit?.closest('.day-column') === column && !hit.closest('button,.resize-handle');
      });
      if (free === undefined) throw new Error('No visible drag target outside activity names for ${value} at ${minutes}');
      return { x: Math.round(bounds.left + bounds.width * free), y };
    })()`)
  }
  async function drag(firstDate, start, lastDate, end) {
    await fittedGrid()
    const first = await point(firstDate, start)
    await driver.pointer('move', first)
    await driver.pointer('down', first)
    const last = await point(lastDate, end)
    await driver.pointer('move', { x: last.x - 1, y: last.y })
    await driver.pointer('move', last)
    await new Promise((done) => setTimeout(done, 30))
    await driver.pointer('up', last)
  }
  async function add(name, firstDate, start, lastDate, end) {
    await drag(firstDate, start, lastDate, end)
    await until(() => e('Boolean(document.querySelector("input[name=activityName]"))'), 'creation form')
    await fill('input[name=activityName]', name)
    await click('Add activity')
    await recordsMatch((records) => records.some((record) => record.name === name.trim()), `creation of ${name}`)
  }
  async function choose(name) {
    await e(`[...document.querySelectorAll('button.activity-name')].find(button => button.textContent.trim() === ${JSON.stringify(name)}).click()`)
    await until(() => e('Boolean(document.querySelector("input[name=editedName]"))'), 'selected activity')
    await fittedGrid()
  }
  async function resize(name, boundary, target) {
    await choose(name)
    const record = (await snapshot()).find((item) => item.name === name)
    await point(record.date, boundary === 'start' ? record.startMinutes : record.endMinutes)
    const first = await e(`(() => { const r = document.querySelector('.activity-selected .resize-${boundary}').getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; })()`)
    await driver.pointer('move', first)
    await driver.pointer('down', first)
    const last = await point(record.date, target)
    await driver.pointer('move', last)
    await driver.pointer('up', last)
    await recordsMatch((records) => records.find((item) => item.id === record.id)?.[`${boundary}Minutes`] === target, `resize ${boundary}`)
  }
  async function checkFile(text) {
    await e(`{
      const transfer = new DataTransfer();
      transfer.items.add(new File([${JSON.stringify(text)}], 'acceptance.json', { type:'application/json' }));
      const input = document.querySelector('input[name=backupFile]');
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles:true }));
    }`)
    await e('document.querySelector("input[name=backupFile]").form.requestSubmit()')
  }
  async function importRecords(records) {
    await checkFile(JSON.stringify({ format: 'time2plan', version: 1, activities: records }))
    await until(() => e(`document.body.textContent.includes('Valid backup: ${records.length} activities')`), 'valid backup')
    await click('Replace calendar')
    await until(() => e('document.body.textContent.includes("Calendar replaced and saved")'), 'import replacement')
    await recordsMatch((stored) => stored.length === records.length, 'imported snapshot')
  }

  await fittedGrid()
  assert.ok(await e(`(() => {
    const scroll = document.querySelector('.calendar-scroll');
    const day = document.querySelector('.day-column');
    return Math.abs(scroll.scrollTop - day.clientHeight * 8 / 24) < 1;
  })()`))
  assert.ok(await e(`(() => {
    const scroll = document.querySelector('.calendar-scroll');
    scroll.scrollTop = 0;
    const reachesMidnight = scroll.scrollTop === 0;
    scroll.scrollTop = scroll.scrollHeight;
    return reachesMidnight && scroll.scrollTop > document.querySelector('.day-column').clientHeight * 8 / 24;
  })()`))
  await date('2026-12-16')
  assert.ok(await e(`document.querySelector('.calendar-scroll').scrollTop > document.querySelector('.day-column').clientHeight * 8 / 24`))
  log('initial view starts at 08:00, scrolls earlier/later, and navigation preserves user scrolling')
  assert.equal(await e('document.querySelector(".weekday-headings time").dateTime'), '2026-12-14')
  await click('Previous Week')
  assert.equal(await e('document.querySelector(".weekday-headings time").dateTime'), '2026-12-07')
  await click('Next Week')
  await date('2027-01-01')
  assert.equal(await e('document.querySelector(".weekday-headings time").dateTime'), '2026-12-28')
  await click('Today')
  assert.ok(await e(`(() => {const d=new Date();const key=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');return Boolean(document.querySelector('.day-column[data-date="'+key+'"]'));})()`))
  await date('2026-12-14')
  assert.equal(await e('document.querySelectorAll(".day-column").length'), 7)
  for (const height of [900, 1080, 1800]) {
    await driver.viewport(1440, height)
    await until(() => e(`(() => {
      const scroll = document.querySelector('.calendar-scroll');
      const header = document.querySelector('.weekday-headings').getBoundingClientRect().height;
      const day = document.querySelector('.day-column').clientHeight;
      const visibleHours = (scroll.clientHeight - header) / day * 24;
      return Math.abs(visibleHours - 14) < 0.05 && scroll.scrollHeight > scroll.clientHeight;
    })()`), `fourteen visible hours at viewport height ${height}`)
  }
  log('Monday–Sunday navigation, Today, date picker, year boundary, and fourteen visible hours')

  await driver.viewport(390, 800)
  assert.ok(await e(`(() => {
    const scroll = document.querySelector('.calendar-scroll');
    scroll.scrollLeft = 200;
    const heading = document.querySelector('.weekday-headings').children[1].getBoundingClientRect();
    const column = document.querySelector('.day-column').getBoundingClientRect();
    return scroll.scrollWidth > scroll.clientWidth && scroll.scrollLeft > 0 && Math.abs(heading.left-column.left) < 1;
  })()`))
  await driver.viewport(1440, 1800)
  await e('document.querySelector(".calendar-scroll").scrollLeft = 0')
  log('a narrow desktop window scrolls horizontally with headings and columns aligned')

  await importRecords([
    { id: 'layout-a', name: 'Layout A', date: '2026-12-14', startMinutes: 480, endMinutes: 540 },
    { id: 'layout-b', name: 'Layout B', date: '2026-12-14', startMinutes: 510, endMinutes: 570 },
    { id: 'layout-c', name: 'Layout C', date: '2026-12-14', startMinutes: 540, endMinutes: 600 },
    { id: 'layout-d', name: 'Layout D', date: '2026-12-14', startMinutes: 600, endMinutes: 660 },
  ])
  await date('2026-12-14')
  assert.ok(await e(`(() => {
    const column = document.querySelector('.day-column[data-date="2026-12-14"]');
    const rects = ['Layout A', 'Layout B', 'Layout C', 'Layout D'].map(name =>
      [...column.querySelectorAll('.activity')].find(el => el.querySelector('button').textContent === name).getBoundingClientRect());
    const width = column.clientWidth;
    return rects.slice(0, 3).every(rect => Math.abs(rect.width - (width / 2 - 4)) < 1)
      && Math.abs(rects[3].width - (width - 4)) < 1
      && Math.abs(rects[0].left - rects[2].left) < 1
      && rects[0].right <= rects[1].left;
  })()`))
  await importRecords([])
  await date('2026-12-14')
  log('overlap chains share two lanes, reuse freed lanes, and adjacent separate entries use full width')

  await add('  Focus "学"  ', '2026-12-14', 540, '2026-12-14', 615)
  let records = await snapshot()
  assert.deepEqual(records.map(({ name, date, startMinutes, endMinutes }) => ({ name, date, startMinutes, endMinutes })), [
    { name: 'Focus "学"', date: '2026-12-14', startMinutes: 540, endMinutes: 630 },
  ])
  await add('Overlap', '2026-12-14', 555, '2026-12-14', 585)
  assert.equal((await snapshot()).length, 2)
  const beforeNewSelection = await snapshot()
  await choose('Focus "学"')
  await fill('input[name=editedName]', 'Unsubmitted rename')
  await drag('2026-12-14', 720, '2026-12-14', 750)
  assert.ok(await e('Boolean(document.querySelector("input[name=activityName]"))'))
  assert.equal(await e('document.querySelector("input[name=editedName]")'), null)
  assert.equal(await e('document.querySelectorAll(".activity-selected, .resize-handle, .activity-name[aria-pressed=true]").length'), 0)
  await click('Cancel')
  assert.equal(await e('document.querySelector("input[name=editedName]")'), null)
  assert.deepEqual(await snapshot(), beforeNewSelection)
  log('selecting new time clears the selected activity and rename draft without changing saved activities')
  await choose('Focus "学"')
  await fill('input[name=editedName]', 'Renamed')
  await click('Save name')
  await recordsMatch((items) => items.some((item) => item.name === 'Renamed') && items.some((item) => item.name === 'Overlap'), 'targeted rename')
  await fill('input[name=editedName]', ' 	 ')
  assert.ok(await e(`[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Save name').disabled`))
  await click('Discard edits')
  assert.equal(await e('document.querySelector("input[name=editedName]").value'), 'Renamed')
  log('real quarter-hour drag creation, free overlaps, Unicode names, targeted rename and validation')

  const beforeSaveFailure = await snapshot()
  await e(`window.__acceptanceOpen = indexedDB.open; indexedDB.open = () => {throw new Error('Acceptance save failure')}`)
  await fill('input[name=editedName]', 'Unsaved edit')
  await click('Save name')
  await until(() => e('document.body.textContent.includes("Changes are not saved.")'), 'save failure feedback')
  assert.equal(await e('document.body.textContent.includes("Saved in this browser.")'), false)
  await e('indexedDB.open = window.__acceptanceOpen; delete window.__acceptanceOpen')
  assert.deepEqual(await snapshot(), beforeSaveFailure)
  await click('Retry saving')
  await recordsMatch(items => items.some(item => item.name === 'Unsaved edit'), 'save retry')
  await choose('Unsaved edit')
  await fill('input[name=editedName]', 'Renamed')
  await click('Save name')
  await recordsMatch(items => items.some(item => item.name === 'Renamed'), 'restore test name')
  log('a failed autosave is visibly unsaved, preserves stored data, and recovers through Retry saving')

  await resize('Renamed', 'start', 510)
  await resize('Renamed', 'end', 660)
  const overlap = (await snapshot()).find((item) => item.name === 'Overlap')
  await choose('Renamed')
  await click('Erase')
  await drag('2026-12-14', 570, '2026-12-14', 585)
  await recordsMatch((items) => items.filter((item) => item.name === 'Renamed').length === 2, 'erase split')
  records = await snapshot()
  assert.deepEqual(records.find((item) => item.id === overlap.id), overlap)
  assert.deepEqual(records.filter((item) => item.name === 'Renamed').map((item) => [item.startMinutes, item.endMinutes]).sort((a,b)=>a[0]-b[0]), [[510,570],[600,660]])
  await choose('Overlap')
  await drag('2026-12-14', 555, '2026-12-14', 555)
  await recordsMatch((items) => items.find((item) => item.id === overlap.id)?.startMinutes === 570, 'erase edge trim')
  await choose('Overlap')
  await drag('2026-12-14', 570, '2026-12-14', 585)
  await recordsMatch((items) => !items.some((item) => item.id === overlap.id), 'erase full removal')
  log('real start/end resize and Erase trimming/splitting/removal preserve overlapping entries')

  await click('Add')
  await add('Across midnight', '2026-12-15', 1320, '2026-12-16', 45)
  assert.deepEqual((await snapshot()).filter((item) => item.name === 'Across midnight').map((item) => [item.date,item.startMinutes,item.endMinutes]).sort(), [
    ['2026-12-15',1320,1440], ['2026-12-16',0,60],
  ])
  await add('Reverse midnight', '2026-12-18', 45, '2026-12-17', 1320)
  assert.deepEqual((await snapshot()).filter(item => item.name === 'Reverse midnight').map(item => [item.date,item.startMinutes,item.endMinutes]).sort(), [
    ['2026-12-17',1320,1440], ['2026-12-18',0,60],
  ])
  await e('document.querySelector("input[type=checkbox]").click()')
  assert.equal(await e('document.querySelectorAll(".day-column").length'), 9)
  await add('Week boundary', '2026-12-20', 1380, '2026-12-21', 0)
  assert.equal((await snapshot()).filter(item => item.name === 'Week boundary').length, 2)
  await add('Reverse week boundary', '2026-12-21', 0, '2026-12-20', 1380)
  assert.deepEqual((await snapshot()).filter(item => item.name === 'Reverse week boundary').map(item => [item.date,item.startMinutes,item.endMinutes]).sort(), [
    ['2026-12-20',1380,1440], ['2026-12-21',0,15],
  ])
  await e('document.querySelector("input[type=checkbox]").click()')
  await click('Next Week')
  await until(() => e('document.body.textContent.includes("Week boundary")'), 'next-week entry visibility')
  log('cross-midnight gestures in both directions and Sunday–Monday creation across weeks')

  await date('2026-12-14')
  const beforeCancel = await snapshot()
  await drag('2026-12-14', 720, '2026-12-14', 750)
  await fill('input[name=activityName]', ' ')
  assert.ok(await e(`[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Add activity').disabled`))
  await click('Cancel')
  assert.deepEqual(await snapshot(), beforeCancel)
  await choose('Renamed')
  await point('2026-12-14', 510)
  const handle = await e(`(() => { const r=document.querySelector('.activity-selected .resize-start').getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2};})()`)
  await driver.pointer('move', handle)
  await driver.pointer('down', handle)
  await click('Next Week')
  await driver.pointer('up', handle)
  await date('2026-12-14')
  await add('After cancelled resize', '2026-12-14', 780, '2026-12-14', 795)
  assert.deepEqual((await snapshot()).filter((item) => item.name === 'Renamed'), beforeCancel.filter((item) => item.name === 'Renamed'))
  log('cancel/blank creation and navigation during an unfinished resize do not mutate activities')

  await date('0001-01-01')
  assert.ok(await e(`[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Previous Week').disabled`))
  await date('9999-12-31')
  assert.ok(await e(`[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Next Week').disabled`))
  assert.equal(await e('document.querySelectorAll(".unavailable-day").length'), 2)
  await date('2026-12-14')
  log('supported date limits cannot navigate or schedule into unexportable dates')

  const original = await snapshot()
  assert.equal(await e(`new Promise(resolve => {
    const request = indexedDB.open('time2plan', 1);
    request.onsuccess = () => {
      const db = request.result, tx = db.transaction('activities', 'readwrite'), store = tx.objectStore('activities');
      store.clear();
      const duplicate = { id:'duplicate', name:'Rollback probe', date:'2026-12-14', startMinutes:0, endMinutes:15 };
      store.add(duplicate); store.add(duplicate);
      tx.onabort = () => { db.close(); resolve(tx.error.name); };
      tx.oncomplete = () => { db.close(); resolve('unexpected commit'); };
    };
  })`), 'ConstraintError')
  assert.deepEqual(await snapshot(), original)
  await checkFile('{')
  await until(() => e('document.body.textContent.includes("Backup is not valid JSON")'), 'malformed backup rejection')
  assert.deepEqual(await snapshot(), original)
  await checkFile(JSON.stringify({ format:'time2plan',version:1,activities:[original[0],original[0]] }))
  await until(() => e('document.body.textContent.includes("Duplicate activity id")'), 'duplicate backup rejection')
  assert.deepEqual(await snapshot(), original)
  await e(`window.__acceptanceOpen = indexedDB.open; indexedDB.open = () => {throw new Error('Acceptance storage failure')}`)
  await checkFile(JSON.stringify({ format:'time2plan',version:1,activities:[] }))
  await until(() => e('document.body.textContent.includes("Valid backup: 0 activities")'), 'empty backup validation')
  await click('Replace calendar')
  await until(() => e('document.body.textContent.includes("Acceptance storage failure")'), 'failed import feedback')
  assert.ok(await e('document.querySelectorAll("button.activity-name").length > 0'))
  await e('indexedDB.open = window.__acceptanceOpen; delete window.__acceptanceOpen')
  assert.deepEqual(await snapshot(), original)
  await click('Replace calendar')
  await recordsMatch((items) => items.length === 0, 'empty import retry')
  await driver.reload()
  await until(() => e('document.body.textContent.includes("Saved in this browser.")'), 'reload after empty replacement')
  assert.equal((await snapshot()).length, 0)
  log('invalid/duplicate backups and failed replacement preserve data; retry and empty replacement persist')

  // Leave the isolated browser empty for the separate offline/update scenarios.
  await importRecords([])
}
