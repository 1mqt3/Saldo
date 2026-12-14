import { createContext, useContext, memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  ArrowDownLeft, ArrowUpRight, Banknote, BookOpen, BriefcaseBusiness, CalendarDays, CarFront, Check, ChevronLeft,
  ChevronRight, Circle, Coffee, CreditCard, Gamepad2, Gift, GraduationCap, HeartPulse, House, KeyRound, PawPrint, Plane,
  Repeat2, TrendingUp, Percent, Medal, Landmark, Fuel, Wifi, Music, Dumbbell, TrainFront, Baby, Wrench, Film, Laptop, PiggyBank,
  Pencil, Search, Plus, ReceiptText, Shirt, ShoppingBag, ShoppingBasket, Smartphone, Trash2, Utensils, Wallet, X,
} from 'lucide-react'
import {
  categoryIcons, categoryTotals, dateKey, dateLabel, formatAmount, frequencies, money as rubles,
  occurrence, nextOccurrenceIndex, offsetDay, palette, calculateAmount, monthLabel,
} from './model.ts'
import type { Category, CategoryDetails, CategoryIcon, Entry, Frequency, Kind, Rule } from './model.ts'

export const MoneyDisplay = createContext(rubles)

export function MonthPicker({ value, today, choose }: { value: string; today: string; choose: (month: string) => void }) {
  const maxYear = Number(today.slice(0, 4))
  const [year, setYear] = useState(Number(value.slice(0, 4)))
  return <div className="dialog-form">
    <select className="year-select" aria-label="Год" value={year} onChange={event => setYear(Number(event.target.value))}>
      {Array.from({ length: maxYear - 1899 }, (_, i) => <option key={i}>{maxYear - i}</option>)}
    </select>
    <div className="months">{Array.from({ length: 12 }, (_, i) => {
      const key = `${year}-${String(i + 1).padStart(2, '0')}-01`
      return <button key={key} disabled={key > today} aria-pressed={key.slice(0, 7) === value.slice(0, 7)}
        onClick={() => choose(key)}>{monthLabel(key).split(' ')[0]}</button>
    })}</div>
    <button className="secondary" onClick={() => choose(today.slice(0, 7) + '-01')}>Текущий месяц</button>
  </div>
}

const iconMap = {
  repeat: Repeat2, trend: TrendingUp, percent: Percent, medal: Medal, landmark: Landmark, fuel: Fuel, wifi: Wifi,
  music: Music, dumbbell: Dumbbell, train: TrainFront, baby: Baby, wrench: Wrench, film: Film, laptop: Laptop, pig: PiggyBank,
  basket: ShoppingBasket, car: CarFront, coffee: Coffee, home: House, heart: HeartPulse,
  shopping: ShoppingBag, game: Gamepad2, wallet: Wallet, gift: Gift, plane: Plane,
  book: BookOpen, paw: PawPrint, dot: Circle,
  phone: Smartphone, shirt: Shirt, card: CreditCard, graduation: GraduationCap, keys: KeyRound,
  banknote: Banknote, utensils: Utensils, briefcase: BriefcaseBusiness,
}

export function CategoryGlyph({ icon, size = 18 }: { icon: CategoryIcon; size?: number }) {
  const Icon = iconMap[icon]
  return <Icon size={size} aria-hidden="true" />
}

export function CategoryBadge({ category }: { category: Category }) {
  return <span className="category-badge" style={{ color: category.color, backgroundColor: `${category.color}24` }}>
    <CategoryGlyph icon={category.icon} />
  </span>
}

export function Pager({ pick, label, previous, next, disablePrevious, disableNext }: {
  pick?: () => void; label: string; previous: () => void; next: () => void; disablePrevious?: boolean; disableNext?: boolean
}) {
  return <div className="pager">
    <button className="icon-button" type="button" onClick={previous} disabled={disablePrevious} aria-label="Предыдущий период"><ChevronLeft /></button>
    <span aria-live="polite">{pick ? <button className="pick-month" onClick={pick}>{label} <CalendarDays size={15} /></button> : label}</span>
    <button className="icon-button" type="button" onClick={next} disabled={disableNext} aria-label="Следующий период"><ChevronRight /></button>
  </div>
}

export function Choice<T extends string>({ items, value, choose, label }: {
  items: { value: T; label: string }[]; value: T; choose: (value: T) => void; label: string
}) {
  return <div className="segmented" role="group" aria-label={label}>
    {items.map(item => <button type="button" key={item.value} aria-pressed={item.value === value} onClick={() => choose(item.value)}>{item.label}</button>)}
  </div>
}

export function Flow({ kind, cents }: { kind: Kind; cents: number }) {
  const money = useContext(MoneyDisplay)
  const isIncome = kind === 'income'
  const Icon = isIncome ? ArrowDownLeft : ArrowUpRight
  return <div className={`flow ${kind}`}>
    <span className="flow-icon"><Icon size={19} aria-hidden="true" /></span>
    <div><span className="flow-label">{isIncome ? 'Доходы' : 'Расходы'}</span><strong>{money(cents)}</strong></div>
  </div>
}

export function BalanceLine({ entries, endDate }: { entries: Entry[]; endDate: string }) {
  if (!entries.length) return null
  const days = Array<number>(Number(endDate.slice(-2)) + 1).fill(0)
  for (const entry of entries) days[Number(entry.date.slice(-2))] += entry.kind === 'income' ? entry.cents : -entry.cents
  for (let i = 1; i < days.length; i++) days[i] += days[i - 1]
  const low = Math.min(...days)
  const span = Math.max(...days) - low
  const points = days.map((value, index) => `${index * 360 / (days.length - 1)},${span ? 46 - (value - low) * 40 / span : 26}`).join(' ')
  return <svg className="balance-line" viewBox="0 0 360 52" preserveAspectRatio="none" role="img" aria-label="Изменение баланса по дням месяца">
    <polygon points={`0,52 ${points} 360,52`} fill="#ffffff1f" />
    <polyline points={points} fill="none" stroke="#ffffffab" strokeWidth="2" vectorEffect="non-scaling-stroke" />
  </svg>
}

export function SpendingSummary({ entries, categories, showStats }: {
  entries: Entry[]; categories: Category[]; showStats: () => void
}) {
  const money = useContext(MoneyDisplay)
  const data = categoryTotals(entries, categories)
  const total = data.reduce((sum, item) => sum + item.cents, 0)
  if (!total) return null
  return <section className="panel spending-summary">
    <div className="panel-heading"><h2>Куда уходят деньги</h2>
      <button className="text-link" onClick={showStats}>Подробнее <ChevronRight size={16} /></button></div>
    <div className="share-bar" aria-hidden="true">{data.map(item =>
      <span key={item.id} style={{ background: item.color, flex: item.cents }} />)}</div>
    {data.slice(0, data.length === 4 ? 4 : 3).map(item => <div key={item.id} className="share-row">
      <span className="legend-dot" style={{ background: item.color }} />
      <span>{item.name}</span><small>{Math.round(item.cents / total * 100)}%</small><strong>{money(item.cents)}</strong>
    </div>)}
    {data.length > 4 && <div className="share-rest">Ещё категорий: {data.length - 3}<strong>{money(data.slice(3).reduce((sum, item) => sum + item.cents, 0))}</strong></div>}
  </section>
}

export function SpendingChart({ entries, categories, drill }: { entries: Entry[]; categories: Category[]; drill: (id: string) => void }) {
  const money = useContext(MoneyDisplay)
  const data = categoryTotals(entries, categories)
  const total = data.reduce((sum, item) => sum + item.cents, 0)
  let start = 0
  const colors = data.map(item => {
    const end = start + item.cents / total * 100
    const stop = `${item.color} ${start}% ${end}%`
    start = end
    return stop
  })
  const background = data.length === 1 ? data[0].color : `conic-gradient(${colors.join(', ')})`
  return <section className="panel chart-panel" aria-labelledby="chart-heading">
    <div className="panel-heading"><h2 id="chart-heading">Расходы по категориям</h2></div>
    <div className="chart-body">
      <div className={`donut ${total ? 'populated' : ''}`} style={total ? { background } : undefined}>
        <div className="donut-middle"><span>Всего расходов</span><strong>{money(total)}</strong></div>
      </div>
      {data.length > 0
        ? <ul className="chart-legend">{data.map(item => <li key={item.id}><button onClick={() => drill(item.id)}>
            <span className="legend-dot" style={{ background: item.color }} />
            <span className="legend-name">{item.name}</span>
            <span className="legend-share">{Math.round(item.cents / total * 100)}%</span>
            <strong>{money(item.cents)}</strong>
          </button></li>)}</ul>
        : <p className="chart-empty">Здесь появятся категории ваших расходов</p>}
    </div>
  </section>
}

export function Empty({ icon = <ReceiptText />, title, description }: { icon?: ReactNode; title: string; description: string }) {
  return <div className="empty-state">
    <span className="empty-icon" aria-hidden="true">{icon}</span>
    <span><strong>{title}</strong><span>{description}</span></span>
  </div>
}

export const EntryList = memo(function EntryList({ entries, categories, edit, grouped = false }: {
  entries: Entry[]; categories: Category[]; edit: (entry: Entry) => void; grouped?: boolean
}) {
  const money = useContext(MoneyDisplay)
  const categoryMap = new Map(categories.map(category => [category.id, category]))
  const daily = new Map<string, number>()
  if (grouped) for (const entry of entries) {
    daily.set(entry.date, (daily.get(entry.date) ?? 0) + (entry.kind === 'income' ? entry.cents : -entry.cents))
  }
  return <ul className="entry-list">{entries.map((entry, index) => {
    const category = categoryMap.get(entry.categoryId)!
    const showDate = grouped && (index === 0 || entries[index - 1].date !== entry.date)
    return <li key={entry.id}>
      {showDate && <div className="entry-date">{entry.date === dateKey() ? 'Сегодня' : dateLabel(entry.date)}
        <span>{daily.get(entry.date)! > 0 ? '+' : ''}{money(daily.get(entry.date)!)}</span></div>}
      <button className="item-row" type="button" onClick={() => edit(entry)}>
        <CategoryBadge category={category} />
        <span className="item-text">
          <strong>{category.name}</strong>
          <span>{[entry.note, grouped ? (entry.ruleId ? 'Регулярная операция' : '') : dateLabel(entry.date)].filter(Boolean).join(' · ')}</span>
        </span>
        <strong className={`entry-amount ${entry.kind}`}>{entry.kind === 'income' ? '+' : '−'}{money(entry.cents)}</strong>
        <ChevronRight className="row-chevron" size={16} aria-hidden="true" />
      </button>
    </li>
  })}</ul>
})

export function Dialog({ title, close, children, busy = false }: { title: string; close: () => void; children: ReactNode; busy?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    const focusTarget = dialog.querySelector<HTMLElement>('[data-initial-focus]')
    focusTarget?.focus()
    const scrollBefore = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.body.style.overflow = scrollBefore
    }
  }, [])
  return <dialog ref={ref} className="dialog" aria-labelledby="dialog-title" onCancel={event => { event.preventDefault(); close() }}
    onClick={event => {
      if (event.target !== event.currentTarget) return
      const bounds = event.currentTarget.getBoundingClientRect()
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close()
    }}>
    <div className="dialog-heading"><h2 id="dialog-title">{title}</h2>
      <button type="button" className="icon-button close-button" aria-label="Закрыть" onClick={close} disabled={busy}><X size={20} /></button>
    </div>
    {children}
  </dialog>
}

const kindChoices: { value: Kind; label: string }[] = [{ value: 'expense', label: 'Расход' }, { value: 'income', label: 'Доход' }]

export interface OperationDraft {
  kind: Kind
  cents: number
  categoryId: string
  note: string
  date: string
  frequency: Frequency
  mode: string
  limit?: number
}

export function OperationEditor({ oneTime, inlineKind, setInlineKind, createCategory, categories, initial, isRule, defaults, save, remove, repeat }: {
  oneTime?: boolean; inlineKind: Kind | null; setInlineKind: (kind: Kind | null) => void
  createCategory: (details: CategoryDetails, kind: Kind) => Promise<string>
  repeat?: () => void; categories: Category[]; initial?: Entry | Rule; isRule?: boolean; defaults: Partial<Record<Kind, string>>
  save: (draft: OperationDraft) => Promise<void>; remove?: () => void
}) {
  const money = useContext(MoneyDisplay)
  const [review, setReview] = useState<{ draft: OperationDraft; count: number } | null>(null)
  const [kind, setKind] = useState<Kind>(initial?.kind ?? 'expense')
  const [amount, setAmount] = useState(initial ? formatAmount(initial.cents) : '')
  const [chosen, setChosen] = useState<Partial<Record<Kind, string>>>(initial ? { [initial.kind]: initial.categoryId } : {})
  const [note, setNote] = useState(initial?.note ?? '')
  const [date, setDate] = useState(initial ? ('date' in initial ? initial.date : initial.start) : dateKey())
  const [frequency, setFrequency] = useState<Frequency>(initial && 'frequency' in initial ? initial.frequency : oneTime ? 'once' : 'monthly')
  const rule = initial && 'frequency' in initial ? initial : undefined
  const [mode, setMode] = useState(rule?.subscription ? 'subscription' : rule?.manual || oneTime ? 'manual' : 'auto')
  const once = frequency === 'once'
  const [limit, setLimit] = useState(rule?.limit?.toString() ?? '')
  const completed = rule?.completed ?? 0
  const [expandCategories, setExpandCategories] = useState(!isRule)
  const [details, setDetails] = useState(Boolean(initial || isRule))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const available = categories.filter(category => category.kind === kind)
  const suggested = mode === 'subscription' ? 'subscriptions' : 'other-' + kind
  const categoryId = chosen[kind] || (isRule && available.find(item => item.id === suggested)?.id) || defaults[kind] || available[0]?.id
  const [reveal, setReveal] = useState(false)
  const masked = money !== rubles && !reveal
  const amountRef = useRef<HTMLInputElement>(null)
  const calculated = calculateAmount(amount)
  const amountId = 'operation-amount'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const cents = calculated
    if (!cents) { setError('Проверьте выражение. Итог должен быть от 0,01 ₽ до 999 999 999,99 ₽.'); return }
    if (!categoryId || !date) { setError('Укажите категорию и дату.'); return }
    setError('')
    setPending(true)
    const draft = { kind, cents, categoryId, note: note.trim(), date, frequency, mode, limit: once ? 1 : limit ? Number(limit) : undefined }
    if (isRule && !initial && mode === 'auto') {
      const count = Math.min(draft.limit ?? Infinity, nextOccurrenceIndex({ start: date, frequency }, offsetDay(dateKey(), 1)))
      if (count > 1) {
        setReview({ draft, count })
        setPending(false)
        return
      }
    }
    try { await save(draft) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось сохранить операцию.') }
    finally { setPending(false) }
  }

  if (inlineKind) return <CategoryEditor defaultKind={kind} fixedKind save={async details => {
    const id = await createCategory(details, kind)
    setChosen(previous => ({ ...previous, [kind]: id }))
    setInlineKind(null)
  }} />

  if (review) return <Confirm
    description={`С начала расписания по сегодня будет добавлено операций: ${review.count}. Общая сумма: ${money(review.draft.cents * review.count)}.`}
    label="Добавить" destructive={false} close={() => setReview(null)} confirm={() => save(review.draft)} />

  const category = available.find(item => item.id === categoryId)
  return <form className={isRule ? 'dialog-form plan-editor' : 'dialog-form'} onSubmit={submit}>
    <Choice label="Вид операции" items={kindChoices} value={kind} choose={value => { setKind(value); if (value === 'income' && mode === 'subscription') setMode('manual') }} />
    <div className="amount-field">
      <label htmlFor={amountId}>Сумма</label>
      <div><input ref={amountRef} autoComplete="off" className={masked ? 'masked-input' : ''} id={amountId} inputMode="decimal" placeholder="0" value={amount} maxLength={80} required
        onFocus={event => { if (initial) event.target.select() }}
        data-initial-focus={!initial ? '' : undefined}
        onChange={event => { setAmount(event.target.value); setError('') }} />
        {masked && <button type="button" className="text-link" onClick={() => setReveal(true)}>Показать</button>}
        {['+', '−'].map(op => <button key={op} type="button" className="operator"
          aria-label={op === '+' ? 'Прибавить' : 'Вычесть'} onMouseDown={event => event.preventDefault()}
          onClick={() => {
            if (amount.length < 80 && /\d$/.test(amount)) setAmount(amount + op)
            const input = amountRef.current
            input?.focus()
            input?.setSelectionRange(input.value.length, input.value.length)
          }}>{op}</button>)}
      </div>
      {/[+−-]/.test(amount) && calculated !== null && <output className="calc-result">= {masked ? '••••' : formatAmount(calculated) + ' ₽'}</output>}
    </div>
    {isRule && <button className="plan-category" type="button" aria-expanded={expandCategories} onClick={() => setExpandCategories(!expandCategories)}>
      {category && <CategoryBadge category={category} />}<strong>{category?.name ?? 'Категория'}</strong><span>Изменить</span>
    </button>}
    {expandCategories && <fieldset className="category-field"><legend>Категория</legend>
      <div className="category-options">{available.map(category => <label className="category-option" key={category.id}>
        <input type="radio" name="operation-category" value={category.id} checked={categoryId === category.id}
          onChange={() => { setChosen({ ...chosen, [kind]: category.id }); if (isRule) setExpandCategories(false) }} />
        <span><span style={{ color: category.color }}><CategoryGlyph icon={category.icon} size={16} /></span>{category.name}</span>
      </label>)}
        <button type="button" className="add-inline" onClick={() => setInlineKind(kind)}><Plus size={16} /> Новая</button>
      </div>
    </fieldset>}
    {isRule && <div className={once ? 'plan-options once' : 'plan-options'}><label className="form-field">Повтор<select value={frequency} onChange={event => {
        const value = event.target.value as Frequency
        if (value === 'once') setMode('manual')
        if (once) setLimit('')
        setFrequency(value)
      }}>
      {Object.entries(frequencies).filter(([key]) => !rule || (rule.frequency === 'once') === (key === 'once')).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
      {!once && <label className="form-field">Платежей<input type="number" min={Math.max(1, completed)} max={999} step={1} inputMode="numeric"
        placeholder="Бессрочно" value={limit} onChange={event => setLimit(event.target.value)} /></label>}
    </div>}
    {!isRule && !initial && <div className="quick-date">
      <button type="button" aria-pressed={date === dateKey()} onClick={() => setDate(dateKey())}>Сегодня</button>
      <button type="button" aria-pressed={date === offsetDay(dateKey(), -1)} onClick={() => setDate(offsetDay(dateKey(), -1))}>Вчера</button>
      <button type="button" aria-expanded={details} onClick={() => setDetails(true)}><CalendarDays size={16} /> Дата и заметка</button>
    </div>}
    {details && <div className="detail-fields">
      <label className="form-field">{isRule && !once ? 'Первый платёж' : 'Дата'}<input type="date" value={date} min="1900-01-01" max={isRule ? '9999-12-31' : dateKey()} required
        onChange={event => setDate(event.target.value)} /></label>
      <label className="form-field">{isRule ? 'Название' : 'Заметка'}<input value={note} placeholder={once ? 'Кому вернуть' : isRule ? 'Например, кредит' : 'Необязательно'} maxLength={100} onChange={event => setNote(event.target.value)} /></label>
    </div>}
    {isRule && <div className="plan-mode">
      <label className="form-field">Как записывать<select value={mode} onChange={event => setMode(event.target.value)}>
        <option value="auto">Автоматически</option>
        <option value="manual">С подтверждением</option>
        {kind === 'expense' && !once && <option value="subscription">Спрашивать о продлении</option>}
      </select></label>
      <small>{mode === 'auto' ? 'Запись появится датой по графику, даже если открыть приложение позже.'
        : mode === 'subscription' ? 'В день платежа спросим «Продлеваем подписку?»' : once ? 'Напомним в выбранный день. Баланс изменится после подтверждения.' : 'Можно уточнить сумму и дату или пропустить платёж.'}</small>
      {!once && limit && calculated && Number(limit) >= Math.max(1, completed) && Number(limit) <= 999 &&
        <div className="plan-total">Осталось: {Number(limit) - completed} × {money(calculated)} <b>{money(calculated * (Number(limit) - completed))}</b></div>}
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      {repeat && <button type="button" className="text-link" disabled={pending} onClick={repeat}>Повторить</button>}
      {remove && <button type="button" className="icon-button delete-button" aria-label={isRule ? 'Удалить платёж' : 'Удалить операцию'} onClick={remove}><Trash2 size={20} /></button>}
      <button type="submit" className="primary form-submit" disabled={pending}>{pending ? 'Сохраняю…' : initial || isRule ? 'Сохранить' : 'Добавить операцию'}</button>
    </div>
  </form>
}

const glyphLabels: Record<CategoryIcon, string> = {
  repeat: 'Подписки', trend: 'Проценты', percent: 'Кешбэк', medal: 'Премия', landmark: 'Банк', fuel: 'Топливо',
  wifi: 'Интернет', music: 'Музыка', dumbbell: 'Спорт', train: 'Поезд', baby: 'Дети', wrench: 'Ремонт', film: 'Кино',
  laptop: 'Компьютер', pig: 'Накопления',
  basket: 'Продукты', car: 'Транспорт', coffee: 'Кофе', home: 'Дом', heart: 'Здоровье',
  shopping: 'Покупки', game: 'Игры', wallet: 'Кошелёк', gift: 'Подарок', plane: 'Самолёт',
  book: 'Книга', paw: 'Лапа', dot: 'Круг',
  phone: 'Телефон', shirt: 'Одежда', card: 'Банковская карта', graduation: 'Образование', keys: 'Ключи',
  banknote: 'Купюра', utensils: 'Еда', briefcase: 'Работа',
}

export function CategorySettingsList({ categories, kind, choose, add, edit }: {
  categories: Category[]; kind: Kind; choose: (kind: Kind) => void; add: () => void; edit: (category: Category) => void
}) {
  const [query, setQuery] = useState('')
  const visible = categories.filter(item => item.name.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru')))
  return <div className="dialog-form category-manager">
    <Choice label="Категории" items={kindChoices} value={kind} choose={choose} />
    {categories.length > 8 && <div className="search-box">
      <Search size={17} /><input type="search" aria-label="Поиск категорий" placeholder="Найти категорию"
        value={query} onChange={event => setQuery(event.target.value)} />
    </div>}
    <button className="add-category" onClick={add}><Plus size={19} /> Добавить категорию</button>
    <div className="category-management-list">
      {visible.map(category => <button type="button" key={category.id} className="settings-category" onClick={() => edit(category)}
        aria-label={`Редактировать категорию «${category.name}»`}>
        <CategoryBadge category={category} /><span className="category-name">{category.name}</span>
        <Pencil size={16} aria-hidden="true" />
      </button>)}
      {!visible.length && <p className="section-description">Категория не найдена</p>}
    </div>
  </div>
}

const colorLabels = ['Синий', 'Зелёный', 'Оранжевый', 'Розовый', 'Лиловый', 'Голубой', 'Жёлтый', 'Коралловый']

export function CategoryEditor({ initial, save, remove, defaultKind, fixedKind }: {
  initial?: Category; defaultKind?: Kind; fixedKind?: boolean; save: (details: CategoryDetails, kind: Kind) => Promise<void>; remove?: () => void
}) {
  const [kind, setKind] = useState<Kind>(initial?.kind ?? defaultKind ?? 'expense')
  const [name, setName] = useState(initial?.name ?? '')
  const [color, setColor] = useState<string>(initial?.color ?? palette[0])
  const [icon, setIcon] = useState<CategoryIcon>(initial?.icon ?? (defaultKind === 'income' ? 'wallet' : 'basket'))
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const colors = initial && !palette.some(swatch => swatch === initial.color) ? [...palette, initial.color] : palette
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setError('')
    setPending(true)
    try { await save({ name, color, icon }, kind) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось сохранить категорию.') }
    finally { setPending(false) }
  }
  return <form className="dialog-form category-editor" onSubmit={submit}>
    {!initial && !fixedKind && <Choice label="Тип категории" items={kindChoices} value={kind}
      choose={value => { setKind(value); setError('') }} />}
    <div className="category-name-field">
      <span className="category-sample" style={{ backgroundColor: color + '26', color }}>
        <CategoryGlyph icon={icon} size={27} />
      </span>
      <label className="form-field">{kind === 'expense' ? 'Название расхода' : 'Название дохода'}
        <input autoFocus={!initial} data-initial-focus={initial ? undefined : ""} required maxLength={32} value={name}
          placeholder={kind === 'expense' ? 'Например, Спорт' : 'Например, Премия'}
          onChange={event => { setName(event.target.value); setError('') }} /></label>
    </div>
    <fieldset><legend>Цвет</legend><div className="swatches">{colors.map((swatch, index) => <label className="swatch" key={swatch}>
      <input type="radio" name="color" aria-label={colorLabels[index] ?? 'Текущий цвет'}
        checked={swatch === color} onChange={() => setColor(swatch)} />
      <span style={{ background: swatch }}>{swatch === color && <Check size={17} />}</span>
    </label>)}</div></fieldset>
    <fieldset><legend>Значок</legend><div className="swatches">{categoryIcons.map(glyph => <label className="swatch glyph-swatch" key={glyph}>
      <input type="radio" name="glyph" aria-label={glyphLabels[glyph]} checked={icon === glyph} onChange={() => setIcon(glyph)} />
      <span style={icon === glyph ? { color, backgroundColor: color + '26', borderColor: color } : undefined}><CategoryGlyph icon={glyph} /></span>
    </label>)}</div></fieldset>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      {remove && <button type="button" className="icon-button delete-button" aria-label="Удалить категорию" onClick={remove} disabled={pending}><Trash2 size={20} /></button>}
      <button className="primary form-submit" type="submit" disabled={pending || !name.trim()}>{initial ? 'Сохранить' : <><Plus size={18} /> Создать категорию</>}</button>
    </div>
  </form>
}

export function Confirm({ description, label, close, confirm, destructive = true }: {
  description: string; label: string; close: () => void; confirm: () => Promise<void>; destructive?: boolean
}) {
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  async function run() {
    if (pending) return
    setPending(true)
    try { await confirm() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось выполнить действие.') }
    finally { setPending(false) }
  }
  return <div className="dialog-form">
    <p className="confirm-copy">{description}</p>
    {error && <p role="alert" className="form-error">{error}</p>}
    <div className="confirm-actions">
      <button type="button" className="secondary" onClick={close} disabled={pending}>Отмена</button>
      <button type="button" className={destructive ? 'danger' : 'primary'} onClick={() => void run()} disabled={pending}>{label}</button>
    </div>
  </div>
}

export function useInstallPrompt() {
  type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
  const [prompt, setPrompt] = useState<InstallEvent | null>(null)
  const [installed, setInstalled] = useState(() => window.matchMedia('(display-mode: standalone)').matches)
  useEffect(() => {
    const receive = (event: Event) => { event.preventDefault(); setPrompt(event as InstallEvent) }
    const finish = () => { setPrompt(null); setInstalled(true) }
    addEventListener('beforeinstallprompt', receive)
    addEventListener('appinstalled', finish)
    return () => {
      removeEventListener('beforeinstallprompt', receive)
      removeEventListener('appinstalled', finish)
    }
  }, [])
  async function install() {
    if (!prompt) return false
    setPrompt(null)
    await prompt.prompt()
    if ((await prompt.userChoice).outcome === 'accepted') setInstalled(true)
    return true
  }
  return { installed, install }
}

export function PaymentDecision({ rule, name, submit }: {
  rule: Rule; name: string
  submit: (answer: 'record' | 'skip' | 'stop' | 'later', cents: number, date: string) => Promise<void>
}) {
  const planned = occurrence(rule, rule.nextIndex)
  const money = useContext(MoneyDisplay)
  const [amount, setAmount] = useState(formatAmount(rule.cents))
  const [date, setDate] = useState(planned)
  const [postpone, setPostpone] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function answer(action: 'record' | 'skip' | 'stop' | 'later') {
    if (pending) return
    const cents = calculateAmount(amount)
    if (action === 'record' && (!cents || !date || date > dateKey())) { setError('Проверьте сумму и дату.'); return }
    setPending(true)
    try { await submit(action, cents ?? rule.cents, action === 'later' ? postpone : date) }
    catch (cause) { setError((cause as Error).message); setPending(false) }
  }
  return <div className="dialog-form decision">
    <strong>{name} · {dateLabel(planned)} · {money(rule.cents)}</strong>
    <details><summary>Изменить сумму или дату на этот раз</summary>
      <div className="detail-fields">
        <label className="form-field">Сумма, ₽<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>
        <label className="form-field">Дата<input type="date" min="1900-01-01" max={dateKey()} value={date} onChange={e => setDate(e.target.value)} /></label>
      </div>
    </details>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="primary" disabled={pending} onClick={() => void answer('record')}>{rule.subscription ? 'Да, записать расход' : 'Записать в журнал'}</button>
    {rule.frequency === 'once'
      ? <details><summary>Перенести напоминание</summary>
          <label className="form-field">Новая дата<input type="date" min={offsetDay(dateKey(), 1)} max="9999-12-31" value={postpone} onChange={e => setPostpone(e.target.value)} /></label>
          <button className="secondary" disabled={pending || !postpone || postpone <= dateKey()} onClick={() => void answer('later')}>Перенести</button>
        </details>
      : <button className="secondary" disabled={pending} onClick={() => void answer('skip')}>Пропустить этот раз</button>}
    {rule.subscription && <button className="text-link" disabled={pending} onClick={() => void answer('stop')}>Не продлеваю · остановить напоминания</button>}
    <small>{rule.subscription ? 'Ответ меняет только учёт в «Сальдо». Управлять подпиской нужно в самом сервисе.' : rule.frequency === 'once' ? 'После записи напоминание завершится.' : 'Сумму и дату можно изменить только для этой записи. Пропуск не считается выплатой.'}</small>
  </div>
}
