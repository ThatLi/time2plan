import { parseSharedId } from './calendarSharing.js'

function openCalendarDatabase(databaseName = 'time2plan') {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(databaseName, 1)

        request.onupgradeneeded = () => {
        const database = request.result

        if (!database.objectStoreNames.contains('activities')) {
            database.createObjectStore('activities', {
            keyPath: 'id',
            })
        }
        if (databaseName !== 'time2plan' && !database.objectStoreNames.contains('metadata')) {
            database.createObjectStore('metadata')
        }
        }

        request.onsuccess = () => {
        const database = request.result

        database.onversionchange = () => database.close()
        resolve(database)
        }

        request.onerror = () => reject(request.error)
    })
}

export async function loadActivities(databaseName = 'time2plan') {
    const database = await openCalendarDatabase(databaseName)

    try {
        return await new Promise((resolve, reject) => {
            const transaction = database.transaction(
                'activities',
                'readonly',
            )

            const request = transaction
                .objectStore('activities')
                .getAll()

            transaction.oncomplete = () => resolve(request.result)

            transaction.onabort = () => {
                reject(
                transaction.error ??
                new Error('Reading activities was aborted'),
                )
            }
        })
    } finally {
        database.close()
    }
}

export async function saveActivities(activities, databaseName = 'time2plan') {
    if (!Array.isArray(activities)) {
        throw new TypeError('Activities must be an array')
    }

    const database = await openCalendarDatabase(databaseName)

    try {
        await new Promise((resolve, reject) => {
            const transaction = database.transaction(
                'activities',
                'readwrite',
            )

            let enqueueError = null

            transaction.oncomplete = () => resolve()

            transaction.onabort = () => {
                reject(
                enqueueError ??
                transaction.error ??
                new Error('Saving activities was aborted'),
                )
            }

            try {
                const store = transaction.objectStore('activities')

                store.clear()

                for (const activity of activities) {
                store.add(activity)
                }
            } catch (error) {
                enqueueError = error
                transaction.abort()
            }
        })
    } finally {
        database.close()
    }
}

let saveQueue = Promise.resolve()

export function queueActivitiesSave(activities, databaseName = 'time2plan') {
    const pending = saveQueue
        .catch(() => undefined)
        .then(() => saveActivities(activities, databaseName))

    saveQueue = pending
    return pending
}

export function sharedDatabaseName(id) {
    parseSharedId(`#share=${id}`)
    return `time2plan-shared-${id}`
}

// A marker distinguishes a never-opened snapshot from an intentionally empty copy.
export async function loadSharedCalendar(id) {
    const databaseName = sharedDatabaseName(id)
    const database = await openCalendarDatabase(databaseName)
    try {
        const initialized = await new Promise((resolve, reject) => {
            const transaction = database.transaction('metadata', 'readonly')
            const request = transaction.objectStore('metadata').get('initialized')
            transaction.oncomplete = () => resolve(request.result === true)
            transaction.onabort = () => reject(transaction.error ?? new Error('Reading shared calendar was aborted'))
        })
        return initialized ? await loadActivities(databaseName) : null
    } finally {
        database.close()
    }
}

export async function initializeSharedCalendar(id, activities) {
    const databaseName = sharedDatabaseName(id)
    const database = await openCalendarDatabase(databaseName)
    try {
        await new Promise((resolve, reject) => {
            const transaction = database.transaction(['activities', 'metadata'], 'readwrite')
            transaction.oncomplete = () => resolve()
            transaction.onabort = () => reject(transaction.error ?? new Error('Initializing shared calendar was aborted'))
            const metadata = transaction.objectStore('metadata')
            const request = metadata.get('initialized')
            request.onsuccess = () => {
                if (request.result === true) return
                const store = transaction.objectStore('activities')
                for (const activity of activities) store.add(activity)
                metadata.put(true, 'initialized')
            }
        })
    } finally {
        database.close()
    }
    return loadActivities(databaseName)
}
