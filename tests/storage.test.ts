import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import test from 'node:test'
import { newLedger } from '../src/model.ts'
import { dailyBackups, readDailyBackup, hasRestoreBackup, readRestoreBackup, updateLedger } from '../src/storage.ts'

test('IndexedDB сохраняет конкурентные изменения и откатывает сбой атомарно', async () => {
  await updateLedger(() => newLedger())
  await Promise.all(Array.from({ length: 8 }, (_, index) => updateLedger(ledger => {
    ledger.entries.push({
      id: `entry-${index}`, categoryId: 'food', kind: 'expense', date: '2026-11-01',
      cents: index + 1, note: '', createdAt: Date.now(),
    })
  })))
  await assert.rejects(updateLedger(ledger => { ledger.entries = []; throw new Error('Проверка отката') }), /Проверка отката/)
  assert.equal((await updateLedger()).entries.length, 8)
})

test('восстановление заменяет данные и применяет регулярные платежи ровно один раз', async () => {
  const restored = newLedger()
  restored.theme = 'light'
  restored.rules.push({
    id: 'test', kind: 'expense', cents: 17900, note: 'Сервис', categoryId: 'leisure',
    start: '2026-10-31', frequency: 'monthly', active: true, nextIndex: 0,
  })
  const today = '2026-11-30'
  const saved = await updateLedger(() => restored, today)
  assert.deepEqual(saved.entries.map(entry => entry.date), ['2026-10-31', '2026-11-30'])
  const [first, second] = await Promise.all([updateLedger(undefined, today), updateLedger(undefined, today)])
  assert.deepEqual(first, second)
  assert.equal(first.rules[0].nextIndex, 2)
  assert.equal(first.theme, 'light')
})

test('снимок перед восстановлением можно вернуть, устаревшее подтверждение отклоняется', async () => {
  const original = await updateLedger(() => newLedger())
  const backup = newLedger()
  backup.theme = 'light'
  const restored = await updateLedger({ restore: backup, expected: original })
  assert.equal(await hasRestoreBackup(), true)
  assert.deepEqual(await readRestoreBackup(), original)
  await assert.rejects(updateLedger({ restore: original, expected: original }), /Журнал изменился/)
  assert.deepEqual(await updateLedger(), restored)
  assert.deepEqual(await readRestoreBackup(), original)
  const undo = await updateLedger({ restore: (await readRestoreBackup())!, expected: restored })
  assert.deepEqual(undo, original)
  assert.deepEqual(await readRestoreBackup(), restored)
})

test('ошибка записи снимка или журнала откатывает обе записи', async t => {
  const original = await updateLedger(() => newLedger())
  const backup = newLedger()
  backup.theme = 'light'
  const current = await updateLedger({ restore: backup, expected: original })
  const put = IDBObjectStore.prototype.put
  for (const store of ['backups', 'finance']) {
    const mock = t.mock.method(IDBObjectStore.prototype, 'put', function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
      if (this.name === store) throw new DOMException('Место закончилось', 'QuotaExceededError')
      return put.apply(this, args)
    })
    await assert.rejects(updateLedger({ restore: original, expected: current }), { name: 'QuotaExceededError' })
    mock.mock.restore()
    assert.deepEqual(await updateLedger(), current)
    assert.deepEqual(await readRestoreBackup(), original)
  }
})

test('дневные снимки не перезаписываются, хранятся три дня использования', async () => {
  const ledger = newLedger()
  ledger.entries.push({ id: 'one', date: '2026-12-01', cents: 100, kind: 'expense', categoryId: 'food', note: '', createdAt: 1 })
  await dailyBackups(ledger, '2026-12-01')
  ledger.entries[0].cents = 200
  await dailyBackups(ledger, '2026-12-01')
  assert.equal((await readDailyBackup('2026-12-01'))?.entries[0].cents, 100)
  await dailyBackups(ledger, '2026-12-02')
  await dailyBackups(ledger, '2026-12-05')
  assert.deepEqual(await dailyBackups(ledger, '2026-12-06'), ['2026-12-06','2026-12-05','2026-12-02'])
  assert.equal(await readDailyBackup('2026-12-01'), null)
})
