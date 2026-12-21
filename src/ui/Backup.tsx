import { useState } from 'react'
import { parseProfile, type Profile } from '../data/profile'
import type { ProfileStore, Version } from '../data/store'

/** Reads a backup, chosen as a file or pasted as text. */
export function Restore({ restore }: { restore: (profile: Profile) => void }) {
  const [text, setText] = useState('')
  const [message, setMessage] = useState('')
  const load = (backup: string) => {
    try {
      restore(parseProfile(JSON.parse(backup)))
      setText('')
      setMessage('Plan restored. Undo brings back the one before it.')
    } catch (error) {
      setMessage(error instanceof SyntaxError ? 'That is not a complete backup.' : (error as Error).message)
    }
  }
  return (
    <>
      <div className="field">
        <label htmlFor="backup-file">Restore from a file</label>
        <input
          id="backup-file" type="file" accept=".json,application/json"
          onChange={async (e) => {
            const input = e.currentTarget
            const file = input.files?.[0]
            if (file) load(await file.text())
            input.value = ''
          }}
        />
      </div>
      <div className="field">
        <label htmlFor="backup">Or paste a backup</label>
        <textarea id="backup" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <button type="button" disabled={!text.trim()} onClick={() => load(text)}>Restore</button>
      {message && <p role="status" className="hint">{message}</p>}
    </>
  )
}

export function Backup({ profile, restore, startOver }: { profile: Profile; restore: (profile: Profile) => void; startOver: () => void }) {
  const [blocked, setBlocked] = useState('')
  const [message, setMessage] = useState('')
  const [sure, setSure] = useState(false)
  const download = () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([JSON.stringify(profile, null, 2)], { type: 'application/json' }))
    link.download = `retirement-${new Date().toLocaleDateString('en-CA')}.plan.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  }
  const copy = async () => {
    const backup = JSON.stringify(profile)
    try {
      await navigator.clipboard.writeText(backup)
      setMessage('Copied. Paste it into a file you keep somewhere private.')
    } catch {
      setBlocked(backup)
      setMessage('Copying was blocked. Select the text below and copy it.')
    }
  }
  return (
    <>
      <p className="hint">A backup holds your whole plan and is not encrypted. Keep it somewhere private.</p>
      <div className="actions">
        <button type="button" onClick={download}>Download a backup</button>
        <button type="button" onClick={copy}>Copy a backup</button>
      </div>
      {message && <p role="status" className="hint">{message}</p>}
      {blocked && <textarea rows={3} readOnly value={blocked} aria-label="Backup text" />}
      <div className="section"><Restore restore={restore} /></div>
      <div className="actions">
        {sure
          ? <><button type="button" onClick={startOver}>Yes, clear my answers</button><button type="button" onClick={() => setSure(false)}>Keep them</button></>
          : <button type="button" onClick={() => setSure(true)}>Start over</button>}
      </div>
    </>
  )
}

interface HistoryProps {
  history: NonNullable<ProfileStore['history']>
  householdId: string
  restore: (profile: Profile) => void
}

export function History({ history, householdId, restore }: HistoryProps) {
  const [versions, setVersions] = useState<Version[] | null>(null)
  const [message, setMessage] = useState('')
  const list = async () => {
    setMessage('')
    try {
      setVersions(await history.list(householdId))
    } catch (error) {
      setMessage((error as Error).message)
    }
  }
  const goBack = async (version: Version) => {
    try {
      restore(await history.load(householdId, version.id))
      setMessage('Plan restored. Undo brings back the one before it.')
    } catch (error) {
      setMessage((error as Error).message)
    }
  }
  return (
    <details onToggle={(e) => { if (e.currentTarget.open) void list() }}>
      <summary>Earlier versions</summary>
      <div className="section">
        <p className="hint">Changes made within ten minutes are kept together as one version.</p>
        {message && <p role="status" className="hint">{message}</p>}
        <ul className="versions">
          {versions?.map((version, i) => (
            <li key={version.id}>
              {version.savedAt.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
              {i === 0 ? <span className="hint">Latest</span> : <button type="button" onClick={() => goBack(version)}>Go back to this</button>}
            </li>
          ))}
        </ul>
        {versions?.length === 0 && <p className="hint">Nothing saved yet.</p>}
      </div>
    </details>
  )
}
