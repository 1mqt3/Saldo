import { LocalNotifications } from '@capacitor/local-notifications'
import { dateFromKey, dateKey, finished, occurrence } from './model.ts'
import type { Rule } from './model.ts'

// Group by local day. Keep names and amounts off the lock screen.
export function reminderDays(rules: Rule[], now = new Date()) {
  const days = new Set<string>()
  for (const rule of rules) {
    if (!rule.active || !rule.manual || finished(rule)) continue
    const day = occurrence(rule, rule.nextIndex)
    if (day.length === 10 && day >= dateKey(now)) days.add(day)
  }
  return [...days].sort().map(day => {
    const at = dateFromKey(day)
    at.setHours(9, 0, 0, 0)
    return { id: Number(day.replaceAll('-', '')), at }
  }).filter(item => item.at > now)
}

export async function enableReminders() {
  return (await LocalNotifications.requestPermissions()).display === 'granted'
}

export function listenToReminders(open: () => void) {
  return LocalNotifications.addListener('localNotificationActionPerformed', open)
}

let queue = Promise.resolve()
export function syncReminders(rules: Rule[], enabled: boolean) {
  queue = queue.catch(() => {}).then(async () => {
    const { notifications } = await LocalNotifications.getPending()
    const days = enabled ? reminderDays(rules) : []
    const stale = notifications.filter(item => !days.some(day => day.id === item.id))
    if (stale.length) await LocalNotifications.cancel({ notifications: stale.map(({ id }) => ({ id })) })
    if (!enabled) return
    if ((await LocalNotifications.checkPermissions()).display !== 'granted') throw new Error('Нет разрешения')
    const missing = days.filter(day => !notifications.some(item => item.id === day.id))
    if (missing.length) await LocalNotifications.schedule({
      notifications: missing.map(({ id, at }) => ({
        id, title: 'Сальдо', body: 'Проверьте платежи на сегодня.',
        schedule: { at, allowWhileIdle: true }, isExactNotification: false,
      })),
    })
  })
  return queue
}
