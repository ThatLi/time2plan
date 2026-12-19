import { useState } from 'react'
import { parseBackup } from './calendarBackup.js'

function BackupImport() {
    const [check, setCheck] = useState({
        status: 'idle',
        activities: [],
        error: '',
    })

    async function checkBackup(event) {
        event.preventDefault()

        const input = event.currentTarget.elements.namedItem('backupFile')
        const file = input.files[0]
        if (!file) return

        setCheck({
            status: 'reading',
            activities: [],
            error: '',
        })

        try {
            const text = await file.text()
            const activities = parseBackup(text)

            setCheck({
                status: 'valid',
                activities,
                error: '',
            })
        } catch (error) {
            setCheck({
                status: 'error',
                activities: [],
                error: String(error),
            })
        }
    }

    return (
        <section aria-labelledby="backup-import-heading">
            <h2 id="backup-import-heading">Backup import</h2>
            <p>Checking a backup does not change your calendar.</p>

            <form onSubmit={checkBackup}>
                <fieldset disabled={check.status === 'reading'}>
                    <legend>Choose a backup</legend>

                    <label>
                        JSON file:{' '}
                        <input
                        type="file"
                        name="backupFile"
                        accept=".json,application/json"
                        required
                        onChange={() => setCheck({
                            status: 'idle',
                            activities: [],
                            error: '',
                        })}
                        />
                    </label>

                    <button type="submit">Check backup</button>
                </fieldset>
            </form>

            {check.status === 'reading' && (
                <p role="status">Reading backup…</p>
            )}

            {check.status === 'valid' && (
                <p role="status">
                    Valid backup: {check.activities.length} activities.
                    {' '}Your calendar has not changed.
                </p>
            )}

            {check.status === 'error' && (
                <p role="alert">{check.error}</p>
            )}
        </section>
    )
}

export default BackupImport