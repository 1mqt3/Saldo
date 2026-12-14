export type Kind = 'expense' | 'income'
export type Theme = 'dark' | 'light'
export type Period = 'day' | 'week' | 'month' | 'year'
export type Frequency = 'once' | 'weekly' | 'monthly' | 'yearly'

export const palette = ['#7590ff', '#48d9aa', '#ffb361', '#f583ad', '#ae92f9', '#5ecbfa', '#f7d365', '#ff836d'] as const

export const categoryIcons = [
  'basket', 'car', 'coffee', 'home', 'heart', 'shopping', 'game', 'wallet', 'gift', 'plane', 'book', 'paw',
  'repeat', 'trend', 'percent', 'medal', 'landmark', 'fuel', 'wifi', 'music', 'dumbbell', 'train', 'baby', 'wrench', 'film', 'laptop', 'pig',
  'phone', 'shirt', 'card', 'graduation', 'keys', 'banknote', 'utensils', 'briefcase', 'dot',
] as const
export type CategoryIcon = typeof categoryIcons[number]

export interface Category {
  id: string
  name: string
  color: string
  icon: CategoryIcon
  kind: Kind
}

export type CategoryDetails = Pick<Category, 'name' | 'color' | 'icon'>

export interface Entry {
  id: string
  kind: Kind
  cents: number
  categoryId: string
  date: string
  note: string
  createdAt: number
  ruleId?: string
}

export interface Rule {
  id: string
  kind: Kind
  cents: number
  categoryId: string
  note: string
  start: string
  frequency: Frequency
  nextIndex: number
  active: boolean
  subscription?: boolean
  manual?: boolean
  limit?: number
  completed?: number
}

export interface Ledger {
  entries: Entry[]
  categories: Category[]
  rules: Rule[]
  theme: Theme
}

const defaultCategories: Category[] = [
  { id: 'food', name: 'Продукты', color: palette[0], icon: 'basket', kind: 'expense' },
  { id: 'transport', name: 'Транспорт', color: palette[1], icon: 'car', kind: 'expense' },
  { id: 'cafes', name: 'Кафе и рестораны', color: palette[2], icon: 'coffee', kind: 'expense' },
  { id: 'housing', name: 'Жильё', color: palette[4], icon: 'home', kind: 'expense' },
  { id: 'health', name: 'Здоровье', color: palette[3], icon: 'heart', kind: 'expense' },
  { id: 'shopping', name: 'Покупки', color: palette[5], icon: 'shopping', kind: 'expense' },
  { id: 'leisure', name: 'Развлечения', color: palette[6], icon: 'game', kind: 'expense' },
  { id: 'mobile', name: 'Связь', color: palette[5], icon: 'phone', kind: 'expense' },
  { id: 'subscriptions', name: 'Подписки', color: palette[4], icon: 'repeat', kind: 'expense' },
  { id: 'clothing', name: 'Одежда', color: palette[7], icon: 'shirt', kind: 'expense' },
  { id: 'other-expense', name: 'Другое', color: '#a1a9bb', icon: 'dot', kind: 'expense' },
  { id: 'salary', name: 'Зарплата', color: palette[1], icon: 'wallet', kind: 'income' },
  { id: 'gifts', name: 'Подарки', color: palette[3], icon: 'gift', kind: 'income' },
  { id: 'side-job', name: 'Подработка', color: palette[5], icon: 'briefcase', kind: 'income' },
  { id: 'bonus', name: 'Премии', color: palette[6], icon: 'medal', kind: 'income' },
  { id: 'cashback', name: 'Кешбэк', color: palette[4], icon: 'percent', kind: 'income' },
  { id: 'interest', name: 'Проценты', color: palette[2], icon: 'trend', kind: 'income' },
  { id: 'other-income', name: 'Другое', color: palette[0], icon: 'dot', kind: 'income' },
]

export function newLedger(): Ledger {
  return { entries: [], rules: [], categories: defaultCategories.map(category => ({ ...category })), theme: 'dark' }
}

function categoryKey(kind: Kind, name: string) {
  return kind + ':' + name.trim().normalize().toLocaleLowerCase('ru')
}

export function addPlanCategories(ledger: Ledger) {
  const additions = ['mobile', 'subscriptions', 'clothing', 'side-job', 'bonus', 'cashback', 'interest']
  for (const item of defaultCategories) {
    if (!additions.includes(item.id) || ledger.categories.some(c => c.id === item.id ||
      categoryKey(c.kind, c.name) === categoryKey(item.kind, item.name))) continue
    const index = ledger.categories.findIndex(c => c.id === 'other-' + item.kind)
    ledger.categories.splice(index < 0 ? ledger.categories.length : index, 0, { ...item })
  }
}

function getCategory(ledger: Ledger, id: string) {
  const category = ledger.categories.find(item => item.id === id)
  if (!category) throw new Error('Эта категория уже удалена.')
  return category
}

export function saveCategory(ledger: Ledger, details: CategoryDetails, id?: string, newKind: Kind = 'expense') {
  const existing = id === undefined ? undefined : getCategory(ledger, id)
  const kind = existing?.kind ?? newKind
  const name = details.name.trim()
  if (!name) throw new Error('Введите название.')
  if (name.length > 32) throw new Error('Название должно содержать не более 32 символов.')
  const key = categoryKey(kind, name)
  if (ledger.categories.some(item => item.id !== id && categoryKey(item.kind, item.name) === key)) {
    throw new Error('Категория с таким названием уже есть.')
  }
  const changes = { name, color: details.color, icon: details.icon }
  if (existing) {
    Object.assign(existing, changes)
    return existing.id
  }
  const createdId = crypto.randomUUID()
  ledger.categories.push({ ...changes, id: createdId, kind })
  return createdId
}

export function categoryReplacement(ledger: Ledger, removed: Category) {
  const candidates = ledger.categories.filter(category => category.kind === removed.kind && category.id !== removed.id)
  const linked = ledger.entries.some(entry => entry.categoryId === removed.id) || ledger.rules.some(rule => rule.categoryId === removed.id)
  if (!linked && candidates.length) return null

  const fallbackId = `other-${removed.kind}`
  const fallbackKey = categoryKey(removed.kind, 'Другое')
  const unassignedKey = categoryKey(removed.kind, 'Без категории')
  const removingUnassigned = categoryKey(removed.kind, removed.name) === unassignedKey
  const existing = candidates.find(category => category.id === fallbackId)
    ?? candidates.find(category => categoryKey(category.kind, category.name) === fallbackKey)
    ?? candidates.find(category => categoryKey(category.kind, category.name) === unassignedKey)
    ?? (removingUnassigned ? candidates[0] : undefined)
  return { id: existing?.id, name: existing?.name ?? (removingUnassigned ? 'Другое' : 'Без категории'), linked }
}

export function deleteCategory(ledger: Ledger, id: string) {
  const removed = getCategory(ledger, id)
  const replacement = categoryReplacement(ledger, removed)
  ledger.categories = ledger.categories.filter(category => category.id !== id)
  if (!replacement) return

  const replacementId = replacement.id ?? crypto.randomUUID()
  if (!replacement.id) {
    ledger.categories.push({ id: replacementId, kind: removed.kind, name: replacement.name, color: '#a1a9bb', icon: 'dot' })
  }
  for (const entry of ledger.entries) if (entry.categoryId === id) entry.categoryId = replacementId
  for (const rule of ledger.rules) if (rule.categoryId === id) rule.categoryId = replacementId
}

const amountFormatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })
const monthFormatter = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' })
const dateFormatter = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' })
const backupFormat = 'saldo-finance'
const maxCents = 99_999_999_999

export function formatAmount(cents: number) {
  return amountFormatter.format(cents / 100)
}

export function money(cents: number) {
  return `${formatAmount(cents)} ₽`
}

export function parseAmount(value: string): number | null {
  const match = /^(\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,](\d{0,2}))?$/.exec(value.trim())
  if (!match) return null
  const cents = Number(match[1].replace(/\s/g, '')) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return validCents(cents) ? cents : null
}

function validCents(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= maxCents
}

export function dateKey(date = new Date()): string {
  return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

export function dateFromKey(key: string) {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day, 12)
}

function validDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '1900-01-01' && dateKey(dateFromKey(value)) === value
}

export function dateLabel(key: string) {
  return dateFormatter.format(dateFromKey(key))
}

export function monthLabel(key: string) {
  const label = monthFormatter.format(dateFromKey(key)).replace(/\sг\.$/, '')
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function offsetDay(key: string, days: number) {
  const date = dateFromKey(key)
  date.setDate(date.getDate() + days)
  return dateKey(date)
}

export function offsetMonth(key: string, months: number) {
  const date = dateFromKey(key)
  return dateKey(new Date(date.getFullYear(), date.getMonth() + months, 1, 12))
}

export function rangeFor(anchor: string, period: Period): [string, string] {
  const date = dateFromKey(anchor)
  if (period === 'day') return [anchor, offsetDay(anchor, 1)]
  if (period === 'week') {
    const start = offsetDay(anchor, -((date.getDay() + 6) % 7))
    return [start, offsetDay(start, 7)]
  }
  if (period === 'month') return [offsetMonth(anchor, 0), offsetMonth(anchor, 1)]
  return [dateKey(new Date(date.getFullYear(), 0, 1)), dateKey(new Date(date.getFullYear() + 1, 0, 1))]
}

export function shiftPeriod(anchor: string, period: Period, direction: number) {
  if (period === 'day') return offsetDay(anchor, direction)
  if (period === 'week') return offsetDay(anchor, direction * 7)
  return offsetMonth(anchor, direction * (period === 'month' ? 1 : 12))
}

export function periodLabel(anchor: string, period: Period) {
  if (period === 'month') return monthLabel(anchor)
  if (period === 'year') return anchor.slice(0, 4)
  if (period === 'day') return dateLabel(anchor) + ' ' + anchor.slice(0, 4)
  const [start, end] = rangeFor(anchor, period)
  return `${dateLabel(start)} — ${dateLabel(offsetDay(end, -1))}`
}

// Compare the opened form with the row read inside the write transaction.
export function unchangedIndex<T extends Entry | Rule>(rows: T[], original: T): number {
  const index = rows.findIndex(row => row.id === original.id)
  if (index < 0) throw new Error('Запись уже удалена.')
  const current = rows[index]
  const fields = new Set([...Object.keys(current), ...Object.keys(original)] as (keyof T)[])
  for (const field of fields) {
    if (current[field] !== original[field]) throw new Error('Запись изменилась в другом окне. Откройте её заново.')
  }
  return index
}

export function actualEntries(entries: Entry[], today: string) {
  return entries.filter(entry => entry.date <= today)
}

export function recentCategories(entries: Entry[]) {
  const latest: Partial<Record<Kind, Entry>> = {}
  for (const entry of entries) {
    const previous = latest[entry.kind]
    if (!previous || previous.createdAt < entry.createdAt) latest[entry.kind] = entry
  }
  return { income: latest.income?.categoryId, expense: latest.expense?.categoryId }
}

export function entriesInRange(entries: Entry[], range: [string, string]) {
  return entries.filter(entry => entry.date >= range[0] && entry.date < range[1])
}

export function totals(entries: Entry[]) {
  let income = 0
  let expense = 0
  for (const entry of entries) {
    if (entry.kind === 'income') income += entry.cents
    else expense += entry.cents
  }
  return { income, expense, balance: income - expense }
}

export function categoryTotals(entries: Entry[], categories: Category[]) {
  const amounts = new Map<string, number>()
  for (const entry of entries) {
    if (entry.kind === 'expense') amounts.set(entry.categoryId, (amounts.get(entry.categoryId) ?? 0) + entry.cents)
  }
  return categories
    .filter(category => amounts.has(category.id))
    .map(category => ({ ...category, cents: amounts.get(category.id)! }))
    .sort((a, b) => b.cents - a.cents)
}

export const frequencies: Record<Frequency, string> = {
  once: 'Один раз',
  weekly: 'Каждую неделю',
  monthly: 'Каждый месяц',
  yearly: 'Каждый год',
}

export function occurrence(rule: Pick<Rule, 'start' | 'frequency'>, index: number) {
  if (rule.frequency === 'once') return index === 0 ? rule.start : ''
  if (rule.frequency === 'weekly') return offsetDay(rule.start, index * 7)
  const start = dateFromKey(rule.start)
  const months = index * (rule.frequency === 'monthly' ? 1 : 12)
  const end = new Date(start.getFullYear(), start.getMonth() + months + 1, 0, 12)
  end.setDate(Math.min(start.getDate(), end.getDate()))
  return dateKey(end)
}

export function nextOccurrenceIndex(rule: Pick<Rule, 'start' | 'frequency'>, from: string) {
  let lower = 0
  let upper = 1
  function beforeStart(index: number) {
    const date = occurrence(rule, index)
    return validDate(date) && date < from
  }
  while (beforeStart(upper)) upper *= 2
  while (lower < upper) {
    const middle = Math.floor((lower + upper) / 2)
    if (beforeStart(middle)) lower = middle + 1
    else upper = middle
  }
  return lower
}

export function finished(rule: Rule) {
  return rule.limit !== undefined && (rule.completed ?? 0) >= rule.limit
}

export function awaitingPayment(rule: Rule, today: string) {
  const date = occurrence(rule, rule.nextIndex)
  return rule.active && rule.manual && !finished(rule) && validDate(date) && date <= today
}

function recordPayment(ledger: Ledger, rule: Rule, id: string, date: string, cents: number) {
  ledger.entries.push({
    id, date, ruleId: rule.id, kind: rule.kind, cents,
    categoryId: rule.categoryId, note: rule.note, createdAt: Date.now(),
  })
  if (rule.limit !== undefined) rule.completed = (rule.completed ?? 0) + 1
}

export function resolvePayment(ledger: Ledger, original: Rule, today: string, payment?: { cents: number; date: string }) {
  const rule = ledger.rules[unchangedIndex(ledger.rules, original)]
  if (!awaitingPayment(rule, today)) throw new Error('Платёж уже обработан или ещё не наступил.')
  const id = `recurring:${rule.id}:${occurrence(rule, rule.nextIndex)}`
  if (!payment && rule.frequency === 'once') throw new Error('Перенесите разовый платёж на другую дату.')
  if (payment) {
    if (!validDate(payment.date) || payment.date > today || !validCents(payment.cents)) throw new Error('Проверьте сумму и дату.')
    if (ledger.entries.some(entry => entry.id === id)) throw new Error('Эта запись уже есть в журнале.')
    recordPayment(ledger, rule, id, payment.date, payment.cents)
  }
  rule.nextIndex++
}

export function applyDueRules(ledger: Ledger, today: string): boolean {
  let changed = false
  let known: Set<string> | undefined
  for (const rule of ledger.rules) {
    if (!rule.active || finished(rule)) continue
    while (!finished(rule)) {
      const date = occurrence(rule, rule.nextIndex)
      if (!validDate(date) || date > today) break
      const id = `recurring:${rule.id}:${date}`
      known ??= new Set(ledger.entries.map(entry => entry.id))
      if (!known.has(id)) {
        if (rule.manual) break
        recordPayment(ledger, rule, id, date, rule.cents)
        known.add(id)
      }
      rule.nextIndex++
      changed = true
    }
  }
  return changed
}

export function createBackup(ledger: Ledger) {
  return JSON.stringify({ format: backupFormat, version: ledger.rules.some(r => r.manual || r.limit) ? 2 : 1, exportedAt: new Date().toISOString(), ledger }, null, 2)
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length <= max
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 160
}

function invalidBackup() {
  return new Error('Файл повреждён или имеет неподдерживаемый формат.')
}

function parseBackupJson(text: string): unknown {
  try { return JSON.parse(text.replace(/^\uFEFF/, '')) } catch { throw invalidBackup() }
}

export function readBackup(text: string): Ledger {
  return readBackupData(parseBackupJson(text))
}

function readBackupData(parsed: unknown): Ledger {
  const invalid = invalidBackup
  if (!record(parsed) || parsed.format !== backupFormat || (parsed.version !== 1 && parsed.version !== 2) || !record(parsed.ledger)) throw invalid()
  const { categories, entries, rules, theme } = parsed.ledger
  if (!Array.isArray(categories) || !Array.isArray(entries) || !Array.isArray(rules) || (theme !== 'dark' && theme !== 'light')) throw invalid()

  const categoryMap = new Map<string, Kind>()
  for (const category of categories) {
    if (!record(category) || !validId(category.id) || categoryMap.has(category.id) ||
      !validText(category.name, 32) || !category.name.trim() ||
      (category.kind !== 'expense' && category.kind !== 'income') ||
      typeof category.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(category.color) ||
      !categoryIcons.includes(category.icon as CategoryIcon)) throw invalid()
    categoryMap.set(category.id, category.kind)
  }
  if (![...categoryMap.values()].includes('income') || ![...categoryMap.values()].includes('expense')) throw invalid()

  const validOperation = (value: Record<string, unknown>) =>
    validCents(value.cents) && validText(value.note, 100) && typeof value.categoryId === 'string' &&
    (value.kind === 'income' || value.kind === 'expense') && categoryMap.get(value.categoryId) === value.kind

  const entryIds = new Set<string>()
  for (const entry of entries) {
    if (!record(entry) || !validId(entry.id) || entryIds.has(entry.id) || !validOperation(entry) || !validDate(entry.date) ||
      typeof entry.createdAt !== 'number' || !Number.isSafeInteger(entry.createdAt) || entry.createdAt < 0 ||
      (entry.ruleId !== undefined && !validId(entry.ruleId))) throw invalid()
    entryIds.add(entry.id)
  }
  const ruleIds = new Set<string>()
  for (const rule of rules) {
    if (!record(rule) || !validId(rule.id) || ruleIds.has(rule.id) || !validOperation(rule) ||
      !validDate(rule.start) || (rule.frequency !== 'once' && rule.frequency !== 'weekly' && rule.frequency !== 'monthly' && rule.frequency !== 'yearly') ||
      typeof rule.active !== 'boolean' || typeof rule.nextIndex !== 'number' ||
      !Number.isSafeInteger(rule.nextIndex) || rule.nextIndex < 0 || rule.nextIndex > 600_000) throw invalid()
    if (rule.frequency === 'once' && (rule.limit !== 1 || rule.nextIndex !== (rule.completed ?? 0))) throw invalid()
    if (rule.subscription !== undefined && (typeof rule.subscription !== 'boolean' || (rule.subscription && !rule.manual))) throw invalid()
    if (rule.manual !== undefined && typeof rule.manual !== 'boolean') throw invalid()
    if (rule.limit !== undefined && (typeof rule.limit !== 'number' || !Number.isInteger(rule.limit) || rule.limit < 1 || rule.limit > 999)) throw invalid()
    if (rule.completed !== undefined && (typeof rule.completed !== 'number' || !Number.isInteger(rule.completed) ||
      typeof rule.limit !== 'number' || rule.completed < 0 || rule.completed > rule.limit)) throw invalid()
    ruleIds.add(rule.id)
  }
  return { categories: categories as Category[], entries: entries as Entry[], rules: rules as Rule[], theme }
}

interface MoneyManagerEntry {
  id: string
  kind: Kind
  cents: number
  categoryName: string
  date: string
  note: string
}

export type DataImport =
  | { format: 'saldo'; ledger: Ledger }
  | { format: 'money-manager'; entries: MoneyManagerEntry[]; hasPictures: boolean }

export async function readImport(text: string): Promise<DataImport> {
  const parsed = parseBackupJson(text)
  if (!Array.isArray(parsed)) return { format: 'saldo', ledger: readBackupData(parsed) }
  if (!parsed.length) throw new Error('В файле нет операций.')

  const occurrences = new Map<string, number>()
  let hasPictures = false
  const rows = parsed.map((row: unknown, index) => {
    const invalid = (reason: string) => new Error(`MoneyManager, операция ${index + 1}. ${reason}`)
    if (!record(row) || typeof row.category !== 'string' ||
      typeof row.remark !== 'string' || typeof row.amount !== 'string' ||
      typeof row.currency !== 'string' || typeof row.type !== 'string' ||
      typeof row.account !== 'string' || !Array.isArray(row.pictures) || !validDate(row.date)) {
      throw invalid('Проверьте поля и дату в файле экспорта.')
    }
    const type = row.type.trim().toLocaleLowerCase('ru')
    const income = ['доходы', 'доход', 'income'].includes(type)
    if (!income && !['расходы', 'расход', 'expense'].includes(type)) {
      throw invalid('Поддерживаются доходы и расходы.')
    }
    if (row.currency.trim().toUpperCase() !== 'RUB') {
      throw invalid('Поддерживаются операции в рублях (RUB).')
    }
    const cents = parseAmount(row.amount)
    if (cents === null) throw invalid('Сумма должна быть положительной и содержать не более двух знаков после запятой.')

    const kind: Kind = income ? 'income' : 'expense'
    const categoryName = row.category.trim() || 'Другое'
    const account = row.account.trim()
    const note = [row.remark, account && `Счёт: ${account}`].filter(Boolean).join(' · ')
    if (categoryName.length > 32 || note.length > 100) {
      throw invalid('Название категории или заметка слишком длинные.')
    }
    hasPictures ||= row.pictures.length > 0

    const key = JSON.stringify([kind, row.date, cents, categoryKey(kind, categoryName), row.remark, account])
    const occurrence = (occurrences.get(key) ?? 0) + 1
    occurrences.set(key, occurrence)
    return { key, occurrence, kind, cents, categoryName, date: row.date, note }
  })

  const encoder = new TextEncoder()
  const entries = await Promise.all(rows.map(async ({ key, occurrence, ...entry }): Promise<MoneyManagerEntry> => {
    const digest = await crypto.subtle.digest('SHA-256', encoder.encode(key))
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
    return { ...entry, id: `money-manager:${hash}:${occurrence}` }
  }))
  return { format: 'money-manager', entries, hasPictures }
}

export function appendMoneyManagerEntries(ledger: Ledger, entries: MoneyManagerEntry[]) {
  const known = new Set(ledger.entries.map(entry => entry.id))
  const categories = new Map(ledger.categories.map(category => [categoryKey(category.kind, category.name), category]))
  const added: Entry[] = []
  const createdAt = Date.now()

  for (const { categoryName, ...entry } of entries) {
    if (known.has(entry.id)) continue
    const key = categoryKey(entry.kind, categoryName)
    let category = categories.get(key)
    if (!category) {
      category = {
        id: crypto.randomUUID(), kind: entry.kind, name: categoryName,
        color: palette[ledger.categories.length % palette.length], icon: entry.kind === 'income' ? 'wallet' : 'dot',
      }
      ledger.categories.push(category)
      categories.set(key, category)
    }
    const imported = { ...entry, categoryId: category.id, createdAt }
    ledger.entries.push(imported)
    added.push(imported)
    known.add(entry.id)
  }
  return added
}

// Arithmetic belongs only to the editor. Imported amounts remain strict.
export function calculateAmount(input: string): number | null {
  if (input.length > 80) return null
  const parts = input.split(/([+−-])/)
  let result = 0
  for (let i = 0; i < parts.length; i += 2) {
    const cents = parseAmount(parts[i])
    if (cents === null) return null
    result += i === 0 || parts[i - 1] === '+' ? cents : -cents
  }
  return validCents(result) ? result : null
}

export function upcomingExpenses(rules: Rule[], today: string) {
  const end = offsetMonth(today, 1)
  const payments: { rule: Rule; date: string }[] = []
  for (const rule of rules) {
    if (!rule.active || rule.kind !== 'expense') continue
    let index = Math.max(rule.nextIndex, nextOccurrenceIndex(rule, offsetDay(today, 1)))
    const remaining = rule.limit === undefined ? Infinity : rule.limit - (rule.completed ?? 0)
    for (let date = occurrence(rule, index); index - rule.nextIndex < remaining && validDate(date) && date < end; date = occurrence(rule, ++index)) {
      payments.push({ rule, date })
    }
  }
  return payments.sort((a, b) => a.date.localeCompare(b.date))
}

export function dailyAverage(expense: number, anchor: string, period: Period, today: string) {
  const [start, end] = rangeFor(anchor, period)
  const until = end > today ? offsetDay(today, 1) : end
  // ISO dates parse at UTC midnight, so daylight saving cannot change the day count.
  const days = (Date.parse(until) - Date.parse(start)) / 86400000
  return days > 0 ? Math.round(expense / days) : 0
}

export function expenseComparison(entries: Entry[], anchor: string, today: string) {
  const [start, end] = rangeFor(anchor, 'month')
  if (start <= '1900-01-01') return null
  const previous = offsetMonth(start, -1)
  const partial = end > offsetDay(today, 1)
  const days = Math.min(Number(today.slice(-2)), Number(offsetDay(start, -1).slice(-2)))
  const currentEnd = partial ? offsetDay(start, days) : end
  const previousEnd = partial ? offsetDay(previous, days) : start
  const current = totals(entriesInRange(entries, [start, currentEnd])).expense
  const before = totals(entriesInRange(entries, [previous, previousEnd])).expense
  return { before, current, previous, days: partial ? days : null }
}
