import { applyDueRules, dateKey, newLedger } from './model.ts'
import type { Ledger } from './model.ts'

const databaseName = 'saldo-finance'
const storeName = 'finance'
const stateKey = 'ledger'
const databaseVersion = 2
const backupStore = 'backups'
const migrationKey = 'before-migration'
const restoreKey = 'before-restore'
let connection: Promise<IDBDatabase> | undefined

function openDatabase(): Promise<IDBDatabase> {
  if (connection) return connection
  connection = new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, databaseVersion)
    request.onupgradeneeded = event => {
      if (event.oldVersion < 1) request.result.createObjectStore(storeName)
      if (event.oldVersion < 2) {
        const backups = request.result.createObjectStore(backupStore)
        if (event.oldVersion === 1) {
          const snapshot = request.transaction!.objectStore(storeName).get(stateKey)
          snapshot.onsuccess = () => { if (snapshot.result) backups.put(snapshot.result, migrationKey) }
        }
      }
    }
    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => {
        database.close()
        connection = undefined
      }
      database.onclose = () => { connection = undefined }
      resolve(database)
    }
    request.onerror = () => reject(request.error)
  })
  connection.catch(() => { connection = undefined })
  return connection
}

export const readMigrationBackup = () => readSnapshot(migrationKey)
export const readRestoreBackup = () => readSnapshot(restoreKey)

export async function hasRestoreBackup(): Promise<boolean> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const request = database.transaction(backupStore).objectStore(backupStore).count(restoreKey)
    request.onsuccess = () => resolve(request.result > 0)
    request.onerror = () => reject(request.error)
  })
}

async function readSnapshot(key: string): Promise<Ledger | null> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(backupStore, 'readonly')
    const request = transaction.objectStore(backupStore).get(key)
    request.onsuccess = () => resolve((request.result as Ledger | undefined) ?? null)
    request.onerror = () => reject(request.error)
  })
}

export type LedgerChange = ((ledger: Ledger) => Ledger | void) | { restore: Ledger; expected: Ledger }

export async function updateLedger(change?: LedgerChange, today = dateKey()): Promise<Ledger> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const stores = typeof change === 'object' ? [storeName, backupStore] : [storeName]
    const transaction = database.transaction(stores, 'readwrite')
    const store = transaction.objectStore(storeName)
    const request = store.get(stateKey)
    let ledger: Ledger
    let failure: unknown
    request.onsuccess = () => {
      try {
        const previous = request.result as Ledger | undefined
        ledger = previous ?? newLedger()
        if (typeof change === 'object') {
          if (JSON.stringify(ledger) !== JSON.stringify(change.expected)) {
            throw new Error('Журнал изменился. Откройте копию заново и проверьте данные.')
          }
          // A failed snapshot or ledger write rolls back both stores.
          transaction.objectStore(backupStore).put(ledger, restoreKey)
          ledger = structuredClone(change.restore)
        } else if (change) ledger = change(ledger) ?? ledger
        const due = applyDueRules(ledger, today)
        if (!previous || change || due) store.put(ledger, stateKey)
      } catch (error) {
        failure = error
        transaction.abort()
      }
    }
    transaction.oncomplete = () => resolve(ledger)
    transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Данные не сохранены.'))
  })
}
