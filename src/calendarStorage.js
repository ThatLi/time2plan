function openCalendarDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('time2plan', 1)

        request.onupgradeneeded = () => {
        const database = request.result

        if (!database.objectStoreNames.contains('activities')) {
            database.createObjectStore('activities', {
            keyPath: 'id',
            })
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

export async function loadActivities() {
    const database = await openCalendarDatabase()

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

export async function saveActivities(activities) {
    if (!Array.isArray(activities)) {
        throw new TypeError('Activities must be an array')
    }

    const database = await openCalendarDatabase()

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

export function queueActivitiesSave(activities) {
    const pending = saveQueue
        .catch(() => undefined)
        .then(() => saveActivities(activities))

    saveQueue = pending
    return pending
}