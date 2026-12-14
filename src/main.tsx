import { App as NativeApp } from '@capacitor/app'
import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, ReactNode } from 'react'
import {
  ArrowDownToLine, ArrowUpFromLine, ChartPie, ChevronRight, CircleHelp,
  Clock3, House, LayoutGrid, LockKeyhole, Moon, MoreHorizontal, History, Plus, ReceiptText, RefreshCw, Repeat2,
  Settings2, Smartphone, Sun, ArrowUpRight, ArrowDownLeft, Wallet, Eye, EyeOff, Search, X, CalendarCheck, Trash2,
} from 'lucide-react'
import {
  awaitingPayment, finished, resolvePayment, actualEntries, appendMoneyManagerEntries, categoryReplacement, createBackup, dateKey, dateLabel, deleteCategory, entriesInRange, frequencies,
  money as rubles, expenseComparison, dailyAverage, upcomingExpenses, monthLabel, nextOccurrenceIndex, occurrence, offsetDay, offsetMonth, periodLabel, rangeFor,
  readBackup, readImport, recentCategories, saveCategory, shiftPeriod, totals, unchangedIndex,
} from './model.ts'
import type { Category, CategoryDetails, DataImport, Entry, Kind, Ledger, Period, Rule } from './model.ts'
import { dailyBackups, readDailyBackup, hasRestoreBackup, readMigrationBackup, readRestoreBackup, updateLedger, type LedgerChange } from './storage.ts'
import { checkAndroidUpdate, isAndroid, saldoAndroid, setAndroidBarStyle } from './android.ts'
import type { AndroidInfo } from './android.ts'
import type { AndroidRelease } from './android-release.ts'
import {
  CategoryBadge, CategoryEditor, CategorySettingsList, Choice, Confirm, Dialog, Empty, EntryList, Flow, OperationEditor,
  PaymentDecision, MonthPicker, MoneyDisplay, Pager, SpendingChart, SpendingSummary, BalanceLine, useInstallPrompt,
} from './ui.tsx'
import type { OperationDraft } from './ui.tsx'
import '@fontsource-variable/manrope/wght.css'
import './style.css'
import { enableReminders, listenToReminders, syncReminders } from './reminders.ts'

type View = 'overview' | 'history' | 'stats' | 'recurring' | 'settings'
type Modal =
  | { type: 'entry'; entry?: Entry; copy?: Entry }
  | { type: 'pick-month'; stats: boolean }
  | { type: 'breakdown'; id: string }
  | { type: 'rule'; rule?: Rule; once?: boolean }
  | { type: 'decision'; rule: Rule }
  | { type: 'category'; category?: Category; fromList?: Kind }
  | { type: 'manage-categories'; kind: Kind }
  | { type: 'delete-category'; category: Category }
  | { type: 'delete-entry'; entry: Entry }
  | { type: 'delete-rule'; rule: Rule }
  | { type: 'import'; data: DataImport; expected: Ledger }
  | { type: 'android-update'; release: AndroidRelease }
  | { type: 'install' }

const views = {
  overview: { title: 'Обзор', icon: LayoutGrid },
  history: { title: 'Операции', icon: ReceiptText },
  stats: { title: 'Статистика', icon: ChartPie },
  recurring: { title: 'Платежи', icon: Repeat2 },
  settings: { title: 'Настройки', icon: Settings2 },
}
const viewOrder: View[] = ['overview', 'history', 'stats', 'recurring', 'settings']
const periodChoices: { value: Period; label: string }[] = [
  { value: 'day', label: 'День' }, { value: 'week', label: 'Неделя' },
  { value: 'month', label: 'Месяц' }, { value: 'year', label: 'Год' },
]
const filterChoices: { value: Kind | 'all'; label: string }[] = [
  { value: 'all', label: 'Все' }, { value: 'expense', label: 'Расходы' }, { value: 'income', label: 'Доходы' },
]
const firstDay = '1900-01-01'
const operationCount = new Intl.PluralRules('ru')
const countLabels = { zero: 'операций', one: 'операция', two: 'операции', few: 'операции', many: 'операций', other: 'операций' }
const todayFormatter = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', weekday: 'long' })

function futureNotice(entries: { date: string }[], today: string) {
  const count = entries.filter(entry => entry.date > today).length
  return count ? ` Будущих операций: ${count}. Они появятся в журнале и итогах в день операции.` : ''
}

function currentView(): View {
  const hash = window.location.hash.slice(1)
  return viewOrder.find(view => view === hash) ?? 'overview'
}

function Brand() {
  return <a className="brand" href="#overview" aria-label="Сальдо — обзор">
    <span className="brand-icon" aria-hidden="true"><i /><i /><i /></span>
    <span>сальдо<span className="brand-period">.</span></span>
  </a>
}

function setting(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}

function remember(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* Optional display preferences. */ }
}

const hiddenAmount = () => '••••'

function Comparison({ data, money }: { data: NonNullable<ReturnType<typeof expenseComparison>>; money: typeof rubles }) {
  const difference = data.current - data.before
  const label = data.before
    ? new Intl.NumberFormat('ru', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' }).format(difference / data.before)
    : difference ? '+' + money(difference) : 'Без изменений'
  return <>
    <div>Расходы к прошлому месяцу <strong>{money === hiddenAmount ? '••••' : label}</strong></div>
    <small>{data.days ? `Первые ${data.days} дн. каждого месяца` : 'Полные месяцы'} · {monthLabel(data.previous)} — {money(data.before)}</small>
  </>
}

function App() {
  const [privateMode, setPrivateMode] = useState(() => setting('saldo-private') === 'true')
  const money = privateMode ? hiddenAmount : rubles
  const [snapshots, setSnapshots] = useState<string[]>([])
  const [snapshotError, setSnapshotError] = useState(false)
  const [exportDate, setExportDate] = useState(() => setting('saldo-export'))
  const today = dateKey()
  const [ledger, setLedger] = useState<Ledger | null>(null)
  const [canUndoRestore, setCanUndoRestore] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [view, setView] = useState<View>(currentView)
  const [month, setMonth] = useState(() => offsetMonth(dateKey(), 0))
  const [period, setPeriod] = useState<Period>('month')
  const [anchor, setAnchor] = useState(dateKey)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Kind | 'all'>('all')
  const [modal, setModal] = useState<Modal | null>(null)
  const [toast, setToast] = useState<{ message: string; error: boolean; removed?: Entry } | null>(null)
  const [reminders, setReminders] = useState(() => setting('saldo-reminders') === 'true')
  const [reminderError, setReminderError] = useState(false)
  useEffect(() => {
    if (!isAndroid || !ledger) return
    let active = true
    void syncReminders(ledger.rules, reminders).then(() => {
      if (active) setReminderError(false)
    }).catch(() => { if (active) setReminderError(true) })
    return () => { active = false }
  }, [ledger, reminders])
  useEffect(() => {
    if (!isAndroid) return
    const listener = listenToReminders(() => navigate('recurring')).catch(() => null)
    return () => { void listener.then(handle => handle?.remove()) }
  }, [])
  async function changeReminders() {
    try {
      if (!reminders && !await enableReminders()) throw new Error()
      remember('saldo-reminders', String(!reminders))
      setReminders(!reminders)
    } catch { notify('Разрешите уведомления для «Сальдо» в настройках Android.', true) }
  }
  const [androidInfo, setAndroidInfo] = useState<AndroidInfo | null>(null)
  const [hasMigrationBackup, setHasMigrationBackup] = useState(false)
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [installingUpdate, setInstallingUpdate] = useState(false)
  const [updateError, setUpdateError] = useState('')
  const channel = useRef<BroadcastChannel | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const { installed, install } = useInstallPrompt()

  function notify(message: string, error = false) { setToast({ message, error }) }
  function navigate(destination: View) { window.location.hash = destination }
  function closeModal() { if (!installingUpdate) setModal(null) }
  const [inlineKind, setInlineKind] = useState<Kind | null>(null)
  async function createCategory(details: CategoryDetails, kind: Kind) {
    let id = ''
    await commit(current => { id = saveCategory(current, details, undefined, kind) })
    return id
  }
  const categoryTools = { inlineKind, setInlineKind, createCategory }

  function manageCategories(kind: Kind) { setModal({ type: 'manage-categories', kind }) }

  async function refresh() {
    try { setLedger(await updateLedger()); setLoadError(false) }
    catch { setLoadError(true) }
  }

  useEffect(() => {
    const sync = () => { if (document.visibilityState === 'visible') void refresh() }
    const route = () => { setView(currentView()); window.scrollTo(0, 0) }
    if ('BroadcastChannel' in window) {
      channel.current = new BroadcastChannel('saldo-finance')
      channel.current.onmessage = () => void refresh()
    }
    void refresh()
    let day = dateKey()
    const interval = window.setInterval(() => {
      const now = dateKey()
      if (now !== day || !channel.current) sync()
      day = now
    }, 30_000)
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('hashchange', route)
    return () => {
      channel.current?.close()
      channel.current = null
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('hashchange', route)
      clearInterval(interval)
    }
  }, [])

  useEffect(() => {
    if (view !== 'settings' || !ledger) return
    let active = true
    void hasRestoreBackup().then(found => {
      if (active) setCanUndoRestore(found)
    }).catch(() => { if (active) setCanUndoRestore(false) })
    return () => { active = false }
  }, [view, ledger])

  const hasData = Boolean(ledger?.entries.length || ledger?.rules.length)
  useEffect(() => {
    if (hasData) void navigator.storage?.persist?.().catch(() => {})
  }, [hasData])

  useEffect(() => {
    if (!ledger) return
    let active = true
    void dailyBackups(ledger, today).then(days => {
      if (active) { setSnapshots(days); setSnapshotError(false) }
    }).catch(() => { if (active) setSnapshotError(true) })
    return () => { active = false }
  }, [ledger, today])

  const theme = ledger?.theme
  useEffect(() => {
    if (!theme) return
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0f1013' : '#f5f6fa')
    setAndroidBarStyle(theme)
  }, [theme])

  const loaded = ledger !== null
  useEffect(() => {
    if (!isAndroid || !loaded) return
    let active = true
    void saldoAndroid.getInfo().then(async info => {
      if (!active) return
      setAndroidInfo(info)
      const release = await checkAndroidUpdate(info.code)
      if (active && release) setModal(current => current ?? { type: 'android-update', release })
    }).catch(() => {})
    void readMigrationBackup().then(backup => {
      if (active) setHasMigrationBackup(backup !== null)
    }).catch(() => {})
    return () => { active = false }
  }, [loaded])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), toast.removed ? 8000 : 4500)
    return () => clearTimeout(timer)
  }, [toast])

  async function commit(change: LedgerChange) {
    try {
      setLedger(await updateLedger(change))
    } catch (error) {
      if (error instanceof Error && error.name === 'Error') throw error
      if (typeof change === 'object') {
        throw new Error('Не удалось сохранить копию и восстановить данные. Журнал не изменён. Проверьте свободное место.')
      }
      throw new Error('Не удалось сохранить данные на устройстве.')
    }
    channel.current?.postMessage('changed')
  }

  async function saveEntry(draft: OperationDraft, previous?: Entry) {
    const { kind, cents, categoryId, note, date } = draft
    const next = { id: previous?.id ?? crypto.randomUUID(), kind, cents, categoryId, note, date,
      createdAt: previous?.createdAt ?? Date.now(), ...(previous?.ruleId ? { ruleId: previous.ruleId } : {}) }
    await commit(current => {
      if (!current.categories.some(category => category.id === categoryId && category.kind === kind)) throw new Error('Выберите доступную категорию.')
      if (!previous) current.entries.push(next)
      else {
        const index = unchangedIndex(current.entries, previous)
        current.entries[index] = next
      }
    })
    if (!previous) {
      setMonth(offsetMonth(date, 0))
      setQuery('')
      if (filter !== 'all' && filter !== kind) setFilter('all')
    }
    closeModal()
    if (previous && previous.date.slice(0, 7) !== date.slice(0, 7)) {
      notify(`Операция перенесена: ${monthLabel(date)}`)
    } else notify(previous ? 'Операция обновлена' : 'Операция добавлена')
  }

  async function saveRule(draft: OperationDraft, previous?: Rule) {
    const { kind, cents, categoryId, note, date: start, frequency } = draft
    await commit(current => {
      if (!current.categories.some(category => category.id === categoryId && category.kind === kind)) throw new Error('Выберите доступную категорию.')
      const next: Rule = { id: previous?.id ?? crypto.randomUUID(), kind, cents, categoryId, note, start, frequency, active: true, nextIndex: 0 }
      if (draft.mode !== 'auto') next.manual = true
      if (draft.mode === 'subscription') next.subscription = true
      if (draft.limit !== undefined) {
        next.limit = draft.limit
        next.completed = previous?.completed ?? 0
        if (next.completed > next.limit) throw new Error('Уже записано больше платежей.')
      }
      if (!previous) { current.rules.push(next); return }
      const index = unchangedIndex(current.rules, previous)
      const existing = current.rules[index]
      if (awaitingPayment(existing, dateKey()) && !next.manual) {
        throw new Error('Сначала подтвердите или пропустите ожидающий платёж.')
      }
      next.active = existing.active
      next.nextIndex = existing.start === start && existing.frequency === frequency
        ? existing.nextIndex
        : frequency === 'once' ? 0 : nextOccurrenceIndex(next, dateKey())
      current.rules[index] = next
    })
    closeModal()
    notify(previous ? 'Платёж обновлён' : frequency === 'once' ? 'Разовый платёж создан' : 'Регулярный платёж создан')
  }

  async function toggleRule(rule: Rule) {
    try {
      await commit(current => {
        const existing = current.rules[unchangedIndex(current.rules, rule)]
        existing.active = !rule.active
        if (existing.active && existing.frequency !== 'once') existing.nextIndex = Math.max(existing.nextIndex, nextOccurrenceIndex(existing, dateKey()))
      })
      notify(rule.active ? 'Платёж приостановлен' : 'Платёж возобновлён')
    } catch (error) { notify((error as Error).message, true) }
  }

  async function changeTheme(theme?: Ledger['theme']) {
    try { await commit(current => { current.theme = theme ?? (current.theme === 'dark' ? 'light' : 'dark') }) }
    catch (error) { notify((error as Error).message, true) }
  }

  async function undoDelete(entry: Entry) {
    setToast(null)
    try {
      await commit(current => {
        if (current.entries.some(row => row.id === entry.id)) throw new Error('Операция уже в журнале.')
        if (!current.categories.some(c => c.id === entry.categoryId && c.kind === entry.kind)) {
          throw new Error('Категория удалена. Восстановить операцию не удалось.')
        }
        current.entries.push(entry)
      })
      notify('Операция восстановлена')
    } catch (error) { notify((error as Error).message, true) }
  }

  function recordExport() {
    const day = dateKey()
    remember('saldo-export', day)
    setExportDate(day)
  }

  async function exportFile() {
    try {
      const snapshot = await updateLedger()
      setLedger(snapshot)
      const json = createBackup(snapshot)
      const name = `saldo-${dateKey()}.json`
      if (isAndroid) {
        const { saved } = await saldoAndroid.saveBackup({ json, name })
        if (saved) { recordExport(); notify('Резервная копия сохранена') }
        return
      }
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = name
      document.body.append(link)
      link.click()
      recordExport()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      notify('Резервная копия подготовлена')
    } catch { notify('Не удалось создать резервную копию.', true) }
  }

  async function findUpdate() {
    if (checkingUpdate) return
    setCheckingUpdate(true)
    try {
      const info = await saldoAndroid.getInfo()
      setAndroidInfo(info)
      const release = await checkAndroidUpdate(info.code)
      if (release) { setUpdateError(''); setModal({ type: 'android-update', release }) }
      else notify('Установлена последняя версия')
    } catch { notify('Не удалось проверить обновления. Проверьте интернет и попробуйте снова.', true) }
    finally { setCheckingUpdate(false) }
  }

  async function downloadUpdate(release: AndroidRelease) {
    if (installingUpdate) return
    setInstallingUpdate(true)
    setUpdateError('')
    try {
      const backup = createBackup(await updateLedger())
      await saldoAndroid.installUpdate({ release, backup })
      setModal(null)
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : 'Не удалось установить обновление.')
    } finally {
      setInstallingUpdate(false)
      void saldoAndroid.getInfo().then(setAndroidInfo).catch(() => {})
    }
  }

  async function undoRestore(day?: string) {
    try {
      const backup = day ? await readDailyBackup(day) : await readRestoreBackup()
      if (!backup || !ledger) throw new Error()
      setModal({ type: 'import', expected: ledger, data: { format: 'saldo', ledger: backup } })
    } catch { notify('Не удалось открыть локальную копию.', true) }
  }

  async function restoreBeforeUpdate() {
    try {
      const backup = androidInfo?.hasUpdateBackup
        ? readBackup((await saldoAndroid.readUpdateBackup()).json)
        : await readMigrationBackup()
      if (backup && ledger) setModal({ type: 'import', expected: ledger, data: { format: 'saldo', ledger: backup } })
    } catch { notify('Не удалось прочитать копию перед обновлением.', true) }
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || !ledger) return
    try { setModal({ type: 'import', expected: ledger, data: await readImport(await file.text()) }) }
    catch (error) { notify((error as Error).message, true) }
  }

  async function installApp() {
    try { if (!(await install())) setModal({ type: 'install' }) }
    catch { setModal({ type: 'install' }) }
  }

  function addEntry() { if (ledger) setModal({ type: 'entry' }) }

  const edit = useCallback((entry: Entry) => setModal({ type: 'entry', entry }), [])
  const actual = useMemo(() => actualEntries(ledger?.entries ?? [], today), [ledger, today])
  const showMonth = view === 'overview' || view === 'history'
  const monthEntries = useMemo(() => showMonth
    ? entriesInRange(actual, rangeFor(month, 'month')).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
    : [], [showMonth, actual, month])
  const latest = useMemo(() => monthEntries.slice(0, 5), [monthEntries])
  const filtered = useMemo(() => {
    if (view !== 'history') return []
    const term = query.trim().toLocaleLowerCase('ru')
    const names = new Map(ledger?.categories.map(category => [category.id, category.name]))
    return monthEntries.filter(entry => (filter === 'all' || entry.kind === filter) &&
      (!term || `${names.get(entry.categoryId)} ${entry.note}`.toLocaleLowerCase('ru').includes(term)))
  }, [view, monthEntries, filter, query, ledger])
  const balance = useMemo(() => {
    if (view !== 'overview') return 0
    const end = offsetMonth(month, 1)
    return totals(actual.filter(entry => entry.date < end)).balance
  }, [view, actual, month])
  function openHistory(kind: Kind | 'all') {
    setQuery('')
    setFilter(kind)
    navigate('history')
  }
  const selected = useMemo(() => view === 'stats' ? entriesInRange(actual, rangeFor(anchor, period)) : [],
    [view, actual, anchor, period])
  const editing = modal?.type === 'entry' || modal?.type === 'rule'
  const defaults = useMemo(() => editing ? recentCategories(actual) : {}, [editing, actual])
  const currentMonth = offsetMonth(today, 0)
  const currentMonthLabel = monthLabel(month)
  const upcoming = useMemo(() => view === 'overview' && month === currentMonth
    ? upcomingExpenses(ledger?.rules ?? [], today) : [], [view, ledger, today, month, currentMonth])
  const comparison = useMemo(() => view === 'stats' && period === 'month'
    ? expenseComparison(actual, anchor, today) : null, [view, period, actual, anchor, today])
  const waiting = (ledger?.rules ?? []).filter(rule => awaitingPayment(rule, today))
  const isRecurring = view === 'recurring'
  const themeLabel = ledger?.theme === 'light' ? 'Тёмная тема' : 'Светлая тема'
  const ThemeIcon = ledger?.theme === 'light' ? Moon : Sun

  const monthPager = <div className="month-picker"><Pager pick={() => setModal({ type: 'pick-month', stats: false })} label={currentMonthLabel} previous={() => setMonth(offsetMonth(month, -1))}
    next={() => setMonth(offsetMonth(month, 1))} disablePrevious={month <= firstDay} disableNext={month >= currentMonth} />
    {month !== currentMonth && <button className="icon-button jump-now" aria-label="Текущий месяц" title="Текущий месяц" onClick={() => setMonth(currentMonth)}><CalendarCheck /></button>}
  </div>

  let content: ReactNode
  let dialogTitle = ''
  let dialogBody: ReactNode
  let dismissDialog = closeModal

  if (ledger) {
    const ruleName = (rule: Rule) => rule.note || ledger.categories.find(c => c.id === rule.categoryId)?.name || 'Платёж'
    const question = (rule: Rule) => rule.subscription ? 'Продлеваем подписку?' : rule.kind === 'income' ? 'Доход получен?' : 'Платёж состоялся?'
    const first = waiting[0]
    if (view === 'overview') {
      const monthTotals = totals(monthEntries)
      const current = month === currentMonth
      const endDate = current ? today : offsetDay(offsetMonth(month, 1), -1)
      content = <>
        <div className="toolbar"><div className="month-control">{monthPager}</div></div>
        <div className="dashboard-grid">
          <div className="summary-column">
            <section className="balance-card" aria-labelledby="balance-heading">
              {!privateMode && <BalanceLine entries={monthEntries} endDate={endDate} />}
              <button className="privacy icon-button" aria-label={privateMode ? 'Показать суммы' : 'Скрыть суммы'} onClick={() => {
                remember('saldo-private', String(!privateMode))
                setPrivateMode(!privateMode)
              }}>{privateMode ? <EyeOff /> : <Eye />}</button>
              <div className="balance-content">
                <div className="balance-caption"><span className="balance-icon"><Wallet size={18} /></span><h2 id="balance-heading">{current ? 'Баланс сегодня' : 'Баланс на ' + dateLabel(endDate)}</h2></div>
                <strong className={`balance-amount ${money(balance).length > 11 ? 'long' : ''}`}>{money(balance)}</strong>
                <span className="balance-note">За месяц <b>{monthTotals.balance > 0 ? '+' : ''}{money(monthTotals.balance)}</b></span>
              </div>
            </section>
            <div className="flow-grid">
              <button className="flow-link" onClick={() => openHistory('income')}><Flow kind="income" cents={monthTotals.income} /></button>
              <button className="flow-link" onClick={() => openHistory('expense')}><Flow kind="expense" cents={monthTotals.expense} /></button>
            </div>
          </div>
          <SpendingSummary entries={monthEntries} categories={ledger.categories}
            showStats={() => { setPeriod('month'); setAnchor(endDate); navigate('stats') }} />
        </div>
        {first && <button className="panel due-banner" onClick={() => setModal({ type: 'decision', rule: first })}>
          <Clock3 size={21} /><span><b>{question(first)}</b>
          <small>{ruleName(first)} · {dateLabel(occurrence(first, first.nextIndex))} · {money(first.cents)}{waiting.length > 1 ? ` · ещё ${waiting.length - 1}` : ''}</small></span><ChevronRight size={18} />
        </button>}
        {upcoming.length > 0 && <details className="panel upcoming">
          <summary>Платежи до конца месяца · {upcoming.length} <strong>{money(upcoming.reduce((sum, item) => sum + item.rule.cents, 0))}</strong></summary>
          <p className="section-description">Предстоящие расходы ещё не вычтены из баланса.</p>
          {upcoming.map(({ rule, date }) => <button className="payment" key={rule.id + date} onClick={() => setModal({ type: 'rule', rule })}>
            <span>{dateLabel(date)}</span><b>{rule.note || ledger.categories.find(c => c.id === rule.categoryId)?.name}</b>
            <strong>{money(rule.cents)}</strong></button>)}
        </details>}
        <section className="panel history-panel" aria-labelledby="recent-heading">
          <div className="panel-heading"><h2 id="recent-heading">Последние операции</h2>
            <button className="text-link" onClick={() => openHistory('all')}>Все ({monthEntries.length}) <ChevronRight size={16} /></button>
          </div>
          {latest.length ? <EntryList entries={latest} categories={ledger.categories} edit={edit} />
            : <Empty title="За этот месяц пока пусто" description="Добавьте доход или расход, чтобы начать учёт." />}
        </section>
      </>
    }
    if (view === 'history') {
      const result = totals(filtered)
      content = <>
        <div className="toolbar history-toolbar">{monthPager}<Choice label="Фильтр операций" value={filter} choose={setFilter} items={filterChoices} /></div>
        <div className="search-box">
          <Search size={18} />
          <input type="text" aria-label="Поиск по категории или заметке" placeholder="Категория или заметка" value={query} onChange={event => setQuery(event.target.value)} />
          {query && <button className="icon-button" aria-label="Очистить поиск" onClick={() => setQuery('')}><X /></button>}
        </div>
        <section className="panel history-panel full-history" aria-label="История операций">
          <div className="result-line"><span>{filtered.length} {countLabels[operationCount.select(filtered.length)]}</span>
            <strong>Итого {result.balance > 0 ? '+' : ''}{money(result.balance)}</strong></div>
          {filtered.length ? <EntryList entries={filtered} categories={ledger.categories} edit={edit} grouped />
            : query.trim() ? <Empty title="Ничего не найдено" description="Проверьте запрос, фильтр и выбранный месяц." />
            : <Empty title="Операций пока нет" description="Добавьте операцию или выберите другой период." />}
        </section>
      </>
    }
    if (view === 'stats') {
      const tally = totals(selected)
      const currentRange = rangeFor(today, period)[0]
      content = <>
        <div className="toolbar stats-toolbar">
          <Choice items={periodChoices} value={period} label="Период статистики" choose={setPeriod} />
          <Pager pick={period === 'month' ? () => setModal({ type: 'pick-month', stats: true }) : undefined} label={periodLabel(anchor, period)} previous={() => setAnchor(shiftPeriod(anchor, period, -1))}
            next={() => {
              const next = shiftPeriod(anchor, period, 1)
              setAnchor(next > today ? today : next)
            }} disablePrevious={rangeFor(anchor, period)[0] <= firstDay} disableNext={rangeFor(anchor, period)[0] >= currentRange} />
        </div>
        <div className="dashboard-grid stats-grid">
          <div className="summary-column">
            <section className="panel net-panel">
              <div className="panel-heading"><h2>Итог за период</h2></div>
              <strong>{money(tally.balance)}</strong><span>{selected.length} {countLabels[operationCount.select(selected.length)]}</span>
            </section>
            {period !== 'day' && <section className="panel metrics">
              <div>Расход в день <strong>{money(dailyAverage(tally.expense, anchor, period, today))}</strong></div>
              {comparison && <Comparison data={comparison} money={money} />}
            </section>}
            <div className="flow-grid"><Flow kind="income" cents={tally.income} /><Flow kind="expense" cents={tally.expense} /></div>
          </div>
          <SpendingChart entries={selected} categories={ledger.categories} drill={id => setModal({ type: 'breakdown', id })} />
        </div>
      </>
    }
    if (isRecurring) {
      const plans = ledger.rules.filter(rule => !finished(rule)).sort((a, b) =>
        Number(b.active) - Number(a.active) || occurrence(a, a.nextIndex).localeCompare(occurrence(b, b.nextIndex)))
      const past = ledger.rules.filter(finished)
      function planRow(rule: Rule) {
        const category = ledger!.categories.find(item => item.id === rule.categoryId)!
        const next = occurrence(rule, rule.nextIndex)
        const done = finished(rule)
        const waitingNow = awaitingPayment(rule, today)
        const title = ruleName(rule)
        return <li className="plan-row" key={rule.id}>
          <div className="rule-row">
            <button type="button" className="item-row" aria-label={done ? `Удалить завершённый платёж: ${title}` : undefined} onClick={() => done ? setModal({ type: 'delete-rule', rule }) : setModal({ type: 'rule', rule })}>
              <CategoryBadge category={category} />
              <span className="item-text"><strong>{title}</strong>
                <span>{done ? 'Завершено' : !rule.active ? 'На паузе' : `${dateLabel(next)} · ${rule.subscription ? 'Подписка' : rule.manual ? 'Подтверждение' : 'Авто'}`}</span>
              </span>
              <strong className={`entry-amount ${rule.kind}`}>{rule.kind === 'income' ? '+' : '−'}{money(rule.cents)}</strong>
              {done ? <Trash2 size={16} /> : <ChevronRight className="row-chevron" size={16} />}
            </button>
            {!done && <button type="button" className="switch" role="switch" aria-label={`Активный платёж: ${title}`} aria-checked={rule.active} onClick={() => void toggleRule(rule)}><span /></button>}
          </div>
          {!done && <div className="plan-progress"><span>{frequencies[rule.frequency]}</span>
            {rule.limit && rule.limit > 1 && <><progress max={rule.limit} value={rule.completed ?? 0} /><span>{rule.completed ?? 0} из {rule.limit}</span></>}
          </div>}
          {waitingNow && <button className="answer-plan" onClick={() => setModal({ type: 'decision', rule })}>{question(rule)} <ChevronRight size={16}/></button>}
        </li>
      }
      content = <section className="panel settings-panel schedules" aria-label="Список регулярных платежей">
        <div className="plan-actions">
          <button className="primary add-rule" onClick={() => setModal({ type: 'rule' })}><Plus size={17} /> Новый платёж</button>
          <button className="secondary add-once" onClick={() => setModal({ type: 'rule', once: true })}>Один раз</button>
        </div>
        <p className="section-description">Автозапись ведёт учёт по датам. Деньги со счёта не списываются.</p>
        {isAndroid && <button className="settings-row reminder-setting" role="switch" aria-checked={reminders} onClick={() => void changeReminders()}>
          <span>Напоминать о подтверждении<small>Около 09:00 · без сумм и имён</small></span>
          <span className="switch" aria-checked={reminders}><span /></span>
        </button>}
        {reminderError && <p className="form-error">Проверьте разрешение на уведомления в Android.</p>}
        {plans.length ? <ul className="rule-list">{plans.map(planRow)}</ul>
          : <Empty icon={<Clock3 />} title="Нет предстоящих платежей" description="Добавьте кредит, подписку или разовый возврат долга." />}
        {past.length > 0 && <details className="completed-plans"><summary>Завершённые · {past.length}</summary><ul className="rule-list">{past.map(planRow)}</ul></details>}
      </section>
    }
    if (view === 'settings') {
      const activeRules = ledger.rules.filter(rule => rule.active && !finished(rule)).length
      const remind = hasData && (!exportDate || exportDate < offsetDay(today, -30))
      content = <div className="settings-grid">
        <div className="settings-column">
          <section aria-labelledby="accounting-title">
            <h2 className="group-title" id="accounting-title">Учёт</h2>
            <div className="panel preferences">
              <button className="settings-row" onClick={() => navigate('recurring')}>
                <Repeat2 className="tile" /><span>Регулярные платежи</span>
                <small>{activeRules ? activeRules : ledger.rules.some(rule => !finished(rule)) ? 'Пауза' : 'Нет'}</small><ChevronRight />
              </button>
              {(['expense', 'income'] as const).map(kind => {
                const categories = ledger.categories.filter(item => item.kind === kind)
                const expense = kind === 'expense'
                return <button key={kind} className="settings-row" onClick={() => manageCategories(kind)}>
                  {expense ? <ArrowUpRight className="tile out" /> : <ArrowDownLeft className="tile in" />}
                  <span>{expense ? 'Категории расходов' : 'Категории доходов'}</span>
                  <span aria-hidden="true" className="category-preview">{categories.slice(0, 3).map(item =>
                    <CategoryBadge key={item.id} category={item} />)}</span>
                  <small>{categories.length}</small><ChevronRight />
                </button>
              })}
              <button className="settings-row new-category" onClick={() => setModal({ type: 'category' })}>
                <Plus className="tile" /><span>Создать категорию</span>
              </button>
            </div>
          </section>
        </div>
        <div className="settings-column">
          <section aria-labelledby="backup-title">
            <h2 className="group-title" id="backup-title">Резервные копии</h2>
            <div className="panel preferences backups">
            <div className="file-actions">
              <button onClick={() => void exportFile()}><ArrowDownToLine />Экспорт данных</button>
              <button onClick={() => fileInput.current?.click()}><ArrowUpFromLine />Импорт данных</button>
            </div>
            <div className="backup-info">
              {exportDate && <p>{isAndroid ? 'Последний экспорт' : 'Скачивание запущено'} · {exportDate.split('-').reverse().join('.')}</p>}
              {remind ? <p>Пора сохранить свежую копию вне телефона.</p>
                : !exportDate && <p>Сохраните файл вне устройства на случай потери данных.</p>}
            </div>
            {snapshotError && <p className="form-error">Не удалось обновить локальные копии. Проверьте свободное место.</p>}
            {snapshots.length > 0 && <details className="local-days"><summary className="settings-row"><History className="tile" /><span>Дневные копии</span><small>{snapshots.length}</small><ChevronRight /></summary>
              <p className="section-description">На этом устройстве хранятся первые снимки журнала за три последних дня использования.</p>
              {snapshots.map(day => <button key={day} className="settings-row" onClick={() => void undoRestore(day)}>
                <span>{day.split('-').reverse().join('.')}</span><ChevronRight /></button>)}
            </details>}
            {canUndoRestore &&
              <button className="settings-row" type="button" onClick={() => void undoRestore()}><ArrowUpFromLine /><span>Вернуть данные до восстановления</span><ChevronRight /></button>}
            {isAndroid && (androidInfo?.hasUpdateBackup || hasMigrationBackup) &&
              <button className="settings-row" type="button" onClick={() => void restoreBeforeUpdate()}><ArrowUpFromLine /><span>Копия перед обновлением</span><ChevronRight /></button>}
            <input hidden type="file" accept=".json,application/json" aria-label="Файл для импорта" ref={fileInput} onChange={event => void importFile(event)} />
            </div>
          </section>
          {(isAndroid || !installed) && <section aria-labelledby="app-title">
            <h2 className="group-title" id="app-title">Приложение</h2>
            <div className="panel preferences">
            {isAndroid
              ? <button className="settings-row" onClick={() => void findUpdate()} disabled={checkingUpdate}>
                <RefreshCw className="tile" /><span>{checkingUpdate ? 'Проверяю…' : 'Проверить обновления'}</span>
                {androidInfo && <small>v{androidInfo.version}</small>}<ChevronRight /></button>
              : <button className="settings-row" onClick={() => void installApp()}><Smartphone className="tile" /><span>Установить приложение</span><ChevronRight /></button>}
            </div>
          </section>}
        </div>
      </div>
    }

    if (modal?.type === 'pick-month') {
      dialogTitle = 'Выбрать месяц'
      dialogBody = <MonthPicker value={modal.stats ? anchor : month} today={today} choose={value => {
        if (modal.stats) setAnchor(value)
        else setMonth(value)
        closeModal()
      }} />
    }
    if (modal?.type === 'breakdown') {
      const rows = selected.filter(row => row.categoryId === modal.id)
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
      const categoryComparison = period === 'month'
        ? expenseComparison(actual.filter(entry => entry.categoryId === modal.id), anchor, today) : null
      dialogTitle = ledger.categories.find(c => c.id === modal.id)?.name ?? 'Расходы'
      dialogBody = <div className="dialog-form">
        <div className="result-line">{periodLabel(anchor, period)} <strong>{money(totals(rows).expense)}</strong></div>
        {categoryComparison && <div className="metrics"><Comparison data={categoryComparison} money={money} /></div>}
        <EntryList entries={rows} categories={ledger.categories} edit={edit} grouped />
      </div>
    }
    if (modal?.type === 'entry') {
      const { entry, copy } = modal
      dialogTitle = entry ? 'Редактировать операцию' : copy ? 'Повторить операцию' : 'Новая операция'
      dialogBody = <OperationEditor {...categoryTools} key={copy ? 'copy' : 'entry'} initial={entry ?? copy}
        repeat={entry ? () => setModal({ type: 'entry', copy: { ...entry, date: dateKey() } }) : undefined} categories={ledger.categories} defaults={defaults} save={draft => saveEntry(draft, entry)}
        remove={entry ? () => setModal({ type: 'delete-entry', entry }) : undefined} />
    }
    if (modal?.type === 'decision') {
      const { rule } = modal
      dialogTitle = question(rule)
      dialogBody = <PaymentDecision rule={rule} name={ruleName(rule)} submit={async (answer, cents, date) => {
        await commit(current => {
          if (answer === 'stop' || answer === 'later') {
            const item = current.rules[unchangedIndex(current.rules, rule)]
            if (answer === 'stop') item.active = false
            else {
              if (item.frequency !== 'once' || date <= dateKey() || date > '9999-12-31') throw new Error('Укажите будущую дату.')
              item.start = date
            }
          } else resolvePayment(current, rule, dateKey(), answer === 'record' ? { cents, date } : undefined)
        })
        closeModal()
        notify({ record: 'Операция записана', skip: 'Дата пропущена', stop: 'Напоминания остановлены', later: 'Напоминание перенесено' }[answer])
      }} />
    }
    if (modal?.type === 'rule') {
      const { rule } = modal
      dialogTitle = rule ? 'Изменить платёж' : modal.once ? 'Разовый платёж' : 'Новый платёж'
      dialogBody = <OperationEditor {...categoryTools} oneTime={modal.once} isRule initial={rule} categories={ledger.categories} defaults={defaults} save={draft => saveRule(draft, rule)}
        remove={rule ? () => setModal({ type: 'delete-rule', rule }) : undefined} />
    }
    if (inlineKind && (modal?.type === 'entry' || modal?.type === 'rule')) {
      dialogTitle = inlineKind === 'expense' ? 'Категория расходов' : 'Категория доходов'
      dismissDialog = () => setInlineKind(null)
    }
    if (modal?.type === 'manage-categories') {
      const { kind } = modal
      dialogTitle = 'Категории'
      dialogBody = <CategorySettingsList key={kind} kind={kind} choose={manageCategories}
        categories={ledger.categories.filter(category => category.kind === kind)}
        add={() => setModal({ type: 'category', fromList: kind })}
        edit={category => setModal({ type: 'category', category })} />
    }
    if (modal?.type === 'category') {
      const { category, fromList } = modal
      dialogTitle = category ? 'Изменить категорию' : 'Новая категория'
      const back = category?.kind ?? fromList
      if (back) dismissDialog = () => manageCategories(back)
      dialogBody = <CategoryEditor initial={category} defaultKind={back} save={async (details, kind) => {
        if (category) await commit(current => { saveCategory(current, details, category.id) })
        else await createCategory(details, kind)
        if (back) manageCategories(kind)
        else closeModal()
        notify(category ? 'Категория обновлена' : 'Категория создана')
      }} remove={category ? () => setModal({ type: 'delete-category', category }) : undefined} />
    }
    if (modal?.type === 'delete-category') {
      const { category } = modal
      const replacement = categoryReplacement(ledger, category)
      let description = `Категория «${category.name}» будет удалена.`
      if (replacement?.linked) description += ` Операции и регулярные платежи перейдут в «${replacement.name}».`
      else if (replacement) description += ` Для новых операций появится категория «${replacement.name}».`
      dialogTitle = 'Удалить категорию?'
      dismissDialog = () => setModal({ type: 'category', category })
      dialogBody = <Confirm description={description} label="Удалить" close={dismissDialog} confirm={async () => {
          await commit(current => { deleteCategory(current, category.id) })
          manageCategories(category.kind)
          notify('Категория удалена')
        }} />
    }
    if (modal?.type === 'delete-entry') {
      const { entry } = modal
      dialogTitle = 'Удалить операцию?'
      dismissDialog = () => setModal({ type: 'entry', entry })
      dialogBody = <Confirm description={`Операция на ${money(entry.cents)} за ${dateLabel(entry.date)} будет удалена из истории.`} label="Удалить"
        close={dismissDialog} confirm={async () => {
          await commit(current => { current.entries.splice(unchangedIndex(current.entries, entry), 1) })
          closeModal()
          setToast({ message: 'Операция удалена', error: false, removed: entry })
        }} />
    }
    if (modal?.type === 'delete-rule') {
      const { rule } = modal
      dialogTitle = 'Удалить платёж из расписания?'
      dismissDialog = finished(rule) ? closeModal : () => setModal({ type: 'rule', rule })
      dialogBody = <Confirm description="Расписание будет удалено. Уже добавленные операции останутся в истории." label="Удалить"
        close={dismissDialog} confirm={async () => {
          await commit(current => { current.rules.splice(unchangedIndex(current.rules, rule), 1) })
          closeModal()
          notify('Платёж удалён')
        }} />
    }
    if (modal?.type === 'import' && modal.data.format === 'saldo') {
      const backup = modal.data.ledger
      dialogTitle = 'Восстановить данные?'
      dialogBody = <Confirm description={`Операций в журнале: ${modal.expected.entries.length}. В копии: ${backup.entries.length}. Копия заменит журнал. Текущий журнал сохранится для отмены вместо предыдущего снимка.${futureNotice(backup.entries, today)}`} label="Восстановить"
        close={closeModal} confirm={async () => {
          await commit({ restore: backup, expected: modal.expected })
          closeModal()
          notify('Данные восстановлены')
        }} />
    }
    if (modal?.type === 'import' && modal.data.format === 'money-manager') {
      const { entries, hasPictures } = modal.data
      const known = new Set(ledger.entries.map(entry => entry.id))
      const incoming = entries.filter(entry => !known.has(entry.id))
      const pictures = hasPictures ? ' Фотографии из файла будут пропущены.' : ''
      dialogTitle = 'Импорт из MoneyManager'
      dialogBody = <Confirm description={`Добавится операций: ${incoming.length}. Будет пропущено совпадений: ${entries.length - incoming.length}. Изменённые записи, даже с другой заметкой, считаются новыми.${futureNotice(incoming, today)}${pictures}`} label="Импортировать"
        close={closeModal} destructive={false} confirm={async () => {
          let added: Entry[] = []
          await commit(current => { added = appendMoneyManagerEntries(current, entries) })
          closeModal()
          if (!added.length) { notify('Эти операции уже импортированы'); return }
          const latest = added.reduce((last, entry) => entry.date > last && entry.date <= today ? entry.date : last, '')
          if (latest) setMonth(offsetMonth(latest, 0))
          setFilter('all')
          setQuery('')
          if (latest) navigate('history')
          notify(`Операций добавлено: ${added.length}`)
        }} />
    }
    if (modal?.type === 'install') {
      dialogTitle = 'Установка на Android'
      dialogBody = <div className="dialog-form">
        <p className="confirm-copy">Откройте эту страницу в Chrome. В меню ⋮ выберите «Установить приложение» или «Добавить на главный экран» и подтвердите установку.</p>
        <button className="primary form-submit" type="button" onClick={closeModal}>Понятно</button>
      </div>
    }
    if (modal?.type === 'android-update') {
      const { release } = modal
      dialogTitle = `Доступна версия ${release.version}`
      dialogBody = <div className="dialog-form">
        {release.notes && <p className="confirm-copy release-notes">{release.notes}</p>}
        {updateError && <p className="form-error" role="alert">{updateError}</p>}
        <button type="button" className="primary form-submit" onClick={() => void downloadUpdate(release)} disabled={installingUpdate}>
          {installingUpdate ? 'Подготовка APK…' : 'Скачать и установить'}
        </button>
      </div>
    }
  }

  const handleAndroidBack = useEffectEvent((canGoBack: boolean) => {
    if (modal) dismissDialog()
    else if (canGoBack) window.history.back()
    else if (view !== 'overview') window.location.replace('#overview')
    else void NativeApp.minimizeApp().catch(() => {})
  })
  useEffect(() => {
    if (!isAndroid) return
    const subscription = NativeApp.addListener('backButton', ({ canGoBack }) => handleAndroidBack(canGoBack)).catch(() => null)
    return () => { void subscription.then(listener => listener?.remove()).catch(() => {}) }
  }, [])

  function mobileLink(destination: View, text: string, icon: ReactNode, active = view === destination) {
    return <a href={`#${destination}`} aria-current={active ? 'page' : undefined} className="mobile-link">{icon}<span>{text}</span></a>
  }

  return <MoneyDisplay.Provider value={money}><div className="app-shell" data-view={view}>
    <aside className="sidebar">
      <Brand />
      <div className="brand-caption">Личные финансы</div>
      <nav className="side-nav" aria-label="Основной раздел">{viewOrder.map(item => {
        const Icon = views[item].icon
        const name = item === 'recurring' ? 'Регулярные' : views[item].title
        return <a key={item} href={`#${item}`} aria-current={item === view ? 'page' : undefined}><Icon size={19} /><span>{name}</span></a>
      })}</nav>
      <div className="side-footer">
        <button className="theme-button" type="button" onClick={() => void changeTheme()} disabled={!ledger}><ThemeIcon size={18} /><span>{themeLabel}</span></button>
        <div className="local-status"><LockKeyhole size={14} /><span>Данные на устройстве</span></div>
      </div>
    </aside>
    <main className="main">
      <div className="mobile-brand"><Brand /><span>{todayFormatter.format(new Date())}</span></div>
      <header className="page-header">
        <div>
          <h1>{views[view].title}</h1>
          {view === 'overview' && <p className="header-date">{todayFormatter.format(new Date())}</p>}
        </div>
        {view === 'settings' && <div className="theme-picker" role="group" aria-label="Тема оформления">
          {(['light', 'dark'] as const).map(option => <button key={option} disabled={!ledger}
            aria-label={option === 'light' ? 'Светлая тема' : 'Тёмная тема'} aria-pressed={ledger?.theme === option}
            onClick={() => { if (ledger?.theme !== option) void changeTheme(option) }}>
            {option === 'light' ? <Sun size={19} /> : <Moon size={19} />}
          </button>)}
        </div>}
        {!isRecurring && <button className="primary desktop-add" type="button" onClick={addEntry} disabled={!ledger}><Plus size={21} /> Добавить</button>}
        {isRecurring && <a className="secondary mobile-back" href="#settings">Настройки</a>}
      </header>
      {loadError && <div className="panel loading-state" role="alert">
        <Empty icon={<CircleHelp />} title="Хранилище недоступно" description="Откройте приложение в обычной вкладке и повторите попытку." />
        <button type="button" className="secondary" onClick={() => void refresh()}>Повторить</button>
      </div>}
      {!ledger && !loadError && <div className="panel loading-state" role="status">Загрузка…</div>}
      {ledger && <div className="page-content" key={view}>{content}</div>}
    </main>
    <nav className="mobile-nav" aria-label="Основной раздел">
      {mobileLink('overview', 'Обзор', <House size={21} />)}
      {mobileLink('history', 'Операции', <ReceiptText size={21} />)}
      <button type="button" className="mobile-add" aria-label="Добавить операцию" onClick={addEntry} disabled={!ledger}><Plus size={28} /></button>
      {mobileLink('stats', 'Статистика', <ChartPie size={21} />)}
      {mobileLink('settings', 'Ещё', <MoreHorizontal size={23} />, view === 'settings' || isRecurring)}
    </nav>
    {modal && <Dialog title={dialogTitle} close={dismissDialog} busy={installingUpdate}>{dialogBody}</Dialog>}
    {toast && <div className={`toast ${toast.error ? 'toast-error' : ''}`} role={toast.error ? 'alert' : 'status'}>{toast.message}
      {toast.removed && <button className="text-link" onClick={() => void undoDelete(toast.removed!)}>Отменить</button>}</div>}
  </div></MoneyDisplay.Provider>
}

createRoot(document.getElementById('root')!).render(<App />)
