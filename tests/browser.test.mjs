import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { preview } from 'vite'

let browser, server, url
before(async () => {
  server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
  url = server.resolvedUrls.local[0]
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
})
after(async () => {
  await browser?.close()
  await server?.close()
})

async function mobile(t, route = 'overview') {
  const context = await browser.newContext({
    viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true, timezoneId: 'UTC',
  })
  t.after(() => context.close())
  context.setDefaultTimeout(10000)
  await context.clock.setFixedTime(new Date('2026-12-14T12:00Z'))
  const page = await context.newPage()
  await page.goto(url + '#' + route)
  await page.waitForSelector('.page-content')
  return page
}

async function add(page, amount) {
  await page.click('.mobile-add')
  await page.fill('#operation-amount', amount)
  await page.click('.form-submit')
  await page.waitForSelector('dialog', { state: 'detached' })
}

async function upload(page, data) {
  await page.setInputFiles('input[type=file]', {
    name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  })
  return page.innerText('.confirm-copy')
}

async function confirm(page) {
  await page.click('.confirm-actions button:last-child')
  await page.waitForSelector('dialog', { state: 'detached' })
}

async function balance(page) {
  return (await page.innerText('.balance-amount')).replace(/\s/g, '')
}

test('офлайн сохраняется сумма и отклоняется устаревшая правка из второй вкладки', async t => {
  const page = await mobile(t)
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  await page.context().setOffline(true)
  await page.reload()
  await add(page, '100,05')
  const other = await page.context().newPage()
  await other.goto(url)
  for (const tab of [page, other]) await tab.click('.entry-amount')
  await page.fill('#operation-amount', '200,15')
  await page.click('.form-submit')
  await page.waitForSelector('dialog', { state: 'detached' })
  await other.fill('input[placeholder="Необязательно"]', 'Кофе')
  await other.click('.form-submit')
  assert.match(await other.innerText('.form-error'), /изменилась/)
  await other.reload()
  assert.equal(await balance(other), '-200,15₽')
  assert.equal(await other.evaluate(() => document.body.scrollWidth), 320)
})

test('возврат журнала после восстановления доступен и после перезапуска', async t => {
  const page = await mobile(t)
  await add(page, '125')
  await page.goto(url + '#settings')
  const copy = { format: 'saldo-finance', version: 1, ledger: {
    categories: [
      { id: 'food', kind: 'expense', name: 'Еда', icon: 'basket', color: '#7590ff' },
      { id: 'salary', kind: 'income', name: 'Доход', icon: 'wallet', color: '#48d9aa' },
    ], entries: [], rules: [], theme: 'light',
  } }
  assert.match(await upload(page, copy), /Операций в журнале: 1. В копии: 0/)
  await confirm(page)
  await page.goto(url)
  assert.equal(await balance(page), '0₽')
  await page.goto(url + '#settings')
  await page.reload()
  await page.getByText('Вернуть данные до восстановления').click()
  await confirm(page)
  await page.goto(url)
  assert.equal(await balance(page), '-125₽')
})

test('импорт предупреждает о будущих датах и совпадениях, итоги меняются в день операции', async t => {
  const page = await mobile(t, 'settings')
  const rows = [{ category: 'Продукты', remark: '', account: '', pictures: [],
    type: 'expense', currency: 'RUB', amount: '100,45', date: '2026-12-15' }]
  assert.match(await upload(page, rows), /Будущих операций: 1/)
  await confirm(page)
  assert.match(await upload(page, rows), /Добавится операций: 0. Будет пропущено совпадений: 1/)
  await page.click('.close-button')
  await page.goto(url + '#stats')
  assert.match(await page.innerText('.net-panel'), /0 операций/)
  await page.goto(url)
  assert.equal(await balance(page), '0₽')
  await page.context().clock.setFixedTime(new Date('2026-12-15T00:01Z'))
  await page.reload()
  assert.equal(await balance(page), '-100,45₽')
})

test('массовое начисление требует подтверждения, изменение расписания защищено', async t => {
  const page = await mobile(t, 'recurring')
  await page.click('.add-rule')
  await page.fill('#operation-amount', '10')
  await page.fill('input[type=date]', '2026-10-14')
  await page.click('.form-submit')
  assert.match(await page.innerText('.confirm-copy'), /операций: 3.*30/)
  await page.click('.confirm-actions .secondary')
  assert.equal(await page.inputValue('#operation-amount'), '10')
  await page.click('.form-submit')
  await confirm(page)
  const other = await page.context().newPage()
  await other.goto(url + '#recurring')
  await other.click('.rule-row .item-row')
  await page.click('.switch')
  await page.waitForSelector('.switch[aria-checked=false]')
  await other.fill('#operation-amount', '20')
  await other.click('.form-submit')
  assert.match(await other.innerText('.form-error'), /изменилась/)
  await page.goto(url)
  assert.equal(await balance(page), '-30₽')
})

test('неверная группировка суммы отклоняется, перенос в другой месяц сохраняет баланс', async t => {
  const page = await mobile(t)
  await page.click('.mobile-add')
  await page.fill('#operation-amount', '1 2')
  await page.click('.form-submit')
  await page.waitForSelector('.form-error')
  await page.fill('#operation-amount', '1 200,50')
  await page.click('.form-submit')
  await page.click('.entry-amount')
  await page.fill('input[type=date]', '2026-11-30')
  await page.click('.form-submit')
  await page.getByText(/Операция перенесена: Ноябрь 2026/).waitFor()
  assert.equal(await balance(page), '-1200,5₽')
  assert.equal(await page.locator('.entry-amount').count(), 0)
})

if (process.env.SALDO_BENCH === '1') {
  for (const size of [1000, 10000, 50000]) {
    test(`обзор и запись при ${size} операциях`, async t => {
      const page = await mobile(t)
      await page.waitForFunction(() => navigator.serviceWorker.controller)
      await page.evaluate(size => new Promise((resolve, reject) => {
        const open = indexedDB.open('saldo-finance')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const transaction = open.result.transaction('finance', 'readwrite')
          const store = transaction.objectStore('finance')
          const request = store.get('ledger')
          request.onsuccess = () => {
            const ledger = request.result
            ledger.entries = Array.from({ length: size }, (_, i) => ({
              id: String(i), kind: 'expense', cents: 100, categoryId: 'food', note: '',
              date: new Date(Date.UTC(2026, 11, 14 - i % 1825)).toISOString().slice(0, 10), createdAt: i,
            }))
            store.put(ledger, 'ledger')
          }
          transaction.oncomplete = () => { open.result.close(); resolve() }
          transaction.onabort = () => reject(transaction.error)
        }
      }), size)
      const times = []
      for (let run = 0; run < 3; run++) {
        const start = performance.now()
        await page.reload()
        assert.equal(await balance(page), `-${size + run}₽`)
        const loaded = performance.now()
        await page.click('.mobile-add')
        await page.fill('#operation-amount', '1')
        const save = performance.now()
        await page.locator('.form-submit').evaluate(button => button.click())
        await page.waitForFunction(total => document.querySelector('.balance-amount').textContent.replace(/\s/g, '') === total, `-${size + run + 1}₽`)
        times.push({ reloadMs: Math.round(loaded - start), saveMs: Math.round(performance.now() - save) })
      }
      t.diagnostic(JSON.stringify(times))
    })
  }
}

test('обзор прошлого месяца, быстрый переход, поиск и итоги за день', async t => {
  const page = await mobile(t)
  await page.context().clock.setFixedTime(new Date('2026-12-01T10:00Z'))
  await page.reload()
  await page.click('.mobile-add')
  await page.fill('#operation-amount', '250')
  await page.getByText('Вчера', { exact: true }).click()
  await page.getByText('Дата и заметка').click()
  assert.equal(await page.inputValue('input[type=date]'), '2026-11-30')
  await page.fill('input[placeholder="Необязательно"]', 'Булочная')
  await page.click('.form-submit')
  await page.waitForSelector('.jump-now')
  await page.click('.jump-now')
  await add(page, '100')
  assert.equal(await balance(page), '-350₽')
  await page.click('[aria-label="Предыдущий период"]')
  await page.waitForSelector('.jump-now')
  assert.equal(await balance(page), '-250₽')
  assert.match(await page.innerText('#balance-heading'), /30 ноября/)
  await page.click('.flow-link:has(.expense)')
  await page.fill('.search-box input', 'БУЛОЧ')
  assert.match(await page.innerText('.entry-date'), /-250/)
  await page.fill('.search-box input', 'нет совпадений')
  await page.getByText('Ничего не найдено').waitFor()
  await page.click('.search-box button')
  assert.match(await page.innerText('.result-line'), /-250/)
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 320)
})

test('калькулятор, повтор с подтверждением, удаление и отмена', async t => {
  const page = await mobile(t)
  await add(page, '100+25−10')
  assert.equal(await balance(page), '-115₽')
  await page.click('.entry-amount')
  await page.getByText('Повторить', { exact: true }).click()
  assert.equal(await page.inputValue('#operation-amount'), '115')
  await page.click('.form-submit')
  await page.waitForSelector('dialog', { state: 'detached' })
  assert.equal(await balance(page), '-230₽')
  await page.click('.entry-amount')
  await page.click('.delete-button')
  await confirm(page)
  assert.equal(await balance(page), '-115₽')
  await page.click('.toast button')
  await page.waitForSelector('.entry-list li:nth-child(2)')
  await page.reload()
  assert.equal(await balance(page), '-230₽')
})

test('быстрый месяц, детализация, режим скрытия и дневная копия', async t => {
  const page = await mobile(t)
  await add(page, '154')
  await page.click('.pick-month')
  await page.selectOption('.year-select', '2025')
  await page.getByText('Май', { exact: true }).click()
  await page.waitForSelector('.jump-now')
  assert.equal(await balance(page), '0₽')
  await page.click('.jump-now')
  await page.click('.privacy')
  await page.reload()
  assert.equal(await balance(page), '••••')
  await page.goto(url + '#stats')
  await page.click('.chart-legend button')
  assert.doesNotMatch(await page.innerText('body'), /154/)
  await page.click('.close-button')
  await page.goto(url)
  await page.click('.privacy')
  assert.equal(await balance(page), '-154₽')
  await page.goto(url + '#settings')
  await page.click('.local-days summary')
  await page.click('.local-days button')
  assert.match(await page.innerText('.confirm-copy'), /В копии: 1/)
})

test('настройки на узком экране, смена темы, категории и расписание', async t => {
  const page = await mobile(t, 'settings')
  await page.locator('.theme-picker [aria-label="Светлая тема"]').click()
  await page.waitForSelector('html[data-theme=light]')
  await page.reload()
  await page.waitForSelector('.theme-picker [aria-label="Светлая тема"][aria-pressed=true]')
  for (const name of ['Категории расходов', 'Категории доходов']) {
    await page.getByText(name, { exact: true }).click()
    await page.locator('.settings-category').first().click()
    await page.waitForSelector('input[maxlength="32"]')
    await page.click('.close-button')
    await page.click('.close-button')
  }
  await page.click('.new-category')
  await page.fill('input[maxlength="32"]', 'Книги')
  await page.click('.form-submit')
  await page.waitForSelector('dialog', { state: 'detached' })
  await page.getByText('Категории расходов', { exact: true }).click()
  await page.getByText('Книги', { exact: true }).waitFor()
  await page.click('.close-button')
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 320)
  await page.locator('.preferences').getByText('Регулярные платежи', { exact: true }).click()
  await page.waitForSelector('.add-rule')
})

test('создание и переименование дохода из списка, поиск по расходам', async t => {
  const page = await mobile(t, 'settings')
  await page.getByText('Категории расходов', { exact: true }).click()
  await page.click('.add-category')
  await page.fill('input[maxlength="32"]', 'Книги')
  await page.click('.form-submit')
  await page.fill('.category-manager input[type=search]', 'книг')
  assert.equal(await page.locator('.settings-category').count(), 1)
  await page.click('.category-manager .segmented button:last-child')
  await page.click('.add-category')
  await page.fill('input[maxlength="32"]', 'Фриланс')
  await page.click('.form-submit')
  await page.getByText('Фриланс', { exact: true }).click()
  await page.fill('input[maxlength="32"]', 'Заказы')
  await page.click('.form-submit')
  await page.getByText('Заказы', { exact: true }).waitFor()
  await page.reload()
  await page.getByText('Категории доходов', { exact: true }).click()
  await page.getByText('Заказы', { exact: true }).waitFor()
})

test('быстрое добавление категории сохраняет черновик и автоматически выбирает доход', async t => {
  const page = await mobile(t)
  await page.click('.mobile-add')
  await page.click('dialog .segmented button:last-child')
  await page.fill('#operation-amount', '250+50')
  await page.getByText('Вчера', { exact: true }).click()
  await page.getByText('Дата и заметка').click()
  await page.fill('input[placeholder="Необязательно"]', 'Проект')
  await page.click('.add-inline')
  await page.click('.close-button')
  assert.equal(await page.inputValue('#operation-amount'), '250+50')
  await page.click('.add-inline')
  await page.fill('input[maxlength="32"]', 'Премия за проект')
  await page.click('.form-submit')
  await page.waitForSelector('#operation-amount')
  assert.equal(await page.inputValue('input[type=date]'), '2026-12-13')
  assert.equal(await page.inputValue('input[placeholder="Необязательно"]'), 'Проект')
  assert.equal(await page.innerText('.category-option input:checked + span'), 'Премия за проект')
  await page.click('.form-submit')
  await page.waitForSelector('.entry-amount')
  assert.equal(await balance(page), '300₽')
})

test('разовый долг можно перенести и записать ровно один раз', async t => {
  const page = await mobile(t, 'recurring')
  await page.click('.add-once')
  await page.fill('#operation-amount', '500')
  await page.click('.form-submit')
  await page.click('.answer-plan')
  await page.click('.decision details:last-of-type summary')
  await page.fill('.decision details:last-of-type input', '2026-12-15')
  await page.click('.decision .secondary')
  await page.waitForSelector('dialog', { state: 'detached' })
  await page.goto(url)
  assert.equal(await balance(page), '0₽')
  assert.equal(await page.locator('.due-banner').count(), 0)
  await page.context().clock.setFixedTime(new Date('2026-12-15T12:00Z'))
  await page.reload()
  await page.click('.due-banner')
  await page.click('.decision .primary')
  await page.waitForSelector('dialog', { state: 'detached' })
  await page.reload()
  assert.equal(await balance(page), '-500₽')
  assert.equal(await page.locator('.due-banner').count(), 0)
})

test('пропуск подписки не меняет баланс, вопрос возвращается через месяц', async t => {
  const page = await mobile(t, 'recurring')
  await page.click('.add-rule')
  await page.fill('#operation-amount', '100')
  await page.selectOption('.plan-mode select', 'subscription')
  await page.click('.form-submit')
  await page.click('.answer-plan')
  await page.click('.decision .secondary')
  await page.waitForSelector('dialog', { state: 'detached' })
  await page.goto(url)
  assert.equal(await balance(page), '0₽')
  assert.equal(await page.locator('.due-banner').count(), 0)
  await page.context().clock.setFixedTime(new Date('2027-01-14T12:00Z'))
  await page.reload()
  assert.match(await page.innerText('.due-banner'), /Продлеваем подписку/)
})
