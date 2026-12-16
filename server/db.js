import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

export const db = new DatabaseSync(config.dbPath);

db.exec(`
  CREATE TABLE IF NOT EXISTS appointments (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    client_name     TEXT    NOT NULL,
    phone           TEXT    NOT NULL,
    service_id      TEXT    NOT NULL,
    hair_notes      TEXT    NOT NULL DEFAULT '',
    date            TEXT    NOT NULL,
    start_min       INTEGER NOT NULL,
    end_min         INTEGER NOT NULL,
    status          TEXT    NOT NULL DEFAULT 'pendiente'
                    CHECK (status IN ('pendiente','confirmada','rechazada','cancelada')),
    source          TEXT    NOT NULL DEFAULT 'web'
                    CHECK (source IN ('web','chat')),
    consent_at      TEXT    NOT NULL,
    consent_version TEXT    NOT NULL,
    created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments (date);

  CREATE TABLE IF NOT EXISTS time_off (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    date      TEXT    NOT NULL,
    start_min INTEGER NOT NULL DEFAULT 0,
    end_min   INTEGER NOT NULL DEFAULT 1440,
    reason    TEXT    NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS idx_time_off_date ON time_off (date);

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

/* Ajustes editables desde el panel (por ahora, el horario semanal). */
export function getSetting(key) {
  return db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? null;
}

export function setSetting(key, value) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

/* Bloqueos de horario (vacaciones, días libres, citas personales). */
export function listTimeOffFrom(date) {
  return db
    .prepare('SELECT id, date, start_min, end_min, reason FROM time_off WHERE date >= ? ORDER BY date, start_min')
    .all(date);
}

/** Inserta bloqueos, omitiendo los que ya existen idénticos. Devuelve los ids creados. */
export function insertTimeOff(rows) {
  const exists = db.prepare('SELECT 1 FROM time_off WHERE date = ? AND start_min = ? AND end_min = ?');
  const insert = db.prepare('INSERT INTO time_off (date, start_min, end_min, reason) VALUES (?, ?, ?, ?)');
  const ids = [];
  db.exec('BEGIN');
  try {
    for (const r of rows) {
      if (exists.get(r.date, r.startMin, r.endMin)) continue;
      ids.push(Number(insert.run(r.date, r.startMin, r.endMin, r.reason).lastInsertRowid));
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return ids;
}

export function deleteTimeOff(ids) {
  const del = db.prepare('DELETE FROM time_off WHERE id = ?');
  let count = 0;
  db.exec('BEGIN');
  try {
    for (const id of ids) count += del.run(id).changes;
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return count;
}

/** Citas vivas (pendientes o confirmadas) desde una fecha: sirven para avisar de conflictos. */
export function listActiveAppointmentsFrom(date) {
  return db
    .prepare(
      `SELECT id, client_name, service_id, date, start_min, end_min, status
         FROM appointments
        WHERE date >= ? AND status IN ('pendiente','confirmada')
        ORDER BY date, start_min`,
    )
    .all(date);
}

/** Intervalos ocupados de un día: citas pendientes o confirmadas y bloqueos. */
export function busyIntervals(date) {
  const appointments = db
    .prepare(
      `SELECT start_min AS start, end_min AS end
         FROM appointments
        WHERE date = ? AND status IN ('pendiente','confirmada')`,
    )
    .all(date);
  const blocks = db
    .prepare('SELECT start_min AS start, end_min AS end FROM time_off WHERE date = ?')
    .all(date);
  return [...appointments, ...blocks];
}

export function listAppointments() {
  return db
    .prepare(
      `SELECT id, client_name, phone, service_id, hair_notes, date, start_min, end_min,
              status, source, consent_at, consent_version, created_at
         FROM appointments
        ORDER BY date, start_min
        LIMIT 1000`,
    )
    .all();
}

/** Cambia el estado solo si sigue siendo el esperado (evita pisar un cambio simultáneo). */
export function changeAppointmentStatus(id, from, to) {
  return db.prepare('UPDATE appointments SET status = ? WHERE id = ? AND status = ?').run(to, id, from).changes;
}

export function getAppointment(id) {
  return db.prepare('SELECT id, status FROM appointments WHERE id = ?').get(id);
}

export function insertAppointment(a) {
  const result = db
    .prepare(
      `INSERT INTO appointments
         (client_name, phone, service_id, hair_notes, date, start_min, end_min,
          source, consent_at, consent_version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      a.clientName,
      a.phone,
      a.serviceId,
      a.hairNotes,
      a.date,
      a.startMin,
      a.endMin,
      a.source,
      a.consentAt,
      a.consentVersion,
    );
  return Number(result.lastInsertRowid);
}
