import test from 'node:test'
import assert from 'node:assert/strict'
import { applyDueRules, newLedger, upcomingExpenses, resolvePayment, awaitingPayment, finished, createBackup, readBackup, addPlanCategories } from '../src/model.ts'
import type { Rule } from '../src/model.ts'
import { reminderDays } from '../src/reminders.ts'

function plan(options: Partial<Rule> = {}) {
  const ledger = newLedger()
  ledger.rules.push({ id: 'p', start: '2024-01-31', frequency: 'monthly', active: true, nextIndex: 0,
    kind: 'expense', cents: 10000, categoryId: 'subscriptions', note: '', ...options })
  return ledger
}

test('три взноса, включая февраль, без четвёртого даже после восстановления', () => {
  const ledger = plan({ limit: 3 })
  applyDueRules(ledger, '2024-02-29')
  assert.equal(upcomingExpenses(ledger.rules, '2024-03-01').length, 1)
  const copy = readBackup(createBackup(ledger))
  applyDueRules(copy, '2027-01-01')
  assert.deepEqual(copy.entries.map(e => e.date), ['2024-01-31','2024-02-29','2024-03-31'])
  assert.ok(finished(copy.rules[0]))
  assert.equal(upcomingExpenses(copy.rules, '2024-04-01').length, 0)
  assert.equal(applyDueRules(copy,'2027-01-02'), false)
})

test('подписка ждёт подтверждения, пропуск не уменьшает число взносов, сумма меняется разово', () => {
  const ledger = plan({ manual: true, subscription: true, limit: 2 })
  const rule = ledger.rules[0]
  const today = '2024-05-01'
  assert.equal(applyDueRules(ledger, today), false)
  assert.equal(ledger.entries.length, 0)
  assert.ok(awaitingPayment(rule,today))
  const stale = { ...rule }
  resolvePayment(ledger, rule, today)
  assert.throws(() => resolvePayment(ledger, stale, today), /изменилась/)
  resolvePayment(ledger, rule, today, { cents: 9000, date: '2024-03-01' })
  assert.equal(rule.cents, 10000)
  assert.equal(rule.completed, 1)
  resolvePayment(ledger, rule, today, { cents: 10000, date: '2024-03-31' })
  assert.equal(ledger.entries.length, 2)
  assert.equal(awaitingPayment(rule,today), false)
})

test('разовый долг переживает опоздание и записывается только один раз', () => {
  const ledger = plan({ manual: true, frequency: 'once', limit: 1 })
  assert.equal(upcomingExpenses(ledger.rules, '2024-01-02').length, 1)
  const rule = ledger.rules[0]
  assert.equal(awaitingPayment(rule, '2024-01-30'), false)
  assert.ok(awaitingPayment(rule, '2024-02-01'))
  resolvePayment(ledger, rule, '2024-02-02', { cents: 10000, date: '2024-02-02' })
  const copy = readBackup(createBackup(ledger))
  assert.equal(applyDueRules(copy, '2025-01-01'), false)
  assert.equal(copy.entries.length, 1)
  assert.deepEqual(reminderDays(copy.rules), [])
})

test('системное напоминание одно на дату, без имён и сумм, только для активных ручных платежей', () => {
  const [rule] = plan({ manual: true }).rules
  const days = reminderDays([rule, rule, { ...rule, active: false, start: '2024-02-01' },
    { ...rule, manual: false, start: '2024-02-02' }], new Date(2024,0,1))
  assert.deepEqual(days, [{ id: 20240131, at: new Date(2024,0,31,9) }])
})

test('отклоняются неверные лимиты, версия 1 поддерживается', () => {
  for (const options of [{ limit: 0 }, { limit: 1, completed: 2 }, { limit: 1.5 }, { subscription: true }]) {
    assert.throws(() => readBackup(createBackup(plan(options))))
  }
  const legacy = plan()
  assert.equal(JSON.parse(createBackup(legacy)).version, 1)
  assert.deepEqual(readBackup(createBackup(legacy)), legacy)
})

test('переход на новые категории сохраняет пользовательские имена и не создаёт дубликаты', () => {
  const ledger = newLedger()
  ledger.categories = ledger.categories.filter(c => !['subscriptions', 'side-job'].includes(c.id))
  ledger.categories[0].name = 'подписки'
  addPlanCategories(ledger)
  addPlanCategories(ledger)
  assert.equal(ledger.categories.filter(c => c.name.toLowerCase() === 'подписки').length, 1)
  assert.equal(ledger.categories.filter(c => c.id === 'side-job').length, 1)
})

test('обновление базы v2 сохраняет старую запись и пользовательское название', async () => {
  await import('fake-indexeddb/auto')
  const { updateLedger } = await import('../src/storage.ts')
  const old = newLedger()
  old.categories = old.categories.filter(category => category.id !== 'mobile')
  old.categories[0].name = 'Супермаркет'
  old.entries.push({ id: 'existing', categoryId: old.categories[0].id, kind: 'expense',
    cents: 10050, date: '2026-10-10', note: '', createdAt: 1 })
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('saldo-finance', 2)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('backups')
      request.result.createObjectStore('finance').put(old, 'ledger')
    }
    request.onsuccess = () => { request.result.close(); resolve() }
    request.onerror = () => reject(request.error)
  })
  const migrated = await updateLedger()
  assert.deepEqual(migrated.entries, old.entries)
  assert.equal(migrated.categories[0].name, 'Супермаркет')
  assert.equal(migrated.categories.filter(category => category.id === 'mobile').length, 1)
  await updateLedger(ledger => { ledger.categories = ledger.categories.filter(category => category.id !== 'mobile') })
  assert.deepEqual(await updateLedger(), old)
})
